import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { MAIN_CHECKOUT_WRITER_ENV } from '@plot-pm/domain/rules/main-checkout-write';
import { confirmedLanding, deliveryLanding, type Refs, type Scripts } from '@plot-pm/domain';
import { refsGit } from '@plot-pm/domain/adapters';
import { agentLogPath } from './agent-log.ts';
import { deliverabilityOf, type DeliverabilityPorts } from './controllers/deliverability.ts';
import { realEstate } from './estate.ts';
import {
  readConfig,
  deliveryPulse,
  scriptsFor,
  type BuildBoardOptions,
} from './board.ts';
import { markBoardRun, readRunState, startBoardRun } from './board-run.ts';
import { recordActionReceipt } from './action-receipt.ts';
import { deliveryReadings, pulseRegistered } from './delivery-readings.ts';
import { isSameOrigin, readJsonBody, SLUG_RE } from './http.ts';
import { bodyBranch } from '@plot-pm/fleet/shared/dispatch-command';
import { planSlug } from '@plot-pm/domain/rules/auto-dispatch';
import { PlanMetaSchema } from '../contract/schema.ts';
import {
  IDEA_COMMAND_KEY,
  IDEA_PROMPT_ENV,
  ideaAvailability,
  lastLines,
  usableCommand,
  type IdeaState,
} from './idea.ts';

/**
 * Delivering a plan whose every slice has merged — the board's SEVENTH
 * state-changing route, and the fourth that spawns a plot agent to make a
 * commitment the board cannot make itself.
 *
 * **It is the sibling of `/api/reslice`, not a new mechanism.** Reslice takes a
 * plan with a tangled slice and asks `/plot-reslice` to slice it; this takes a
 * plan the board has already MEASURED complete — every non-deferred branch
 * merged — and asks `/plot-deliver` to make the DECISION to deliver it. Both are
 * SLUG-scoped, both refuse until a cheap mechanical precondition holds, and both
 * write none of the transition themselves.
 *
 * **Delivery is a DECISION, and this button is a person making it.** The domain
 * model is explicit (`docs/board-domain-model.md`): *every slice being complete
 * is a measurement; delivering is a decision. A measurement cannot make a
 * commitment.* The board bumps a fully-merged plan's card into Testing on its
 * own — that is the measurement — but flips no phase and writes no `Delivered:`
 * record. This route is the seam where the decision is made: it spawns
 * `/plot-deliver`, which verifies the merges once more and moves the plan. So
 * reaching Testing must never imply this was pressed, and this must never fire
 * automatically — which is why it is a click and not a consequence of the bump.
 *
 * **What the agent produces is a delivered plan, and the board writes NONE of
 * it.** `/plot-deliver` re-verifies every implementation PR is merged
 * (cross-repo aware), flips the phase to Delivered, fills the `Delivered:`
 * record and moves the plan's index symlink. This is the standing rule for board
 * writes: reuse the agent-spawn shape for a lifecycle act rather than inventing
 * the transition here. See `board-writes-wrap-scripts-or-are-licensed-repairs`.
 *
 * ## The shape is borrowed, not invented
 *
 * The guards are IMPORTED — `isSameOrigin`, the bounded body reader and
 * `SLUG_RE` from `dispatch.ts`, availability and the command sentinel from
 * `idea.ts` — for the reason every write route states: a second copy of a
 * security decision is a second place for it to be weakened. This spawns a
 * process on the machine the board runs on, so it is deliberately the same
 * shape as the six beside it and not a seventh one.
 */

/**
 * Whether the route will act, and why not — the answer the button needs BEFORE
 * it is clicked, and a WRAPPER over `ideaAvailability` rather than an alias.
 *
 * Delivering shares the idea BINDING — the same "spawn a plot agent on this
 * disk" authority, unavailable off localhost for the same reason — so the two
 * answer the same question today. But the repo's rule is one capability, one
 * flag: `approve.ts` records that a single flag answering several capabilities
 * is precisely how they diverge without anyone noticing. So this is its own
 * named export that DELEGATES, not a re-export that loses the name — the day
 * delivering needs a different precondition than idea, there is already a seam
 * to put it in.
 */
export function deliverAvailability(host: string): { available: boolean; reason: string } {
  return ideaAvailability(host);
}

/**
 * Where the deliver prompt is written inside the repo, and why it is a FILE.
 *
 * The same safety property `idea.ts` and `reslice.ts` document: `Idea command`
 * is a shell FRAGMENT run through `sh -c`, so anything interpolated into it is
 * shell source. The prompt travels as a file and its PATH travels in the
 * environment, so no part of the plan text ever becomes a shell word. Keyed by
 * slug so two clicks on two rows cannot overwrite each other's prompt, and so
 * the file left behind says which plan it was for.
 */
  // OUTSIDE THE REPO, beside the log and the state this command already keeps
  // there — see {@link agentLogDir} for the measurement that put them there.
export function deliverPromptPath(repoRoot: string, slug: string): string {
  return agentLogPath(repoRoot, 'deliver', slug, 'prompt');
}

/** Where the command's own words go — the neighbourhood `idea` established. */
export { deliverLogPath } from '@plot-pm/fleet/shared/action-log';
import { deliverLogPath } from '@plot-pm/fleet/shared/action-log';

/** Where the outcome is recorded, so a later GET can read it back. */
function deliverStatePath(repoRoot: string, slug: string): string {
  return agentLogPath(repoRoot, 'deliver', slug, 'state');
}

/** Why delivering a plan was refused — each sends the reader somewhere different. */
export type DeliverRefusal =
  /** The plan could not be found or its slices could not be read. */
  | 'plan-unreadable'
  /** The request names a `branch` this clone holds no `origin/<branch>` ref for. */
  | 'branch-not-on-origin'
  /**
   * The plan has an open (not merged, not deferred) branch, or no landed work at
   * all — so it is not deliverable. #350 kept this gate: `/plot-deliver` refuses
   * a plan whose implementation is not done, and this route must not weaken it.
   */
  | 'not-deliverable'
  /**
   * The fleet scan has not finished, so the board cannot say whether this plan
   * has landed. SEPARATE FROM `not-deliverable`, and the separation is the whole
   * point: that one sends a reader to their unfinished branch, this one sends
   * them back in five seconds. Conflating them told an operator on 2026-08-27
   * that a plan whose two PRs had merged the day before had a branch that had
   * not — and they went looking for it.
   */
  | 'scan-incomplete'
  /**
   * Every slice reads complete, and at least one branch is proven landed only
   * by a merge commit's subject: its ref is gone and neither the host nor the
   * PR index has confirmed its merge yet. A delivery rests on the host's
   * `mergedAt`, so it waits for that answer.
   */
  | 'merge-unconfirmed'
  /**
   * The plan is already `delivered` (or past it). The row that offers this
   * control never shows on such a plan — the card carries `deliverable` only
   * where the board auto-bumped it, never on a plan whose decision was already
   * made — so reaching here means the board and the plan file disagree, and
   * saying so is the only useful answer.
   */
  | 'already-delivered';

export interface DeliverOptions extends BuildBoardOptions {
  /** The interface the server bound to (`HOST`), verbatim. */
  host: string;
  port: number;
}

/**
 * The plan file a slug names, resolved the way `plot-approve.sh` resolves it.
 *
 * A PRIVATE copy of `transition.ts`'s `resolvePlanBySlug` rather than an import,
 * for the reason `reslice.ts` states about its own copy: that module does not
 * export it, and this route needs the same candidates in the same order (the
 * active index first, then the delivered index, then the date-prefixed file in
 * the plan directory — because a plan being delivered may already have moved)
 * so the slices it reads back belong to the file the delivering agent will act
 * on. Reaching across to export it there would edit a module another worker
 * owns; a short copy that agrees by construction is the smaller change.
 *
 * **Resolved to its REAL dated file, never a symlink's own path.** The active
 * and delivered candidates are symlinks named by the slug; their basename never
 * matches the dated basename the pulse reports plans by (issue #1280), so this
 * follows the link with `fs.realpathSync` before returning. The directory-scan
 * candidate is already the dated file and needs no such step.
 */
function resolvePlanBySlug(opts: BuildBoardOptions, slug: string): string | null {
  const repoRoot = opts.repoRoot;
  const planDir = readConfig(opts, 'Plan directory', 'docs/plans/');
  const activeDir = readConfig(opts, 'Active index', 'docs/plans/active/');
  const deliveredDir = readConfig(opts, 'Delivered index', 'docs/plans/delivered/');

  const active = path.join(repoRoot, activeDir, `${slug}.md`);
  if (fs.existsSync(active)) return fs.realpathSync(active);
  const delivered = path.join(repoRoot, deliveredDir, `${slug}.md`);
  if (fs.existsSync(delivered)) return fs.realpathSync(delivered);

  let entries: string[];
  try {
    entries = fs.readdirSync(path.join(repoRoot, planDir));
  } catch {
    return null;
  }
  const hit = entries.find((e) => e.endsWith(`${slug}.md`));
  return hit ? path.join(repoRoot, planDir, hit) : null;
}

/**
 * The ref reader for these options — the caller's, or this machine's.
 *
 * The same seam `board.ts`'s own `refsFor` opens, copied rather than imported
 * because that helper is not exported and this route already keeps its own
 * private copy of `resolvePlanBySlug` for the same reason.
 *
 * @param opts - where to read, and optionally what to read through.
 * @returns the injected reader, or one backed by git in `opts.repoRoot`.
 */
const refsFor = (opts: BuildBoardOptions): Refs =>
  opts.refs ?? refsGit({ repoRoot: opts.repoRoot, scriptDir: opts.scriptsDir });

/**
 * The plan's phase at `readRef`, or `null` when it cannot be read there.
 *
 * **Absence here is "cannot read," never "not delivered."** A `null` `readRef`
 * (the scan sent none), a `showFile` that fails (missing ref, missing file at
 * that ref, a git error), and a phase the real parser rejects all return `null`
 * — the exit code decides, never the emptiness of the content — so the caller
 * falls back to the working tree exactly as it did before this existed.
 *
 * The content is staged into a temp file under the plan's own basename before
 * parsing, matching `board.ts`'s staging for ref-read plan content: the one
 * parser of the plan format, `plot-plan-meta.sh`, takes a real file path and
 * cannot take a string.
 *
 * @param opts - where to read, and optionally what to read through.
 * @param readRef - the ref the pulse was read from, or `null`.
 * @param file - the plan's real (dated) file path, as resolved on disk; the
 *   ref path is built from the real paths of `file` and `opts.repoRoot`.
 * @returns the lowercased phase at `readRef`, or `null`.
 */
const phaseAtRef = async (
  opts: BuildBoardOptions,
  readRef: string | null,
  file: string,
): Promise<string | null> => {
  if (readRef === null) return null;
  // Both sides canonical: `file` may or may not be a realpath, and a symlinked
  // root (macOS `/var` → `/private/var`) otherwise yields a `../` path git cannot read.
  const relPath = path
    .relative(fs.realpathSync(opts.repoRoot), fs.realpathSync(file))
    .split(path.sep)
    .join('/');
  return phaseOfBlob(opts, readRef, relPath);
};

/**
 * The plan's phase in the file `relPath` at `ref`, or `null` when it cannot be
 * read there: a missing ref or file, a git error, or a phase the parser rejects.
 *
 * @param opts - where to read, and optionally what to read through.
 * @param ref - the revision to read at.
 * @param relPath - the plan file, relative to the repository root, `/`-separated.
 * @returns the lowercased phase, or `null`.
 */
const phaseOfBlob = async (opts: BuildBoardOptions, ref: string, relPath: string): Promise<string | null> => {
  const blob = await refsFor(opts).showFile(ref, relPath);
  if (!blob.ok || !blob.value) return null;
  let stageDir: string | null = null;
  try {
    stageDir = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-deliver-phase-'));
    const staged = path.join(stageDir, path.posix.basename(relPath));
    fs.writeFileSync(staged, blob.value, 'utf8');
    const answer = scriptsFor(opts).planMetaSync([staged], { maxBuffer: 8 * 1024 * 1024 });
    if (!answer.ok) return null;
    const line = answer.value.split('\n').map((l) => l.trim()).find(Boolean);
    if (!line) return null;
    const meta = PlanMetaSchema.parse(JSON.parse(line));
    return meta.phase.toLowerCase();
  } catch {
    return null;
  } finally {
    if (stageDir) fs.rmSync(stageDir, { recursive: true, force: true });
  }
};

/**
 * Whether a plan is deliverable, and if not, why — the precondition the route
 * rests on, and deliberately the same arithmetic `buildBoard` applies when it
 * auto-bumps a fully-merged plan's card into Testing.
 *
 * A discriminated verdict rather than a bare boolean, because the route owes
 * three different refusals to three different states, and the card that offers
 * the control is gated on the same distinction:
 *  - `not-found` — the slug resolves to no file, or its slices cannot be parsed.
 *  - `already-delivered` — the plan's own phase is `delivered` or past it; the
 *    decision was already made, and re-making it is not what the button does.
 *  - `not-merged` — a non-deferred branch has not merged, or the plan has no
 *    landed work at all. `allSlicesMerged`'s own `merged > 0` guard folds the
 *    empty case in here: a plan nobody built is not deliverable.
 *  - `scan-incomplete` — the scan did not finish, so the pulse holds only the
 *    plans that arrived before it was cut short. A FIFTH verdict rather than a
 *    fifth reason for `not-merged`, because the two need opposite responses: one
 *    says go finish the branch, this one says wait and ask again. Folding it in
 *    is the defect measured 2026-08-27, when a plan whose two PRs had merged the
 *    day before was told a branch of its had not.
 *  - `merge-unconfirmed` — every slice reads complete, and a branch is proven
 *    landed only by a merge commit's subject. The host's `mergedAt` decides a
 *    delivery, so this waits for the host or the PR index to confirm it.
 *  - `deliverable` — Development phase, every non-deferred branch merged. The
 *    exact card `buildBoard` moves into Testing and marks `deliverable`.
 *  - `branch-not-on-origin` — only with a `branch`: this clone holds no
 *    `origin/<branch>` ref.
 *
 * Read through `plot-plan-meta.sh`, the one parser that owns the plan format,
 * and against the SAME pulse the board renders from (`deliveryReadings().pulse`) — never
 * inferred, so this route and the card it gates agree by construction. Its own
 * pulse read rather than one threaded in, so a caller need not hold the cache;
 * the fleet's pulse is memoised, so the read is a lookup, not a scan.
 *
 * With a `branch`, see {@link deliverabilityOnBranch}.
 */
export type Deliverability =
  | { verdict: 'not-found' }
  | { verdict: 'already-delivered' }
  | { verdict: 'not-merged'; unmerged?: string[] }
  | { verdict: 'scan-incomplete' }
  | { verdict: 'merge-unconfirmed' }
  | { verdict: 'branch-not-on-origin' }
  | { verdict: 'deliverable'; file?: string };

/**
 * The plan file whose slug is `slug` on `origin/<branch>`, relative to the
 * repository root, or `null` where that tree holds none.
 *
 * @param opts - where to read, and optionally what to read through.
 * @param slug - the plan slug.
 * @param branch - the branch, without `origin/`.
 * @returns the file, or `null`.
 */
const planOnBranch = async (opts: BuildBoardOptions, slug: string, branch: string): Promise<string | null> => {
  const planDir = readConfig(opts, 'Plan directory', 'docs/plans/').replace(/\/+$/, '');
  const listed = await refsFor(opts).listBlobs(`origin/${branch}`, planDir);
  if (!listed.ok) return null;
  const hit = listed.value.find(
    (blob) => (blob.mode === '100644' || blob.mode === '100755') && path.posix.dirname(blob.path) === planDir && planSlug(blob.path) === slug,
  );
  return hit?.path ?? null;
};

/**
 * Whether a plan that lives on `branch` is deliverable there.
 *
 * The plan file and its phase are read at `origin/<branch>`. The pulse reads
 * plans on the default branch only, so it holds no reading of a plan that only
 * a sprint branch carries, and this answers no merge measurement: the merge
 * check is `plot-deliver.mjs --branch`'s own `branches-unmerged` refusal, which
 * asks the host for every slice before anything is written.
 *
 * @param opts - where to read, and optionally what to read through.
 * @param slug - the plan slug.
 * @param branch - the branch the delivery is recorded on, without `origin/`.
 * @returns `branch-not-on-origin`, `not-found`, `already-delivered`, or
 *   `deliverable` with the plan file relative to the repository root.
 */
export const deliverabilityOnBranch = async (opts: BuildBoardOptions, slug: string, branch: string): Promise<Deliverability> => {
  const held = await refsFor(opts).resolve(`refs/remotes/origin/${branch}`);
  if (!held.ok || held.value.trim() === '') return { verdict: 'branch-not-on-origin' };
  const file = await planOnBranch(opts, slug, branch);
  if (file === null) return { verdict: 'not-found' };
  const phase = await phaseOfBlob(opts, `origin/${branch}`, file);
  if (phase === null) return { verdict: 'not-found' };
  if (phase === 'delivered' || phase === 'released') return { verdict: 'already-delivered' };
  return { verdict: 'deliverable', file };
};

export async function deliverability(
  opts: BuildBoardOptions,
  slug: string,
  branch?: string,
  ports?: DeliverabilityPorts,
): Promise<Deliverability> {
  if (branch !== undefined) return deliverabilityOnBranch(opts, slug, branch);
  const file = resolvePlanBySlug(opts, slug);
  if (!file) return { verdict: 'not-found' };
  let meta;
  try {
    const answer = scriptsFor(opts).planMetaSync([file], { maxBuffer: 8 * 1024 * 1024 });
    if (!answer.ok) return { verdict: 'not-found' };
    const line = answer.value.split('\n').map((l) => l.trim()).find(Boolean);
    if (!line) return { verdict: 'not-found' };
    meta = PlanMetaSchema.parse(JSON.parse(line));
  } catch {
    return { verdict: 'not-found' };
  }
  // THE PULSE IS CHOSEN FIRST, so the phase check below reads the SAME world
  // the measurement does. `pulseFor` holds a fragment for most of every scan —
  // 18 to 37 s of each 5 s cadence — and a fragment makes the rule answer
  // `unknown`, which this route reports as `scan-incomplete`. Measured
  // 2026-09-30 (#1113): a plan whose every branch had merged was refused on 20
  // of 20 calls, one a minute, while `/api/fleet` read between scans reported
  // the same branch complete.
  //
  // `complete: true` beside the chosen pulse, because `deliveryPulse` returns
  // only a pulse a finished scan produced — the live one where its scan
  // finished, else the last that did and that named every branch this plan
  // names now. A null answer keeps `unknown`, and `scan-incomplete` then means
  // what the changelog says: no scan has finished, or the plan gained a slice
  // the last finished scan never reported.
  const delivery = deliveryReadings();
  const judging = deliveryPulse(meta, delivery.pulse(opts), delivery.pulseComplete(opts), delivery.lastCompletePulse(opts));
  // The plan's own phase decides `already-delivered` FIRST — a delivered plan
  // has every slice merged too, so the measurement alone would read it as
  // deliverable. `delivered`/`released` are the phases past Development where
  // the decision is already recorded.
  //
  // READ AT THE PULSE'S OWN `read_ref`, not at the working tree: a checkout
  // behind `origin` can hold a stale `Approved` while origin already shows
  // `Delivered` (issue #1280's second half). `phaseAtRef` answers `null` for
  // "cannot read" — no read ref, a failed `git show`, an unparseable result —
  // and ONLY then does this fall back to the working tree's own phase, which
  // is what every call made before this existed.
  const atRef = await phaseAtRef(opts, judging?.read_ref ?? null, file);
  const phase = atRef ?? meta.phase.toLowerCase();
  if (phase === 'delivered' || phase === 'released') return { verdict: 'already-delivered' };
  // Then the measurement, against the same pulse the board renders from, so the
  // route agrees with the card by construction.
  // FOUR ANSWERS FROM THE MEASUREMENT, mapped one-to-one onto verdicts.
  // `deliveryLanding` splits `allSlicesConfirmed`'s `unknown` into the scan not
  // having finished and a branch whose landing only a merge commit's subject
  // proves. Neither states that a branch is unmerged.
  //
  // CONFIRMED RATHER THAN MERGED, so this control does not offer a delivery
  // the re-gate behind it would refuse: `/plot-deliver` asks the host, where a
  // throttled answer counts as not merged. The wave gate still reads the
  // subject and still opens the next slice.
  //
  // WITH NO PULSE REGISTERED THE HOST DECIDES. The board registers no pulse
  // unless an extension supplies one, and a null pulse reads `scan-incomplete`.
  // The pulse side then reads `not-merged`, so the route asks the host for each
  // slice and `confirmedLanding` maps every host answer.
  const pulseLanding = pulseRegistered(delivery) ? deliveryLanding(meta, judging, judging !== null) : 'not-merged';
  // THE PULSE STAYS THE FIRST READING: a landed pulse costs no host call. Only
  // where it refuses on a merge does the route ask `deliverabilityOf`, which
  // asks the host, so a delivery follows the merge
  // rather than the next PR read and pulse (#3472). A host that cannot answer
  // is `merge-unconfirmed`; any other refusal without branch names keeps the
  // pulse's own answer.
  const asked = pulseLanding === 'not-merged' || pulseLanding === 'merge-unconfirmed';
  const estate = asked ? (ports ?? realEstate({ repoRoot: opts.repoRoot, scriptsDir: opts.scriptsDir })) : null;
  const host =
    estate === null
      ? null
      : await deliverabilityOf(
          { planStore: estate.planStore, host: estate.host, refs: estate.refs },
          slug,
          file,
        );
  const confirmed = confirmedLanding(pulseLanding, host);
  switch (confirmed.landing) {
    case 'merged':
      return { verdict: 'deliverable' };
    case 'scan-incomplete':
      return { verdict: 'scan-incomplete' };
    case 'merge-unconfirmed':
      return { verdict: 'merge-unconfirmed' };
    default:
      return confirmed.unmerged.length > 0
        ? { verdict: 'not-merged', unmerged: [...confirmed.unmerged] }
        : { verdict: 'not-merged' };
  }
}

/**
 * The prompt handed to the agent: deliver this plan — verify every
 * implementation PR is merged, then flip the phase and move the plan.
 *
 * Three instructions ride with it, and each answers a property this route rests
 * on:
 *
 * 1. **Verify, THEN deliver.** The board's Testing bump is a measurement the
 *    plan file does not record; `/plot-deliver` re-checks the merges for itself
 *    (cross-repo aware, #350's PR-by-branch match included) so nothing is
 *    delivered on a stale pulse. If a branch is not merged, STOP and say which —
 *    do not deliver a plan whose work is not done.
 *
 * 2. **Deliver, never release.** For features and bugs, delivering is not
 *    releasing: it flips Development → Delivered and stops. Cutting a version is
 *    `/plot-release`, a separate decision with a separate answer.
 *
 * 3. **Do the whole transition, or none of it.** Flip the phase, fill the
 *    `Delivered:` record AND move the index symlink together — a phase flip
 *    without the symlink move is the drift `plot-deliver-must-move-the-symlink-too`
 *    names, and it fails the reconcile gate.
 *
 * The plan is passed by PATH so the agent opens the real file, and the slug is
 * passed to `/plot-deliver` as its `$ARGUMENTS` so it acts on this plan.
 *
 * With a `branch`, `planFile` is the `origin/<branch>:<file>` spelling
 * `git show` reads, `$ARGUMENTS` carries `--branch <branch>`, and the prompt
 * names the `plot-deliver.sh --branch` call that records the delivery there.
 */
export function composeDeliverPrompt(input: { slug: string; planFile: string; branch?: string }): string {
  const { slug, planFile, branch } = input;
  const parts: string[] = [];

  if (branch === undefined) {
    parts.push(
      `/plot-deliver ${slug}`,
      '',
      `Read the plan at ${planFile}. The board has MEASURED this plan complete —`,
      'every non-deferred branch has merged — and bumped its card into Testing. That',
      'measurement is not the decision: delivering flips the phase and records it,',
      'and this is a person asking you to make that decision now.',
      '',
    );
  } else {
    parts.push(
      `/plot-deliver --branch ${branch} ${slug}`,
      '',
      `The plan lives on ${branch}: read it with \`git show ${planFile}\`. Record the delivery`,
      `there with \`../plot/scripts/plot-deliver.sh --branch ${branch} ${slug}\`, never on the`,
      'default branch. The board holds no measurement of this plan; this is a person',
      'asking you to make the delivery decision now.',
      '',
    );
  }

  parts.push(
    '## What this must do',
    '',
    '1. Verify, THEN deliver. Re-check that every implementation PR is merged —',
    '   across repos, and by matching merged PR heads to branch names where the',
    '   plan carries no `→ #N` annotation. The board bump reads a pulse that can',
    '   be stale; do not trust it. If any branch is not merged, STOP and name it',
    '   rather than delivering a plan whose work is not done.',
    '2. Deliver, never release. For a feature or a bug this flips the phase',
    '   Development → Delivered and stops there. Cutting a versioned release is',
    '   `/plot-release`, a separate decision — do not run it here.',
    '3. Do the whole transition or none of it: flip the phase, fill the',
    '   `Delivered:` record, AND move the plan\'s index symlink together. A phase',
    '   flip without the symlink move is drift that fails the reconcile gate.',
    '',
  );

  return parts.join('\n');
}

/**
 * What the board may say about a plan it asked to be delivered — the same four
 * states `IdeaState` carries, for the same reason, so the type is reused rather
 * than re-declared.
 */
export interface DeliverStatus {
  state: IdeaState;
  /** The command's own last words — empty while running and on success. */
  message: string;
  /** Where the full transcript is, for anything the row cannot hold. */
  log: string;
}

/** Read back what an earlier POST started. Never spawns, never blocks. */
export function deliverStatus(opts: BuildBoardOptions, slug: string): DeliverStatus {
  const log = deliverLogPath(opts.repoRoot, slug);
  const statePath = deliverStatePath(opts.repoRoot, slug);
  const { state, recorded } = readRunState(statePath, log);
  if (state !== 'failed') return { state, message: '', log };
  let text = '';
  try {
    text = fs.readFileSync(log, 'utf8');
  } catch {
    /* the log is gone; the exit code still stands */
  }
  return {
    state: 'failed',
    message: lastLines(text) || `the deliver command exited ${recorded}`,
    log,
  };
}

/**
 * The one fact this route reads from outside itself, injectable for test.
 *
 * `check` is how a slug's deliverability is read back; it defaults to
 * `deliverability`. Injecting it lets the tests assert the refusals —
 * not-deliverable, plan-unreadable, already-delivered — without standing up a
 * real plan estate, a real pulse and a real `/plot-deliver` run.
 */
/** The bundle the route starts where no `Idea command` is configured. */
export const DELIVER_BUNDLE = 'board/plot-deliver.mjs';

export interface DeliverDeps {
  /** The configured `Idea command`. */
  config?: (opts: BuildBoardOptions, key: string, fallback: string) => string;
  /** The plan's deliverability, or a refusal reason; `branch` is the request's, where it names one. */
  check?: (opts: BuildBoardOptions, slug: string, branch?: string) => Promise<Deliverability>;
  /** The ports the default `check` asks the PR index and the host through; defaults to the real estate. */
  ports?: DeliverabilityPorts;
  /** Starts `plot-deliver.mjs` where no `Idea command` exists; the board's `Scripts` where absent. */
  scripts?: Pick<Scripts, 'start'>;
}

/**
 * Handle `POST /api/deliver` — refuse, or write the prompt and spawn the agent
 * that delivers a fully-merged plan, or run `plot-deliver.mjs` where no
 * `Idea command` exists.
 *
 * Detached and answered 202 immediately, for the reason `/api/reslice`
 * documents: this server is single-threaded, and awaiting an agent would freeze
 * every viewer's board. The outcome is read back from the status route; and
 * because delivering moves the plan out of Testing, success is the card leaving
 * the column on the next refresh, which the board re-derives from git.
 *
 * ## What it refuses, and why each refusal exists
 *
 * | refusal | because |
 * |---|---|
 * | cross-origin | any page can POST to localhost; the binding cannot cover that |
 * | `plan-unreadable` | a plan whose slices cannot be read cannot be delivered; guessing would spawn an agent against an unknown plan |
 * | `not-deliverable` | #350's gate: a plan with an open branch is not deliverable, and this must not weaken it |
 * | `already-delivered` | the decision was already made; re-making it is not what the button does |
 * | malformed `branch` | the value reaches `plot-deliver.sh --branch`; a non-name or a flag is a caller bug |
 * | `branch-not-on-origin` | a delivery recorded on a branch needs that branch on origin, as `plot-deliver.mjs --branch` requires |
 *
 * An optional `branch` names the integration branch the delivery is recorded
 * on, as `plot-deliver.mjs --branch` takes it. The plan and its phase are then
 * read at `origin/<branch>` ({@link deliverabilityOnBranch}), and the prompt
 * hands the branch to `/plot-deliver`.
 */
export async function handleDeliver(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  opts: DeliverOptions,
  deps: DeliverDeps = {},
): Promise<void> {
  const readCfg = deps.config ?? readConfig;
  const readCheck = deps.check ?? ((o: BuildBoardOptions, s: string, b?: string) => deliverability(o, s, b, deps.ports));
  const json = (status: number, body: unknown) => {
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(body));
  };
  const refuse = (status: number, reason: DeliverRefusal, slug: string, detail: string) =>
    json(status, { ok: false, slug, reason, detail });

  // The same-origin gate, imported rather than reimplemented. The loopback gate
  // is enforced in the router for every write route at once — see
  // `write-gate.ts`. `deliverAvailability` still answers this control's
  // capability flag, which is the question the BUTTON asks before it is clicked.
  if (!isSameOrigin(req, opts.port)) {
    json(403, { error: 'cross-origin request refused' });
    return;
  }

  let body: unknown;
  try {
    body = await readJsonBody(req);
  } catch (err) {
    json(400, { error: err instanceof Error ? err.message : String(err) });
    return;
  }

  // THE SLUG IS THE WHOLE REQUEST. Nothing else a page supplies is read: the
  // plan is resolved from the slug and its text comes from the file on disk,
  // never from the caller. `SLUG_RE` bounds it to a plan slug — the same value
  // `plot-plan-meta.sh` will glob with — so a value that is not a slug is a
  // caller bug refused, not something to sanitize.
  const slug = (body as { slug?: unknown })?.slug;
  if (typeof slug !== 'string' || !SLUG_RE.test(slug)) {
    json(400, { error: 'slug must be a plan slug' });
    return;
  }
  // `BRANCH_RE` refuses an empty name and a leading `-`, the two names
  // `plot-deliver.mjs --branch` refuses, and every name that is not a ref.
  const named = bodyBranch(body);
  if (named === null) {
    json(400, { error: 'branch must be a branch name' });
    return;
  }
  const { branch } = named;

  // WHICH ARM RUNS. With a usable `Idea command` the route starts the
  // /plot-deliver skill; with none it runs `plot-deliver.mjs` itself. Both arms
  // stand behind the checks below. With no `Idea command` the merge check is
  // the only check, and the click delivers without the skill's verification.
  const usable = usableCommand(readCfg(opts, IDEA_COMMAND_KEY, ''));

  // THE PLAN MUST BE DELIVERABLE. Its slices are read from the file through the
  // one parser that owns the format, against the same pulse the board renders
  // from — never inferred — because delivering a plan whose work is not done is
  // exactly the gate #350 kept, and offering it on such a plan would spawn an
  // agent to refuse. The four verdicts map to three refusals and the happy path.
  const state = await readCheck(opts, slug, branch);
  if (state.verdict === 'branch-not-on-origin') {
    refuse(
      409,
      'branch-not-on-origin',
      slug,
      `branch \`${branch}\` does not exist on origin in this clone — nothing was written; check the name with \`git branch -r --list origin/${branch}\``,
    );
    return;
  }
  if (state.verdict === 'not-found') {
    refuse(
      409,
      'plan-unreadable',
      slug,
      `plan \`${slug}\` could not be found or its slices could not be read — refusing rather than delivering a plan whose shape is unknown`,
    );
    return;
  }
  if (state.verdict === 'already-delivered') {
    refuse(
      409,
      'already-delivered',
      slug,
      `plan \`${slug}\` is already delivered — the decision was made and the card is answered; the row offering this will go on the next refresh`,
    );
    return;
  }
  // NAMES THE SCAN, NOT THE BRANCHES. A reader told *a branch has not merged*
  // about a branch that merged goes looking for work that does not exist — which
  // is what happened on 2026-08-27. 409 like its neighbours: the request is fine
  // and the state is not, and this state clears on its own.
  if (state.verdict === 'scan-incomplete') {
    refuse(
      409,
      'scan-incomplete',
      slug,
      `the fleet scan has not finished, so the board cannot yet say whether plan \`${slug}\` has landed every branch — nothing is known to be unmerged; wait for the next pulse and try again`,
    );
    return;
  }
  // NAMES THE MISSING CONFIRMATION. The scan finished; what it lacks is the
  // host's answer for a branch whose ref is gone.
  if (state.verdict === 'merge-unconfirmed') {
    refuse(
      409,
      'merge-unconfirmed',
      slug,
      `every slice of plan \`${slug}\` reads complete, but a merge commit's subject is the only proof for at least one branch — neither the host nor the PR index has confirmed that merge yet, and a delivery waits for that answer; try again after the next PR read`,
    );
    return;
  }
  if (state.verdict === 'not-merged') {
    refuse(
      409,
      'not-deliverable',
      slug,
      state.unmerged !== undefined && state.unmerged.length > 0
        ? `plan \`${slug}\` has a branch the host reads open: ${state.unmerged.map((b) => `\`${b}\``).join(', ')} — a plan is deliverable only once every non-deferred branch has landed, and /plot-deliver would refuse it too`
        : `plan \`${slug}\` has a branch that is not merged — a plan is deliverable only once every non-deferred branch has landed, and /plot-deliver would refuse it too`,
    );
    return;
  }

  // With a branch, the file was read at `origin/<branch>` and is named the way
  // `git show` reads it; there is no working-tree file to resolve.
  const planFile = branch === undefined ? resolvePlanBySlug(opts, slug) : state.file === undefined ? null : `origin/${branch}:${state.file}`;
  // `readCheck` reported `deliverable`, so the plan resolved a moment ago; a null
  // here means it vanished between the two reads. Refuse rather than compose a
  // prompt that names no file.
  if (!planFile) {
    refuse(
      409,
      'plan-unreadable',
      slug,
      `plan \`${slug}\` could not be resolved to a file — refusing rather than delivering a plan that is not there`,
    );
    return;
  }

  const promptPath = deliverPromptPath(opts.repoRoot, slug);
  if (usable) {
    const prompt = composeDeliverPrompt(branch === undefined ? { slug, planFile } : { slug, planFile, branch });
    try {
      fs.mkdirSync(path.dirname(promptPath), { recursive: true });
      fs.writeFileSync(promptPath, prompt, 'utf8');
    } catch (err) {
      json(500, {
        error: `cannot write ${promptPath}: ${err instanceof Error ? err.message : String(err)}`,
      });
      return;
    }
  }

  const log = deliverLogPath(opts.repoRoot, slug);
  const statePath = deliverStatePath(opts.repoRoot, slug);
  try {
    // Truncated, not appended — this log is read back AS the answer, and an
    // appended one would show a previous attempt's error after a later success.
    // The same choice `reslice.ts` makes, for the same reason.
    // The run appends to it; this write is also the 500-on-unwritable-log check.
    fs.rmSync(statePath, { force: true });
    fs.writeFileSync(log, '', 'utf8');
  } catch (err) {
    json(500, { error: `cannot open ${log}: ${err instanceof Error ? err.message : String(err)}` });
    return;
  }

  // THE RECEIPT, BEFORE THE AGENT STARTS. This route spawns an agent rather
  // than the script, and that agent runs `plot-deliver.sh` itself — from the
  // repository root, inheriting these same plugin hooks, so its call reaches
  // `plot-controller-gate.sh` exactly as a master agent's does. The controller
  // authorised the action here; the receipt is what says so.
  recordActionReceipt(opts.repoRoot, 'deliver', slug);

  if (!usable) {
    // THE SCRIPT ARM: `plot-deliver.mjs` asks the host about every slice and
    // refuses an unmerged one itself. It starts with no `PLOT_UNATTENDED`, so it
    // runs as a person's delivery, under the receipt written above. The handle
    // stays referenced: the exit code is what the card waits for.
    let out: number;
    try {
      out = fs.openSync(log, 'a');
    } catch (err) {
      json(500, { error: `cannot open ${log}: ${err instanceof Error ? err.message : String(err)}` });
      return;
    }
    const onExit = (code: number | null, signal: NodeJS.Signals | null): void => {
      try {
        fs.writeFileSync(statePath, signal ? `signal ${signal}` : String(code ?? 1), 'utf8');
      } catch {
        /* the log is the record */
      }
    };
    const onError = (err: Error): void => {
      try {
        fs.appendFileSync(log, `\n${err.message}\n`, 'utf8');
        fs.writeFileSync(statePath, '1', 'utf8');
      } catch {
        /* nothing further to do */
      }
    };
    (deps.scripts ?? scriptsFor(opts)).start(
      DELIVER_BUNDLE,
      [...(branch === undefined ? [] : ['--branch', branch]), slug],
      { log: out, onExit, onError, env: { [MAIN_CHECKOUT_WRITER_ENV]: '1' } },
    );
    fs.closeSync(out);
    json(202, { ok: true, slug, ...(branch === undefined ? {} : { branch }), log });
    return;
  }

  try {
    markBoardRun(statePath, log);
  } catch (err) {
    json(500, { error: `cannot write ${statePath}: ${err instanceof Error ? err.message : String(err)}` });
    return;
  }
  await startBoardRun(opts, {
    role: 'deliver',
    fragmentKey: IDEA_COMMAND_KEY,
    readCfg,
    tree: opts.repoRoot,
    prompt: `Read ${promptPath} and follow it.`,
    env: {
      // THE DECLARATION, not a switch — the same one `reslice.ts` sets.
      // /plot-deliver unattended must STOP at a branch it cannot confirm
      // merged rather than delivering anyway; setting this makes a skipped
      // check name itself in the log rather than the agent improvising.
      PLOT_UNATTENDED: '1',
      // /plot-deliver commits a plan's `→ #<number>` annotation in the main
      // checkout by design, so the `main-checkout` gate allows this run.
      [MAIN_CHECKOUT_WRITER_ENV]: '1',
      // Reuses `PLOT_IDEA_PROMPT` because this IS the idea binding — the
      // same runner reads the same variable to find its prompt file.
      [IDEA_PROMPT_ENV]: promptPath,
      PLOT_PLAN_SLUG: slug,
    },
    logFile: log,
    statePath,
    detached: { alsoState: [] },
  });

  json(202, { ok: true, slug, ...(branch === undefined ? {} : { branch }), prompt: promptPath, log });
}
