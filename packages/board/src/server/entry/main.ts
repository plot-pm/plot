import { readdirSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { primeAgentSettings, refsFor, hostFor, scriptsFor } from '../board.ts';
import { estateFromEnv } from '../estate.ts';
import { loadAndStartExtensions, registerBoardReadings } from '../board-composition.ts';
import { leaveBoardRunsToTheBoard } from '../board-run.ts';
import { endEntry } from '@plot-pm/domain/adapters/entry-exit';
import type { Host } from '@plot-pm/domain/ports/host';
import type { Refs } from '@plot-pm/domain/ports/refs';
import { callerOf } from '@plot-pm/domain/workflows/decision';
import { askOnce, askOncePerEstate, newMemory, type Question } from './ask.ts';
import { handMergeAt, hostProtectionLine } from './merge.ts';
import { releaseApproveAt } from './release-approve.ts';
import { holdWho } from './hold-who.ts';
import { prHoldAt, prHoldLiftAt, prHoldPortsFor } from './pr-hold.ts';
import { askCommandFor, contextFrom, holdFlags } from './ask-commands.ts';
import { handMergePortsFor } from './hand-merge-ports.ts';
import { finishContextFor, versionFinishContextFor } from './release-finish-ports.ts';
import { finishExitCode, finishRelease, finishReleaseVersion, releaseVersionArg } from './release-finish.ts';
import { recordActionReceipt } from '../action-receipt.ts';
import { licensedSpike } from '@plot-pm/domain/rules/spike';
import { shapeDrift, type ShapeChange } from '@plot-pm/domain/rules/shape-drift';
import { shapeReadingFrom } from './shape-reading-from.ts';
import type { PlanRecord, PlanStore } from '@plot-pm/domain/ports/plan-store';
import { planStoreRef } from '@plot-pm/domain/adapters/plan-store/plan-store-ref';
import { DEFAULT_BRANCH_PREFIXES, parseBranchPrefixes } from '@plot-pm/domain/rules/cross-repo-reference';
import { BRANCH_NAME_REUSED, planDateOf, reusedSliceBranches } from '@plot-pm/domain/rules/branch-reuse';
import { firstRefRefusal } from '@plot-pm/domain/rules/reapable';
import { draftLandedAnswerOf, draftLandedReportOf, mergedHeadsFrom, stdinText } from './draft-landed.ts';
import { answered, failed, type PortResult } from '@plot-pm/domain';
import { passkeyFile, passkeyPath } from '@plot-pm/domain/adapters/passkey/passkey-file';
import { LOCAL_RP_ID } from '@plot-pm/domain/entities/passkey';

/**
 * The `node` entry point a skill runs.
 *
 * ```
 * node skills/plot/scripts/board/plot-ask.mjs board
 * node skills/plot/scripts/board/plot-ask.mjs fleet   (only where an extension registered fleet state)
 * node skills/plot/scripts/board/plot-ask.mjs deliverable <slug> <plan-file>
 * node skills/plot/scripts/board/plot-ask.mjs merge <pr> <sha>
 * node skills/plot/scripts/board/plot-ask.mjs release-approve <pr> <sha>
 * node skills/plot/scripts/board/plot-ask.mjs release-finish <version>
 * node skills/plot/scripts/board/plot-ask.mjs pr-hold <pr> [--reason <text>] [--who <name>]
 * node skills/plot/scripts/board/plot-ask.mjs pr-hold-lift <pr> [--who <name>]
 * node skills/plot/scripts/board/plot-ask.mjs passkey-remove
 * node skills/plot/scripts/board/plot-ask.mjs spike <slug> [<plan-file>]
 * node skills/plot/scripts/board/plot-ask.mjs shape-drift <slug>
 * node skills/plot/scripts/board/plot-ask.mjs branch-reuse [--report]
 * node skills/plot/scripts/board/plot-ask.mjs draft-landed --report <default> [--truncated 0|1]   (merged-PR heads on stdin)
 * node skills/plot/scripts/board/plot-ask.mjs ref-refusal
 * ```
 *
 * **A SECOND artifact rather than a flag on the board's.** `index.ts` binds a
 * port the moment it is imported, so a `--json` flag on it would mean a skill
 * that asks a question also starts a server and has to be told to stop. The two
 * entry points share every line below the controller and differ only in who
 * calls it — which is exactly the seam this plan built.
 *
 * **`merge` IS A WRITE TOO, AND IT FOLLOWS THE SAME SHAPE.** It dispatches on
 * `argv[0]` before {@link questionFrom} and prints one JSON line; it exits 0
 * when the PR merged and 1 when a rule or the host refused, the reason being in
 * the line. {@link handMergeAt} is the workflow's caller.
 *
 * **`pr-hold` and `pr-hold-lift` ARE WRITES OF THE SAME SHAPE.** They write a
 * person's hold of one PR to `.plot/state/pr-hold/<pr>.json`, through
 * {@link prHoldAt} and {@link prHoldLiftAt}, and print one JSON line; each
 * exits 0 on a write, 1 on a refusal and 2 on a usage error.
 * `PLOT_UNATTENDED=1` refuses before any read.
 *
 * **`passkey-remove` IS A PERSON'S WRITE OF THE SAME SHAPE.** It deletes the
 * `localhost` credential from `.plot/state/passkey.json` through
 * `Passkey.remove` and keeps every other relying party's entry. It prints one
 * JSON line that names the store path: exit 0 on `removed` and on `absent`, 1
 * on a refusal (`unattended`, `unaskable`) and 2 on a usage error.
 * `PLOT_UNATTENDED=1` refuses before any read. No HTTP route removes the
 * `localhost` credential, because every local process reaches the board.
 *
 * **A module can register more commands** through `registerAskCommand`
 * (`ask-commands.ts`). The bundle entry imports such a module ahead of this
 * one, and `run` dispatches a registered command before every command below.
 * This bundle registers none: `release-claim`, `release-hold`,
 * `release-hold-lift`, `route-decide`, `ticket-plan-retry`, `edit-hold` and
 * `edit-hold-lift` write records only the agent runtime reads, and the package
 * that provides the runtime provides them.
 *
 * **`spike` answers one line of words, not JSON.** It reads a plan through the
 * plan store and answers `licensedSpike` over that one record: `licensed <branch> <date>`
 * exits 0, `unlicensed <reason> <date or ->` exits 1, and `unaskable <why>`
 * exits 2 where no plan file matches the slug or the file does not parse as a
 * plan. `<plan-file>` names the file to read instead of the configured plan
 * directory's, for a caller that parsed a plan from another commit.
 *
 * The other answers go to stdout as JSON and nothing else does. Diagnostics go to
 * stderr, so a caller can pipe stdout into a parser the way
 * `plot-sprint-candidates.sh` does — the precedent the plan cites, and the same
 * reason it gives: node is already required to run the board and every test
 * suite.
 */

/**
 * The plan file a slug names in the plan directory: `<slug>.md` or `<date>-<slug>.md`.
 *
 * @param repoRoot - the repository root.
 * @param planDir - the configured plan directory, relative to the root.
 * @param slug - the plan's slug.
 * @returns the path relative to the root, or null where no file matches.
 */
const planFileOfSlug = (repoRoot: string, planDir: string, slug: string): string | null => {
  let entries: string[];
  try {
    entries = readdirSync(path.join(repoRoot, planDir));
  } catch {
    return null;
  }
  const hit = entries.find((e) => e === `${slug}.md` || (/^\d{4}-\d{2}-\d{2}-/.test(e) && e.slice(11) === `${slug}.md`));
  return hit === undefined ? null : path.join(planDir, hit);
};

/**
 * The `spike` answer line and exit code for one plan file.
 *
 * @param store - the plan store that reads the file.
 * @param file - the plan file, absolute or relative to the repository root.
 * @returns the line to print and the exit code: 0 licensed, 1 unlicensed, 2 unaskable.
 */
export const spikeAnswerOf = async (store: PlanStore, file: string): Promise<{ line: string; code: number }> => {
  const read = await store.readPlan(file);
  if (!read.ok || read.value.format === 'none') return { line: 'unaskable plan-unreadable', code: 2 };
  const date = read.value.spikeApprovedRaw.split(',')[0]?.trim() || '-';
  const answer = licensedSpike(read.value.spikeApprovedRaw, read.value.slices);
  return answer.licensed
    ? { line: `licensed ${answer.branch} ${date}`, code: 0 }
    : { line: `unlicensed ${answer.reason} ${date}`, code: 1 };
};

/**
 * The plan files of the configured plan directory, in name order.
 *
 * @param repoRoot - the repository root.
 * @param planDir - the configured plan directory, relative to the root.
 * @returns each `.md` file as a path relative to the root, or a failure where
 *   the directory cannot be read.
 */
export const planFilesIn = (repoRoot: string, planDir: string): PortResult<readonly string[]> => {
  try {
    return answered(
      readdirSync(path.join(repoRoot, planDir), { withFileTypes: true })
        .filter((e) => e.isFile() && e.name.endsWith('.md'))
        .map((e) => path.posix.join(planDir, e.name))
        .sort(),
    );
  } catch {
    return failed<readonly string[]>();
  }
};

/**
 * The `branch-reuse` answer: one line per slice that holds as `branch-name-reused`.
 *
 * Reads every plan through the plan store and asks {@link reusedSliceBranches}
 * which slice branches of a Draft, Design or Approved plan another plan's
 * slice also names. A name holds where the host answers `merged`. Each line
 * is tab-separated: `branch-name-reused`, the branch, the holding plan file,
 * the other plan files joined by `,`, and `-` where the host answered
 * `merged`, or `unaskable` where the host could not answer.
 * A name the host answers as not merged prints no line.
 *
 * @param plans - the plan store to list and read.
 * @param prMerged - asks the host whether a PR under the branch merged.
 * @returns the lines and the exit code: 0 with zero or more lines, or 2 with
 *   `unaskable plans-unread` where the plans could not be listed or read.
 */
export const branchReuseAnswerOf = async (
  plans: Pick<PlanStore, 'listPlans' | 'readPlans'>,
  prMerged: Host['prMerged'],
): Promise<{ lines: string[]; code: number }> => {
  const files = await plans.listPlans();
  const records = files.ok ? await plans.readPlans(files.value) : null;
  if (records === null || !records.ok) return { lines: ['unaskable plans-unread'], code: 2 };
  const reused = reusedSliceBranches(records.value);
  if (reused.length === 0) return { lines: [], code: 0 };
  const answers = new Map<string, string | null>();
  const prOf = async (branch: string): Promise<string | null> => {
    const known = answers.get(branch);
    if (known !== undefined) return known;
    const asked = await prMerged(branch);
    const answer = !asked.ok || asked.value === 'unknown' ? 'unaskable' : asked.value === 'merged' ? '-' : null;
    answers.set(branch, answer);
    return answer;
  };
  const lines: string[] = [];
  for (const slice of reused) {
    const pr = await prOf(slice.branch);
    if (pr !== null) lines.push([BRANCH_NAME_REUSED, slice.branch, slice.plan, slice.others.join(','), pr].join('\t'));
  }
  return { lines, code: 0 };
};

/**
 * The `ref-refusal` answer for one branch of `plot-release-refs.sh`.
 *
 * Asks {@link firstRefRefusal} with the readings the script took, and passes
 * the three desk readings the script never takes as empty. Where the rule
 * refuses nothing, a branch that `PLOT_REUSED` names refuses as
 * `branch-name-reused`, and a `PLOT_REUSED` of `unread` refuses as
 * `reuse-unread`.
 *
 * @param env - `PLOT_BRANCH`, `PLOT_DEFAULT`, `PLOT_MERGE` (`found`, `none` or
 *   anything else for unreachable), `PLOT_GIVEN_UP`, `PLOT_OPEN_PR` (`found`,
 *   `none` or `unaskable`), `PLOT_CHECKED_OUT`, and `PLOT_REUSED`: the output of
 *   `branch-reuse`, or `unread`.
 * @returns `delete\t`, or the refusal and its detail separated by a tab.
 */
export const refRefusalLineOf = (env: Readonly<Record<string, string | undefined>>): string => {
  const branch = env.PLOT_BRANCH ?? '';
  const refusal = firstRefRefusal({
    branch,
    defaultBranch: env.PLOT_DEFAULT ?? '',
    isMain: false,
    workerPid: null,
    dirtyPath: '',
    blockedMarker: false,
    merge: env.PLOT_MERGE === 'found' ? 'merged' : env.PLOT_MERGE === 'none' ? 'not-merged' : 'unreachable',
    givenUp: env.PLOT_GIVEN_UP === 'true',
    openPr: env.PLOT_OPEN_PR === 'found',
    openPrUnaskable: env.PLOT_OPEN_PR === 'unaskable',
    checkedOut: env.PLOT_CHECKED_OUT === 'true',
  });
  if (refusal !== null) return `${refusal.refusal}\t${refusal.detail}`;
  const reused = env.PLOT_REUSED ?? 'unread';
  if (reused.trim() === 'unread') return 'reuse-unread\t';
  const holder = reused.split('\n').map((line) => line.split('\t')).find((f) => f[0] === BRANCH_NAME_REUSED && f[1] === branch);
  return holder === undefined ? 'delete\t' : `${BRANCH_NAME_REUSED}\t${holder[2] ?? ''}`;
};

/**
 * The `/plot-reconcile` section lines for a `branch-reuse` answer.
 *
 * @param answer - the lines and the exit code {@link branchReuseAnswerOf} returned.
 * @returns two lines per held slice (the finding and the rename), one `(none …)`
 *   line where nothing holds, or one `(not evaluated …)` line where the plans
 *   could not be read.
 */
export const branchReuseReportOf = (answer: { lines: readonly string[]; code: number }): string[] => {
  if (answer.code !== 0) return [`  (not evaluated — ${answer.lines.join('; ')})`];
  if (answer.lines.length === 0) return ['  (none — no live slice reuses a merged branch name)'];
  return answer.lines.flatMap((line) => {
    const [, branch, plan, others, pr] = line.split('\t');
    const earliest = others.split(',')[0];
    const own = planDateOf(plan);
    const first = planDateOf(earliest);
    // The earliest plan keeps the name and its merged PR. Where the dates do
    // not order the two plans, the report cannot tell which one owns the merge.
    const fix = own !== null && first !== null && first < own
      ? `    fix: rename the branch in the slice of ${plan}; ${earliest} keeps the name`
      : `    fix: rename the branch in the slice of whichever of ${plan} and ${earliest} did not merge PR ${pr}`;
    return [`  ${branch} — ${plan} holds as ${BRANCH_NAME_REUSED}; ${others} also names it, merged PR ${pr}`, fix];
  });
};

/** The most `Approved:` writes `shape-drift` walks back through to find the first one. */
const APPROVED_WRITES_MAX = 50;

/** One changed place as words: `author V->O`, `juror none->H`, `slice feature/a V->none`. */
const shapeChangeWords = (change: ShapeChange): string =>
  `${change.what === 'slice' ? `slice ${change.branch}` : change.what} ${change.from}->${change.to}`;

/**
 * The commit on `ref`'s first-parent history that first added a filled
 * `Approved:` value to a plan file.
 *
 * @param refs - the repository's refs port.
 * @param file - the plan file, relative to the repository root.
 * @param ref - the revision whose history is read.
 * @returns the sha, `null` where no commit added a value, or `unaskable` where git could not read the history.
 */
const firstApprovedCommit = async (refs: Refs, file: string, ref: string): Promise<string | null | 'unaskable'> => {
  const newest = await refs.recordCommit(file, 'Approved', ref);
  if (!newest.ok) return 'unaskable';
  let oldest = newest.value;
  for (let walked = 0; oldest !== null && walked < APPROVED_WRITES_MAX; walked++) {
    // A root commit has no parent, so its history ends there.
    const parent = await refs.resolve(`${oldest}^`);
    if (!parent.ok) return oldest;
    const earlier = await refs.recordCommit(file, 'Approved', parent.value);
    if (!earlier.ok) return 'unaskable';
    if (earlier.value === null) return oldest;
    oldest = earlier.value;
  }
  return oldest;
};

/** The plan file under `planDir` among `paths` whose slug is `slug`, dated or not. */
const slugFileIn = (paths: readonly string[], planDir: string, slug: string): string | undefined =>
  paths.find((p) => {
    const name = path.posix.basename(p);
    return path.posix.dirname(p) === planDir && (name === `${slug}.md` || (/^\d{4}-\d{2}-\d{2}-/.test(name) && name.slice(11) === `${slug}.md`));
  });

/** How `shape-drift` finds a plan that only its work branch holds. */
export interface ShapeDriftWorkBranches {
  /** The `Branch prefixes` entries, without a trailing slash. */
  readonly prefixes: readonly string[];
  /** Parses the plan file at `ref`; `undefined` where it does not parse. */
  readonly readPlan: (ref: string, file: string) => Promise<PortResult<PlanRecord | undefined>>;
}

/**
 * The work branch that holds a one-slice `Impl: same branch` plan for `slug`.
 *
 * Lists the remote branches under each prefix, in ref order, and keeps the tip
 * whose plan directory holds the slug's file with `Impl: same branch` and
 * exactly one slice branch that names that tip. A tip whose plan names another
 * branch is skipped, so ref order does not decide.
 *
 * @returns the plan file and `origin/<branch>`; `null` where no tip holds such
 *   a plan; `unaskable` where the branches could not be listed.
 */
const workBranchPlanOf = async (
  refs: Refs,
  planDir: string,
  slug: string,
  work: ShapeDriftWorkBranches,
): Promise<{ file: string; head: string } | null | 'unaskable'> => {
  const tips = await refs.branchTips(work.prefixes.map((prefix) => `refs/remotes/origin/${prefix}/*`));
  if (!tips.ok) return 'unaskable';
  const branches = [...new Set(tips.value.map((tip) => tip.branch))].sort();
  for (const branch of branches) {
    const head = `origin/${branch}`;
    const listed = await refs.listBlobs(head, planDir);
    if (!listed.ok) continue;
    const file = slugFileIn(listed.value.map((blob) => blob.path), planDir, slug);
    if (file === undefined) continue;
    const record = await work.readPlan(head, file);
    if (!record.ok || record.value === undefined) continue;
    const { impl, branches: named } = record.value;
    if (impl === 'same-branch' && named.length === 1 && named[0] === branch) return { file, head };
  }
  return null;
};

/**
 * The `shape-drift` answer line and exit code for one plan.
 *
 * Reads the plan and its panel directory at the commit that first wrote the
 * plan's `Approved:` line and at `origin/<default branch>`, each from its own
 * one tree, and compares the two readings with {@link shapeDrift}. Where the
 * default branch holds no plan file for the slug and `work` is given, it reads
 * both sides on the work branch of a one-slice `Impl: same branch` plan
 * instead ({@link workBranchPlanOf}), on that branch's first-parent history.
 *
 * @param refs - the repository's refs port.
 * @param planDir - the configured plan directory, relative to the root.
 * @param slug - the plan's slug.
 * @param work - the branch prefixes and plan reader for the work-branch
 *   lookup; absent reads the default branch only.
 * @returns the line and the exit code: `clean`, `drift <changes>` and
 *   `no-reading` (also `no-reading not-approved` for a plan with no
 *   `Approved:` value) exit 0; `unaskable <why>` exits 2 where git could not
 *   read the default branch, the plan, its history or its panel directory,
 *   and `unaskable plan-not-found` where no branch holds the plan.
 */
export const shapeDriftAnswerOf = async (
  refs: Refs,
  planDir: string,
  slug: string,
  work?: ShapeDriftWorkBranches,
): Promise<{ line: string; code: number }> => {
  const branch = await refs.defaultBranch();
  if (!branch.ok || branch.value.trim() === '') return { line: 'unaskable default-branch-unread', code: 2 };
  let head = `origin/${branch.value.trim()}`;
  const listed = await refs.listBlobs(head, planDir);
  if (!listed.ok) return { line: 'unaskable plans-unread', code: 2 };
  let file = slugFileIn(listed.value.map((blob) => blob.path), planDir, slug);
  if (file === undefined && work !== undefined) {
    const found = await workBranchPlanOf(refs, planDir, slug, work);
    if (found === 'unaskable') return { line: 'unaskable branches-unread', code: 2 };
    if (found !== null) ({ file, head } = found);
  }
  if (file === undefined) return { line: 'unaskable plan-not-found', code: 2 };
  const approved = await firstApprovedCommit(refs, file, head);
  if (approved === 'unaskable') return { line: 'unaskable history-unread', code: 2 };
  if (approved === null) return { line: 'no-reading not-approved', code: 0 };
  const then = await shapeReadingFrom({ refs }, approved, file);
  if (then.read === 'unaskable') return { line: `unaskable unread ${then.what}`, code: 2 };
  const now = await shapeReadingFrom({ refs }, head, file);
  if (now.read === 'unaskable') return { line: `unaskable unread ${now.what}`, code: 2 };
  const drift = shapeDrift(then.reading, now.reading);
  if (drift.drift === 'drift') return { line: `drift ${drift.changes.map(shapeChangeWords).join(', ')}`, code: 0 };
  return { line: drift.drift, code: 0 };
};

/**
 * Parse the one argument this entry point takes.
 *
 * @param argv the process arguments after the script name
 * @returns the question asked, or null when it is not one this answers
 */
export const questionFrom = (argv: string[]): Question | null => {
  const asked = argv[0];
  return asked === 'board' || asked === 'fleet' || asked === 'deliverable' ? asked : null;
};

/**
 * Answer one question and print it.
 *
 * **`askOnce`, not `askOncePerEstate`, and the difference is the point.** One
 * process asking one question has no previous answer to re-use; the memory that
 * makes the gate cheap belongs to the CALLER that asks twice, which is why it
 * is a parameter there rather than a global here. A per-process cache would
 * save nothing and would need a lifetime nobody could state.
 *
 * @param argv the process arguments after the script name
 * @param here the directory this artifact sits in
 * @param write where the answer goes
 * @returns the process exit code
 */
export const run = async (
  argv: string[],
  here: string,
  write: (s: string) => void = (s) => process.stdout.write(s),
): Promise<number> => {
  // A ONE-SHOT PROCESS STARTS NO BOARD-ROLE AGENT. `maybeAutoDispatch` can ask
  // for a brief and `maybeAutoDeliver` can start a delivery; here either would
  // run in this process's group and end with it, and waiting for it would hold
  // the caller for the agent's whole run. The running board starts them on its
  // next pass.
  leaveBoardRunsToTheBoard(true);

  // The readings and the mock estate the board server registers, so a question
  // answers what `GET /api/board` answers, `PLOT_BOARD_MOCK=1` included.
  registerBoardReadings();

  // A command an extension module registered. This bundle registers none.
  const registered = askCommandFor(argv[0]);
  if (registered !== undefined) return registered(argv, here, write);

  if (argv[0] === 'merge') {
    const [, pr, sha] = argv;
    if (!pr || !sha || !/^[0-9]+$/.test(pr) || !/^[0-9a-f]{7,40}$/i.test(sha)) {
      process.stderr.write('usage: plot-ask.mjs merge <pr> <sha>\n');
      return 2;
    }
    const { opts } = contextFrom(here);
    const result = await handMergeAt(await handMergePortsFor(opts), Number(pr), sha);
    write(`${JSON.stringify(result)}\n`);
    if (result.merged && result.gate === 'host-protection') process.stderr.write(`${hostProtectionLine(result.pr)}\n`);
    return result.merged ? 0 : 1;
  }

  if (argv[0] === 'release-approve') {
    const [, pr, sha] = argv;
    if (!pr || !sha || !/^[0-9]+$/.test(pr) || !/^[0-9a-f]{7,40}$/i.test(sha)) {
      process.stderr.write('usage: plot-ask.mjs release-approve <pr> <sha>\n');
      return 2;
    }
    const { opts } = contextFrom(here);
    recordActionReceipt(opts.repoRoot, 'release-approve', pr);
    const ports = await handMergePortsFor(opts);
    // The command line carries no passkey assertion, so it is refused
    // `person-unproven` whatever its caller reads: the approval is the board button's.
    const result = await releaseApproveAt(ports, Number(pr), sha, 'none');
    write(`${JSON.stringify(result)}\n`);
    if (!result.approved) return 1;
    // The finish runs as the person: an unattended caller was refused above.
    return finishRelease(
      finishContextFor(opts, ports),
      Number(pr),
      (s) => write(s),
      (s) => process.stderr.write(s),
    );
  }

  if (argv[0] === 'release-finish') {
    // A PERSON'S COMMAND, refused unattended before it reads anything. It books
    // plan records and a sprint close in one revertible commit, so it carries no
    // passkey assertion.
    if (process.env.PLOT_UNATTENDED === '1') {
      process.stderr.write('plot-ask: release-finish: unattended: a release finish needs a person; PLOT_UNATTENDED=1 is set, so nothing is read or written.\n');
      return 1;
    }
    const [, version] = argv;
    if (!version || argv.length > 2 || releaseVersionArg(version) === null) {
      process.stderr.write('usage: plot-ask.mjs release-finish <version>\n');
      return 2;
    }
    const { opts } = contextFrom(here);
    const outcome = await finishReleaseVersion(
      versionFinishContextFor(opts),
      version,
      (s) => write(s),
      (s) => process.stderr.write(s),
    );
    return finishExitCode(outcome);
  }

  if (argv[0] === 'passkey-remove') {
    // A PERSON'S COMMAND, refused unattended before it reads anything. It removes
    // the `localhost` credential and no other; a declared origin's credential has
    // its board route. Every line names the store path, because the store follows
    // `PLOT_REPO_ROOT ?? cwd` and a run from another checkout reads another file.
    const store = passkeyPath(process.env.PLOT_REPO_ROOT ?? process.cwd());
    if (process.env.PLOT_UNATTENDED === '1') {
      write(`${JSON.stringify({ ok: false, reason: 'unattended', rpId: LOCAL_RP_ID, store, detail: 'removing the passkey needs a person; PLOT_UNATTENDED=1 is set, so nothing is read or written' })}\n`);
      return 1;
    }
    if (argv.length > 1) {
      process.stderr.write('usage: plot-ask.mjs passkey-remove\n');
      return 2;
    }
    const { opts } = contextFrom(here);
    const result = await passkeyFile(opts.repoRoot).remove(LOCAL_RP_ID);
    const at = passkeyPath(opts.repoRoot);
    if (!result.ok) {
      write(`${JSON.stringify({ ok: false, reason: 'unaskable', rpId: LOCAL_RP_ID, store: at, detail: 'the passkey file could not be read as a store or could not be written; it is left as it is' })}\n`);
      return 1;
    }
    write(`${JSON.stringify(result.value === 'removed'
      ? { ok: true, rpId: LOCAL_RP_ID, outcome: 'removed', store: at, next: 'open Settings on http://localhost:<port> of the board and register a new passkey at once: until then the first registration from localhost needs no proof' }
      : { ok: true, rpId: LOCAL_RP_ID, outcome: 'absent', store: at })}\n`);
    return 0;
  }

  if (argv[0] === 'pr-hold' || argv[0] === 'pr-hold-lift') {
    const [act, pr] = argv;
    const flags = holdFlags(argv.slice(2), act === 'pr-hold' ? ['--reason', '--who'] : ['--who']);
    if (!pr || !/^[1-9][0-9]*$/.test(pr) || flags === null) {
      process.stderr.write(act === 'pr-hold'
        ? 'usage: plot-ask.mjs pr-hold <pr> [--reason <text>] [--who <name>]\n'
        : 'usage: plot-ask.mjs pr-hold-lift <pr> [--who <name>]\n');
      return 2;
    }
    const { opts } = contextFrom(here);
    const ports = prHoldPortsFor(opts, callerOf({ unattended: process.env.PLOT_UNATTENDED === '1' }), holdWho(flags['--who']));
    const result = act === 'pr-hold' ? await prHoldAt(ports, Number(pr), flags['--reason'] ?? '') : await prHoldLiftAt(ports, Number(pr));
    write(`${JSON.stringify(result)}\n`);
    return result.ok ? 0 : 1;
  }

  if (argv[0] === 'spike') {
    const [, slug, given] = argv;
    if (!slug || !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(slug) || argv.length > 3) {
      process.stderr.write('usage: plot-ask.mjs spike <slug> [<plan-file>]\n');
      return 2;
    }
    const { opts, planDir } = contextFrom(here);
    const file = given ?? planFileOfSlug(opts.repoRoot, planDir, slug);
    if (file === null) {
      write('unaskable plan-not-found\n');
      return 2;
    }
    const { line, code } = await spikeAnswerOf(estateFromEnv(opts).planStore, file);
    write(`${line}\n`);
    return code;
  }

  if (argv[0] === 'ref-refusal') {
    write(`${refRefusalLineOf(process.env)}`);
    return 0;
  }

  if (argv[0] === 'branch-reuse') {
    const report = argv[1] === '--report';
    if (argv.length > (report ? 2 : 1)) {
      process.stderr.write('usage: plot-ask.mjs branch-reuse [--report]\n');
      return 2;
    }
    const { opts, planDir } = contextFrom(here);
    const host = hostFor(opts);
    const store = estateFromEnv(opts).planStore;
    const { lines, code } = await branchReuseAnswerOf(
      { listPlans: async () => planFilesIn(opts.repoRoot, planDir), readPlans: (files) => store.readPlans(files) },
      (branch) => host.prMerged(branch),
    );
    for (const line of report ? branchReuseReportOf({ lines, code }) : lines) write(`${line}\n`);
    return report ? 0 : code;
  }

  if (argv[0] === 'draft-landed') {
    const [, report, defaultBranch, flag, value] = argv;
    if (report !== '--report' || !defaultBranch || (flag !== undefined && (flag !== '--truncated' || !['0', '1'].includes(value ?? ''))) || argv.length > 5) {
      process.stderr.write('usage: plot-ask.mjs draft-landed --report <default> [--truncated 0|1]\n');
      return 2;
    }
    const { opts, planDir } = contextFrom(here);
    const store = estateFromEnv(opts).planStore;
    const answers = await draftLandedAnswerOf(
      { listPlans: async () => planFilesIn(opts.repoRoot, planDir), readPlans: (files) => store.readPlans(files) },
      (ref, paths) => refsFor(opts).entriesAt(ref, paths),
      defaultBranch,
      mergedHeadsFrom(await stdinText()),
      value === '1',
    );
    for (const line of draftLandedReportOf(defaultBranch, answers)) write(`${line}\n`);
    return 0;
  }

  if (argv[0] === 'shape-drift') {
    const [, slug] = argv;
    if (!slug || !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(slug) || argv.length > 2) {
      process.stderr.write('usage: plot-ask.mjs shape-drift <slug>\n');
      return 2;
    }
    const { opts, planDir } = contextFrom(here);
    const refs = refsFor(opts);
    const prefixesRead = scriptsFor(opts).configSync('Branch prefixes', '');
    const prefixes = prefixesRead.ok ? parseBranchPrefixes(prefixesRead.value) : [];
    const { line, code } = await shapeDriftAnswerOf(refs, planDir, slug, {
      prefixes: prefixes.length > 0 ? prefixes : DEFAULT_BRANCH_PREFIXES,
      readPlan: async (ref, file) => {
        const read = await planStoreRef(refs, { repoRoot: opts.repoRoot, scriptDir: opts.scriptsDir }, ref, planDir).readPlans([file]);
        return read.ok ? answered(read.value.find((record) => record.error === undefined)) : failed<PlanRecord | undefined>();
      },
    });
    write(`${line}\n`);
    return code;
  }

  const question = questionFrom(argv);
  if (!question) {
    process.stderr.write(
      'usage: plot-ask.mjs <board|fleet (only where an extension registered fleet state)> | deliverable <slug> <plan-file> | merge <pr> <sha> | release-approve <pr> <sha> | release-finish <version> | pr-hold <pr> | pr-hold-lift <pr> | passkey-remove | spike <slug> [<plan-file>] | shape-drift <slug> | branch-reuse [--report] | draft-landed --report <default> [--truncated 0|1] | ref-refusal\n',
    );
    return 2;
  }
  // The plan is named by the CALLER rather than resolved here. `plot-deliver.sh`
  // has already found the file — across three configured directories, with its
  // own refusal when none matches — and re-deriving it would be a second
  // implementation of a lookup that has one, free to disagree about which plan
  // the gate is even about.
  if (question === 'deliverable' && (!argv[1] || !argv[2])) {
    process.stderr.write('usage: plot-ask.mjs deliverable <slug> <plan-file>\n');
    return 2;
  }
  const { opts, planDir } = contextFrom(here);
  // The SAME composition root the board uses, so `PLOT_BOARD_MOCK` works here
  // for the reason it works there: the variable chooses adapters once, and
  // nothing above them can tell which it got.
  // The WHOLE estate, not just its source: `deliverable` is answered by a
  // controller that asks ports, and those ports are chosen by the same
  // composition root — so `PLOT_BOARD_MOCK` reaches this question too.
  const estate = estateFromEnv(opts);

  // THE SETTINGS FILE, IN THIS PROCESS TOO — and this is a SECOND process, which
  // is the whole reason the line exists. `askOnce` runs `maybeAutoDispatch` and
  // `maybeAutoDeliver`, which start agents; the board's own
  // `process.env.PLOT_AGENT_SETTINGS` never reaches here, because this artifact
  // runs as its own `node`.
  //
  // AWAITED, unlike the board's fire-and-forget assignment in `index.ts`.
  // There the process is long-lived and the first spawn is a request away; here
  // the dispatch happens INSIDE the `askOnce` below, so an unawaited resolve
  // would race the agents it is meant to configure and lose on a fast estate.
  //
  // STDOUT CARRIES THE ANSWER AND NOTHING ELSE. `plot-deliver.sh` and every
  // other caller parse it as one JSON document, so the announcement goes to
  // stderr; on stdout it turned a `deliverable: true` into a refusal.
  await primeAgentSettings(opts, process.env, (s) => console.error(s));

  // The extensions the board loads, so their readings (the pulse, the fleet
  // state) answer here as they answer there. Their log goes to stderr.
  await loadAndStartExtensions(opts.repoRoot, here, (line) => console.error(line));

  // `fleet` throws where no extension registered fleet state; the refusal
  // replaces the unhandled rejection.
  const answer = await askOnce({
    ports: estate,
    question,
    opts,
    estate: estate.source,
    planDir,
    slug: argv[1],
    planFile: argv[2],
  }).catch((err: unknown) => {
    if (question !== 'fleet') throw err;
    return null;
  });
  if (answer === null) {
    write('unaskable no-fleet-readings\n');
    return 2;
  }
  write(`${JSON.stringify(answer.value)}\n`);
  return 0;
};

// Only when RUN, never when imported — a test importing `run` must not have the
// process exit under it. `import.meta.url` is realpath-resolved and
// percent-encoded and `process.argv[1]` is neither, so on macOS — where `/tmp`
// is a symlink — a bundle built there never matches without `pathToFileURL`
// on the realpath.
if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  // `run` awaits ports now, so the exit code arrives as a promise. Awaiting it
  // at the entry keeps the contract a NUMBER for every other caller.
  void run(process.argv.slice(2), path.dirname(fileURLToPath(import.meta.url))).then(endEntry);
}

export { askOnce, askOncePerEstate, newMemory };
export { contextFrom, type EntryContext } from './ask-commands.ts';
