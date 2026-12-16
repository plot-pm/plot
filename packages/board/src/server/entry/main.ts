import { readdirSync, readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { scriptsFor, primeAgentSettings, refsFor, hostFor, gateContractFor, type BuildBoardOptions } from '../board.ts';
import { estateFromEnv, realEstate } from '../estate.ts';
import { leaveBoardRunsToTheBoard } from '../board-run.ts';
import { gatherReadingsAndRelease } from '../release-claim.ts';
import { stateHomeAtSync } from '@plot-pm/domain/adapters/main-checkout';
import { stateHomeReadOf } from '@plot-pm/domain';
import { baseBranchIn, baseRepairIn, repairRecordIn, stateHomeFor } from '../state-home.ts';
import { endEntry } from '@plot-pm/domain/adapters/entry-exit';
import { CALLER_ENV, fleetdStartFile, prIndexFile, readFleetdHeartbeatSync, runLogFile, ticketPlanRecordStem } from '@plot-pm/domain/adapters';
import { deliveryMetrics, deliveryMetricsLines, lastIsoWeeks, planTransitionsOf, type PlanTransitions } from '@plot-pm/domain/rules/delivery-metrics';
import type { Host } from '@plot-pm/domain/ports/host';
import type { Refs } from '@plot-pm/domain/ports/refs';
import { hostTransportStatusLine } from '@plot-pm/domain/rules/host-transport';
import { trackerTransportStatusLine } from '@plot-pm/domain/rules/tracker-transport';
import { spawnerStatus, spawnerStatusText, spawnerStatusLines, bundleDriftDetected, bundleDriftText } from '@plot-pm/domain/rules/spawn-contract';
import { callerOf } from '@plot-pm/domain/workflows/decision';
import { askOnce, askOncePerEstate, newMemory, type Question } from './ask.ts';
import { handMergeAt, nameRepairPrAt, type HandMergeResult } from './merge.ts';
import type { RunLog } from '@plot-pm/domain/ports/run-log';
import { appendPersonLine, type PersonLine } from './person-line.ts';
import { readPlanLines } from '@plot-pm/fleet/shared/plan-lines';
import { releaseApproveAt } from './release-approve.ts';
import { holdWho, releaseHoldAt, releaseHoldLiftAt, releaseHoldPortsFor } from './release-hold.ts';
import { prHoldAt, prHoldLiftAt, prHoldPortsFor } from './pr-hold.ts';
import { routeDecide, routeDecidePortsFor } from './route-decide.ts';
import { ticketPlanRetryAt, ticketPlanRetryPortsFor } from './ticket-plan-retry.ts';
import { editHoldAt, editHoldLiftAt, editHoldPortsFor } from './edit-hold.ts';
import { handMergePortsFor } from './hand-merge-ports.ts';
import { finishContextFor, versionFinishContextFor } from './release-finish-ports.ts';
import { finishExitCode, finishRelease, finishReleaseVersion, releaseVersionArg } from './release-finish.ts';
import { recordActionReceipt } from '../action-receipt.ts';
import { planGateAnswer, planGateAskFrom } from './plangate.ts';
import { licensedSpike } from '@plot-pm/domain/rules/spike';
import { shapeDrift, type ShapeChange } from '@plot-pm/domain/rules/shape-drift';
import { shapeReadingFrom } from './shape-reading-from.ts';
import type { PlanStore } from '@plot-pm/domain/ports/plan-store';
import { deskLiveness, resolveManifestDirAsync } from '@plot-pm/fleet/shared/registry';
import { treesGit } from '@plot-pm/domain/adapters/trees/trees-git';
import { prIndexRowsOf } from '@plot-pm/fleet/shared/walk-index';
import { BRANCH_NAME_REUSED, indexMergedPr, mergedSliceWord, planDateOf, reusedSliceBranches } from '@plot-pm/domain/rules/known-pr';
import type { PrIndexRow } from '@plot-pm/domain/entities/pr-index';
import { firstRefRefusal } from '@plot-pm/domain/rules/reapable';
import { answered, failed, type PortResult } from '@plot-pm/domain';

/**
 * The `node` entry point a skill runs.
 *
 * ```
 * node skills/plot/scripts/board/plot-ask.mjs board
 * node skills/plot/scripts/board/plot-ask.mjs fleet
 * node skills/plot/scripts/board/plot-ask.mjs deliverable <slug> <plan-file>
 * node skills/plot/scripts/board/plot-ask.mjs release-claim <branch>
 * node skills/plot/scripts/board/plot-ask.mjs merge <pr> <sha>
 * node skills/plot/scripts/board/plot-ask.mjs release-approve <pr> <sha>
 * node skills/plot/scripts/board/plot-ask.mjs release-finish <version>
 * node skills/plot/scripts/board/plot-ask.mjs repair-pr <pr>
 * node skills/plot/scripts/board/plot-ask.mjs release-hold <sha> [--who <name>]
 * node skills/plot/scripts/board/plot-ask.mjs release-hold-lift <sha> [--who <name>]
 * node skills/plot/scripts/board/plot-ask.mjs pr-hold <pr> [--reason <text>] [--who <name>]
 * node skills/plot/scripts/board/plot-ask.mjs pr-hold-lift <pr> [--who <name>]
 * node skills/plot/scripts/board/plot-ask.mjs route-decide <pr> <sha> accept|fixer [--who <name>]
 * node skills/plot/scripts/board/plot-ask.mjs ticket-plan-retry <key> [--who <name>]
 * node skills/plot/scripts/board/plot-ask.mjs edit-hold <branch> [--reason <text>] [--who <name>]
 * node skills/plot/scripts/board/plot-ask.mjs edit-hold-lift <branch> [--who <name>]
 * node skills/plot/scripts/board/plot-ask.mjs spike <slug> [<plan-file>]
 * node skills/plot/scripts/board/plot-ask.mjs spawner [pid] [--lines]
 * node skills/plot/scripts/board/plot-ask.mjs desk-states <desk>...   (a third field names a merged branch)
 * node skills/plot/scripts/board/plot-ask.mjs desk-quiet <desk>...
 * node skills/plot/scripts/board/plot-ask.mjs metrics [--weeks N]
 * <GET /api/board body> | node skills/plot/scripts/board/plot-ask.mjs spawner --from-board [--lines]
 * <plan-meta JSON> | node skills/plot/scripts/board/plot-ask.mjs plangate --slug <slug> --default-branch <main> [--source <text>] [--ref-resolved] [--allow-local]
 * ```
 *
 * **`release-claim` is a WRITE, not a `Question`.** The three questions above
 * answer `Board | Fleet | DeliverabilityAnswer` through `askOnce`'s ternary;
 * this one runs {@link gatherReadingsAndRelease} — the SAME function
 * `POST /api/release-claim` calls — directly, so there is exactly one
 * computation of "is this branch releasable" reached from two callers. It does
 * not join `Question`/`askOnce`: that machinery is built around read-only
 * answers with no action to perform, and widening it for one write would make
 * it the general action dispatcher the plan this implements explicitly rules
 * out.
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
 * **`repair-pr` IS A WRITE OF THE SAME SHAPE.** It records a PR as the repair
 * PR of the open red episode on `.plot/state/repair-record.json`, through
 * {@link nameRepairPrAt}, and prints one JSON line; it exits 0 when the record
 * names the PR and 1 on a refusal. A person runs it: `PLOT_UNATTENDED=1` maps
 * to the `unattended` caller, which refuses before any read.
 *
 * **`release-hold` and `release-hold-lift` ARE WRITES OF THE SAME SHAPE.** They
 * write the person hold of the open release PR into the default branch to
 * `.plot/state/release-hold-person.json`, through {@link releaseHoldAt} and
 * {@link releaseHoldLiftAt}, and print one JSON line; each exits 0 on a write
 * and 1 on a refusal. `PLOT_UNATTENDED=1` refuses before any read.
 *
 * **`pr-hold` and `pr-hold-lift` ARE WRITES OF THE SAME SHAPE.** They write a
 * person's hold of one PR to `.plot/state/pr-hold/<pr>.json`, through
 * {@link prHoldAt} and {@link prHoldLiftAt}, and print one JSON line; each
 * exits 0 on a write, 1 on a refusal and 2 on a usage error.
 * `PLOT_UNATTENDED=1` refuses before any read.
 *
 * **`route-decide` writes a person's decision on a HIGH held as
 * `route-next-sprint`** to `.plot/state/route-decision/<pr>.json`, through
 * {@link routeDecide}: `accept` takes the head's ticket as its answer, and
 * `fixer` starts the fixer on the head. It prints one JSON line and exits 0 on
 * a write, 1 on a refusal and 2 on a usage error. `PLOT_UNATTENDED=1` refuses
 * before any read.
 *
 * **`ticket-plan-retry` marks one ticket's plan-run start record** under
 * `.plot/state/ticket-plans/` with a person's `retry`, through
 * {@link ticketPlanRetryAt}, so fleetd's next ticket-plan pass starts the run
 * once more. It prints one JSON line and exits 0 on a write, 1 on a refusal and
 * 2 on a usage error. `PLOT_UNATTENDED=1` refuses before any read.
 *
 * **`edit-hold` and `edit-hold-lift` ARE WRITES OF THE SAME SHAPE.** They write
 * a person's hold of one branch for a hand edit under `.plot/state/edit-hold/`,
 * through {@link editHoldAt} and {@link editHoldLiftAt}; the lift also removes
 * the branch's amendment record. Each prints one JSON line and exits 0 on a
 * write, 1 on a refusal and 2 on a usage error. `PLOT_UNATTENDED=1` refuses
 * before any read.
 *
 * **A landed `merge`, `pr-hold`, `pr-hold-lift`, `route-decide`, `edit-hold`,
 * `edit-hold-lift`, `release-hold` or `release-hold-lift` appends one `person`
 * run-log line**, `merge: #<pr>`, `pr-hold: #<pr>`, `pr-hold-lift: #<pr>`,
 * `route-decide: #<pr> <decision>`, `edit-hold: <branch>`,
 * `edit-hold-lift: <branch>`, `release-hold: <head>` or
 * `release-hold-lift: <head>`. A merge also keeps
 * its `merged by hand` line, so it appends two. A refusal appends none, and a
 * failed append is reported on stderr and leaves the exit code unchanged.
 *
 * **`spike` answers one line of words, not JSON.** It reads a plan through the
 * plan store and answers `licensedSpike` over that one record: `licensed <branch> <date>`
 * exits 0, `unlicensed <reason> <date or ->` exits 1, and `unaskable <why>`
 * exits 2 where no plan file matches the slug or the file does not parse as a
 * plan. `<plan-file>` names the file to read instead of the configured plan
 * directory's, for a caller that parsed a plan from another commit.
 *
 * **`metrics` prints a table of words, not JSON.** One header line and one
 * line per ISO week, oldest first, from {@link deliveryMetricsLines}: the plan
 * files on `origin/<default branch>` and the PR index's MERGED rows, over the
 * last `N` weeks (8 by default). It asks no host. An index that is missing,
 * unparseable or of another version prints `unread` in the merged column.
 * Exit 0 prints the table, 2 is a usage error or a plan directory git cannot
 * list, which prints `unaskable plans-unread`.
 *
 * The other answers go to stdout as JSON and nothing else does. Diagnostics go to
 * stderr, so a caller can pipe stdout into a parser the way
 * `plot-sprint-candidates.sh` does — the precedent the plan cites, and the same
 * reason it gives: node is already required to run the board and every test
 * suite.
 */

/**
 * Reads the `--flag <value>` pairs after a PR hold verb's PR number.
 *
 * @param rest - the arguments after the PR number.
 * @param allowed - the flags the verb takes.
 * @returns each flag's value, or `null` for an unknown or repeated flag, or a flag with no value.
 */
const prHoldFlags = (rest: readonly string[], allowed: readonly string[]): Record<string, string> | null => {
  const flags: Record<string, string> = {};
  for (let i = 0; i < rest.length; i += 2) {
    const flag = rest[i] ?? '';
    const value = rest[i + 1];
    if (!allowed.includes(flag) || flag in flags || value === undefined || value === '') return null;
    flags[flag] = value;
  }
  return flags;
};

/** Where the plot helper scripts sit, relative to this artifact. */
const scriptsDirFor = (here: string): string =>
  process.env.PLOT_SCRIPTS_DIR ?? path.resolve(here, '..');

/**
 * The configured plan directory, read the way every other helper reads config.
 *
 * Through the `Scripts` port rather than a second parser: the key has a default
 * and an override, and a duplicate reader is how the two drift. A repo that
 * cannot be asked falls back to the same default the script does.
 */
const planDirFor = (opts: BuildBoardOptions): string => {
  const answer = scriptsFor(opts).configSync('Plan directory', 'docs/plans/');
  if (!answer.ok) return 'docs/plans';
  return (answer.value.trim() || 'docs/plans/').replace(/\/$/, '');
};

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
 * slice also names. A name holds where the PR index settles it as merged, or
 * else where the host answers `merged`. Each line is tab-separated:
 * `branch-name-reused`, the branch, the holding plan file, the other plan
 * files joined by `,`, and the merged PR as `#<n>`, `-` where only the host
 * answered and gave no number, or `unaskable` where the host could not answer.
 * A name the host answers as not merged prints no line.
 *
 * @param plans - the plan store to list and read.
 * @param rows - reads the PR index rows; empty where no store is held.
 * @param prMerged - asks the host whether a PR under the branch merged.
 * @returns the lines and the exit code: 0 with zero or more lines, or 2 with
 *   `unaskable plans-unread` where the plans could not be listed or read.
 */
export const branchReuseAnswerOf = async (
  plans: Pick<PlanStore, 'listPlans' | 'readPlans'>,
  rows: () => Promise<readonly PrIndexRow[]>,
  prMerged: Host['prMerged'],
): Promise<{ lines: string[]; code: number }> => {
  const files = await plans.listPlans();
  const records = files.ok ? await plans.readPlans(files.value) : null;
  if (records === null || !records.ok) return { lines: ['unaskable plans-unread'], code: 2 };
  const reused = reusedSliceBranches(records.value);
  if (reused.length === 0) return { lines: [], code: 0 };
  const held = await rows();
  const answers = new Map<string, string | null>();
  const prOf = async (branch: string): Promise<string | null> => {
    const known = answers.get(branch);
    if (known !== undefined) return known;
    const indexed = indexMergedPr(held, branch);
    let answer: string | null;
    if (indexed !== null) answer = `#${indexed}`;
    else {
      const asked = await prMerged(branch);
      answer = !asked.ok || asked.value === 'unknown' ? 'unaskable' : asked.value === 'merged' ? '-' : null;
    }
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

/**
 * The `shape-drift` answer line and exit code for one plan.
 *
 * Reads the plan and its panel directory at the commit that first wrote the
 * plan's `Approved:` line and at `origin/<default branch>`, each from its own
 * one tree, and compares the two readings with {@link shapeDrift}.
 *
 * @param refs - the repository's refs port.
 * @param planDir - the configured plan directory, relative to the root.
 * @param slug - the plan's slug.
 * @returns the line and the exit code: `clean`, `drift <changes>` and
 *   `no-reading` (also `no-reading not-approved` for a plan with no
 *   `Approved:` value) exit 0; `unaskable <why>` exits 2 where git could not
 *   read the default branch, the plan, its history or its panel directory.
 */
export const shapeDriftAnswerOf = async (refs: Refs, planDir: string, slug: string): Promise<{ line: string; code: number }> => {
  const branch = await refs.defaultBranch();
  if (!branch.ok || branch.value.trim() === '') return { line: 'unaskable default-branch-unread', code: 2 };
  const head = `origin/${branch.value.trim()}`;
  const listed = await refs.listBlobs(head, planDir);
  if (!listed.ok) return { line: 'unaskable plans-unread', code: 2 };
  const file = listed.value
    .map((blob) => blob.path)
    .find((p) => {
      const name = path.posix.basename(p);
      return path.posix.dirname(p) === planDir && (name === `${slug}.md` || (/^\d{4}-\d{2}-\d{2}-/.test(name) && name.slice(11) === `${slug}.md`));
    });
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

/** The number of weeks `metrics` prints when `--weeks` is not given. */
export const METRICS_DEFAULT_WEEKS = 8;

/**
 * The week count `metrics` was asked for.
 *
 * @param args - the arguments after `metrics`.
 * @returns the count, or null where the arguments are not `[]` or `--weeks <1-9999>`.
 */
export const metricsWeeksArg = (args: readonly string[]): number | null => {
  if (args.length === 0) return METRICS_DEFAULT_WEEKS;
  if (args.length === 2 && args[0] === '--weeks' && /^[1-9]\d{0,3}$/.test(args[1])) return Number(args[1]);
  return null;
};

/**
 * The transition records of every plan file directly in the plan directory on
 * `origin/<default branch>`, read in one listing and one batch read.
 *
 * @param refs - the repository's refs port.
 * @param planDir - the configured plan directory, relative to the root.
 * @returns the records, or null where the default branch or its plan directory cannot be read.
 */
export const defaultBranchPlans = async (refs: Refs, planDir: string): Promise<PlanTransitions[] | null> => {
  const branch = await refs.defaultBranch();
  if (!branch.ok || branch.value.trim() === '') return null;
  const listed = await refs.listBlobs(`origin/${branch.value.trim()}`, planDir);
  if (!listed.ok) return null;
  const files = listed.value.filter(
    (blob) => (blob.mode === '100644' || blob.mode === '100755') && path.posix.dirname(blob.path) === planDir && blob.path.endsWith('.md'),
  );
  if (files.length === 0) return [];
  const read = await refs.readBlobs(files.map((blob) => blob.sha));
  if (!read.ok) return null;
  return files.flatMap((blob) => {
    const text = read.value.get(blob.sha);
    return text === undefined ? [] : [planTransitionsOf(text)];
  });
};

/**
 * The `mergedAt` of every MERGED row in this repository's PR index.
 *
 * The connector is the git host's backend word, which `plot-host.sh backend`
 * reads from config and the remote URL without a network call.
 *
 * @param host - the git host port, asked only for its backend word.
 * @param repoRoot - the checkout whose common git dir holds the index.
 * @returns the timestamps, or null where the backend, the file or its version cannot be read.
 */
export const indexMergedAt = async (host: Host, repoRoot: string): Promise<string[] | null> => {
  const backend = await host.backend();
  if (!backend.ok) return null;
  const held = await prIndexFile({ cwd: repoRoot }).read(backend.value);
  if (!held.ok || held.value === null) return null;
  return held.value.rows.flatMap((row) => (row.state === 'MERGED' && row.mergedAt !== undefined ? [row.mergedAt] : []));
};

/**
 * The merged word of each desk's branch, read from the PR index and never from the host.
 *
 * @param desks - the desk paths, in order.
 * @param branchOf - reads a desk's checked-out branch.
 * @param rows - reads the PR index's rows; empty where no store is held or it cannot be read.
 * @returns one word per desk, in order: {@link mergedSliceWord} where {@link indexMergedPr}
 *   settles the desk's branch, `''` for a detached desk, an unread branch and every branch the index does not settle.
 */
export const deskMergedWords = async (
  desks: readonly string[],
  branchOf: (desk: string) => Promise<PortResult<string>>,
  rows: () => Promise<readonly PrIndexRow[]>,
): Promise<string[]> => {
  if (desks.length === 0) return [];
  const held = await rows();
  const branches = await Promise.all(desks.map(branchOf));
  return branches.map((branch) => {
    const pr = branch.ok ? indexMergedPr(held, branch.value) : null;
    return pr === null ? '' : mergedSliceWord(pr);
  });
};

/** Everything the entry point needs, assembled from the environment. */
export interface EntryContext {
  opts: BuildBoardOptions;
  planDir: string;
}

/**
 * Assemble the context this process runs in.
 *
 * The same two environment variables the board reads, so a caller that can
 * point the board at a repo can point this at the same one.
 *
 * @param here the directory this artifact sits in
 * @returns the estate options and the configured plan directory
 */
export const contextFrom = (here: string): EntryContext => {
  const repoRoot = process.env.PLOT_REPO_ROOT ?? process.cwd();
  const opts: BuildBoardOptions = {
    repoRoot,
    scriptsDir: scriptsDirFor(here),
    // The four state files live under the main checkout, also from a linked worktree.
    stateHome: stateHomeAtSync(repoRoot),
  };
  return { opts, planDir: planDirFor(opts) };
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
 * Appends the run-log line for a merge a person ran with `plot-ask.mjs merge`.
 *
 * The line is step `merge`, outcome `merged by hand`, with the PR, the pinned
 * head, the head branch and the plan that names the branch. It names no person.
 *
 * @param result - the landed merge.
 * @param log - the run log to append to.
 * @param planOf - the plan file name (without `.md`) naming a branch; `''` where
 *   none does. A rejection names no plan.
 * @param now - the merge time, epoch milliseconds.
 * @returns whether the append succeeded; never rejects.
 */
export const appendHandMergeLine = async (
  result: Extract<HandMergeResult, { merged: true }>,
  log: RunLog,
  planOf: (branch: string) => Promise<string>,
  now: () => number = Date.now,
): Promise<boolean> => {
  const at = new Date(now()).toISOString();
  const plan = result.branch === '' ? '' : await planOf(result.branch).catch(() => '');
  try {
    const appended = await log.append({
      plan,
      branch: result.branch,
      pr: String(result.pr),
      head: result.sha,
      step: 'merge',
      outcome: 'merged by hand',
      at,
    });
    return appended.ok;
  } catch {
    return false;
  }
};

/**
 * Appends the `person` line for a hold or lift that landed, and reports a
 * failed append on stderr; the act's exit code does not change.
 *
 * @param repoRoot - the repository whose run log takes the line.
 * @param command - the `plot-ask.mjs` command, for the stderr report.
 * @param line - the act, its detail and the fields it knows.
 * @returns once the append was tried; never rejects.
 */
const appendHoldLine = async (repoRoot: string, command: string, line: PersonLine): Promise<void> => {
  if (!(await appendPersonLine(runLogFile({ cwd: repoRoot }), line))) {
    process.stderr.write(`plot-ask: ${command}: the act landed, but could not append its person line to the run log\n`);
  }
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

  if (argv[0] === 'release-claim') {
    const branch = argv[1];
    if (!branch) {
      process.stderr.write('usage: plot-ask.mjs release-claim <branch>\n');
      return 2;
    }
    const { opts } = contextFrom(here);
    const { result } = await gatherReadingsAndRelease(branch, {
      repoRoot: opts.repoRoot,
      scriptDir: opts.scriptsDir,
    });
    write(`${JSON.stringify(result)}\n`);
    return 0;
  }

  if (argv[0] === 'merge') {
    const [, pr, sha] = argv;
    if (!pr || !sha || !/^[0-9]+$/.test(pr) || !/^[0-9a-f]{7,40}$/i.test(sha)) {
      process.stderr.write('usage: plot-ask.mjs merge <pr> <sha>\n');
      return 2;
    }
    const { opts } = contextFrom(here);
    const result = await handMergeAt(await handMergePortsFor(opts), Number(pr), sha);
    write(`${JSON.stringify(result)}\n`);
    if (!result.merged) return 1;
    // THE MERGE HAS LANDED: a failed append is reported and never changes the exit code.
    // The plan is read once: the `merge` line and the `person` line name the same plan.
    let planRead: Promise<string> | undefined;
    const planOf = (branch: string): Promise<string> =>
      (planRead ??= readPlanLines(estateFromEnv(opts).planStore).then((plans) => plans?.get(branch)?.plan ?? ''));
    const log = runLogFile({ cwd: opts.repoRoot });
    if (!(await appendHandMergeLine(result, log, planOf))) {
      process.stderr.write(`plot-ask: merge: PR #${pr} merged, but could not append its line to the run log\n`);
    }
    const plan = result.branch === '' ? '' : await planOf(result.branch).catch(() => '');
    const person = { act: 'merge', detail: `#${result.pr}`, plan, branch: result.branch, pr: String(result.pr), head: result.sha } as const;
    if (!(await appendPersonLine(log, person))) {
      process.stderr.write(`plot-ask: merge: PR #${pr} merged, but could not append its person line to the run log\n`);
    }
    return 0;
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

  if (argv[0] === 'release-hold' || argv[0] === 'release-hold-lift') {
    const [act, sha, flag, name] = argv;
    const whoOk = argv.length === 2 || (argv.length === 4 && flag === '--who' && name !== undefined && name !== '');
    if (!sha || !/^[0-9a-f]{7,40}$/i.test(sha) || !whoOk) {
      process.stderr.write(`usage: plot-ask.mjs ${act} <sha> [--who <name>]\n`);
      return 2;
    }
    const { opts } = contextFrom(here);
    const ports = await releaseHoldPortsFor(opts, callerOf({ unattended: process.env.PLOT_UNATTENDED === '1' }), holdWho(name));
    const result = act === 'release-hold' ? await releaseHoldAt(ports, sha) : await releaseHoldLiftAt(ports, sha);
    write(`${JSON.stringify(result)}\n`);
    if (result.ok && result.act === 'hold') {
      await appendHoldLine(opts.repoRoot, act, { act: 'release-hold', detail: result.head, pr: String(result.pr), head: result.head });
    }
    if (result.ok && result.act === 'lift') {
      await appendHoldLine(opts.repoRoot, act, { act: 'release-hold-lift', detail: result.head, pr: String(result.pr), head: result.head });
    }
    return result.ok ? 0 : 1;
  }

  if (argv[0] === 'pr-hold' || argv[0] === 'pr-hold-lift') {
    const [act, pr] = argv;
    const flags = prHoldFlags(argv.slice(2), act === 'pr-hold' ? ['--reason', '--who'] : ['--who']);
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
    if (result.ok && result.act === 'hold') {
      await appendHoldLine(opts.repoRoot, act, { act: 'pr-hold', detail: `#${result.pr}`, pr: String(result.pr) });
    }
    if (result.ok && result.act === 'lift') {
      await appendHoldLine(opts.repoRoot, act, { act: 'pr-hold-lift', detail: `#${result.pr}`, pr: String(result.pr) });
    }
    return result.ok ? 0 : 1;
  }

  if (argv[0] === 'route-decide') {
    const [, pr, sha, decision] = argv;
    const flags = prHoldFlags(argv.slice(4), ['--who']);
    if (!pr || !/^[1-9][0-9]*$/.test(pr) || !sha || (decision !== 'accept' && decision !== 'fixer') || flags === null) {
      process.stderr.write('usage: plot-ask.mjs route-decide <pr> <sha> accept|fixer [--who <name>]\n');
      return 2;
    }
    const { opts } = contextFrom(here);
    const ports = routeDecidePortsFor(opts, callerOf({ unattended: process.env.PLOT_UNATTENDED === '1' }), holdWho(flags['--who']));
    const result = await routeDecide(ports, Number(pr), sha, decision);
    write(`${JSON.stringify(result)}\n`);
    if (result.ok) {
      await appendHoldLine(opts.repoRoot, 'route-decide', { act: 'route-decide', detail: `#${result.pr} ${result.decision}`, pr: String(result.pr), head: result.head });
    }
    return result.ok ? 0 : 1;
  }

  if (argv[0] === 'ticket-plan-retry') {
    const [, key] = argv;
    const flags = prHoldFlags(argv.slice(2), ['--who']);
    if (!key || ticketPlanRecordStem(key) === null || flags === null) {
      process.stderr.write('usage: plot-ask.mjs ticket-plan-retry <key> [--who <name>]\n');
      return 2;
    }
    const { opts } = contextFrom(here);
    const ports = ticketPlanRetryPortsFor(opts, callerOf({ unattended: process.env.PLOT_UNATTENDED === '1' }), holdWho(flags['--who']));
    const result = await ticketPlanRetryAt(ports, key);
    write(`${JSON.stringify(result)}\n`);
    return result.ok ? 0 : 1;
  }

  if (argv[0] === 'edit-hold' || argv[0] === 'edit-hold-lift') {
    const [act, branch] = argv;
    const flags = prHoldFlags(argv.slice(2), act === 'edit-hold' ? ['--reason', '--who'] : ['--who']);
    if (!branch || !/^[^-\s]\S*$/.test(branch) || flags === null) {
      process.stderr.write(act === 'edit-hold'
        ? 'usage: plot-ask.mjs edit-hold <branch> [--reason <text>] [--who <name>]\n'
        : 'usage: plot-ask.mjs edit-hold-lift <branch> [--who <name>]\n');
      return 2;
    }
    const { opts } = contextFrom(here);
    const ports = editHoldPortsFor(opts, callerOf({ unattended: process.env.PLOT_UNATTENDED === '1' }), holdWho(flags['--who']));
    const result = act === 'edit-hold' ? await editHoldAt(ports, branch, flags['--reason'] ?? '') : await editHoldLiftAt(ports, branch);
    write(`${JSON.stringify(result)}\n`);
    if (result.ok && result.act === 'hold') {
      await appendHoldLine(opts.repoRoot, act, { act: 'edit-hold', detail: result.branch, branch: result.branch });
    }
    if (result.ok && result.act === 'lift') {
      await appendHoldLine(opts.repoRoot, act, { act: 'edit-hold-lift', detail: result.branch, branch: result.branch });
    }
    return result.ok ? 0 : 1;
  }

  if (argv[0] === 'repair-pr') {
    const [, pr] = argv;
    if (!pr || !/^[0-9]+$/.test(pr) || argv.length > 2) {
      process.stderr.write('usage: plot-ask.mjs repair-pr <pr>\n');
      return 2;
    }
    const { opts } = contextFrom(here);
    // The real estate, as for `merge`: the record names a PR that `merge` admits on the real host.
    const estate = realEstate(opts);
    const home = stateHomeFor(opts);
    const result = await nameRepairPrAt(
      {
        host: estate.host,
        refs: estate.refs,
        defaultBranch: estate.defaultBranch,
        repair: repairRecordIn(home),
        baseBranch: (base) => baseBranchIn(home, base),
        baseRepair: (base) => baseRepairIn(home, base),
        stateHome: stateHomeReadOf(home),
        caller: callerOf({ unattended: process.env.PLOT_UNATTENDED === '1' }),
      },
      Number(pr),
    );
    write(`${JSON.stringify(result)}\n`);
    return result.named ? 0 : 1;
  }

  if (argv[0] === 'metrics') {
    const weeks = metricsWeeksArg(argv.slice(1));
    if (weeks === null) {
      process.stderr.write('usage: plot-ask.mjs metrics [--weeks N]\n');
      return 2;
    }
    const { opts, planDir } = contextFrom(here);
    const plans = await defaultBranchPlans(refsFor(opts), planDir);
    if (plans === null) {
      write('unaskable plans-unread\n');
      return 2;
    }
    const merged = await indexMergedAt(hostFor(opts), opts.repoRoot);
    for (const line of deliveryMetricsLines(deliveryMetrics(plans, merged, lastIsoWeeks(Date.now(), weeks)))) write(`${line}\n`);
    return 0;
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
      prIndexRowsOf(host, prIndexFile({ cwd: opts.repoRoot })),
      (branch) => host.prMerged(branch),
    );
    for (const line of report ? branchReuseReportOf({ lines, code }) : lines) write(`${line}\n`);
    return report ? 0 : code;
  }

  if (argv[0] === 'shape-drift') {
    const [, slug] = argv;
    if (!slug || !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(slug) || argv.length > 2) {
      process.stderr.write('usage: plot-ask.mjs shape-drift <slug>\n');
      return 2;
    }
    const { opts, planDir } = contextFrom(here);
    const { line, code } = await shapeDriftAnswerOf(refsFor(opts), planDir, slug);
    write(`${line}\n`);
    return code;
  }

  if (argv[0] === 'spawner' && argv[1] === '--from-board') {
    // The board's OWN spawn contract, reported through `/api/board` rather
    // than `fleetd-start.json` — `plot-boardctl.sh --status` is the one
    // caller, and it already fetched that body for `served=`/`answers:`
    // above. It pipes the whole body in, and this mode reads its
    // `spawnContract` object: ONE fetch is also the source for this line, and
    // no JSON is parsed in shell.
    //
    // `--lines` prints the finished, indented `--status` lines, and nothing
    // for a body with no `spawnContract` (a board built before #2728).
    //
    // There is no independent process to compare a pid against — the board's
    // own reply IS proof it is the process running right now — so this uses
    // the same sentinel pid the board's own `AgentList.tsx` uses for its
    // identical call (`WIRE_IDENTITY_PID`), never a real one.
    const raw = readFileSync(0, 'utf8');
    let parsed: { spawnContract: number; bundlePath: string; bundleHash: string | null; runningBundleHash: string | null; gateNumber: number | null; gatePath: string } | null = null;
    try {
      parsed = JSON.parse(raw)?.spawnContract ?? null;
    } catch {
      parsed = null;
    }
    const identity = parsed ? { pid: 1, spawnContract: parsed.spawnContract } : null;
    const verdict = spawnerStatus(identity, 1, parsed?.gateNumber ?? null);
    const drifted = parsed ? bundleDriftDetected(parsed.bundleHash, parsed.runningBundleHash) : false;
    if (argv.includes('--lines')) {
      if (parsed) write(spawnerStatusLines(verdict, drifted ? bundleDriftText('board', parsed.bundlePath, verdict) : null));
      return 0;
    }
    write(`${JSON.stringify({
      status: spawnerStatusText(verdict),
      verdict,
      bundlePath: parsed?.bundlePath ?? null,
      bundleDrift: drifted,
      bundleDriftText: drifted && parsed ? bundleDriftText('board', parsed.bundlePath, verdict) : null,
      gatePath: parsed?.gatePath ?? null,
      gateNumber: parsed?.gateNumber ?? null,
    })}\n`);
    return 0;
  }

  if (argv[0] === 'spawner') {
    // fleetd's own spawn contract against the gate's — #2728 (docs/plans/
    // 2026-10-26-a-board-or-fleetd-older-than.md). `plot-fleetctl.sh --status`
    // is the one caller; it has no gate/hash-resolution logic of its own and
    // never duplicates `spawnerStatus`/`bundleDriftDetected`.  REPORT ONLY:
    // this reads `fleetd-start.json` and a gate's answer and prints a verdict;
    // it starts, stops, kicks and reloads nothing.
    //
    // `argv[1]` is the LIVE pid the caller already observed (e.g.
    // `plot-fleetctl.sh`'s own `$sup_pid`, read straight from the supervisor).
    // Without it there is no independent process to compare the record
    // against, so the record's own pid is the only candidate — a caller that
    // omits it can never see `unknown` from a pid mismatch, only from a
    // missing record or an unanswered gate.
    //
    // `--lines` prints the finished, indented `--status` lines instead of JSON.
    const { opts } = contextFrom(here);
    const record = await fleetdStartFile({ cwd: opts.repoRoot }).read();
    const identity = record.ok && record.value ? { pid: record.value.pid, spawnContract: record.value.spawnContract } : null;
    const resolved = await gateContractFor(opts).resolve(opts.repoRoot);
    const gatePath = resolved.ok ? resolved.value.path : null;
    const answered = resolved.ok ? await gateContractFor(opts).spawnContract(resolved.value.path) : null;
    const gateAnswer = answered?.ok ? answered.value : null;
    const liveArg = argv[1] ? Number(argv[1]) : null;
    const runningPid = liveArg !== null && Number.isInteger(liveArg) ? liveArg : record.ok && record.value ? record.value.pid : -1;
    const verdict = spawnerStatus(identity, runningPid, gateAnswer);
    let runningHash: string | null = null;
    if (record.ok && record.value) {
      const hashed = refsFor(opts).hashFilesSync([record.value.bundlePath]);
      runningHash = hashed.ok ? hashed.value.get(record.value.bundlePath) ?? null : null;
    }
    const drifted = record.ok && record.value ? bundleDriftDetected(record.value.bundleHash, runningHash) : false;
    const driftText = drifted && record.ok && record.value ? bundleDriftText('fleetd', record.value.bundlePath, verdict) : null;
    if (argv.includes('--lines')) {
      // The transport fleetd published with its heartbeat: in-process or shell, and why.
      const home = stateHomeFor(opts);
      const beating = 'home' in home ? readFleetdHeartbeatSync(home.home) : null;
      write(spawnerStatusLines(verdict, driftText) + hostTransportStatusLine(beating?.hostTransport) + trackerTransportStatusLine(beating?.trackerTransport));
      return 0;
    }
    write(`${JSON.stringify({
      status: spawnerStatusText(verdict),
      verdict,
      bundlePath: record.ok && record.value ? record.value.bundlePath : null,
      bundleDrift: drifted,
      bundleDriftText: driftText,
      gatePath,
      gateNumber: gateAnswer,
    })}\n`);
    return 0;
  }

  if (argv[0] === 'desk-states') {
    // The board's state of each desk, for `plot-fleetctl.sh --status` to print
    // beside the shell's own: one line `<desk>\t<state>` per argument, in
    // order, `unknown` for every desk where the batch could not be read. A
    // third field `merged (PR #N)` follows where the PR index settles the
    // desk's branch as merged.
    const desks = argv.slice(1);
    const { opts } = contextFrom(here);
    const manifestDir = await resolveManifestDirAsync(opts.repoRoot, { scriptsDir: opts.scriptsDir });
    const log = (line: string): void => {
      process.stderr.write(`${line}\n`);
    };
    const states = await deskLiveness(opts.repoRoot, opts.scriptsDir, manifestDir, log)(desks);
    const trees = treesGit({ repoRoot: opts.repoRoot, scriptDir: opts.scriptsDir });
    const merged = await deskMergedWords(
      desks,
      (desk) => trees.currentBranch(desk),
      prIndexRowsOf(hostFor(opts), prIndexFile({ cwd: opts.repoRoot })),
    );
    for (const [i, desk] of desks.entries()) {
      const word = merged[i] ?? '';
      write(`${desk}\t${states.length === desks.length ? states[i] : 'unknown'}${word === '' ? '' : `\t${word}`}\n`);
    }
    return 0;
  }

  if (argv[0] === 'desk-quiet') {
    // Seconds since each desk's newest live signal, for `plot-fleetctl.sh
    // --status`: one line `<desk>\t<seconds>` per argument, in order, and an
    // empty second field where the rule answers `null` or the read fails.
    const { opts } = contextFrom(here);
    const trees = treesGit({ repoRoot: opts.repoRoot, scriptDir: opts.scriptsDir });
    const desks = argv.slice(1);
    const readings = await Promise.all(desks.map((desk) => trees.logQuietSeconds?.(desk)));
    for (const [i, desk] of desks.entries()) {
      const reading = readings[i];
      write(`${desk}\t${reading?.ok && reading.value !== null ? reading.value : ''}\n`);
    }
    return 0;
  }

  if (argv[0] === 'plangate') {
    // The dispatch phase and `Impl:` gate, read from the plan-meta record on
    // stdin. Exit 0 lets the fan-out go on; 1 prints the rule's detail and the
    // next command on stderr. Stdout stays empty.
    const ask = planGateAskFrom(argv.slice(1));
    if (!ask) {
      process.stderr.write(
        'usage: plot-ask.mjs plangate --slug <slug> --default-branch <main> [--source <text>] [--ref-resolved] [--allow-local]  (plan-meta JSON on stdin)\n',
      );
      return 2;
    }
    const { code, lines } = planGateAnswer(ask, readFileSync(0, 'utf8'));
    for (const line of lines) process.stderr.write(`${line}\n`);
    return code;
  }

  const question = questionFrom(argv);
  if (!question) {
    process.stderr.write(
      'usage: plot-ask.mjs <board|fleet> | deliverable <slug> <plan-file> | release-claim <branch> | merge <pr> <sha> | spike <slug> [<plan-file>] | shape-drift <slug> | branch-reuse [--report] | ref-refusal | spawner [pid] [--lines] | spawner --from-board [--lines] | desk-states <desk>... | desk-quiet <desk>... | plangate --slug <slug> --default-branch <main> | metrics [--weeks N]\n',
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
  // AWAITED, unlike the board's fire-and-forget assignment at `index.ts:131`.
  // There the process is long-lived and the first spawn is a request away; here
  // the dispatch happens INSIDE the `askOnce` below, so an unawaited resolve
  // would race the agents it is meant to configure and lose on a fast estate.
  //
  // STDOUT CARRIES THE ANSWER AND NOTHING ELSE. `plot-deliver.sh` and every
  // other caller parse it as one JSON document, so the announcement goes to
  // stderr; on stdout it turned a `deliverable: true` into a refusal.
  await primeAgentSettings(scriptsFor(opts), process.env, (s) => console.error(s));

  const answer = await askOnce({
    ports: estate,
    question,
    opts,
    estate: estate.source,
    planDir,
    slug: argv[1],
    planFile: argv[2],
  });
  write(`${JSON.stringify(answer.value)}\n`);
  return 0;
};

// Only when RUN, never when imported — a test importing `run` must not have the
// process exit under it. `import.meta.url` is realpath-resolved and
// percent-encoded and `process.argv[1]` is neither, so on macOS — where `/tmp`
// is a symlink — a bundle built there never matches without `pathToFileURL`
// on the realpath.
if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  // Every ledger line the board and its children write names `board`.
  process.env[CALLER_ENV] = 'board';
  // `run` awaits ports now, so the exit code arrives as a promise. Awaiting it
  // at the entry keeps the contract a NUMBER for every other caller.
  void run(process.argv.slice(2), path.dirname(fileURLToPath(import.meta.url))).then(endEntry);
}

export { askOnce, askOncePerEstate, newMemory };
