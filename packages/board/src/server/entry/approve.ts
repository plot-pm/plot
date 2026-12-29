import { refsGit } from '@plot-pm/domain/adapters/refs/refs-git';
import { hostShell } from '@plot-pm/domain/adapters/host/host-shell';
import { hostReadsFor } from '@plot-pm/domain/adapters';
import { planStoreShell } from '@plot-pm/domain/adapters/plan-store/plan-store-shell';
import { scriptsShell } from '@plot-pm/domain/adapters/scripts/scripts-shell';
import { treesGit } from '@plot-pm/domain/adapters/trees/trees-git';
import type { Host, PlanStore, PortResult, Refs, Scripts, Trees } from '@plot-pm/domain';
import type { PlanRecord } from '@plot-pm/domain/ports/plan-store';
import { approve, approveSpike, isRefusal, type Precondition, type TransitionPlan } from '@plot-pm/domain/transitions/plan';
import { approve as approveWorkflow, approveSpike as approveSpikeWorkflow, type ApproveReadings, type ApproveRefusal, type ApproveShape, type UnnamedMerge } from '@plot-pm/domain/workflows/approve';
import { planStateOf } from '@plot-pm/domain/entities/plan';
import type { PrHoldReading } from '@plot-pm/domain/entities/pr-hold-person';
import type { PrHoldPersonStore } from '@plot-pm/domain/ports/pr-hold-person';
import { prHoldPersonIn, stateHomeFor } from '../state-home.ts';
import { spikeOf } from '@plot-pm/domain/rules/spike';
import { slicesPushedOf } from '@plot-pm/domain/rules/spike-confirm';
import { flipFrontMatterPhase, flipStatusValue, insertStatusRecord, replaceStatusRecord } from '@plot-pm/domain/rules/plan-record-edit';
import { SPIKE_APPROVED_FIELD, spikeReceiptKey } from '@plot-pm/domain/rules/state-transition';
import { clearHolds, HOLD_FILE } from '@plot-pm/domain/rules/hold-clear';
import {
  isPlanFile,
  namesPlan,
  planSlugOf,
  type PlanPrRefusal,
} from '@plot-pm/domain/rules/plan-pr';
import { planPrOf, type PlanPrUnnamedCause } from '@plot-pm/domain/rules/plan-pr';
import { choosePlanPr, readHeadOf, unreadPrsLine, type UnreadPr } from './open-prs.ts';
import { approvalArm, type ApprovalArm, type ArmShape } from '@plot-pm/domain/rules/approval-arm';
import { jurorAbsentWords, personCause, shapeLetters, type PersonCause } from '@plot-pm/domain/rules/person-cause';
import { shapeGatesOf } from '@plot-pm/domain/rules/shape-gates';
import { shapeReadingFrom } from './shape-reading-from.ts';
import { annotateSprintItem } from '@plot-pm/domain/rules/sprint-annotation';
import { sprintOfPlan, type SprintFile } from '@plot-pm/domain/rules/sprint-membership';
import { deskRoot, deskRootPlacement } from '@plot-pm/domain/rules/desk-root';
import { trackerReportOf } from '@plot-pm/domain/rules/issue-status';
import {
  commitAndPush, cutBooking,
  localDate,
  realPlanPath,
  recordStateReceipt,
  Refused,
  spendActionReceipt,
  unlinkSyncSafe,
  type Printer,
} from './ladder.ts';
import { appendFileSync, mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { endEntry } from '@plot-pm/domain/adapters/entry-exit';

/**
 * The `node` entry point `plot-approve.sh` launches, once per plan approved.
 *
 * ```
 * plot-approve.mjs [--dry-run] [--spike] [--who <name>] [--branch <name>] <slug>
 * ```
 *
 * Performs the mechanical half of approving a plan: reads the ceremony
 * answers and the plan PR, merges the PR, flips the phase and fills the
 * `Approved:` record in one write, clears the `.plot/hold` entries, annotates
 * the sprint item, and pushes. Judgement stays in `/plot-approve`.
 *
 * Idempotent. The merge is the one irreversible step, so every other step asks
 * the source it would have written — the PR state, the plan file, the hold
 * file, the sprint file — whether it is already done, and a re-run is the
 * repair for every interruption.
 *
 * Exit 0 when the plan is Approved on the default branch, whether this run did
 * the work or found it done. Exit 1 on a refusal or a failure, with the reason
 * on stderr.
 *
 * **`--branch <name>`** reads the plan from `origin/<name>` where the default
 * branch would be read, merges the plan PR only where its base is `<name>`,
 * and books and pushes the approval to `<name>`. Without it, a plan PR whose
 * base the host names as another branch than the default refuses before the
 * merge. `Impl: same branch` does not take it.
 */

/** The commit-status context `plot-review` writes; this entry writes the same context for the one PR kind it has no writer for. */
export const REVIEW_CONTEXT = 'plot/review';

/**
 * Writes the `plot/review` status a plan-PR merge never otherwise gets: the
 * approval itself is the one review this PR kind has, so the controller
 * records it as `success` on the head the merge is about to pin to.
 *
 * MUST run before the merge call — a write issued after is on a head the
 * merge has already made unreachable, and once the branch rule requires this
 * status, a too-late write would pass "does it write a status" while being
 * useless against the rule it exists for.
 *
 * Silently skips when the PR carries no head (the host named none): there is
 * no sha to pin the status to, and the merge below already falls back to an
 * unpinned merge in that case.
 */
export const writeApprovalStatus = async (host: Host, headSha: string | undefined, who: string): Promise<void> => {
  if (!headSha) return;
  await host.commitStatus({
    sha: headSha,
    state: 'success',
    context: REVIEW_CONTEXT,
    description: `approved by ${who}`,
    targetUrl: '',
  });
};

/** The usage block `-h` prints; lines 2 to 12 of the launcher this entry replaced. */
const USAGE = [
  '# Plot helper: perform the MECHANICAL half of approving a plan.',
  '# Usage: plot-approve.sh [--dry-run] [--spike] [--who <name>] [--branch <name>] <slug>',
  '#   --dry-run   say what would happen; merge nothing, write nothing, push nothing',
  '#   --spike     approve the plan\'s spike branch alone: record `Spike approved:`, clear its hold, leave the phase',
  '#   --who       the declared handle recorded in the `Approved:` or `Spike approved:` line; required for a',
  '#               spike and for a plan a person approves, otherwise defaults to git user.name',
  '#   --branch    read the plan from origin/<name>, merge only a plan PR based on <name>, and book the',
  '#               approval on <name> instead of the default branch',
  '#   <slug>      the plan to approve',
  '# Output: one `step:` line per step, then a machine-countable summary:',
  '#             summary: merged=yes phase=flipped record=written holds=1 sprint=none push=clean plan-state=none tracker=none',
  '#         Exit 0 when the plan is Approved on the default branch (whether this',
  '#         run did the work or found it already done); 1 on a refusal or a',
  '#         failure, with the reason on stderr.',
  '#',
].join('\n');

/** What the command line asked for. */
export interface Args {
  dryRun: boolean;
  spike: boolean;
  who: string;
  /** The branch the approval is recorded on; absent or `''` for the default branch. */
  branch?: string;
  slug: string;
}

/** Parses argv; returns the message to refuse with, or `__help__`. */
const parseArgs = (argv: readonly string[]): Args | string => {
  let dryRun = false;
  let spike = false;
  let who = '';
  let branch = '';
  let slug = '';
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--dry-run') dryRun = true;
    else if (arg === '--spike') spike = true;
    else if (arg === '--who') {
      who = argv[++i] ?? '';
      if (who.startsWith('-')) return `--who takes a name, not the flag '${who}'`;
    }
    else if (arg === '--branch') {
      branch = argv[++i] ?? '';
      if (branch === '') return '--branch needs a branch name';
      if (branch.startsWith('-')) return `--branch takes a branch name, not the flag '${branch}'`;
    }
    else if (arg === '-h' || arg === '--help') return '__help__';
    else if (arg.startsWith('-')) return `unknown flag '${arg}'`;
    else slug = arg;
  }
  if (slug === '') return 'need a plan slug (usage: plot-approve.sh [--dry-run] [--spike] [--who <name>] [--branch <name>] <slug>)';
  return { dryRun, spike, who, branch, slug };
};

/** The ports and paths this entry needs. */
export interface Context {
  repoRoot: string;
  scriptDir: string;
  host: Host;
  planStore: PlanStore;
  refs: Refs;
  scripts: Scripts;
  trees: Trees;
  /** The PR hold store; absent reads the state home every worktree of the clone shares. */
  prHold?: PrHoldPersonStore;
}

/**
 * The person's hold record of one plan PR, read once before the workflow runs.
 *
 * @param ctx - the entry's context; its `prHold` store, else the shared state home's.
 * @param pr - the PR's number; 0 where the host named none.
 * @returns the reading; `absent` for PR 0; `'unaskable'` where the store failed or threw.
 */
const prHoldOf = async (ctx: Context, pr: number): Promise<PrHoldReading | 'unaskable'> => {
  if (pr <= 0) return { kind: 'absent' };
  try {
    const read = await (ctx.prHold ?? prHoldPersonIn(stateHomeFor({ repoRoot: ctx.repoRoot }))).read(pr);
    return read.ok ? read.value : 'unaskable';
  } catch {
    return 'unaskable';
  }
};

/** The directories the approval reads and writes, as `## Plot Config` names them. */
interface Dirs {
  planDir: string;
  activeDir: string;
  sprintDir: string;
}

/** What the local writes reported, in the words the summary line prints. */
interface WriteReport {
  phase: string;
  record: string;
  holds: string;
  sprint: string;
  /** The sprint file the annotation changed, relative to the root; empty where none changed. */
  sprintFile: string;
}

/** The three outcomes of asking the host for the plan PR. */
interface PlanPr {
  /** The PR's number; null where no plan PR was read. */
  number: number | null;
  state: string;
  draft: boolean;
  /** The head the host reported; absent where it named none. */
  headSha?: string;
  /** The PR's address as the host reported it; absent or `''` where it named none. */
  url?: string;
}

/** Reads one config key, falling back where the read fails. */
const configured = async (scripts: Scripts, key: string, fallback: string): Promise<string> => {
  const read = await scripts.config(key, fallback);
  return read.ok ? read.value.trim() : fallback;
};

/**
 * Finds a plan's file by slug: `<activeDir><slug>.md` first, then the first
 * file in `<planDir>` whose name ends in `<slug>.md`, in name order.
 *
 * @returns the path as the configuration spells it, or `''` where none exists.
 */
const findPlanFile = async (planStore: PlanStore, dirs: Dirs, slug: string): Promise<string> => {
  const active = `${dirs.activeDir}${slug}.md`;
  const held = await planStore.readText(active);
  if (held.ok && held.value !== null) return active;
  const listed = await planStore.listDir(dirs.planDir);
  const hit = (listed.ok ? listed.value : []).filter((name) => name.endsWith(`${slug}.md`)).sort()[0];
  return hit === undefined ? '' : `${dirs.planDir}${hit}`;
};

/** The transition plan the domain judges, built from one parse of the file. */
const transitionPlanOf = (slug: string, record: PlanRecord): TransitionPlan => ({
  slug,
  phase: planStateOf(record.phase),
  review: record.review === '' || record.review === 'NONE' ? 'none' : record.review,
  approvedRecord: record.approvedRaw,
  deliveredRecord: record.deliveredRaw,
  releasedRecord: record.releasedRaw,
  spikeApprovedRecord: record.spikeApprovedRaw,
});

/** The handles `People` declares, lower-cased: the text before each `=`. */
const peopleHandles = (raw: string): readonly string[] =>
  raw
    .split(';')
    .map((entry) => entry.split('=')[0].trim().toLowerCase())
    .filter((handle) => handle !== '');

/**
 * Resolves the default branch: the local `origin/HEAD`, then
 * `plot-host.sh default-branch`, then `main`.
 */
const resolveMain = async (repoRoot: string, trees: Trees, scripts: Scripts): Promise<string> => {
  const local = await trees.originHead(repoRoot);
  if (local.ok && local.value.trim() !== '') return local.value.trim();
  const hosted = await scripts.host(['default-branch']);
  const named = hosted.ok ? hosted.value.trim() : '';
  return named !== '' ? named : 'main';
};

/**
 * Fetches `origin/<target>` for `--branch` and confirms git holds it.
 *
 * @param target - the branch `--branch` names.
 * @returns `target`.
 * @throws Refused where the fetch fails or origin does not hold the branch;
 *   nothing is merged or written then.
 */
const targetBranchOf = async (ctx: Context, target: string): Promise<string> => {
  const fetched = await ctx.trees.fetch(ctx.repoRoot, target);
  const held = fetched.ok ? await ctx.trees.hasRef(ctx.repoRoot, `refs/remotes/origin/${target}`) : undefined;
  if (held === undefined || !held.ok || !held.value) {
    throw new Refused(`could not fetch branch '${target}' from origin — nothing was merged and nothing was written.\n  Check the name: git ls-remote --heads origin ${target}`);
  }
  return target;
};

/**
 * Refuses, before the merge, a plan PR whose base is not the branch the
 * approval books on.
 *
 * Asks the host for the PR's base. With `--branch`, the base must be `target`,
 * and a base the host does not name refuses. Without it, a base the host names
 * must be the default branch `main`; a base it does not name passes.
 *
 * @param prNumber - the plan PR about to merge.
 * @param main - the branch the approval books on.
 * @param target - the `--branch` value; `''` where none was given.
 * @throws Refused where the base differs, or the host cannot be asked.
 */
const refuseForeignBase = async (ctx: Context, prNumber: number, main: string, target: string): Promise<void> => {
  const asked = await ctx.host.prState(prNumber);
  if (!asked.ok) {
    throw new Refused(`the host could not be asked for the base of PR #${prNumber} (plot-host.sh pr-state refused the call).\n  ${hostSaid(ctx)}\n  Nothing was merged and nothing was written. Re-run the approval once the host answers.`);
  }
  const base = asked.value?.base ?? '';
  if (target !== '') {
    if (base !== target) {
      const named = base === '' ? 'the host named no base' : `its base is '${base}'`;
      throw new Refused(`PR #${prNumber} does not merge into '${target}': ${named}.\n  --branch ${target} books the approval on '${target}', so the plan PR must be based on it. Nothing was merged and nothing was written.\n  Re-run with --branch <the PR's base>, or retarget the PR.`);
    }
    return;
  }
  if (base !== '' && base !== main) {
    throw new Refused(`PR #${prNumber} merges into '${base}', not the default branch '${main}'.\n  The approval would be booked on '${main}', where the plan does not land. Nothing was merged and nothing was written.\n  Book it on the PR's base: plot-approve.mjs --branch ${base} <slug>`);
  }
};

/**
 * The branch the `Impl: same branch` plan lives on: the first
 * `<prefix>/<slug>` that exists locally or on origin, skipping `idea/`, else
 * the bare slug.
 */
const sameBranchOf = async (ctx: Context, slug: string): Promise<string> => {
  const prefixes = (await configured(ctx.scripts, 'Branch prefixes', 'idea/, feature/, bug/, docs/, infra/'))
    .split(',')
    .map((p) => p.trim().replace(/\/$/, ''))
    .filter((p) => p !== '' && p !== 'idea');
  for (const prefix of prefixes) {
    const branch = `${prefix}/${slug}`;
    const local = await ctx.trees.hasRef(ctx.repoRoot, `refs/heads/${branch}`);
    if (local.ok && local.value) return branch;
    const remote = await ctx.trees.hasRef(ctx.repoRoot, `refs/remotes/origin/${branch}`);
    if (remote.ok && remote.value) return branch;
  }
  return slug;
};

/**
 * Asks the host for the PR on `branch`, then resolves its head through
 * {@link readHeadOf} so the sha returned is the one git holds — the same sha
 * the record read, the review-status write and the merge's `--match-head` pin
 * all share. A host that cannot answer is a refusal here; a PR the host does
 * not hold, or holds closed, is a reading the domain judges. The merge has not
 * happened yet, so every refusal leaves the estate as it was found.
 */
const readPlanPr = async (ctx: Context, branch: string): Promise<PlanPr> => {
  const lookup = await ctx.host.prState(branch);
  if (!lookup.ok) {
    const said = ctx.host.lastRefusal()?.said ?? '';
    const reason = said !== '' ? said : 'The host adapter gave no reason.';
    if (lookup.why === 'unaskable') {
      throw new Refused(`the host backend has no answer for the PR state of '${branch}' (plot-host.sh pr-state exited 4).\n  ${reason}\n  This backend cannot report a PR's state, so the approval cannot read its gate. The plan was not approved and its phase is unchanged.`);
    }
    throw new Refused(`the host could not be asked for the PR of '${branch}' (plot-host.sh pr-state refused the call).\n  ${reason}\n  The plan was not approved and its phase is unchanged. Wait for the host to answer again, then re-run the approval.`);
  }
  const pr = lookup.value;
  if (pr === null || (pr.state !== 'MERGED' && pr.state !== 'OPEN' && pr.state !== 'CLOSED')) {
    return { number: null, state: 'NONE', draft: false };
  }
  const head = pr.state === 'OPEN' ? await readHeadOf(ctx, branch, pr.headSha ?? '') : null;
  return { number: pr.number, state: pr.state, draft: pr.draft, headSha: head?.sha ?? pr.headSha, url: pr.url };
};

/**
 * The plan files directly under the plan directory at one revision, without
 * the active and delivered index symlinks.
 *
 * @returns the paths, or `[]` where git cannot list the revision.
 */
const planFilesAt = async (ctx: Context, dirs: Dirs, ref: string): Promise<string[]> => {
  const listed = await ctx.refs.listBlobs(ref, dirs.planDir);
  if (!listed.ok) return [];
  return listed.value
    .filter((blob) => blob.mode !== '120000' && isPlanFile(dirs.planDir, blob.path))
    .map((blob) => blob.path);
};

/**
 * Parses a plan file read from a revision rather than from the checkout. The
 * content is written to a private scratch directory under its own name, parsed,
 * and removed.
 *
 * @returns the parsed plan, or undefined where the revision does not hold the
 *   file or the parser cannot read it.
 */
const readPlanAt = async (ctx: Context, ref: string, file: string): Promise<PlanRecord | undefined> => {
  const shown = await ctx.refs.showFile(ref, file);
  if (!shown.ok) return undefined;
  const dir = mkdtempSync(path.join(os.tmpdir(), 'plot-approve-plan-'));
  try {
    const scratch = path.join(dir, path.basename(file));
    const written = await ctx.planStore.writeText(scratch, shown.value);
    if (!written.ok) return undefined;
    const read = await ctx.planStore.readPlan(scratch);
    return read.ok ? read.value : undefined;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

export { shapeReadingFrom, type ShapeReadingLoad } from './shape-reading-from.ts';

/**
 * The shape reading an approval takes, read at the revision the plan was read from.
 *
 * Under `off`, and for a plan that is unparsed or in neither Draft nor Design,
 * no juror file is read: an approval keeps the shape it was approved with,
 * and a repository with the gates off pays no git reads.
 *
 * @param ctx - the refs port.
 * @param gates - the `Shape gates` config reading.
 * @param plan - the slug, the phase, the plan's path, the revision it was read
 *   from, and whether it parsed.
 * @returns the gates and, where they are on, the reading and the commit it was
 *   taken at; `unrecognised` passes through for the domain to refuse.
 * @throws Refused where git could not read the plan, list its panel directory
 *   or show a juror file: absent is not false, and a failed read is not absent.
 */
const approveShapeOf = async (
  ctx: Pick<Context, 'refs'>,
  gates: ReturnType<typeof shapeGatesOf>,
  plan: { slug: string; phase: string; planFile: string; ref: string; parsed: boolean },
): Promise<ApproveShape> => {
  if (gates.gates === 'off') return { gates: 'off' };
  if (gates.gates === 'unrecognised') return gates;
  if (!plan.parsed || (plan.phase !== 'draft' && plan.phase !== 'design')) return { gates: 'off' };
  const load = await shapeReadingFrom(ctx, plan.ref, plan.planFile);
  if (load.read === 'unaskable') {
    const reason = load.reason === undefined || load.reason === '' ? '' : `\n  ${load.reason}`;
    throw new Refused(`could not read the shape letters of '${plan.slug}' at ${load.what} — 'Shape gates' reads '${gates.gates}', and a failed read is not an absent juror.${reason}\n  Nothing was written.`);
  }
  const head = await ctx.refs.resolve(plan.ref);
  return { gates: gates.gates, reading: load.reading, ...(head.ok ? { head: head.value } : {}) };
};

/**
 * The refusal an unattended caller gets where a person approves the plan.
 *
 * @param slug - the plan.
 * @param spike - true for a spike approval.
 * @param cause - why the arm is `person`, as {@link personCause} reads it.
 * @param shape - the shape reading the arm was decided on.
 * @returns the sentence the checkout reading and the booking both refuse with.
 */
const unattendedPersonText = (slug: string, spike: boolean, cause: PersonCause, shape: ArmShape): string =>
  spike
    ? `a person approves the spike of '${slug}' on every review channel.\n  Refusing under PLOT_UNATTENDED=1: there is nobody here to name. Approve it from a session: /plot-approve ${slug} --spike --who <handle>`
    : cause === 'shape-disagree' || cause === 'shape-o'
    ? `plan '${slug}' reads ${shapeLetters(shape)} — a person approves it.\n  Refusing under PLOT_UNATTENDED=1: there is nobody here to name. Approve it from a session: /plot-approve ${slug} --who <handle>`
    : cause === 'shape-juror-absent'
    ? `plan '${slug}' ${jurorAbsentWords(shape)} — a person approves it, or the shape round runs first.\n  Refusing under PLOT_UNATTENDED=1: there is nobody here to name. Approve it from a session: /plot-approve ${slug} --who <handle>`
    : cause === 'in-session'
    ? `plan '${slug}' declares 'Review: in-session' — the reviewer is a human in the room.\n  Refusing under PLOT_UNATTENDED=1: there is nobody here to name. Approve it from a session: /plot-approve ${slug}`
    : `plan '${slug}' is in the Design phase — a person approves it [decision-fleet-writes-design-specs], whatever its 'Review:' channel declares.\n  Refusing under PLOT_UNATTENDED=1: there is nobody here to name. Approve it from a session: /plot-approve ${slug} --who <handle>`;

/** The words a host refusal printed, or the adapter's default sentence. */
const hostSaid = (ctx: Context): string => {
  const said = ctx.host.lastRefusal()?.said ?? '';
  return said !== '' ? said : 'The host adapter gave no reason.';
};

/**
 * The refusal this entry throws when a host call `choosePlanPr` needs fails.
 *
 * @param detail - the sentence naming which call failed; defaults to the
 *   generic `pr-list` sentence for a caller with no detail of its own, such
 *   as `openPrsOf`'s own callback.
 */
const refuseOpenList = (ctx: Context, detail = 'the host could not list its open PRs to find the one that changes the plan (plot-host.sh pr-list refused the call).'): Refused =>
  new Refused(`${detail}\n  ${hostSaid(ctx)}\n  The plan was not approved and its phase is unchanged. Re-run the approval once the host answers.`);

/** The readings a Design plan with a spike owes its approval, and the slices they were taken for. */
interface ConfirmTaken {
  /** The slices whose spike the readings name: the default branch's copy where it names one. */
  slices: PlanRecord['slices'];
  spikeMerged: Precondition;
  slicesPushed: Precondition;
}

/**
 * The two readings a Design plan with a spike owes its approval, or undefined
 * where neither the checkout's copy nor the default branch's copy names one
 * spike branch.
 *
 * The spike is read from the copy on `origin/<main>`, which the approval
 * books, and from the checkout's copy where the default branch names none. Its
 * merge is the host's `mergedAt` for its branch and nothing else. The slices
 * reading compares the working tree, `HEAD`, the merge base and `origin/<main>`
 * through `slicesPushedOf`, so a checkout that is only behind is told to pull.
 * A plan read from the default branch or a PR head is that copy by
 * construction. A host that cannot say and a plan outside the repository read
 * as unmet.
 */
const confirmReadingsOf = async (
  ctx: Context,
  plan: PlanRecord,
  planFile: string,
  main: string,
  inCheckout: boolean,
): Promise<ConfirmTaken | undefined> => {
  const rel = inCheckout ? realPlanPath(ctx.repoRoot, planFile) : null;
  let remote: PlanRecord | undefined;
  if (rel !== null) {
    await ctx.trees.fetch(ctx.repoRoot, main);
    remote = await readPlanAt(ctx, `origin/${main}`, rel);
  }
  const slices = remote !== undefined && spikeOf(remote.slices) !== undefined ? remote.slices : plan.slices;
  const spike = spikeOf(slices);
  if (spike === undefined) return undefined;
  const answer = await ctx.host.prMerged(spike.branch);
  const spikeMerged: Precondition = {
    name: spike.branch,
    met: answer.ok && answer.value === 'merged',
    detail: !answer.ok ? 'the host could not be asked' : answer.value === 'merged' ? undefined : answer.value === 'unknown' ? 'the host could not say' : 'the host holds no merged PR for it',
  };
  if (!inCheckout) return { slices, spikeMerged, slicesPushed: { name: planFile, met: true } };
  if (rel === null) {
    return { slices, spikeMerged, slicesPushed: { name: planFile, met: false, detail: 'is outside the repository. Approve it from a checkout of the repository' } };
  }
  const text = (r: PortResult<string | null>): string | undefined => (r.ok && r.value !== null ? r.value : undefined);
  const base = await ctx.refs.mergeBase('HEAD', `origin/${main}`);
  const slicesPushed = slicesPushedOf({
    file: rel,
    main,
    working: text(await ctx.planStore.readText(path.join(ctx.repoRoot, rel))),
    head: text(await ctx.refs.showFile('HEAD', rel)),
    base: base.ok ? text(await ctx.refs.showFile(base.value, rel)) : undefined,
    remote: text(await ctx.refs.showFile(`origin/${main}`, rel)),
  });
  return { slices, spikeMerged, slicesPushed };
};

/** What the refusal sentences name besides the domain's reason. */
interface RefusalContext {
  slug: string;
  planFile: string;
  scriptDir: string;
  dirs: Dirs;
  phase: string;
  review: string;
  prBranch: string;
  /** The plan PR's number; null where no plan PR was read. */
  prNumber: number | null;
  /** The own-repo open rows that could not be read while looking for the plan. */
  unreadOpen: readonly UnreadPr[];
  /** The merge that added the plan file where the host named no PR for it. */
  unnamedMerge?: UnnamedMerge;
}

/**
 * Whether a host's reason for having no answer by commit says that no host
 * credential is set: the shell host's `needs a host credential`, or a
 * connector's `no credentials` / `no Bitbucket credential`.
 */
const saysNoCredential = (reason: string): boolean =>
  /needs a host credential|\bno (?:\w+ )?credentials?\b/i.test(reason);

/**
 * The `pr-merge-unnamed` text where the merged listing named no PR, one per
 * cause. Only a host reason that says no credential is set asks for one.
 */
const unnamedListText = (sha: string, cause: PlanPrUnnamedCause, planFile: string, slug: string): string => {
  const inSession = `approve in session: plot-approve-command.mjs --who <handle> ${slug}. Nothing was merged and the phase is unchanged.`;
  const credential = `Set a host credential so plot-approve can ask the host by commit, or ${inSession}`;
  switch (cause.cause) {
    case 'not-in-listing':
      return `the merge commit ${sha} added ${planFile}, and the host could only search its newest 100 merged PRs.\n  ${credential}`;
    case 'host-unaskable': {
      if (cause.reason === '') {
        return `the merge commit ${sha} added ${planFile}, the host gave no answer by commit and stated no reason, and its newest 100 merged PRs do not hold the PR.\n  Re-run the approval later, when the host may answer by commit, or ${inSession}`;
      }
      const head = `the merge commit ${sha} added ${planFile}, the host gave no answer by commit, and its newest 100 merged PRs do not hold the PR.\n  ${cause.reason}`;
      return saysNoCredential(cause.reason)
        ? `${head}\n  ${credential}`
        : `${head}\n  A later run answers once the host can be asked by commit. Re-run the approval later, or ${inSession}`;
    }
    case 'confirm-disagreed': {
      const answer = cause.confirmed === null
        ? `holds no PR #${cause.number}`
        : `reports PR #${cause.number} ${cause.confirmed.state}${cause.confirmed.mergeCommit === '' ? '' : ` at merge commit ${cause.confirmed.mergeCommit}`}`;
      return `the merge commit ${sha} added ${planFile}. The host's merged PRs list PR #${cause.number} with that merge's head, but the host ${answer}, not MERGED at ${sha}.\n  Check PR #${cause.number} and the merge commit on the host, or ${inSession}`;
    }
  }
};

/**
 * The sentence the entry prints for one of the domain's refusals.
 *
 * The domain names the rule that fired; the repair that follows each rule is
 * the entry's, because it names commands and paths the domain cannot know.
 */
const refusalText = (reason: ApproveRefusal, detail: string, c: RefusalContext): string => {
  const { slug, planFile, phase, review } = c;
  switch (reason) {
    case 'plan-not-found': {
      const unread = unreadPrsLine(c.unreadOpen);
      const unreadLine = unread === '' ? '' : `\n  ${unread}`;
      return `no plan found for '${slug}' — looked in ${c.dirs.activeDir} and ${c.dirs.planDir}, on the default branch as fetched, and on the heads of the open PRs.${unreadLine}\n  Check the slug: ls ${c.dirs.planDir} | grep -i '${slug}'\n  Or create the plan first: /plot-idea`;
    }
    case 'plan-unparseable':
      return `cannot parse '${planFile}' — refusing rather than guessing.\n  See what the parser reads: ${c.scriptDir}/plot-plan-meta.sh ${planFile}\n  A plan needs a '## Status' section with a 'State:' field.`;
    case 'state-terminal':
      return `plan '${slug}' is already ${phase} — nothing to approve.\n  Nothing to do here. To take the work further: /plot-release`;
    case 'state-unreadable':
      return `cannot read the phase of '${slug}' (${planFile}) — refusing rather than guessing.\n  Its '## Status' section needs a line reading '- **State:** Draft'.`;
    case 'state-wrong':
      return `plan '${slug}' is in phase '${phase}' — only a Draft or Design plan can be approved.\n  If that phase is wrong, correct the 'State:' line in ${planFile} and push it.`;
    case 'spike-none':
    case 'spike-not-first':
    case 'spike-approved':
    case 'spike-unmerged':
    case 'slices-unpushed':
      return `${detail}\n  Nothing was merged and nothing was written.`;
    case 'slice-unnamed':
    case 'shape-gates-unrecognised':
    case 'shape-juror-ambiguous':
    case 'shape-juror-unreadable':
    case 'shape-h':
    case 'shape-i-slices':
    case 'shape-slice-letter-on-i':
    case 'shape-slice-letter-invalid':
    case 'shape-slice-exception-not-first':
    case 'shape-o-expert-unnamed':
    case 'shape-o-examples-absent':
      return `${detail}\n  The plan was not approved, nothing was merged and its phase is unchanged.`;
    case 'review-human':
      return review === 'ballot'
        ? `plan '${slug}' declares 'Review: ballot' — the tally is the approval.\n  A script cannot read a ballot. Approve it with /plot-approve ${slug}.`
        : detail;
    case 'reviewer-undeclared':
      return detail;
    case 'review-unrecognised':
      return `plan '${slug}' records an unrecognised 'Review:' answer ('${review}').\n  Refusing rather than treating it as 'pr' — that would approve a plan nobody discussed.`;
    case 'pr-closed':
      return `the plan PR for '${slug}' (#${c.prNumber}) is closed.\n  Reopen it on the host, or push '${c.prBranch}' again and open a new one.`;
    case 'pr-ambiguous':
      return `${detail}\n  Close the PR that should not carry the plan, then re-run. Nothing was merged and the phase is unchanged.`;
    case 'pr-merge-unnamed':
      return c.unnamedMerge?.via === 'list'
        ? unnamedListText(c.unnamedMerge.sha, c.unnamedMerge.cause, planFile, slug)
        : `the merge commit ${c.unnamedMerge?.sha ?? ''} added ${planFile}, and the host could not name its PR.\n  Check the merge commit on the host, or approve in session: plot-approve-command.mjs --who <handle> ${slug}. Nothing was merged and the phase is unchanged.`;
    case 'slice-on-plan-branch':
      return `${detail}\n  Rename the slice's branch in the plan, then re-run. Nothing was merged and the phase is unchanged.`;
    case 'pr-absent':
      return `no PR found for branch '${c.prBranch}'.\n  Push the branch: git push -u origin ${c.prBranch}\n  Then open its PR — or run /plot-idea, which does both.`;
    case 'pr-copies-differ':
      return `${detail}\n  Close the PR that should not carry the plan, then re-run. Nothing was merged and the phase is unchanged.`;
    case 'pr-head-unheld':
      return `${detail}\n  Fetch 'idea/${slug}' and re-run. Nothing was merged and the phase is unchanged.`;
    case 'pr-carries-no-plan':
      return `${detail}\n  Nothing was merged and the phase is unchanged.`;
    case 'checkout-copy-differs':
      return `${detail}\n  Push or discard the local edits, then re-run. Nothing was merged and the phase is unchanged.`;
    case 'person-hold':
    case 'pr-hold-unreadable':
      return `${detail}\n  Lift the hold with plot-ask.mjs pr-hold-lift ${c.prNumber}, or the board's Lift control, then re-run. Nothing was merged and the phase is unchanged.`;
  }
};

/** What one run of the local writes needs to know. */
interface WriteRequest {
  root: string;
  rel: string;
  slug: string;
  who: string;
  today: string;
  channel: string;
  people: readonly string[];
  /**
   * The checkout's shape reading. The transition judges the arm with it where
   * `shapeAt` is absent: an approval that books in the caller's checkout.
   */
  shape: ArmShape;
  /** The `Shape gates` config reading, for the shape reading taken again at `shapeAt`. */
  gates: ReturnType<typeof shapeGatesOf>;
  /**
   * The revision of the text the booking writes onto, where that is not the
   * caller's checkout: the shape is read again there, inside each `reapply`.
   */
  shapeAt?: string;
  /** The arm the caller's checkout read; the transition refuses `arm-moved` where the booked text reads another. */
  arm: ApprovalArm;
  /** Whether the caller runs under `PLOT_UNATTENDED=1`. */
  unattended: boolean;
  /** The plan PR's number; null where no plan PR was read, which annotates `pr: none`. */
  prNumber: number | null;
  dirs: Dirs;
  /** Records `Spike approved:` and clears the spike branch's hold instead of approving the plan. */
  spike?: boolean;
  /** The readings `perform` took for a Design plan with a spike; the domain re-judges them. */
  confirm?: { spikeMerged?: Precondition; slicesPushed?: Precondition };
}

/**
 * Refuses where the plan on `origin/<main>` reads another arm than the
 * caller's checkout read. Runs after a fetch and before the plan-PR merge.
 *
 * A plan file `origin/<main>` does not hold is nothing to compare: the merge
 * lands the PR head's copy, which the head pin guards, and the booking's cut
 * decides after it. An Approved plan is not compared.
 *
 * @param ctx - the approval's context.
 * @param reading - the plan's slug and path, the default branch, the `Shape
 *   gates` reading, the checkout's arm and the declared handles.
 * @throws Refused `arm-moved` naming both arms; Refused where `origin/<main>`
 *   or the plan on it cannot be read, because an unreadable ref is not absent.
 */
const refuseMovedArm = async (
  ctx: Context,
  reading: { slug: string; rel: string; main: string; gates: ReturnType<typeof shapeGatesOf>; arm: ApprovalArm; people: readonly string[] },
): Promise<void> => {
  const { slug, rel, main } = reading;
  const ref = `origin/${main}`;
  await ctx.trees.fetch(ctx.repoRoot, main);
  const held = await ctx.refs.entriesAt(ref, [rel]);
  if (!held.ok) {
    throw new Refused(`could not read ${ref} to compare its copy of ${rel} with this checkout's.\n  Fetch it and re-run: git fetch origin ${main}\n  Nothing was merged and nothing was written.`);
  }
  if (held.value[rel] === null || held.value[rel] === undefined) return;
  const onMain = await readPlanAt(ctx, ref, rel);
  if (onMain === undefined) {
    throw new Refused(`cannot parse ${rel} on ${ref} — refusing rather than guessing.\n  Nothing was merged and nothing was written.`);
  }
  const mainPlan = transitionPlanOf(slug, onMain);
  const shown = await approveShapeOf(ctx, reading.gates, { slug, phase: mainPlan.phase, planFile: rel, ref, parsed: true });
  const decision = approve(mainPlan, {
    on: '',
    who: '',
    channel: '',
    people: reading.people,
    shape: shown.gates === 'unrecognised' ? { gates: 'off' } : shown,
    arm: reading.arm,
  });
  if (isRefusal(decision) && decision.reason === 'arm-moved') {
    throw new Refused(`${decision.detail}\n  Nothing was merged and nothing was written.`);
  }
};

/**
 * The shape reading taken again on the text a booking writes onto.
 *
 * @param ctx - the refs port.
 * @param request - the write, carrying the `Shape gates` reading and the plan's path.
 * @param phase - the phase the booked text reads.
 * @param ref - the revision the booked text was cut from.
 * @returns the reading; `unrecognised` reads `off`, as on the checkout, because
 *   the workflow refused it there.
 * @throws Refused where git could not read the shape letters.
 */
const bookedShapeOf = async (ctx: Context, request: WriteRequest, phase: string, ref: string): Promise<ArmShape> => {
  const read = await approveShapeOf(ctx, request.gates, { slug: request.slug, phase, planFile: request.rel, ref, parsed: true });
  return read.gates === 'unrecognised' ? { gates: 'off' } : read;
};

/**
 * Applies the transition, clears the holds and annotates the sprint inside
 * `request.root`: the booking worktree on the default-branch flow, the
 * caller's checkout on `Impl: same branch`.
 *
 * The phase and the record are one write. Both edits run on copies, the result
 * is parsed at a scratch path, and the plan is replaced only when that parse
 * reads `approved`; a refusal leaves the file byte-identical.
 *
 * @throws Refused where the file is absent, unreadable, refused by the domain,
 *   or has no `## Status` section to take the record.
 */
const applyLocalWrites = async (ctx: Context, request: WriteRequest): Promise<WriteReport> => {
  const { root, rel, slug } = request;
  const target = path.join(root, rel);
  const present = await ctx.planStore.readText(target);
  if (!present.ok || present.value === null) throw new Refused(`${rel} is not present in ${root}`);

  const read = await ctx.planStore.readPlan(target);
  if (!read.ok) throw new Refused(`cannot parse ${target} — refusing rather than guessing.`);
  if (request.spike) return applySpikeWrites(ctx, request, present.value, read.value);
  const scratchPlan = transitionPlanOf(slug, read.value);
  const shape = request.shapeAt === undefined ? request.shape : await bookedShapeOf(ctx, request, scratchPlan.phase, request.shapeAt);
  const decision = approve(scratchPlan, {
    on: request.today,
    who: request.who,
    channel: request.channel,
    people: request.people,
    slices: read.value.slices,
    shape,
    arm: request.arm,
    ...request.confirm,
  });
  if (isRefusal(decision)) {
    throw new Refused(decision.reason === 'arm-moved' ? `${decision.detail}\n  Nothing was booked.` : decision.detail);
  }
  // The checkout refused an unattended person approval on its own reading; the booked text is read again.
  if (request.unattended && scratchPlan.phase !== 'approved' && approvalArm(scratchPlan, shape) === 'person') {
    throw new Refused(`${unattendedPersonText(slug, false, personCause(scratchPlan, shape), shape)}\n  Nothing was booked.`);
  }

  let phase: string;
  let record: string;
  if (decision.alreadyRecorded) {
    phase = 'already';
    record = 'already';
  } else {
    const content = present.value;
    const fromDraft = flipStatusValue(content, 'draft', 'Approved');
    const flip = fromDraft.changed ? fromDraft : flipStatusValue(content, 'design', 'Approved');
    const fromDraftFm = flipFrontMatterPhase(flip.content, 'draft', 'Approved');
    const frontMatter = fromDraftFm.changed ? fromDraftFm : flipFrontMatterPhase(flip.content, 'design', 'Approved');
    let landed: string;
    if (scratchPlan.approvedRecord.trim() !== '') {
      landed = frontMatter.content;
      record = 'already';
    } else {
      const inserted = insertStatusRecord(frontMatter.content, 'Approved', decision.record);
      if (!inserted.changed) {
        throw new Refused(`${rel} has no '## Status' section — nowhere to record the approval.\n  Nothing was written: the phase is not flipped either, because a phase\n  with no record is invisible to the scan. Fix the section and re-run.`);
      }
      landed = inserted.content;
      record = 'written';
    }
    const scratchPath = `${target}.plot-reread`;
    const scratched = await ctx.planStore.writeText(scratchPath, landed);
    if (!scratched.ok) throw new Refused(`could not write ${scratchPath} to check the parser's reading.\n  Nothing was written to the plan.`);
    const reread = await ctx.planStore.readPlan(scratchPath);
    unlinkSyncSafe(scratchPath);
    const got = reread.ok ? reread.value.phase : 'none';
    if (got !== 'approved') {
      throw new Refused(`${rel} — wrote phase 'approved', but the parser still reads '${got}'.\n  Nothing was written — the plan is unchanged. Check what the plan says\n  its phase is, and where: a plan stating it in two places reports the\n  '## Status' block, which is the field every lifecycle script writes.`);
    }
    const written = await ctx.planStore.writeText(target, landed);
    if (!written.ok) throw new Refused(`could not write ${rel}.\n  The plan is unchanged. Check the file's permissions, then re-run this — it is idempotent.`);
    phase = flip.changed ? 'flipped' : 'already';
    recordStateReceipt(ctx.repoRoot, rel, 'Approved');
  }

  const branches = read.value.branches;
  const holds = await clearHoldsIn(ctx.planStore, root, branches);

  const annotated = await annotateSprint(ctx.planStore, root, request, branches[0] ?? '');
  return { phase, record, holds, sprint: annotated.outcome, sprintFile: annotated.file };
};

/** The text a dry run reads where the booking would write. */
interface BookingSource {
  /** A file's text, or null where the source holds none. */
  read: (rel: string) => Promise<string | null>;
  /** The repo-relative paths of the `.md` files directly under `dir`. */
  list: (dir: string) => Promise<readonly string[]>;
  /** A plan file parsed, or undefined where the source holds none. */
  plan: (rel: string) => Promise<PlanRecord | undefined>;
}

/** Reads the working tree under `root`: where an `Impl: same branch` approval books. */
const checkoutSource = (ctx: Context, root: string): BookingSource => ({
  read: async (rel) => {
    const read = await ctx.planStore.readText(path.join(root, rel));
    return read.ok ? read.value : null;
  },
  list: async (dir) => {
    const listed = await ctx.planStore.listDir(path.join(root, dir));
    return (listed.ok ? listed.value : []).filter((n) => n.endsWith('.md')).map((n) => path.join(dir, n));
  },
  plan: async (rel) => {
    const read = await ctx.planStore.readPlan(path.join(root, rel));
    return read.ok ? read.value : undefined;
  },
});

/** Reads revision `ref`: `origin/<main>`, which the booking worktree is cut from. */
const refSource = (ctx: Context, ref: string): BookingSource => ({
  read: async (rel) => {
    const shown = await ctx.refs.showFile(ref, rel);
    return shown.ok ? shown.value : null;
  },
  list: async (dir) => {
    const listed = await ctx.refs.listBlobs(ref, dir);
    return (listed.ok ? listed.value : [])
      .filter((blob) => blob.mode !== '120000' && blob.path.endsWith('.md') && path.dirname(blob.path) === path.normalize(dir).replace(/\/$/, ''))
      .map((blob) => blob.path);
  },
  plan: (rel) => readPlanAt(ctx, ref, rel),
});

/** What {@link applyLocalWrites} would write, in the dry run's words: `would`, or the real run's word. */
interface WritePreview {
  /** `would` or `already`. */
  phase: string;
  /** `would` or `already`. */
  record: string;
  /** The `Approved:` record the write would fill. */
  recordText: string;
  /** `would`, or `0` where no hold entry names a plan branch. */
  holds: string;
  /** The plan branches whose hold entries the write would remove. */
  heldBranches: readonly string[];
  /** `would`, or the annotation's outcome: `none`, `already` or `missing`. */
  sprint: string;
  /** The sprint file the annotation would change; empty where none. */
  sprintFile: string;
}

/**
 * Reads what {@link applyLocalWrites} would write, and writes nothing. The
 * phase and the record are the domain's answer, `approve()`'s
 * `alreadyRecorded`, on the plan text the booking would write onto.
 *
 * @param source - where the booking would write.
 * @param request - the write the real run would make.
 * @param planHere - the plan as this run read it.
 * @param lands - true where a merge still to come lands `planHere` on the
 *   default branch; the source's copy is then not the one the booking reads.
 * @throws Refused where the domain refuses the transition, as the real run does.
 */
const previewLocalWrites = async (
  source: BookingSource,
  request: WriteRequest,
  planHere: PlanRecord,
  lands: boolean,
): Promise<WritePreview> => {
  const read = lands ? planHere : (await source.plan(request.rel)) ?? planHere;
  const scratchPlan = transitionPlanOf(request.slug, read);
  const decision = approve(scratchPlan, {
    on: request.today,
    who: request.who,
    channel: request.channel,
    people: request.people,
    slices: read.slices,
    shape: request.shape,
    arm: request.arm,
    ...request.confirm,
  });
  if (isRefusal(decision)) throw new Refused(decision.detail);
  const phase = decision.alreadyRecorded || scratchPlan.phase === 'approved' ? 'already' : 'would';
  const record = decision.alreadyRecorded || scratchPlan.approvedRecord.trim() !== '' ? 'already' : 'would';

  const held = await source.read(HOLD_FILE);
  const heldBranches = held === null ? [] : read.branches.filter((branch) => clearHolds(held, [branch]).removed > 0);

  const sprints: SprintFile[] = [];
  for (const file of await source.list(request.dirs.sprintDir.replace(/^\//, ''))) {
    const content = await source.read(file);
    if (content !== null) sprints.push({ file, content });
  }
  const membership = sprintOfPlan(request.slug, sprints);
  const found = membership === null ? undefined : sprints.find((s) => s.file === membership.file);
  const annotated = found === undefined
    ? { outcome: 'none' }
    : annotateSprintItem(found.content, request.slug, request.prNumber, read.branches[0] ?? '');

  return {
    phase,
    record,
    recordText: decision.record,
    holds: heldBranches.length > 0 ? 'would' : '0',
    heldBranches,
    sprint: annotated.outcome === 'updated' ? 'would' : annotated.outcome,
    sprintFile: annotated.outcome === 'updated' && found !== undefined ? found.file : '',
  };
};

/**
 * Removes every `.plot/hold` entry naming one of `branches`.
 *
 * @param planStore - reads and writes the hold file.
 * @param root - the checkout the approval writes in.
 * @param branches - the branches whose holds the approval releases.
 * @returns the summary's `holds` word: the count of entries removed, `0`
 *   where no hold file exists.
 * @throws Refused where the cleared file could not be written.
 */
const clearHoldsIn = async (planStore: PlanStore, root: string, branches: readonly string[]): Promise<string> => {
  const holdFile = path.join(root, HOLD_FILE);
  const held = await planStore.readText(holdFile);
  if (!held.ok || held.value === null) return '0';
  const cleared = clearHolds(held.value, branches);
  if (cleared.removed > 0 && cleared.kept !== undefined) {
    const kept = await planStore.writeText(holdFile, cleared.kept);
    if (!kept.ok) throw new Refused(`could not write ${holdFile}.\n  The holds are unchanged. Re-run this — it is idempotent.`);
  }
  return String(cleared.removed);
};

/**
 * Records `Spike approved:` and clears the spike branch's hold inside
 * `request.root`. The phase is not flipped and no sprint item is annotated.
 *
 * The record is replaced only when the parser reads it back from a scratch copy;
 * a refusal leaves the file byte-identical. Files the receipt under
 * `<plan path>#Spike approved`, the key the state gate spends for this line.
 *
 * @throws Refused where the domain refuses or the file has no `## Status` section.
 */
const applySpikeWrites = async (
  ctx: Context,
  request: WriteRequest,
  content: string,
  record: PlanRecord,
): Promise<WriteReport> => {
  const { root, rel, slug } = request;
  const target = path.join(root, rel);
  const decision = approveSpike(
    { ...transitionPlanOf(slug, record), spikeApprovedRecord: record.spikeApprovedRaw },
    {
      on: request.today,
      who: request.who,
      channel: request.channel,
      people: request.people,
      slices: record.slices,
    },
  );
  if (decision.outcome === 'refused') throw new Refused(decision.detail);

  const inserted = replaceStatusRecord(content, SPIKE_APPROVED_FIELD, decision.record);
  if (!inserted.changed) {
    throw new Refused(`${rel} has no '## Status' section — nowhere to record the spike approval.\n  Nothing was written. Fix the section and re-run.`);
  }
  const scratchPath = `${target}.plot-reread`;
  const scratched = await ctx.planStore.writeText(scratchPath, inserted.content);
  if (!scratched.ok) throw new Refused(`could not write ${scratchPath} to check the parser's reading.\n  Nothing was written to the plan.`);
  const reread = await ctx.planStore.readPlan(scratchPath);
  unlinkSyncSafe(scratchPath);
  if (!reread.ok || reread.value.spikeApprovedRaw.trim() !== decision.record) {
    throw new Refused(`${rel} — wrote the 'Spike approved:' record, but the parser does not read it back.\n  Nothing was written — the plan is unchanged.`);
  }
  const written = await ctx.planStore.writeText(target, inserted.content);
  if (!written.ok) throw new Refused(`could not write ${rel}.\n  The plan is unchanged. Check the file's permissions, then re-run this.`);
  recordStateReceipt(ctx.repoRoot, spikeReceiptKey(rel), decision.record);

  const holds = await clearHoldsIn(ctx.planStore, root, [decision.branch]);
  return { phase: 'unchanged', record: 'written', holds, sprint: 'none', sprintFile: '' };
};

/**
 * Annotates the sprint item that names the plan. The outcome is `none` where
 * no sprint file lists the plan; `file` names the sprint file relative to
 * `root` where the outcome is `updated`, and is empty otherwise.
 *
 * Which sprint file is decided by {@link sprintOfPlan} — never by scanning
 * the directory for the first file containing `[slug]`, which can land on a
 * Closed sprint's `### Deferred` line while the plan belongs to a different,
 * open sprint.
 */
const annotateSprint = async (
  planStore: PlanStore,
  root: string,
  request: WriteRequest,
  branch: string,
): Promise<{ outcome: string; file: string }> => {
  const dir = path.join(root, request.dirs.sprintDir.replace(/^\//, ''));
  const listed = await planStore.listDir(dir);
  const names = (listed.ok ? listed.value : []).filter((n) => n.endsWith('.md'));

  const sprints: SprintFile[] = [];
  for (const name of names) {
    const file = path.join(dir, name);
    const read = await planStore.readText(file);
    if (read.ok && read.value !== null) sprints.push({ file, content: read.value });
  }

  const membership = sprintOfPlan(request.slug, sprints);
  if (membership === null) return { outcome: 'none', file: '' };

  const found = sprints.find((s) => s.file === membership.file)!;
  const annotated = annotateSprintItem(found.content, request.slug, request.prNumber, branch);
  if (annotated.outcome === 'updated') {
    const written = await planStore.writeText(found.file, annotated.content);
    if (!written.ok) throw new Refused(`could not write ${found.file}.\n  The sprint item is unannotated. Re-run this — it is idempotent.`);
    return { outcome: annotated.outcome, file: path.relative(root, found.file) };
  }
  return { outcome: annotated.outcome, file: '' };
};

/**
 * Stages the plan, the hold file and the one sprint file the annotation
 * changed. It names files rather than the sprint directory, so a leftover
 * `*.tmp` from an interrupted write or an unrelated sprint edit stays unstaged.
 */
const stageApproval = async (ctx: Context, root: string, rel: string, report: WriteReport): Promise<void> => {
  await ctx.trees.stage(root, [rel]);
  const holdPresent = await ctx.planStore.readText(path.join(root, HOLD_FILE));
  if (holdPresent.ok && holdPresent.value !== null) await ctx.trees.stage(root, [HOLD_FILE]);
  if (report.sprintFile !== '') await ctx.trees.stage(root, [report.sprintFile]);
};

/**
 * The host the approve entry reads through: the shell host for every
 * operation, with only `prsOfCommit` taken from the host `hostReadsFor`
 * composes in-process.
 *
 * `lastRefusal` reports the composed host's refusal after a `prsOfCommit`
 * call and the shell host's after any other call. Every other member is the
 * shell host's own function, and reading one selects the shell host's
 * refusal.
 *
 * @param shell - the shell host; answers the listing, the status write and
 *   every other operation.
 * @param composed - the host `hostReadsFor` composed; answers `prsOfCommit`.
 * @returns the host the entry hands to `perform`.
 */
export const approveHostOf = (shell: Host, composed: Host): Host => {
  let read = false;
  return new Proxy(shell, {
    get: (target, name, receiver) => {
      if (name === 'prsOfCommit') {
        return (sha: string) => {
          read = true;
          return composed.prsOfCommit(sha);
        };
      }
      if (name === 'lastRefusal') return () => (read ? composed.lastRefusal() : shell.lastRefusal());
      const member: unknown = Reflect.get(target, name, receiver);
      if (typeof member === 'function') read = false;
      return member;
    },
  });
};

/**
 * The plan PR of an in-session plan the default branch holds: the PR of the
 * merge that added the plan file, asked by commit once.
 *
 * There is no list fallback and no `confirm`. The PR is the `MERGED` row whose
 * head is the merge's second parent and whose merge commit is that merge.
 *
 * @param file - the plan file's path on the default branch.
 * @param plansOnMain - the default branch's plan files, fetched once.
 * @returns the PR's number and head branch; `undefined` where the default
 *   branch does not hold the file, no merge added it, the host answers
 *   `unaskable` or `failed`, or no row matches.
 */
const inSessionPlanPrOf = async (
  ctx: Context,
  slug: string,
  planDir: string,
  main: string,
  file: string,
  plansOnMain: () => Promise<string[]>,
): Promise<{ number: number; branch: string } | undefined> => {
  if (file === '' || !(await plansOnMain()).includes(file)) return undefined;
  const added = await ctx.refs.firstParentAddition(`origin/${main}`, file);
  const sha = added.ok ? added.value : '';
  if (sha === '') return undefined;
  const second = await ctx.refs.resolve(`${sha}^2`);
  const secondParent = second.ok ? second.value : '';
  if (secondParent === '') return undefined;
  const asked = await ctx.host.prsOfCommit(secondParent);
  if (!asked.ok) return undefined;
  const answer = planPrOf({
    slug,
    planDir,
    onMain: true,
    named: null,
    addition: { sha, secondParent },
    byCommit: asked.value,
  });
  if (answer.outcome !== 'found' || answer.branch === '') return undefined;
  return { number: answer.number, branch: answer.branch };
};

/**
 * Parses argv, reads the plan and the PR, and performs the approval.
 *
 * @param argv - the arguments after the script name.
 * @param cwd - a directory inside the repository.
 * @param scriptDir - the directory holding `plot-*.sh`.
 * @param write - where step and summary lines go.
 * @param warn - where refusals go.
 * @returns the process exit code.
 */
export const run = async (
  argv: readonly string[],
  cwd: string,
  scriptDir: string,
  write: Printer = (s) => process.stdout.write(s),
  warn: Printer = (s) => process.stderr.write(s),
): Promise<number> => {
  const parsed = parseArgs(argv);
  if (typeof parsed === 'string') {
    if (parsed === '__help__') {
      write(`${USAGE}\n`);
      return 0;
    }
    warn(`plot-approve: ${parsed}\n`);
    return 1;
  }

  const probe = await refsGit({ repoRoot: cwd, scriptDir }).repoRoot();
  if (!probe.ok) {
    warn("plot-approve: not a git repository — run this from inside the checkout, or 'git init' one here\n");
    return 1;
  }
  const repoRoot = probe.value;
  const context = { repoRoot, scriptDir };
  const shell = hostShell(context);
  const scripts = scriptsShell(context);
  const backend = await shell.backend();
  const { host: composed } = await hostReadsFor(
    context,
    { backend: backend.ok ? backend.value : null, ci: await configured(scripts, 'CI', '') },
    { shell },
  );
  const ctx: Context = {
    repoRoot,
    scriptDir,
    host: approveHostOf(shell, composed),
    planStore: planStoreShell(context),
    refs: refsGit(context),
    scripts,
    trees: treesGit(context),
  };

  try {
    return await perform(ctx, parsed, write, warn);
  } catch (err) {
    if (err instanceof Refused) {
      warn(`plot-approve: ${err.message}\n`);
      return 1;
    }
    throw err;
  }
};

/**
 * The approval itself; a `Refused` thrown here becomes a refusal on stderr.
 *
 * Exported for `approve.test.ts`, which drives it directly against a fixture
 * `Context` to assert the plan-PR merge's commit-status write lands on
 * `pr.headSha` BEFORE the `pr-merge` call — an ordering `run`'s own
 * integration-only surface cannot probe without a real git checkout.
 */
export const perform = async (ctx: Context, args: Args, write: Printer, warn: Printer): Promise<number> => {
  const { slug } = args;
  const dirs: Dirs = {
    planDir: await configured(ctx.scripts, 'Plan directory', 'docs/plans/'),
    activeDir: await configured(ctx.scripts, 'Active index', 'docs/plans/active/'),
    sprintDir: await configured(ctx.scripts, 'Sprint directory', 'docs/sprints/'),
  };

  // `main` names the branch the approval is read from and booked on: the
  // default branch, or the `--branch` target.
  const target = args.branch ?? '';
  const main = target !== '' ? await targetBranchOf(ctx, target) : await resolveMain(ctx.repoRoot, ctx.trees, ctx.scripts);
  // A PR head's changed paths are read against the target; without `--branch`,
  // the refs adapter's own default branch, as before.
  const against = target !== '' ? target : undefined;

  // The default branch's plan files, read once and only where a question needs
  // them: a plan this checkout does not hold, or a plan PR not on `idea/<slug>`.
  let mainPlans: string[] | undefined;
  const plansOnMain = async (): Promise<string[]> => {
    if (mainPlans === undefined) {
      await ctx.trees.fetch(ctx.repoRoot, main);
      mainPlans = await planFilesAt(ctx, dirs, `origin/${main}`);
    }
    return mainPlans;
  };

  // A plan on an unmerged plan PR is absent from the default branch's
  // checkout, which is where the board runs this. A plan already in the
  // checkout is read from there, so its phase and review channel are known
  // before the PR is chosen; one absent from the checkout is read below, once
  // the PR is chosen, at whichever head or default-branch tip names it —
  // never from a second, unrelated host read of its own.
  let planFile = await findPlanFile(ctx.planStore, dirs, slug);
  const inCheckout = planFile !== '';
  let plan: PlanRecord | undefined;
  let unreadOpen: readonly UnreadPr[] = [];
  if (inCheckout) {
    const read = await ctx.planStore.readPlan(planFile);
    plan = read.ok ? read.value : undefined;
  }
  let phase = plan?.phase ?? '';
  let review = plan?.review ?? '';
  let impl = plan?.impl ?? '';
  let sprint = plan?.sprint ?? '';
  const people = peopleHandles(await configured(ctx.scripts, 'People', ''));
  // An absent key and an unread config both read `off`, which reads no juror file.
  const gates = shapeGatesOf(await configured(ctx.scripts, 'Shape gates', ''));
  // The revision and path the plan text was read from, where it was read from
  // one; the shape reading is taken there, so the juror letter comes from the
  // plan's tree.
  let shapeAt: { ref: string; file: string } | undefined;

  // Two readings. `inSession` is the channel and decides the PR read, the merge
  // and `sameBranch`; `person` is the arm, which reads the phase too, and
  // decides the named handle, the channel word and the unattended refusal. A
  // Design plan on `Review: pr` is `person` and not `inSession`. Both are
  // provisional for a plan not yet in the checkout — `review` is `''` until
  // the PR below is chosen and its text read — and are retaken afterward.
  let inSession = review === 'in-session';
  let sameBranch = !inSession && impl === 'same-branch';

  // A plan absent from the checkout that the default branch holds under
  // `Review: in-session` has no PR, so its copy on `origin/<main>` is the
  // record, as the checkout copy is for a plan in the checkout, and no host
  // call is made.
  if (!inCheckout) {
    const onMainFile = (await plansOnMain()).find((f) => namesPlan(slug, f));
    const onMainPlan = onMainFile === undefined ? undefined : await readPlanAt(ctx, `origin/${main}`, onMainFile);
    if (onMainFile !== undefined && onMainPlan?.review === 'in-session') {
      plan = onMainPlan;
      planFile = onMainFile;
      phase = plan.phase ?? '';
      review = plan.review ?? '';
      impl = plan.impl ?? '';
      sprint = plan.sprint ?? '';
      inSession = true;
      sameBranch = false;
      shapeAt = { ref: `origin/${main}`, file: onMainFile };
      write(`step: plan ${onMainFile} is not in this checkout — read it from origin/${main}\n`);
    }
  }

  // The PR is read only for a plan that carries one. A host that cannot answer
  // is held until the domain has judged the phase and the review channel, so
  // those refusals keep their precedence over it.
  //
  // The plan PR is the PR that adds or changes the plan file, and `choosePlanPr`
  // chooses it: `idea/<slug>` first, then the open PRs that change the file
  // against their merge base where the default branch does not hold it, then
  // the merged PR that brought it onto the default branch where it does. The
  // sha it settles on is the ONE sha that serves the record read below, the
  // `plot/review` status write and the merge's `--match-head` pin.
  let prBranch = sameBranch ? await sameBranchOf(ctx, slug) : `idea/${slug}`;
  let pr: PlanPr = { number: null, state: 'NONE', draft: false };
  let prRoute: 'named' | 'open' | 'merged' | undefined;
  let prBlob = '';
  let prRivals: readonly { number: number; file: string; blob: string }[] = [];
  let carried: readonly string[] = [];
  let prRefused: PlanPrRefusal['reason'] | undefined;
  let unnamedMerge: UnnamedMerge | undefined;
  let copies: { checkout: string; head: string } | undefined;
  let hostRefusal: Refused | undefined;
  const blobAt = async (sha: string, file: string): Promise<string> => {
    const resolved = await ctx.refs.resolve(`${sha}:${file}`);
    return resolved.ok ? resolved.value : '';
  };
  if (plan === undefined || !inSession) {
    try {
      // A same-branch plan the default branch holds is found by its adding
      // merge, like any other plan there: `sameBranchOf` may name a bare slug
      // that never had a PR.
      const sameBranchOnMain = inCheckout && sameBranch
        && (await plansOnMain()).includes(realPlanPath(ctx.repoRoot, planFile) ?? planFile);
      if (inCheckout && sameBranch && !sameBranchOnMain) {
        pr = await readPlanPr(ctx, prBranch);
        if (pr.state === 'OPEN' && pr.headSha !== undefined) {
          const head = await readHeadOf(ctx, prBranch, pr.headSha);
          const realFile = realPlanPath(ctx.repoRoot, planFile) ?? planFile;
          if (head === null) {
            prRefused = 'pr-head-unheld';
          } else if (!head.changed.includes(realFile)) {
            prRefused = 'pr-carries-no-plan';
          } else {
            const checkoutText = await ctx.planStore.readText(path.join(ctx.repoRoot, realFile));
            const headShown = await ctx.refs.showFile(head.sha, realFile);
            if (checkoutText.ok && checkoutText.value !== null && headShown.ok) {
              copies = { checkout: checkoutText.value, head: headShown.value };
            }
          }
        }
      } else {
        const realFile = inCheckout ? realPlanPath(ctx.repoRoot, planFile) ?? planFile : '';
        const onMain = inCheckout
          ? (await plansOnMain()).includes(realFile)
          : (await plansOnMain()).some((f) => namesPlan(slug, f));
        // `firstParentAddition`'s `addition` ask needs the plan's path on the
        // default branch to trace its carrying merge — `realFile` is '' for a
        // plan not in this checkout, which asked git about no path at all and
        // always read back empty.
        const additionFile = realFile || (onMain ? (await plansOnMain()).find((f) => namesPlan(slug, f)) ?? '' : '');
        const found = await choosePlanPr(
          ctx,
          { slug, planDir: dirs.planDir, onMain },
          main,
          additionFile,
          (unread) => { unreadOpen = unread; },
          (detail) => refuseOpenList(ctx, detail),
          against,
        );
        if (found !== undefined && found.outcome === 'refused') {
          prRefused = found.reason;
          pr = { number: found.number, state: 'OPEN', draft: false };
        } else if (found !== undefined && found.outcome === 'found') {
          pr = { number: found.number, state: found.state, draft: found.draft, headSha: found.headSha || undefined };
          // A same-branch plan whose plan PR already merged into the default
          // branch has no work branch left to carry its record, so it is booked
          // on `origin/<main>` and records the merge, like any merged plan PR.
          if (sameBranchOnMain && found.state === 'MERGED') sameBranch = false;
          if (found.branch !== '') prBranch = found.branch;
          carried = found.carried;
          prRoute = found.route;
          const readFile = found.read.at === 'head' ? found.read.file : additionFile;
          const readSha = found.read.at === 'head' ? found.read.sha : `origin/${main}`;
          shapeAt = { ref: readSha, file: readFile };
          prBlob = await blobAt(readSha, readFile);
          prRivals = await Promise.all(
            found.rivals.map(async (rival) => ({ number: rival.number, file: rival.file, blob: await blobAt(rival.sha, rival.file) })),
          );
          if (!inCheckout) {
            const shown = await ctx.refs.showFile(readSha, readFile);
            if (shown.ok) {
              const written = await readPlanAt(ctx, readSha, readFile);
              plan = written;
              planFile = readFile;
              phase = plan?.phase ?? '';
              review = plan?.review ?? '';
              impl = plan?.impl ?? '';
              sprint = plan?.sprint ?? '';
              inSession = review === 'in-session';
              sameBranch = !inSession && impl === 'same-branch';
              write(
                found.read.at === 'head'
                  ? `step: plan ${readFile} is not in this checkout — read it from PR #${found.number} (${prBranch})\n`
                  : `step: plan ${readFile} is not in this checkout — read it from origin/${main}\n`,
              );
            }
          } else if (found.read.at === 'head') {
            const checkoutText = await ctx.planStore.readText(path.join(ctx.repoRoot, realFile));
            const headShown = await ctx.refs.showFile(readSha, readFile);
            if (checkoutText.ok && checkoutText.value !== null && headShown.ok) {
              copies = { checkout: checkoutText.value, head: headShown.value };
            }
          }
        } else {
          if (found !== undefined) {
            unnamedMerge = found.via === 'list'
              ? { sha: found.mergeCommit, via: 'list', cause: found.cause }
              : { sha: found.mergeCommit, via: 'commit' };
          }
          if (!inCheckout && onMain) {
          // No PR carries the plan at all — it reached the default branch by a
          // direct push or a squash merge `planPrOf` cannot trace to a PR. It is
          // still read, from `origin/<main>`, with no PR to pin a merge to.
          const readFile = (await plansOnMain()).find((f) => namesPlan(slug, f)) ?? '';
          plan = await readPlanAt(ctx, `origin/${main}`, readFile);
          planFile = readFile;
          shapeAt = { ref: `origin/${main}`, file: readFile };
          phase = plan?.phase ?? '';
          review = plan?.review ?? '';
          impl = plan?.impl ?? '';
          sprint = plan?.sprint ?? '';
          inSession = review === 'in-session';
          sameBranch = !inSession && impl === 'same-branch';
          write(`step: plan ${readFile} is not in this checkout — read it from origin/${main}\n`);
          }
        }
      }
    } catch (err) {
      if (!(err instanceof Refused)) throw err;
      // A plan not yet found when the host failed was being looked FOR, not
      // pinned to a PR it already has — that failure is the real reason
      // nothing can be read, and must outrank a 'plan-not-found' the domain
      // would otherwise reach first. A plan already in the checkout only
      // reads the host to pin its PR, so that failure waits on the verdict.
      if (!inCheckout) throw err;
      hostRefusal = err;
      pr = { number: null, state: 'OPEN', draft: false };
    }
  }
  // An in-session plan the default branch holds may still have reached it
  // through a plan PR. One commit answer names that PR's branch for the domain
  // to compare with the slices; any other answer leaves it unnamed, because an
  // in-session plan needs no PR.
  const inSessionPr = !args.spike && plan !== undefined && inSession
    ? await inSessionPlanPrOf(ctx, slug, dirs.planDir, main, inCheckout ? realPlanPath(ctx.repoRoot, planFile) ?? planFile : planFile, plansOnMain)
    : undefined;
  const approveShape = args.spike ? { gates: 'off' as const } : await approveShapeOf(ctx, gates, {
    slug,
    phase,
    planFile: shapeAt?.file ?? (inCheckout ? realPlanPath(ctx.repoRoot, planFile) ?? planFile : planFile),
    ref: shapeAt?.ref ?? 'HEAD',
    parsed: plan !== undefined,
  });
  const shape: ArmShape = approveShape.gates === 'unrecognised' ? { gates: 'off' } : approveShape;
  // The arm this checkout read; the default branch's copy and the booking's cut are compared with it.
  const checkoutArm = approvalArm({ phase, review }, shape);
  const person = args.spike || checkoutArm === 'person';
  const cause = personCause({ phase, review }, shape);
  // The booking home, apart from the channel. `sameBranch` books in this
  // checkout; so does an in-session `Impl: same branch` plan that this checkout
  // holds and `origin/<main>` does not. Such a plan that neither holds is
  // `homeless`, and refuses below before any write.
  // `planFilesAt` reads an unreadable `origin/<main>` as empty, and empty is
  // not absent, so such a plan refuses below rather than booking here.
  const sessionSameBranch = inSession && impl === 'same-branch' && plan !== undefined;
  const onMainNow = sessionSameBranch ? await plansOnMain() : [];
  const mainUnread = sessionSameBranch && !(await ctx.refs.resolve(`origin/${main}`)).ok;
  const homeless = sessionSameBranch && !mainUnread
    && !onMainNow.includes(inCheckout ? realPlanPath(ctx.repoRoot, planFile) ?? planFile : planFile);
  const bookHere = sameBranch || (homeless && inCheckout);

  const confirm =
    !args.spike && plan !== undefined && phase === 'design'
      ? await confirmReadingsOf(ctx, plan, planFile, main, inCheckout)
      : undefined;
  const readings: ApproveReadings = {
    slug,
    file: planFile,
    parsed: plan !== undefined,
    phase,
    review: review === 'none' ? 'NONE' : review,
    impl,
    branches: plan?.branches ?? [],
    slices: plan?.slices ?? [],
    sprint,
    sprintFile: '',
    approvedRecord: plan?.approvedRaw ?? '',
    pr: inSessionPr !== undefined ? { number: inSessionPr.number, state: 'MERGED', draft: false, hold: { kind: 'absent' }, branch: inSessionPr.branch } : {
      // The domain's reading names no PR with 0, and its state says which.
      number: pr.number ?? 0,
      state: pr.state === 'MERGED' || pr.state === 'OPEN' || pr.state === 'CLOSED' ? pr.state : 'NONE',
      draft: pr.draft,
      hold: await prHoldOf(ctx, pr.number ?? 0),
      branch: prBranch,
      rivals: prRivals,
      carried,
      ...(prRoute === undefined ? {} : { route: prRoute }),
      ...(prBlob === '' ? {} : { blob: prBlob }),
      ...(prRefused === undefined ? {} : { refused: prRefused }),
      ...(copies === undefined ? {} : { copies }),
      ...(unnamedMerge === undefined ? {} : { unnamedMerge }),
    },
    // The workflow judges the arm on the start record too; `unrecognised` stays as read, so it still refuses.
    shape: approveShape.gates === 'unrecognised' ? approveShape : shape,
  };
  // A spike approval records the channel it rode: the plan PR's merge, or the room.
  const spikeChannel = inSession
    ? 'in-session'
    : sameBranch
      ? `plan-PR #${pr.number} reviewed`
      : `plan-PR #${pr.number} merged`;
  const verdict = (args.spike ? approveSpikeWorkflow : approveWorkflow)(
    {
      ...readings,
      spikeApprovedRecord: plan?.spikeApprovedRaw ?? '',
      ...(confirm === undefined ? {} : { confirmSlices: confirm.slices, spikeMerged: confirm.spikeMerged, slicesPushed: confirm.slicesPushed }),
    },
    { on: localDate(), who: args.who, channel: args.spike ? spikeChannel : 'in-session', people },
  );
  // The reviewer is a human in the room, and `process.env` is not the domain's to read.
  const unattended = process.env.PLOT_UNATTENDED === '1';
  if (person && unattended && (verdict.outcome !== 'refused' || verdict.reason === 'review-human' || verdict.reason === 'reviewer-undeclared')) {
    throw new Refused(unattendedPersonText(slug, args.spike === true, cause, shape));
  }
  if (verdict.outcome === 'refused') {
    if (args.spike && (verdict.reason === 'state-wrong' || verdict.reason === 'review-human' || verdict.reason === 'reviewer-undeclared')) {
      throw new Refused(verdict.reason === 'state-wrong'
        ? `${verdict.detail}\n  Nothing was merged and nothing was written.`
        : `${verdict.detail}\n  Name the reviewer: plot-approve.mjs --spike --who <handle> ${slug}`);
    }
    throw new Refused(refusalText(verdict.reason, verdict.detail, {
      slug, planFile, scriptDir: ctx.scriptDir, dirs, phase, review, prBranch, prNumber: pr.number, unreadOpen, unnamedMerge,
    }));
  }
  if (hostRefusal !== undefined) throw hostRefusal;
  if (plan === undefined) throw new Refused(`cannot parse '${planFile}' — refusing rather than guessing.`);
  const landedDraft = verdict.detail.carried.map(planSlugOf);

  // `Impl: same branch` records in this checkout and pushes nothing, so a
  // target branch has nothing to name.
  if (target !== '' && bookHere) {
    throw new Refused(`plan '${slug}' declares 'Impl: same branch' — the approval is recorded on the plan's own branch and pushed with the implementation, so --branch does not apply.\n  Nothing was merged and nothing was written. Re-run without --branch.`);
  }
  // An in-session same-branch plan books where it lives. Read from a PR head,
  // it lives on neither this checkout nor `origin/<main>`, and a booking cut
  // from `origin/<main>` could not find it.
  if (mainUnread) {
    throw new Refused(`plan '${slug}' declares 'Review: in-session' and 'Impl: same branch', and origin/${main} cannot be read to tell whether it holds ${planFile}.\n  Fetch it and re-run: git fetch origin ${main}\n  Nothing was written.`);
  }
  if (homeless && !inCheckout) {
    throw new Refused(`plan '${slug}' declares 'Review: in-session' and 'Impl: same branch', and neither this checkout nor origin/${main} holds ${planFile}.\n  The approval is recorded on the plan's own branch. Check it out and re-run: git switch ${prBranch}\n  Nothing was written.`);
  }
  const home = bookHere ? await ctx.trees.currentBranch(ctx.repoRoot) : undefined;
  const homeLine = home === undefined ? '' : `step: would record the approval on ${home.ok ? home.value : 'this checkout\'s branch'} in this checkout and push nothing\n`;
  // The merge is irreversible, so a PR that would land on another branch than
  // the one the approval books on refuses before it.
  if (!inSession && !sameBranch && pr.state === 'OPEN' && pr.number !== null) {
    await refuseForeignBase(ctx, pr.number, main, target);
  }

  if (inSession) {
    write(`step: plan ${planFile} — phase=${phase} review=${review} impl=${impl} (in-session, no plan PR)\n`);
  }

  if (!inSession) {
    write(`step: plan ${planFile} — phase=${phase} review=${review} impl=${impl} pr=#${pr.number}(${pr.state})\n`);
  }

  const who = person
    ? args.who
    : args.who || process.env.PLOT_APPROVE_WHO || (await userNameOf(ctx));
  const today = localDate();

  if (args.dryRun && args.spike) {
    if (!inSession) {
      if (pr.draft) write(`step: would mark PR #${pr.number} ready for review\n`);
      if (pr.state !== 'MERGED' && !sameBranch) write(`step: would merge PR #${pr.number}\n`);
    }
    write(`step: would fill Spike approved: ${today}, ${who}, ${spikeChannel}, ${verdict.detail.spike ?? ''} and leave the phase\n`);
    write(`step: would clear the .plot/hold entry for: ${verdict.detail.spike ?? ''}\n`);
    write(homeLine);
    if (target !== '') write(`step: would record the approval on ${target}\n`);
    write('summary: merged=' + (inSession ? 'skipped-in-session' : 'would') + ' phase=unchanged record=would holds=would sprint=none push=would\n');
    return 0;
  }

  const rel = realPlanPath(ctx.repoRoot, planFile);
  if (rel === null) {
    throw new Refused(`${planFile} is outside the repository root (${ctx.repoRoot}).\n  Move the plan under ${dirs.planDir} inside this checkout and re-run.`);
  }
  // The default branch's copy decides before the merge, which is the approval
  // on the `pr` arm and cannot be undone. The booking reads it again on its cut.
  if (!args.spike && !bookHere) {
    await refuseMovedArm(ctx, { slug, rel, main, gates, arm: checkoutArm, people });
  }
  const channel = args.spike
    ? spikeChannel
    : person
    ? 'in-session'
    : sameBranch
      ? `plan-PR #${pr.number} reviewed`
      : `plan-PR #${pr.number} merged`;
  const request = (root: string, shapeAt?: string): WriteRequest => ({
    root,
    rel,
    slug,
    who,
    today,
    channel,
    people,
    shape,
    gates,
    ...(shapeAt === undefined ? {} : { shapeAt }),
    arm: checkoutArm,
    unattended,
    prNumber: pr.number,
    dirs,
    ...(args.spike ? { spike: true } : {}),
    ...(confirm === undefined ? {} : { confirm: { spikeMerged: confirm.spikeMerged, slicesPushed: confirm.slicesPushed } }),
  });

  if (args.dryRun) {
    if (!inSession) {
      if (pr.draft) write(`step: would mark PR #${pr.number} ready for review\n`);
      write(`step: would merge PR #${pr.number}\n`);
      if (landedDraft.length > 0) write(`step: the merge would also carry, in their own phase: ${landedDraft.join(' ')}\n`);
    }
    const source = bookHere ? checkoutSource(ctx, ctx.repoRoot) : refSource(ctx, `origin/${main}`);
    // A merge still to come lands the PR's copy of the plan; otherwise the
    // booking writes onto the copy the source holds.
    const lands = !inSession && !sameBranch && pr.state !== 'MERGED';
    const preview = await previewLocalWrites(source, request(ctx.repoRoot), plan, lands);
    if (preview.phase === 'would' && preview.record === 'would') {
      write(`step: would flip Phase → Approved and fill Approved: ${preview.recordText}\n`);
    } else if (preview.phase === 'would') {
      write(`step: would flip Phase → Approved; the Approved: record is already filled\n`);
    } else if (preview.record === 'would') {
      write(`step: would fill Approved: ${preview.recordText}; the phase already reads Approved\n`);
    } else {
      write(`step: the plan already reads Approved with its Approved: record\n`);
    }
    if (preview.holds === 'would') write(`step: would clear .plot/hold entries for: ${preview.heldBranches.join(' ')}\n`);
    if (preview.sprint === 'would') write(`step: would update the sprint annotation in ${preview.sprintFile}${sprint !== '' ? ` (sprint ${sprint})` : ''}\n`);
    const writes = [preview.phase, preview.record, preview.holds, preview.sprint].includes('would');
    if (writes) {
      if (person) write('step: would append a row to .plot/state/in-session-approvals.tsv\n');
      write(homeLine);
      if (target !== '') write(`step: would record the approval on ${target}\n`);
    } else {
      write('step: nothing to commit — the approval is already recorded\n');
    }
    write(`summary: merged=${inSession ? 'skipped-in-session' : 'would'} phase=${preview.phase} record=${preview.record} holds=${preview.holds} sprint=${preview.sprint} push=${writes ? 'would' : 'nothing-to-commit'}\n`);
    return 0;
  }

  // The one irreversible write.
  let merged = 'already';
  if (inSession) {
    merged = 'skipped-in-session';
  } else if (sameBranch && pr.state !== 'MERGED') {
    merged = 'skipped-same-branch';
    write(`step: merge skipped — 'Impl: same branch' keeps PR #${pr.number} open for the implementation\n`);
  } else if (pr.state === 'MERGED') {
    write(`step: PR #${pr.number} is already merged — the approval already happened\n`);
  } else {
    if (pr.draft) {
      const ready = await ctx.scripts.host(['pr-ready', String(pr.number)]);
      if (!ready.ok) {
        throw new Refused(`could not take PR #${pr.number} out of draft. Nothing else was written; mark it ready on the host and re-run.`);
      }
      write(`step: marked PR #${pr.number} ready for review\n`);
    }
    await writeApprovalStatus(ctx.host, pr.headSha, who);
    // The head the gate read is the head that merges: a push between the two
    // fails at the host. A PR whose head the host did not name refuses rather
    // than merging unpinned.
    const mergeArgs = ['pr-merge', String(pr.number)];
    if (!pr.headSha) {
      throw new Refused(`PR #${pr.number} named no head SHA to pin the merge to. Nothing was merged; re-run once the host reports one.`);
    }
    mergeArgs.push('--match-head', pr.headSha);
    mergeArgs.push('--delete-branch');
    const landed = await ctx.scripts.host(mergeArgs);
    if (!landed.ok) {
      throw new Refused(`could not merge PR #${pr.number}. Nothing else was written; re-run once the merge works.`);
    }
    merged = 'yes';
    write(`step: merged PR #${pr.number}\n`);
    if (landedDraft.length > 0) {
      write(`step: PR #${pr.number} also carried ${landedDraft.length} other plan(s), now on ${main} in their own phase: ${landedDraft.join(' ')}\n`);
    }
  }

  // A batch PR's merge lands its other plans unapproved; the summary names them
  // so a reader approves each by its own slug.
  const carriedField = merged === 'yes' && landedDraft.length > 0 ? ` carried=${landedDraft.join(',')}` : '';
  const summary = (report: WriteReport, push: string, planState: string, tracker = 'skipped'): string =>
    `summary: merged=${merged} phase=${report.phase} record=${report.record} holds=${report.holds} sprint=${report.sprint} push=${push} plan-state=${planState} tracker=${tracker}${carriedField}\n`;

  let report: WriteReport;
  let push: string;
  // The approved plan text the tracker write reads, and the link it carries.
  // `Impl: same branch` records in this checkout and pushes nothing, so the plan
  // is not on the default branch and the link is the plan PR's, or the plan
  // file where an in-session plan has no plan PR. Otherwise the
  // record is booked in a worktree cut from `origin/<main>`, and this checkout
  // need not hold the plan at all: the booking keeps a copy of what it pushed.
  let approvedPlan: { file: string; link: string; dispose: () => void };
  if (bookHere) {
    report = await applyLocalWrites(ctx, request(ctx.repoRoot));
    await stageApproval(ctx, ctx.repoRoot, rel, report);
    const staged = await ctx.trees.hasStagedChanges(ctx.repoRoot);
    if (staged.ok && !staged.value) {
      push = 'nothing-to-commit';
      write('step: nothing to commit — the approval was already recorded\n');
    } else {
      const committed = await ctx.trees.commitStaged(ctx.repoRoot, args.spike ? `plot: approve spike of ${slug}` : `plot: approve ${slug}`);
      if (!committed.ok) {
        throw new Refused(`could not commit the approval.\n  ${inSession ? 'Nothing was pushed' : 'The PR is already merged'}; the local record is what is missing. See what git refused: git -C ${ctx.repoRoot} status. Then re-run this — it is idempotent.`);
      }
      const branch = await ctx.trees.currentBranch(ctx.repoRoot);
      push = 'local';
      write(`step: recorded on ${branch.ok ? branch.value : ''} — push it with the implementation\n`);
    }
    approvedPlan = { file: path.join(ctx.repoRoot, rel), link: inSession ? rel : pr.url || `#${pr.number}`, dispose: () => {} };
  } else {
    const mainRoot = await mainCheckoutOrRepoRoot(ctx);
    const outcome = await bookApproval(ctx, { mainRoot, main, request, args, inSession, prNumber: pr.number, who }, write, warn);
    if (outcome.exit !== undefined) {
      write(summary(outcome.report, 'rejected', 'skipped'));
      return outcome.exit;
    }
    report = outcome.report;
    push = outcome.push;
    approvedPlan = { file: outcome.booked.file, link: rel, dispose: outcome.booked.dispose };
  }

  // A spike approval appends a fifth column, `spike`; a whole-plan row keeps four.
  if (person && push !== 'nothing-to-commit' && push !== 'n/a') {
    const entry = process.env.PLOT_APPROVE_ENTRY === 'board' ? 'board' : 'script';
    const mode = args.spike ? '\tspike' : '';
    // Falls back to `repoRoot`: `in-session-approvals.tsv` is read by no gate.
    const logDir = path.join(await mainCheckoutOrRepoRoot(ctx), '.plot', 'state');
    try {
      mkdirSync(logDir, { recursive: true });
      appendFileSync(path.join(logDir, 'in-session-approvals.tsv'), `${today}\t${slug}\t${who}\t${entry}${mode}\n`);
    } catch {
      // The log counts approvals; a write that fails must not undo one.
    }
  }

  // A plan's phase, reflected on its issues — see Tracker.planStateWrite. Only
  // a whole-plan approval owes it: a spike leaves the phase where it was, and
  // reports `skipped`. A failed write is reported and the approval stands.
  // Its status word follows (`Tracker approved status`), through the same
  // wrapper deliver and release call; that write's failure is reported the same way.
  let planState = 'skipped';
  let trackerStatus = 'skipped';
  try {
    if (!args.spike) {
      const run = await ctx.scripts.awaited('plot-plan-state.sh', [approvedPlan.file, '--phase', 'approved', '--plan-link', approvedPlan.link]);
      const told = trackerReportOf(run);
      for (const line of told.lines) write(`  plan-state: ${line}\n`);
      planState = told.outcome;
      const status = trackerReportOf(await ctx.scripts.awaited('plot-issue-status.sh', [approvedPlan.file]));
      for (const line of status.lines) write(`  tracker: ${line}\n`);
      trackerStatus = status.outcome;
    }
  } finally {
    approvedPlan.dispose();
  }

  write(summary(report, push, planState, trackerStatus));
  spendActionReceipt(ctx.repoRoot, 'approve');
  return 0;
};

/** A copy of the plan as the booking pushed it, outliving the booking worktree. */
interface BookedPlan {
  /** The copy's path. */
  file: string;
  /** Removes the copy. */
  dispose: () => void;
}

/** What the booking worktree flow handed back. */
type Booked =
  | { report: WriteReport; push: string; booked: BookedPlan; exit?: undefined }
  | { report: WriteReport; exit: number };

/**
 * Copies the booked plan out of the booking worktree before it is removed.
 *
 * @param ctx - the plan store to read and write through.
 * @param file - the plan in the booking worktree.
 * @returns the copy, or a refusal where the plan cannot be read or kept.
 */
const keepBookedPlan = async (ctx: Context, file: string): Promise<BookedPlan> => {
  const text = await ctx.planStore.readText(file);
  const dir = mkdtempSync(path.join(os.tmpdir(), 'plot-approve-plan-'));
  const copy = path.join(dir, path.basename(file));
  const dispose = (): void => rmSync(dir, { recursive: true, force: true });
  if (!text.ok || text.value === null || !(await ctx.planStore.writeText(copy, text.value)).ok) {
    dispose();
    throw new Refused(`the approval landed, but no copy of the booked plan could be kept at ${copy} for the tracker.\n  Re-run this — it is idempotent.`);
  }
  return { file: copy, dispose };
};

/**
 * Records the approval on the default branch through a disposable worktree
 * cut from `origin/<main>`, commits it attributed to `who`, and pushes. A
 * rejected push is retried: each retry re-runs the approval on the plan text
 * of the re-fetched default branch.
 */
const bookApproval = async (
  ctx: Context,
  flow: {
    mainRoot: string;
    main: string;
    request: (root: string, shapeAt?: string) => WriteRequest;
    args: Args;
    inSession: boolean;
    prNumber: number | null;
    who: string;
  },
  write: Printer,
  warn: Printer,
): Promise<Booked> => {
  const { mainRoot, main, inSession, prNumber, who } = flow;
  const { slug } = flow.args;
  await ctx.trees.fetch(ctx.repoRoot, main);

  const deskReading = { configured: await configured(ctx.scripts, 'Worktree root', ''), repoRoot: mainRoot };
  const placement = deskRootPlacement(deskReading);
  // Cosmetic only: the exclusion keeps the desk root out of `git status`, and a failure must not stop an approval.
  if (placement.excludeLine) await ctx.trees.excludePath(mainRoot, placement.excludeLine);
  const wtRoot = deskRoot(deskReading);
  const bookbr = `plot/approve-${slug}`;
  const tmpwt = path.join(wtRoot, `.plot-approve-${slug}.${process.pid}`);
  const added = await cutBooking(ctx, tmpwt, bookbr, main, 'add');
  if (!added.ok) {
    throw new Refused(`could not prepare a booking worktree at ${tmpwt}.\n  Most often origin/${main} is not fetched, or '${bookbr}' is checked out in\n  another worktree. Check both: git fetch origin ${main} && git worktree list\n  Nothing has been written locally; the plan is untouched.`);
  }
  // The booking worktree and branch are removed on every way out except a
  // rejected push, which keeps the branch so the committed approval survives.
  let keepBranch = false;

  try {
    let report!: WriteReport;
    const reapply = async (wt: string): Promise<void> => {
      const request = flow.request(wt, bookbr);
      report = await applyLocalWrites(ctx, request);
      await stageApproval(ctx, wt, request.rel, report);
    };
    await reapply(tmpwt);

    const spike = flow.args.spike;
    const subject = spike ? `plot: approve spike of ${slug}` : `plot: approve ${slug}`;
    const landed = await commitAndPush(
      ctx,
      tmpwt,
      bookbr,
      main,
      who,
      subject,
      'approval',
      `nothing to commit — the approval is already recorded on ${main}`,
      reapply,
      write,
    );

    if ('rejected' in landed) {
      const stranded = inSession ? 'the in-session approval IS DECIDED' : `PR #${prNumber} IS MERGED`;
      const unlanded = spike ? `the plan has no 'Spike approved:' record on ${main}, so the spike stays held` : 'the plan must not stay at Phase: Draft';
      warn(`plot-approve: the approval is committed on '${bookbr}' but could not reach ${main}.\n  ${stranded} — ${unlanded}.\n  Land '${bookbr}' by hand, or re-run this command once the push works.\n`);
      keepBranch = true;
      await ctx.trees.removeOnly(tmpwt);
      return { report, exit: 1 };
    }
    // THE BOOKED PLAN, KEPT FOR THE TRACKER: read after the push landed and
    // before `finally` removes the worktree, so it is the text `main` holds.
    const booked = await keepBookedPlan(ctx, path.join(tmpwt, flow.request(tmpwt).rel));
    return { report, push: landed.pushed, booked };
  } finally {
    if (!keepBranch) await ctx.trees.removeWithBranch(tmpwt, bookbr);
  }
};

/**
 * The main checkout's root, which the desk root and `in-session-approvals.tsv` hang from.
 *
 * @param ctx - the approval's context.
 * @returns `Trees.mainRoot`, or `ctx.repoRoot` where git cannot say: neither the desk nor the log is read by a gate.
 */
const mainCheckoutOrRepoRoot = async (ctx: Context): Promise<string> => {
  const root = await ctx.trees.mainRoot(ctx.repoRoot);
  return root.ok ? root.value : ctx.repoRoot;
};

/** `git config user.name`, falling back to `plot`. */
const userNameOf = async (ctx: Context): Promise<string> => {
  const name = await ctx.trees.userName(ctx.repoRoot);
  return name.ok && name.value.trim() !== '' ? name.value.trim() : 'plot';
};

// Runs only when launched as a program; a test imports `run` without starting it,
// and a bundle that embeds this module defines `PLOT_EMBEDDED`.
declare const PLOT_EMBEDDED: boolean | undefined;
if (
  typeof PLOT_EMBEDDED === 'undefined' &&
  process.argv[1] &&
  import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href
) {
  const scriptDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  void endEntry(await run(process.argv.slice(2), process.cwd(), scriptDir));
}
