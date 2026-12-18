// THROUGH THE NARROW PATHS, not the package roots — same discipline as
// `entry/deliver.ts`: this bundle assembles its own adapter set and acts as a
// CLI in its own right, so pulling in the package root would bundle every
// entity and rule Plot has.
import { refsGit } from '@plot-pm/domain/adapters/refs/refs-git';
import { refsRemoteGit } from '@plot-pm/domain/adapters/refs/refs-remote-git';
import { hostShell } from '@plot-pm/domain/adapters/host/host-shell';
import { scriptsShell } from '@plot-pm/domain/adapters/scripts/scripts-shell';
import { treesGit } from '@plot-pm/domain/adapters/trees/trees-git';
import { continueLockHolder } from '@plot-pm/fleet/shared/continue-lock';
import { isStateRef } from '@plot-pm/domain/rules/write-target';
import { processesFiles } from '@plot-pm/domain/adapters/processes/processes-files';
import { planStoreShell } from '@plot-pm/domain/adapters/plan-store/plan-store-shell';
import { pinnedTipsFile } from '@plot-pm/domain/adapters/pinned-tips/pinned-tips-file';
import { REAP_RECORD_HOME_ENV, reapRecordFile } from '@plot-pm/domain/adapters/reap-record/reap-record-file';
import { branchGivenUp } from '@plot-pm/domain/rules/branch-given-up';
import { planPathFor } from '@plot-pm/domain/rules/phase-gate';
import type { PlanStore } from '@plot-pm/domain/ports/plan-store';
import type { ReapRecord, ReapRecordRow } from '@plot-pm/domain/ports/reap-record';
import type { Host, PinnedTips, Processes, Refs, Scripts, Trees } from '@plot-pm/domain';
import { firstReapRefusal } from '@plot-pm/domain/rules/reapable';
import {
  firstBranchRefusal,
  firstClaimRefusal,
  dirtyTreeOwner,
  dirtyTreeRow,
  type LocalBranchReadings,
} from '@plot-pm/domain/rules/sweepable';
import {
  recordOutcome,
  recordedBranchVerdict,
  recordedWorktreeVerdict,
  tipUnread,
  recordRefusal,
} from '@plot-pm/domain/rules/recorded-reap';
import { checksWaitMsOf } from '@plot-pm/domain/rules/default-branch';
import { realCommits, isEmptyClaim, type CommitReading } from '@plot-pm/domain/rules/empty-claim';
import { deskRoot } from '@plot-pm/domain/rules/desk-root';
import {
  isRecordedProcess,
  IMPLEMENT_LOCK_SKEW_MS,
  type LockedProcess,
  type ProcessSighting,
} from '@plot-pm/domain/rules/implement-lock';
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, unlinkSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { endEntry } from '@plot-pm/domain/adapters/entry-exit';
import { processAnswers } from '@plot-pm/domain/adapters/git-dirs/git-dirs';
import { unpushedAfterMerge } from '@plot-pm/domain/workflows/unpushed-after-merge';

/**
 * The `node` entry point `plot-reap.sh` now launches, once per estate sweep.
 *
 * ```
 * plot-reap.mjs                # report what WOULD be reaped (default)
 * plot-reap.mjs --yes          # actually remove
 * plot-reap.mjs --yes --max 5  # bound per kind
 * plot-reap.mjs --sweep-temp   # a separate mode; removes stale temp paths
 * ```
 *
 * **FOUR KINDS OF LEFTOVER**, each a different population and each bounded by
 * its own `--max`: (1) worktrees whose work has landed, with their dead
 * manifests and agent logs; (2) local branches the host merged that no
 * worktree holds; (3) orphaned claim refs a plan already recorded as deferred
 * or moved; (4) dirty trees nobody owns — reported, never deleted.
 *
 * **THE DECIDING IS NOT HERE.** This gathers readings and asks
 * `rules/reapable.ts` and `rules/sweepable.ts`, exactly as the shell always
 * did; it holds no `if` about whether something may go. Both rule files are
 * untouched — their refusals were written for the populations they sweep.
 */

/** What the command line asked for. */
interface Args {
  dryRun: boolean;
  yes: boolean;
  max: number;
  sweepTemp: boolean;
  /** `--yes --plan-slug <slug>`: decide and act in one run, scoped to one plan's branches, no record needed. */
  planSlug: string | null;
}

/** Parses argv the way the shell's `while [ $# -gt 0 ]` loop did. */
const parseArgs = (argv: readonly string[]): Args | string => {
  let yes = false;
  let max = 0;
  let sweepTemp = false;
  let planSlug: string | null = null;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--yes') yes = true;
    else if (arg === '--dry-run') yes = false;
    else if (arg === '--sweep-temp') sweepTemp = true;
    else if (arg === '--max') {
      const value = argv[++i];
      max = value === undefined ? 0 : Number(value) || 0;
    } else if (arg === '--plan-slug') {
      const value = argv[++i];
      if (value === undefined || value === '') return '--plan-slug needs a value';
      planSlug = value;
    } else if (arg === '-h' || arg === '--help') return '__help__';
    else return `unknown argument: ${arg}`;
  }
  if (planSlug !== null && !yes) return '--plan-slug needs --yes';
  return { dryRun: !yes, yes, max, sweepTemp, planSlug };
};

/**
 * The `-h`/`--help` text, carried verbatim from `plot-reap.sh`'s own header
 * comment (its lines 2 through the first non-`#` line, each stripped of its
 * leading `# ` or `#`). Hardcoded rather than read from the shell file at
 * runtime: a published bundle ships with no sibling `plot-reap.sh` to read.
 */
const HELP_TEXT = `The estate sweep. It answers ONE question of everything it looks at — is
anything here that nobody is coming back for? — and it does not care whether
the cause was a dead agent, an interrupted dispatch, a \`--stop\`, or a merge
somebody did on the host.

FOUR KINDS OF LEFTOVER, and the first is the one this script started as:

  1. worktrees whose work has landed, with their dead worker files, the
     registry manifests that named them, and the agent logs that described
     them
  2. LOCAL BRANCHES the host merged that no worktree holds
  3. ORPHANED CLAIM REFS a plan already recorded as deferred or moved
  4. DIRTY TREES NOBODY OWNS — named, never deleted

Kinds 2-4 were added 2026-09-03. Measured on this estate the day before:
85 of 98 local branches already merged and nothing looked at them, claim refs
whose agent never existed, and 2 dirty desks holding 52 and 1 files that
every run refused and nothing ever resolved.

AND ONE THING IT ONLY REPORTS: a worktree git lists whose directory is gone.
\`git worktree list --porcelain\` calls it \`prunable\`, and it is NOT a sixth
refusal. A refusal says *do not remove this* and sends an operator to look; a
vanished entry says *there is nothing to remove and the entry is stale*, with
\`git worktree prune\` as the repair. It is reported before the refusals are
asked, because it is the prior question: four of the five measure something
inside a tree that is not there. Measured 2026-09-06 on this estate, 3 of 20
worktrees were prunable and this script named none of them.

EVERY KIND KEEPS ONE SHAPE: \`--dry-run\` by default, acting on \`--yes\`,
bounded by \`--max N\`. The bound is PER KIND, because the kinds are different
acts on different populations — a run bounded to five worktrees has not
thereby been asked to leave the 85th branch alone.

THE ASYMMETRY BETWEEN KINDS IS DELIBERATE AND STAYS. A removed checkout comes
back with \`git worktree add\` and a local branch is re-fetchable from origin,
so both are swept estate-wide. A deleted REMOTE ref is not re-creatable at
all, so \`plot-release-refs.sh\` deletes those under its own licence, its own
five guards, and a blast radius bounded by one plan file.

The gap this fills was named by a comment before it existed:
\`plot-reconcile-scan.sh:323\` says "with a deferred: annotation the reaper
would offer to DELETE real work" — describing a reaper that was never
written. The scan reports; nothing reaped. Measured 2026-08-25 on this
estate: 56 worktrees, 42 of them dispatch trees, of which 29 were finished.

WHY A SCRIPT RATHER THAN AN AGENT (Manifesto Principle 3): every refusal
below is a MEASUREMENT, not a judgement. Is a process alive; is the tree
dirty; did the host merge the PR. An agent asked "is this safe to delete?"
can talk itself past any of the three. A script cannot, and judgement's
absence is exactly what licenses the delete.

AND THE DECIDING IS NOT HERE. This script GATHERS the readings, asks
\`packages/domain/src/rules/reapable.ts\`, and ACTS on the answer; it holds no
\`if\` about whether a worktree may go. The five refusals are named values the
rule returns, so each is triggerable against a fixture — including the
combinations this estate will not produce on demand, a marker and a live pid
at once and a host that cannot be asked at all. In shell they were five
\`if\`s nothing could test.

SO THIS SCRIPT NEEDS NODE, where its first version deliberately did not.
That constraint is retired rather than quietly broken: the alternative is a
second implementation of the five refusals, in shell, where nothing can test
it — and a copy drifting toward permissive fails in the direction that
deletes work. A rule that cannot be asked REFUSES, so a missing \`node\` keeps
every tree and says so per tree rather than skipping them silently.

DEFAULT IS --dry-run. Removal happens only under --yes.

  plot-reap.sh                # report what WOULD be reaped, and RECORD it
  plot-reap.sh --yes          # act on the INTERSECTION of that record with a
                              # fresh, narrow re-check — never a fresh full
                              # re-decision
  plot-reap.sh --yes --max 5  # bound it

\`--yes\` ACTS ON THE RECORDED RUN, NOT A FRESH DECISION. \`--dry-run\` writes one
row per worktree/branch/claim it would act on — this repository's identity,
the default branch, \`origin/<default>\`'s sha, and a UTC timestamp — under the
common git dir. A later \`--yes\` reads that record, re-checks each row's tip
sha and a handful of other live facts narrowly, and acts only where both
agree. It never re-decides a branch/worktree/claim \`--dry-run\` never showed,
and a row a person removed from the record by hand is kept rather than
reaped. This is the fix for #2825: a bare \`--dry-run\` then \`--yes\` could act
on a DIFFERENT set than what was shown, because a host answer, a worktree's
given-up cascade, or \`origin/<default>\` moving between the two runs let
\`--yes\`'s fresh full re-decision diverge from what an operator approved.

A record older than \`Checks wait\` is refused as stale, and a record written
for a different checkout is refused as foreign — both refusals act on
NOTHING and say so, rather than falling back to the old re-decide-everything
behaviour.

The record lives at \`<common git dir>/.plot/state/reap-dry-run.json\`, or in
\`$PLOT_REAP_RECORD_HOME\` where that is set. The dry run's \`summary:\` line
ends \`recorded=1\` when it wrote the record and \`recorded=0\` when it did
not; no other mode prints a \`recorded=\` field. On \`recorded=0\` the dry run
names the cause on stderr and exits 1: do not run \`--yes\`, because it would
act on an older record. Exit 2 is an argument or setup failure.

A row whose tip could not be read is kept in every mode as \`tip-unread\`, and
a recorded tip that could not be read refuses the row at \`--yes\`.

  plot-reap.sh --yes --plan-slug <slug>  # no record needed: acts only on
                                          # that plan's own branches

\`--plan-slug\` IS THE ONE EXCEPTION, for the two unattended callers that act
right after producing the branches themselves and have no dry run to read.
It carries no record and no staleness bound; it narrows to exactly the named
plan's branches and nothing else.

What is NEVER reaped, in the order the tests run:
  1. a worktree with a LIVE worker process        (a desk someone is at)
  2. a worktree with uncommitted changes           (work that exists nowhere else)
  3. a worktree carrying a PLOT-BLOCKED* marker    (a worker waiting on a person)
  4. a branch NO PR of which merged                (the host is the authority)
  5. the main checkout, and any non-dispatch tree  (not ours to remove)

THOSE FIVE REFUSALS ARE UNCHANGED BY THE THREE NEW KINDS, in this file and in
\`packages/domain/src/rules/reapable.ts\` alike. They were written for exactly
the population they sweep, and a backstop that guesses is worse than none.
Each new kind brings its own gate instead, in \`rules/sweepable.ts\`:

  local branch  the host says merged, AND no worktree holds it. NEVER
                \`git branch -d\`, which refuses a squash-merged branch for the
                wrong reason and would have kept all 85 of them.
  claim ref     only what \`plot-reconcile-scan.sh\` section 3 ALREADY calls
                reapable — a \`deferred:\`/\`moved:\` annotation. A bare
                \`claimed:\` is reported and left for a person.
  dirty tree    nothing. There is no deletion path: where this guard is
                wrong, destruction cannot be undone.

A dispatch tree is recognised by \`.plot-worker.pid\`, which the dispatcher
writes at creation, OR by the legacy \`plot-wt-\` path. Both are supported
permanently. Identifying one by its path ALONE was the defect fixed on
2026-08-30: \`plot-wt-\` is only used when \`Worktree root\` is absent, so on a
repo that configures one the reaper matched nothing and reported
\`reapable=0 kept=0\` over nine trees.

A TREE NEITHER TEST PLACES IS REPORTED \`unknown\` AND STILL NOT TOUCHED.
The recognition test above is unchanged in strictness — this adds no tree to
the reapable population and offers no removal. What it removes is the
SILENCE: until 2026-09-10 such a tree hit \`continue\`, so it was not reaped,
not kept, not counted and not named, and that is how ten finished desks went
unnoticed while the reaper reported three. Only a tree under the configured
\`Worktree root\` qualifies; a hand-made checkout elsewhere stays silent,
because a person's tree must never become an instruction to remove it.

THE MANIFEST GOES WITH THE WORKTREE. \`readAgentRegistry\` renders one row per
manifest, so a reap that removes only the checkout converts a finished agent
into an \`unknown\` row naming a directory that no longer exists — measured
2026-08-26, twelve worktrees removed and seven such rows appearing at once.
Nothing further needs deciding to remove it: an entry whose worktree the five
tests above just cleared is covered by exactly those measurements.

AND THE LOG GOES WITH THE WORKTREE TOO. Measured 2026-08-30: 190 log files,
2.6 MB beside the repository, the oldest from 2026-08-17, and NOT ONE
belonging to live work. This script took the worktree and the manifest every
time and left the log forever, so a finished agent's last act was to leave a
file nobody would ever open again.

It is the branch's own \`plot-resolve-<branch>\` run — log, \`.state\` and
\`.prompt.md\` together, since a sweep that took the log alone would leave half
a run behind. NOT the per-plan \`plot-dispatch-<slug>.log\`, which is appended
to by every dispatch of a plan and outlives any one of its branches.

ORDER: worktree FIRST, manifest second, log LAST. The first two are ordered
because the reverse leaves a live worktree with no registration, which
\`readAgentRegistry\` answers by SYNTHESIZING an \`unknown\` entry — the same bad
row, earned a different way. A failure between them this way round leaves an
orphaned manifest, which the sweep below clears on the next run.

The log is last because it is the only one that is PURE CLEANUP: a missing
manifest orphans an agent, a missing worktree loses a desk, and a missing log
costs a record of work the host already merged. So a failure before it has
cost the least, and its own failure costs nothing.

A MISSING LOG IS NOT A REFUSAL. The five refusals above are about work that
might be lost; a log describes work that has already landed. \`rm -f\`
semantics — if it is not there, that is the desired state.

AND IT IS NOT THE TRANSCRIPT. \`<worktree>/.plot-worker.log\` is the agent's own
words and lives INSIDE the tree, so it goes when the tree does and is not
swept here. This is the dispatcher's record of what it started. Two files,
two lifetimes, and CLAUDE.md already distinguishes them.

\`--sweep-temp\` IS A SEPARATE MODE, and it runs INSTEAD of the four kinds. A
trap does not run on SIGKILL — the board ends a scan at its timeout,
\`bounded.sh\` escalates to SIGKILL, a person kills a hung script — so some temp
paths outlive every trap. It removes two populations, each owned by this user
and older than \`Temp sweep after\` hours (default 24), by the entry's own
modification time:

  - \`$TMPDIR/plot-?*\` entries directly under \`$TMPDIR\` — \`plot-\` and at least
    one more character, any separator: \`mkdtempSync\` appends six characters
    with no dot, so \`plot-host-pTFuyG\` is the common shape. Never \`plot\`,
    \`plotter-old\` or any \`tmp.*\`: that is every template-less \`mktemp\` on the
    machine, and neither owner nor age separates Plot's from another
    program's. A \`plot-reg.<pid>\` exit registry is kept while its pid lives,
    because a worker loop registers its exit command and runs for days.
  - \`$PLOT_BUDGET_HOME/memo/<pid>\` directories (default \`~/.plot/state/memo\`)
    whose pid is not alive.

It lists each candidate with \`find\` and removes it by the full path it
listed; it never passes a glob to \`rm\`, and it never reads \`/tmp\` or
\`/var/folders\` when \`$TMPDIR\` points elsewhere. The age bound is safe because
every Plot temp path belongs to one script call, one scan or one board
request, and 24 h is about 1,000 times the scan's 90 s timeout.
`;

/** Where the ports and scripts this entry needs live. */
export interface Context {
  repoRoot: string;
  /** The checkout the reaper runs from, `--show-toplevel` of its cwd; never reaped. */
  invokedFrom: string;
  scriptDir: string;
  refs: Refs;
  host: Host;
  scripts: Scripts;
  trees: Trees;
  processes: Processes;
  plans: PlanStore;
  pinnedTips: PinnedTips;
  reapRecord: ReapRecord;
  /** Fetches one branch from `origin`. */
  fetch: (branch: string) => Promise<unknown>;
}

/** How long a pinned ref outlives its delete before the next run prunes it. */
const PIN_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

/** `--dry-run`'s rows, keyed by kind then identity, for `--yes` to look a recorded row up by. */
type RecordIndex = ReadonlyMap<string, ReapRecordRow>;

const recordKey = (kind: ReapRecordRow['kind'], identity: string): string => `${kind}:${identity}`;

const indexRows = (rows: readonly ReapRecordRow[]): RecordIndex => {
  const index = new Map<string, ReapRecordRow>();
  for (const r of rows) index.set(recordKey(r.kind, r.identity), r);
  return index;
};

/** The realpath of `git rev-parse --git-common-dir`, for comparing against a record's `repoIdentity`. */
const repoIdentityOf = async (cwd: string): Promise<string | null> => {
  const run = await processAnswers.commonDir(cwd);
  const out = run.stdout.trim();
  if (run.code !== 0 || out === '') return null;
  return realpathSync(path.resolve(cwd, out));
};

/**
 * Where the dry run's record lives: the file under `PLOT_REAP_RECORD_HOME`
 * where set, else `<common git dir>/.plot/state/reap-dry-run.json`.
 */
const recordPathOf = (repoIdentity: string | null): string => {
  const home = process.env[REAP_RECORD_HOME_ENV] ?? '';
  if (home !== '') return path.join(home, 'reap-dry-run.json');
  return path.join(repoIdentity ?? '<common git dir>', '.plot', 'state', 'reap-dry-run.json');
};

/**
 * How this run decides, settled once in {@link runReap} before any kind runs.
 *
 * - `dry-run` — report only; a record is written at the end.
 * - `act-recorded` — act only on what the loaded record's rows and a fresh,
 *   narrow re-check both agree on; nothing outside the record is even
 *   considered.
 * - `act-scoped` — `--yes --plan-slug <slug>`: no record, decide and act in
 *   one pass, same live gates as an unrecorded `--yes` always ran, narrowed
 *   to one plan's branches.
 * - `act-none` — a bare `--yes` found no usable record: act on nothing.
 */
type RunMode =
  | { readonly kind: 'dry-run' }
  | { readonly kind: 'act-recorded'; readonly index: RecordIndex }
  | { readonly kind: 'act-scoped'; readonly branches: ReadonlySet<string> }
  | { readonly kind: 'act-none' };

/** Whether this mode ever deletes anything. */
const acts = (mode: RunMode): boolean => mode.kind === 'act-recorded' || mode.kind === 'act-scoped';

/**
 * Resolves a branch's tip from `refs/heads/<branch>`, the ref the delete
 * removes, and pins it before it is deleted.
 *
 * @returns the restore command for a `deleted` row's `why`; `null` where
 *   either the tip could not be resolved, the ref write failed, or the TSV
 *   append failed — the caller must keep the branch rather than delete it.
 */
const pinTip = async (ctx: Context, branch: string): Promise<string | null> => {
  const resolved = await ctx.refs.resolve(`refs/heads/${branch}`);
  if (!resolved.ok) return null;
  const pinned = await ctx.pinnedTips.pin(branch, resolved.value);
  if (!pinned.ok) return null;
  return `restore: git branch ${branch} ${pinned.value}`;
};

/** Prints to stdout, matching the script's unprefixed verdict lines. */
type Printer = (s: string) => void;

/** A table column triple, rendered with the shell's exact widths: `%-8s %-52s %s`. */
const row = (verdict: string, label: string, why: string): string =>
  `${verdict.padEnd(8)} ${label.padEnd(52)} ${why}\n`;

/** The keep reason for a row whose live tip could not be read; `ref` names what to check. */
const tipUnreadWhy = (ref: string): string =>
  `the tip could not be read — tip-unread; check git rev-parse ${ref}`;

/**
 * The keep reason for a recorded row a verdict refused.
 *
 * A recorded tip of `''` reads as its own sentence, then the other refusals;
 * every other verdict keeps the `not in the recorded dry run:` prefix.
 */
const recordedKeepWhy = (refusals: readonly string[]): string => {
  if (refusals[0] !== 'tip-unread') return `not in the recorded dry run: ${refusals.join(', ')}`;
  const rest = refusals.slice(1);
  const base = 'the recorded tip could not be read — tip-unread; run plot-reap --dry-run again';
  return rest.length === 0 ? base : `${base}; ${rest.join(', ')}`;
};

/**
 * The live worker's pid at a desk, or `''`.
 *
 * `running` is live, `finished`/`failed`/`ended`/`none` are not, and
 * `waiting`/`stalled` are desk facts discarded by name. A state the mapping
 * does not know keeps the desk: it reports the recorded pid, or `'unknown'`.
 * A reading that failed keeps the desk the same way and answers `'unknown'`.
 */
const processWorkerPid = async (processes: Processes, worktree: string): Promise<string> => {
  const reading = await processes.workerState(worktree, false);
  if (!reading.ok) return 'unknown';
  const { state, pid } = reading.value;
  switch (state) {
    case 'running':
      return pid !== '' ? pid : 'unknown';
    case 'finished':
    case 'failed':
    case 'ended':
    case 'none':
      return '';
    case 'waiting':
    case 'stalled':
      return '';
    default:
      return pid !== '' ? pid : 'unknown';
  }
};

/** The only file that marks a desk as waiting on a person: `PLOT-BLOCKED.md` at the worktree root. */
const ROOT_MARKER = 'PLOT-BLOCKED.md';

/** Whether a `desk_dirt` porcelain line (status column, space, path) is the desk-root marker alone. */
const isRootMarkerLine = (line: string): boolean => line.slice(3) === ROOT_MARKER;

/** One manifest field, read as a raw string; `''` where the manifest holds none. */
const manifestField = (manifestFile: string, name: string): string => {
  let text: string;
  try {
    text = readFileSync(manifestFile, 'utf8');
  } catch {
    return '';
  }
  const match = new RegExp(`"${name}"\\s*:\\s*"([^"]*)"`).exec(text);
  return match ? match[1] : '';
};

/**
 * A manifest-recorded pid as a {@link LockedProcess}, or `null` where the pid
 * itself is absent, empty or non-numeric — nothing to check liveness of.
 *
 * The recorded start is the raw `ps -o lstart` text {@link manifestField}
 * reads for `${pidField}StartedAt`, converted once here the way `Date.parse`
 * and `plot_pid_is_current` both already do. A start that cannot be read or
 * parsed reads as `Number.NaN`, which {@link isRecordedProcess} already
 * treats as unreachable-by-skew rather than as a mismatch — see its sighting
 * side below, which answers *alive* whenever the sighting's own start is
 * unreadable. A NaN on the RECORDED side would wrongly refuse every skew
 * comparison, so it is routed around: {@link deskWorkerPidFromManifest} skips
 * the skew check entirely when the recorded start did not parse, matching
 * "absent is not false."
 */
const manifestLockedProcess = (manifestFile: string, pidField: string): LockedProcess | null => {
  const pid = manifestField(manifestFile, pidField);
  if (!/^[1-9][0-9]*$/.test(pid)) return null;
  const startedAt = Date.parse(manifestField(manifestFile, `${pidField}StartedAt`));
  return { pid: Number(pid), startedAt };
};

/**
 * Whether a manifest-recorded pid still names the process it was recorded
 * for, reading the process table through `processes` rather than `kill -0`
 * directly so a {@link Processes#startedAt} failure reads as unreadable
 * rather than as not-alive.
 *
 * A recorded start that failed to parse (`Number.isNaN`) skips the skew
 * check and asks only whether the pid is alive — the manifest named no start
 * to compare against, so there is nothing to tell a reuse apart by, and the
 * asymmetric cost ({@link isRecordedProcess}'s own doc) still favours *alive*.
 */
const manifestPidIsRecorded = async (processes: Processes, recorded: LockedProcess): Promise<boolean> => {
  const aliveResult = await processes.isAlive(recorded.pid);
  const alive = aliveResult.ok ? aliveResult.value : null;
  if (Number.isNaN(recorded.startedAt)) return alive !== false;
  let startedAt: number | null = null;
  if (alive === true) {
    const startedResult = await processes.startedAt(recorded.pid);
    startedAt = startedResult.ok ? startedResult.value : null;
  }
  const sighting: ProcessSighting = { alive, startedAt };
  return isRecordedProcess(sighting, recorded, IMPLEMENT_LOCK_SKEW_MS);
};

/**
 * The first of the manifest's `pid` and `wrapperPid` that still names the
 * process it was recorded for, or `''`.
 *
 * Reads the manifest's recorded starts directly rather than going through
 * `deskLoopAlive`/`pidAliveEverywhere`: those intentionally read ANY live pid
 * as the desk's loop, reused or not, because a wrong *not-alive* there starts
 * a second loop beside a live one (#1294). The reaper's question is the
 * opposite one — *is this still the worker Plot started* — so it asks
 * {@link isRecordedProcess} instead, scoped to this one reading.
 */
const deskWorkerPidFromManifest = async (processes: Processes, manifestFile: string): Promise<string> => {
  for (const field of ['pid', 'wrapperPid']) {
    const recorded = manifestLockedProcess(manifestFile, field);
    if (recorded === null) continue;
    if (await manifestPidIsRecorded(processes, recorded)) return String(recorded.pid);
  }
  return '';
};

/**
 * The pid of a live worker or loop at a desk, or `''`.
 *
 * Falls through from {@link processWorkerPid} to the manifest's `pid` and
 * `wrapperPid`, so a loop sleeping between two agents keeps its desk.
 * `.plot-worker.pid` is not read here: `plot_worker_state` already reads it,
 * and a live wrapper with no agent under it reads `finished`.
 */
const deskWorkerPid = async (processes: Processes, worktree: string, manifestDir: string): Promise<string> => {
  const pid = await processWorkerPid(processes, worktree);
  if (pid !== '') return pid;
  const manifest = manifestFor(manifestDir, worktree);
  if (manifest === null) return '';
  return deskWorkerPidFromManifest(processes, manifest);
};

/** Commits beyond `range`, counted as `realCommits` does, or `null` where git could not read the range. */
const fileChangingCommitCount = async (refs: Refs, range: string): Promise<number | null> => {
  const subjects = await refs.commitSubjects(range);
  if (!subjects.ok) return null;
  const readings: CommitReading[] = subjects.value.map((s) => ({
    subject: s.subject,
    tree: s.tree,
    parentTree: s.parentTree,
  }));
  return realCommits(readings);
};

/** Whether a branch's whole range is nothing but empty claim markers (and non-empty). */
const isWhollyEmptyClaim = async (refs: Refs, range: string): Promise<boolean> => {
  const subjects = await refs.commitSubjects(range);
  if (!subjects.ok || subjects.value.length === 0) return false;
  return subjects.value.every((s) => isEmptyClaim({ subject: s.subject, tree: s.tree, parentTree: s.parentTree }));
};

/** How far back `hasCommitOfItsOwn` walks `origin/<default>`'s first-parent line. */
const FIRST_PARENT_WALK_MAX = 500;

/**
 * Whether a branch contained in the default branch landed by something other
 * than a fast-forward — the brief's distinction between a branch that never
 * diverged (reads `contains === 'yes'` just as readily) and one that merged
 * its own commits in. `git merge-base` alone cannot tell the two apart: a
 * `--no-ff` merge puts the branch's tip on main's SECOND-parent line, so the
 * raw `origin/<default>..<branch>` range reads empty even though the branch
 * carried a real commit. The first-parent line is what a fast-forward merge
 * would have left the tip sitting on; the branch's tip is NOT on it exactly
 * when something merged it in rather than the branch having never diverged.
 */
const hasCommitOfItsOwn = async (refs: Refs, branch: string, defaultBranch: string): Promise<boolean> => {
  const tip = await refs.resolve(branch);
  if (!tip.ok) return false;
  const line = await refs.firstParentLine(`origin/${defaultBranch}`, FIRST_PARENT_WALK_MAX);
  if (!line.ok) return false;
  return !line.value.includes(tip.value);
};

/**
 * Whether a branch's tip is NOT reachable from any merged PR head the host
 * can resolve.
 *
 * The branch kind's population holds no worktree, so `unpushedCommits`
 * and `unpushedPatches` (`:460-487` below) cannot run — both are bound to a
 * checkout's `HEAD`. This reuses their DECISION rather than their git
 * invocation, for the one case it can: a merged head the branch's tip is
 * reachable from means the tip is not past it. Where the host answers no
 * heads at all — the ordinary squash-merge shape, which rewrites the commits
 * so no head survives to compare against — there is nothing to be past, and
 * this answers `false` exactly as slice 2 already did before this guard
 * existed: the host's `merged` verdict stands on its own.
 */
const tipPastMergedHeads = async (ctx: Context, branch: string): Promise<boolean> => {
  const heads = await ctx.host.prMergedHeads(branch);
  if (!heads.ok || heads.value.length === 0) return false;
  for (const head of heads.value) {
    const reachable = await ctx.refs.contains(branch, head);
    if (reachable.ok && reachable.value === 'yes') return false;
  }
  return true;
};

/**
 * Commits on `HEAD` no remote holds, short SHAs, or `'unknown'` when they
 * could not be counted.
 *
 * For a merged branch, a commit reachable from a merged PR's head counts as
 * pushed. When the desk holds none of those heads, the reading compares by
 * patch id against `origin/<defaultBranch>` instead. Every failed reading,
 * the host's included, answers `'unknown'`.
 */
const unpushedCommits = (
  ctx: Context,
  worktree: string,
  branch: string,
  merge: 'merged' | 'not-merged',
  defaultBranch: string,
): Promise<readonly string[] | 'unknown'> =>
  unpushedAfterMerge(
    {
      trees: ctx.trees,
      host: ctx.host,
      holdsCommit: async (tree, sha) =>
        (await refsGit({ repoRoot: tree, scriptDir: ctx.scriptDir }).resolve(`${sha}^{commit}`)).ok,
    },
    worktree,
    branch,
    merge === 'merged',
    defaultBranch,
  );

// ===========================================================================
// --sweep-temp — a SEPARATE mode, run instead of the four kinds.
// ===========================================================================

/**
 * Whether a pid is alive, read from `ps` so another user's process counts as
 * alive. A reading that failed answers alive, which keeps the entry.
 */
const psAlive = async (processes: Processes, pid: string): Promise<boolean> => {
  const uptime = await processes.uptimeSeconds(Number(pid));
  return !uptime.ok || uptime.value !== null;
};

/** One temp entry: report it, and remove it by the exact path unless this is a dry run. */
const sweepOne = async (
  entryPath: string,
  why: string,
  dryRun: boolean,
  write: Printer,
): Promise<{ swept: boolean; removed: boolean }> => {
  if (dryRun) {
    write(`temp: would remove ${entryPath} (${why})\n`);
    return { swept: true, removed: false };
  }
  try {
    rmSync(entryPath, { recursive: true, force: true });
    write(`temp: removed ${entryPath} (${why})\n`);
    return { swept: true, removed: true };
  } catch {
    write(`temp: could not remove ${entryPath} (${why})\n`);
    return { swept: true, removed: false };
  }
};

/** Runs `--sweep-temp`: removes stale `$TMPDIR/plot-*` entries and dead-pid memo directories. */
const runSweepTemp = async (
  args: Args,
  cwd: string,
  scriptDir: string,
  write: Printer,
  warn: Printer,
): Promise<number> => {
  const scripts = scriptsShell({ repoRoot: cwd, scriptDir });
  const processes = processesFiles({ repoRoot: cwd, scriptDir });
  const hoursResult = await scripts.config('Temp sweep after', '24');
  const rawHours = hoursResult.ok ? hoursResult.value.trim() : '24';
  if (!/^\d+$/.test(rawHours)) {
    warn(`plot-reap: 'Temp sweep after' must be a whole number of hours, not '${rawHours}'\n`);
    return 2;
  }
  const hours = Number(rawHours);
  const root = (process.env.TMPDIR || '/tmp').replace(/\/$/, '');
  const cutoffMs = Date.now() - hours * 60 * 60 * 1000;

  let swept = 0;
  let removed = 0;
  let live = 0;

  const olderThan = (entryPath: string): boolean => {
    try {
      return lstatSync(entryPath).mtimeMs < cutoffMs;
    } catch {
      return false;
    }
  };

  const ownedByMe = (entryPath: string): boolean => {
    if (process.getuid === undefined) return true;
    try {
      return lstatSync(entryPath).uid === process.getuid();
    } catch {
      return false;
    }
  };

  let rootEntries: string[] = [];
  try {
    rootEntries = readdirSync(root).filter((name) => /^plot-.+/.test(name));
  } catch {
    rootEntries = [];
  }
  for (const name of rootEntries) {
    if (args.max > 0 && swept >= args.max) break;
    const entryPath = path.join(root, name);
    if (!ownedByMe(entryPath) || !olderThan(entryPath)) continue;
    if (name.startsWith('plot-reg.')) {
      const pid = name.slice('plot-reg.'.length);
      if (await psAlive(processes, pid)) {
        live += 1;
        continue;
      }
    }
    const outcome = await sweepOne(entryPath, `older than ${hours}h`, args.dryRun, write);
    if (outcome.swept) swept += 1;
    if (outcome.removed) removed += 1;
  }

  const budgetHome = process.env.PLOT_BUDGET_HOME || path.join(process.env.HOME ?? '', '.plot/state');
  const memoDir = path.join(budgetHome, 'memo');
  if (existsSync(memoDir)) {
    let memoEntries: string[] = [];
    try {
      memoEntries = readdirSync(memoDir, { withFileTypes: true })
        .filter((d) => d.isDirectory())
        .map((d) => d.name);
    } catch {
      memoEntries = [];
    }
    for (const name of memoEntries) {
      if (args.max > 0 && swept >= args.max) break;
      if (!/^\d+$/.test(name)) continue;
      const entryPath = path.join(memoDir, name);
      if (!ownedByMe(entryPath) || !olderThan(entryPath)) continue;
      if (await psAlive(processes, name)) {
        live += 1;
        continue;
      }
      const outcome = await sweepOne(entryPath, `memo of dead pid ${name}, older than ${hours}h`, args.dryRun, write);
      if (outcome.swept) swept += 1;
      if (outcome.removed) removed += 1;
    }
  }

  write(
    `temp-summary: swept=${swept} removed=${removed} kept_live=${live} bound_hours=${hours} root=${root} dry_run=${args.dryRun ? 1 : 0}\n`,
  );
  return 0;
};

// ===========================================================================
// KIND 1 — WORKTREES
// ===========================================================================

/** A path with its filesystem symlinks resolved, or the path unchanged when it no longer exists. */
const canonical = (p: string): string => {
  if (p === '') return '';
  let resolved = p;
  try {
    if (statSync(p).isDirectory()) resolved = realpathSync(p);
  } catch {
    // Gone already — fall through to the textual normalisation below.
  }
  if (/^\/private\/(tmp|var|etc)\//.test(resolved)) return resolved.replace(/^\/private/, '');
  return resolved;
};

/** The manifest naming a worktree, or `null`. Matches `manifest_for()`'s single-field `sed` read. */
const manifestFor = (manifestDir: string, target: string): string | null => {
  if (!existsSync(manifestDir)) return null;
  const wanted = canonical(target);
  let names: string[] = [];
  try {
    names = readdirSync(manifestDir).filter((n) => n.endsWith('.json'));
  } catch {
    return null;
  }
  for (const name of names) {
    const file = path.join(manifestDir, name);
    let text: string;
    try {
      text = readFileSync(file, 'utf8');
    } catch {
      continue;
    }
    const match = /"worktree"\s*:\s*"([^"]*)"/.exec(text);
    if (!match) continue;
    if (canonical(match[1]) === wanted) return file;
  }
  return null;
};

/** The paths one branch's `plot-resolve-<branch>` run may have left, flattening `/` to `-`. */
const branchLogFiles = (logDir: string, branch: string): string[] => {
  const flat = branch.replace(/\//g, '-');
  return [
    path.join(logDir, `plot-resolve-${flat}.log`),
    path.join(logDir, `plot-resolve-${flat}.state`),
    path.join(logDir, `plot-resolve-${flat}.prompt.md`),
  ];
};

/** The ones of `branchLogFiles` that actually exist, as `"a.log, a.state"` or `''`. */
const presentLogs = (files: readonly string[]): string =>
  files.filter((f) => existsSync(f)).map((f) => path.basename(f)).join(', ');

/** Removes every path in `files`, best effort, matching `rm -f`. */
const removeLogs = (files: readonly string[]): void => {
  for (const f of files) {
    try {
      unlinkSync(f);
    } catch {
      // Not there — the desired state.
    }
  }
};

/** Counters the worktree loop accumulates, printed in the final summary line. */
interface ReapCounters {
  reap: number;
  kept: number;
  removed: number;
  vanished: number;
  unplaced: number;
  cleared: number;
}

export const runWorktreeKind = async (
  ctx: Context,
  args: Args,
  mode: RunMode,
  defaultBranch: string,
  manifestDir: string,
  wtRoot: string,
  print: Printer,
  planDir = '',
  activeDir = '',
): Promise<ReapCounters & { rows: ReapRecordRow[]; reported: Set<string> }> => {
  const counters: ReapCounters & { rows: ReapRecordRow[]; reported: Set<string> } = {
    reap: 0,
    kept: 0,
    removed: 0,
    vanished: 0,
    unplaced: 0,
    cleared: 0,
    rows: [],
    reported: new Set(),
  };
  print('verdict  branch                                               why\n');

  const listed = await ctx.trees.list();
  if (!listed.ok) {
    print('plot-reap: could not list worktrees\n');
    return counters;
  }

  const unaskable = 'rule could not be asked — keeping';

  for (const tree of listed.value) {
    if (tree.isMain || tree.path === ctx.invokedFrom) continue;
    // Every row this tree prints records its path, so the dirty-tree kind prints no second row for it.
    const write: Printer = (text) => {
      counters.reported.add(tree.path);
      print(text);
    };
    const short = tree.branch;
    const label = short !== '' ? short : `(detached) ${path.basename(tree.path)}`;

    // 4a. Git's own `prunable` answer — reported, never a sixth refusal.
    if (tree.prunable) {
      write(row('vanished', label, "directory gone — 'git worktree prune' clears the entry"));
      counters.vanished += 1;
      continue;
    }

    // 5. Only dispatch trees: a `.plot-worker.pid` file, or the legacy `plot-wt-` path.
    let isDispatchTree = false;
    if (existsSync(path.join(tree.path, '.plot-worker.pid'))) isDispatchTree = true;
    else if (tree.path.includes('/plot-wt-')) isDispatchTree = true;

    let unclassified = false;
    if (!isDispatchTree && wtRoot !== '' && tree.path.startsWith(`${wtRoot}/`)) unclassified = true;

    if (!isDispatchTree && !unclassified) {
      write(row('keep', label, 'not a dispatch tree (outside the worktree root, no worker pid) — never reaped'));
      continue;
    }

    if (unclassified) {
      write(
        row(
          'unknown',
          label,
          `under ${path.basename(wtRoot)}/, no worker pid and no recognised name — needs a person`,
        ),
      );
      counters.unplaced += 1;
      continue;
    }

    // THE READINGS. Everything from here to the rule call measures; nothing
    // decides. A reading that fails keeps the desk: removal forces, so a
    // failure read as clean, unmarked or empty would delete work.
    const pid = await deskWorkerPid(ctx.processes, tree.path, manifestDir);

    const markers = await ctx.trees.markers(tree.path, 'PLOT-BLOCKED');
    const dirtyPaths = await ctx.trees.dirtyPathsWithStatus(tree.path);
    const lockRead = await ctx.trees.continueLock(tree.path);
    const continueLock = lockRead.ok ? lockRead.value : 'unread';
    if (!markers.ok || !dirtyPaths.ok) {
      write(row('keep', label, unaskable));
      counters.kept += 1;
      continue;
    }
    const marker = markers.value.includes(ROOT_MARKER);
    const markerFile = marker ? path.join(tree.path, ROOT_MARKER) : '';
    const dirty = dirtyPaths.value.find((p) => !isRootMarkerLine(p)) ?? '';

    // A branch a plan gave up never merges. Its work counts as kept when the
    // branch's own remote ref holds it, so the marker is measured against that
    // ref and the merge gate is lifted. Read only for a named branch, and only
    // where plans were supplied.
    const givenUp =
      short !== '' && planDir !== '' && (await branchGivenUpByPlans(ctx, planDir, activeDir, short));
    let openPr = false;
    if (givenUp) {
      const lookup = await ctx.host.prState(short);
      if (!lookup.ok) {
        write(row('keep', label, unaskable));
        counters.kept += 1;
        continue;
      }
      openPr = lookup.value !== null && lookup.value.state === 'OPEN';
    }

    let markerRecordsWork = false;
    if (marker) {
      // A `Refs` scoped to THIS worktree, so `HEAD` is the desk's own.
      const treeRefs = refsGit({ repoRoot: tree.path, scriptDir: ctx.scriptDir });
      const fileChanging = await fileChangingCommitCount(
        treeRefs,
        givenUp ? `origin/${short}..HEAD` : `origin/${defaultBranch}..HEAD`,
      );
      if (fileChanging === null) {
        write(row('keep', label, unaskable));
        counters.kept += 1;
        continue;
      }
      markerRecordsWork = dirty !== '' || fileChanging !== 0;
    }

    // Whether the branch landed: contained in `origin/<default>` (every commit
    // is reachable from the default branch, so removing the checkout loses
    // none), else ANY merged PR on the host. `contains` answering `unknown`
    // reads as not contained and goes to the host.
    let merge: 'merged' | 'not-merged' = 'not-merged';
    let why = '';
    if (givenUp) {
      why = `given up, head on origin/${short}`;
    } else if (short !== '') {
      const contained = await ctx.refs.contains(short, `origin/${defaultBranch}`);
      if (contained.ok && contained.value === 'yes') {
        merge = 'merged';
        why = `merged into ${defaultBranch}`;
      } else {
        const hostMerged = await ctx.host.prMerged(short);
        if (hostMerged.ok && hostMerged.value === 'merged') {
          merge = 'merged';
          why = 'PR merged (squash)';
        }
      }
    } else {
      // A detached desk has nothing to land: read against HEAD, never the name.
      const treeRefs = refsGit({ repoRoot: tree.path, scriptDir: ctx.scriptDir });
      const contained = await treeRefs.contains('HEAD', `origin/${defaultBranch}`);
      if (contained.ok && contained.value === 'yes') {
        merge = 'merged';
        why = 'detached, nothing to land';
      }
    }

    // Asked AFTER the merge reading: a merged PR's head separates a pushed
    // commit from an unpushed one once the remote ref is gone.
    const unpushed = await unpushedCommits(ctx, tree.path, short, merge, defaultBranch);

    // The worktree's own HEAD, for a dry run's record and a recorded row's
    // tip-changed check — never the branch name, which a detached desk has
    // none of.
    const tipResolved = await refsGit({ repoRoot: tree.path, scriptDir: ctx.scriptDir }).resolve('HEAD');
    const tipSha = tipResolved.ok ? tipResolved.value : '';

    const problem = firstReapRefusal({
      branch: short,
      defaultBranch,
      isMain: false,
      workerPid: pid === '' ? null : pid,
      continueLock,
      dirtyPath: dirty,
      blockedMarker: marker,
      markerRecordsWork,
      merge,
      unpushed,
      givenUp,
      openPr,
    });

    if (problem !== null) {
      let reason: string;
      switch (problem.refusal) {
        case 'live-worker':
          reason = `worker alive (pid ${problem.detail})`;
          break;
        case 'continue-lock-held': {
          const [lockPid, seconds] = problem.detail.split(' ');
          reason =
            problem.detail === 'unread'
              ? 'continue lock unread'
              : `continue lock held by pid ${lockPid}, expires in ${seconds} s`;
          break;
        }
        case 'blocked-marker':
          reason = 'PLOT-BLOCKED marker — needs a person';
          break;
        case 'uncommitted-changes':
          reason = `uncommitted: ${problem.detail.slice(0, 40)}`;
          break;
        case 'unpushed-commits':
          reason = `unpushed commits: ${problem.detail.slice(0, 40)}`;
          break;
        case 'on-default-branch':
          reason = `on ${defaultBranch} — dispatched branch not checked out`;
          break;
        case 'no-merged-pr':
          reason = 'unlanded work — no merged PR';
          break;
        case 'open-pr':
          reason = 'open PR — not given up yet';
          break;
        default:
          reason = 'rule could not be asked — keeping';
      }
      write(row('keep', label, reason));
      counters.kept += 1;
      continue;
    }

    if (args.max > 0 && counters.reap >= args.max) {
      write(row('keep', label, `--max ${args.max} reached`));
      counters.kept += 1;
      continue;
    }

    // An unread tip keeps the row in every mode: a dry run must not record
    // `''`, and an act must not proceed on a tip no read returned.
    if (tipUnread(tipSha)) {
      write(row('keep', label, tipUnreadWhy('HEAD')));
      counters.kept += 1;
      continue;
    }

    // Everything above is the live gate — the same readings an unrecorded
    // `--yes` always ran. What differs by mode is whether this row, having
    // passed the live gate, is actually acted on.
    if (mode.kind === 'act-recorded') {
      const recorded = mode.index.get(recordKey('worktree', tree.path));
      const verdict = recordedWorktreeVerdict(recorded, {
        branch: short,
        defaultBranch,
        isMain: false,
        workerPid: pid === '' ? null : pid,
        continueLock,
        dirtyPath: dirty,
        blockedMarker: marker,
        markerRecordsWork,
        merge,
        unpushed,
        givenUp,
        openPr,
        tipSha,
      });
      if (!verdict.act) {
        write(row('keep', label, recordedKeepWhy(verdict.refusals)));
        counters.kept += 1;
        continue;
      }
    } else if (mode.kind === 'act-scoped') {
      if (!mode.branches.has(short)) {
        write(row('keep', label, 'not in --plan-slug’s plan'));
        counters.kept += 1;
        continue;
      }
    } else if (mode.kind === 'act-none') {
      write(row('keep', label, 'no recorded dry run — run plot-reap --dry-run first'));
      counters.kept += 1;
      continue;
    }

    const wtReal = canonical(tree.path);
    const logFiles = branchLogFiles(wtRoot, short);
    const logs = presentLogs(logFiles);

    if (acts(mode) && marker && markerFile !== '') {
      const refusalsLog = path.join(ctx.repoRoot, '.plot/state/refusals.tsv');
      let markerText = '';
      try {
        markerText = readFileSync(markerFile, 'utf8').replace(/[\n\t]/g, ' ');
      } catch {
        markerText = '';
      }
      try {
        mkdirSync(path.dirname(refusalsLog), { recursive: true });
        const stamp = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
        const { appendFileSync } = await import('node:fs');
        appendFileSync(refusalsLog, `${stamp}\t${label}\t${markerText}\n`);
        why = `${why}, marker saved to .plot/state/refusals.tsv`;
      } catch {
        write(row('keep', label, 'could not save PLOT-BLOCKED text to .plot/state/refusals.tsv — desk kept'));
        counters.kept += 1;
        continue;
      }
    }

    counters.reap += 1;
    if (mode.kind === 'dry-run') {
      write(row('would', label, `${why}${logs !== '' ? `, log ${logs}` : ''}`));
      counters.rows.push({ kind: 'worktree', identity: tree.path, tipSha, reason: why });
      continue;
    }

    // The local branch goes only when a fetch made in this run still shows
    // nothing unpushed. The remote ref is never touched.
    let branchDeletable = false;
    if (givenUp) {
      const fetched = await ctx.trees.fetch(tree.path, short);
      if (fetched.ok) {
        const left = await ctx.trees.unpushedCommits(tree.path, []);
        branchDeletable = left.ok && left.value.length === 0;
      }
    }

    const removedOk = await ctx.trees.removeOnly(tree.path);
    if (!removedOk.ok) {
      write(row('FAILED', label, 'git worktree remove refused'));
      counters.kept += 1;
      continue;
    }

    let finalWhy = why;
    if (givenUp) {
      let restore: string | null = null;
      if (branchDeletable) restore = await pinTip(ctx, short);
      const deleted = restore !== null ? await ctx.trees.deleteBranch(short) : null;
      if (branchDeletable && restore === null) {
        finalWhy = `${finalWhy}, local branch kept — could not pin the tip`;
      } else if (deleted !== null && deleted.ok) {
        finalWhy = `${finalWhy}, local branch deleted, ${restore}`;
      } else {
        finalWhy = `${finalWhy}, local branch kept`;
      }
    }
    const m = manifestFor(manifestDir, wtReal);
    if (m !== null) {
      try {
        unlinkSync(m);
        finalWhy = `${finalWhy}, manifest cleared`;
      } catch {
        // Best effort.
      }
    }
    if (logs !== '') {
      removeLogs(logFiles);
      finalWhy = `${finalWhy}, log removed`;
    }
    write(row('reaped', label, finalWhy));
    counters.removed += 1;
  }

  if (acts(mode)) await ctx.trees.prune();

  // The manifests whose worktree is already gone — a local, re-derived-every-run
  // fact with no host answer behind it, so it carries no recorded row.
  if (existsSync(manifestDir)) {
    let names: string[] = [];
    try {
      names = readdirSync(manifestDir).filter((n) => n.endsWith('.json'));
    } catch {
      names = [];
    }
    for (const name of names) {
      const file = path.join(manifestDir, name);
      let text: string;
      try {
        text = readFileSync(file, 'utf8');
      } catch {
        continue;
      }
      const match = /"worktree"\s*:\s*"([^"]*)"/.exec(text);
      if (!match || match[1] === '') continue;
      if (existsSync(match[1])) continue;
      counters.cleared += 1;
      const base = path.basename(match[1]);
      if (!acts(mode)) {
        print(row('would', base, 'orphaned manifest — worktree absent'));
      } else {
        try {
          unlinkSync(file);
        } catch {
          // Best effort.
        }
        print(row('cleared', base, 'orphaned manifest — worktree absent'));
      }
    }
  }

  return counters;
};

// ===========================================================================
// KIND 2 — LOCAL BRANCHES
// ===========================================================================

interface BranchCounters {
  swept: number;
  deleted: number;
  kept: number;
}

export const runBranchKind = async (
  ctx: Context,
  args: Args,
  mode: RunMode,
  defaultBranch: string,
  write: Printer,
): Promise<BranchCounters & { rows: ReapRecordRow[] }> => {
  const counters: BranchCounters & { rows: ReapRecordRow[] } = { swept: 0, deleted: 0, kept: 0, rows: [] };
  write('\n-- local branches --\n');

  const checkedOutResult = await ctx.trees.list();
  const checkedOut = new Set(
    checkedOutResult.ok ? checkedOutResult.value.map((t) => t.branch).filter((b) => b !== '') : [],
  );

  const branchesResult = await ctx.refs.listBranches(false);
  const branches = branchesResult.ok ? branchesResult.value : [];
  const stateKeyRead = await ctx.scripts.config('State branch', '');
  const stateKey = stateKeyRead.ok ? stateKeyRead.value : '';

  for (const br of branches) {
    const range = `origin/${defaultBranch}..${br}`;
    if (await isWhollyEmptyClaim(ctx.refs, range)) {
      // Case 1 of the branch/claim cooperation rule: every commit past the
      // default branch is an empty claim marker. The claim kind owns this
      // branch (`firstClaimRefusal`), so the branch kind keeps it unacted.
      write(row('keep', br, 'an empty claim; the claim kind decides'));
      counters.kept += 1;
      continue;
    }

    let mergedAnswer: LocalBranchReadings['mergedAnswer'] = 'not-merged';
    let refusalKind: LocalBranchReadings['refusalKind'] = null;
    let bwhy = '';
    const contained = await ctx.refs.contains(br, `origin/${defaultBranch}`);
    const containedInDefault = contained.ok && contained.value === 'yes';
    if (containedInDefault) {
      bwhy = `merged into ${defaultBranch}`;
    } else {
      const hostMerged = await ctx.host.prMerged(br);
      if (hostMerged.ok) {
        mergedAnswer = hostMerged.value;
        if (mergedAnswer === 'merged') {
          bwhy = 'PR merged (squash)';
        }
      } else {
        refusalKind = ctx.host.lastRefusal()?.kind ?? 'failed';
      }
    }

    const hasOwnCommits = containedInDefault
      ? await hasCommitOfItsOwn(ctx.refs, br, defaultBranch)
      : mergedAnswer === 'merged'
        ? (await fileChangingCommitCount(ctx.refs, range)) !== 0
        : true;

    const tipPastMergedHead =
      mergedAnswer === 'merged' ? await tipPastMergedHeads(ctx, br) : false;

    const held = checkedOut.has(br);

    const refusal = firstBranchRefusal({
      branch: br,
      defaultBranch,
      mergedAnswer,
      refusalKind,
      containedInDefault,
      hasOwnCommits,
      tipPastMergedHead,
      checkedOut: held,
      stateBranch: isStateRef(stateKey, defaultBranch, br),
    });

    if (refusal !== null) {
      let reason: string;
      switch (refusal) {
        case 'default-branch':
          reason = 'the default branch — never deleted';
          break;
        case 'state-branch':
          reason = 'the declared State branch — never deleted';
          break;
        case 'no-merged-pr':
          reason = 'unlanded work — no merged PR';
          break;
        case 'host-unknown':
          reason = 'the host could not answer';
          break;
        case 'host-throttled':
          reason = 'the host could not answer, rate-limited';
          break;
        case 'unpushed-commits':
          reason = 'commits past the merged PR head';
          break;
        case 'no-commits-of-its-own':
          reason = 'contained in the default branch, but carries no commit of its own';
          break;
        case 'checked-out':
          reason = 'checked out in a worktree — somebody is reading it';
          break;
        default:
          reason = 'rule could not be asked — keeping';
      }
      write(row('keep', br, reason));
      counters.kept += 1;
      continue;
    }

    if (args.max > 0 && counters.swept >= args.max) {
      write(row('keep', br, `--max ${args.max} reached`));
      counters.kept += 1;
      continue;
    }

    const tipResolved = await ctx.refs.resolve(br);
    const tipSha = tipResolved.ok ? tipResolved.value : '';

    if (tipUnread(tipSha)) {
      write(row('keep', br, tipUnreadWhy(br)));
      counters.kept += 1;
      continue;
    }

    if (mode.kind === 'act-recorded') {
      const recorded = mode.index.get(recordKey('branch', br));
      const verdict = recordedBranchVerdict(recorded, { tipSha, checkedOut: held, defaultBranch });
      if (!verdict.act) {
        write(row('keep', br, recordedKeepWhy(verdict.refusals)));
        counters.kept += 1;
        continue;
      }
    } else if (mode.kind === 'act-scoped') {
      if (!mode.branches.has(br)) {
        write(row('keep', br, 'not in --plan-slug’s plan'));
        counters.kept += 1;
        continue;
      }
    } else if (mode.kind === 'act-none') {
      write(row('keep', br, 'no recorded dry run — run plot-reap --dry-run first'));
      counters.kept += 1;
      continue;
    }

    counters.swept += 1;
    if (mode.kind === 'dry-run') {
      write(row('would', br, `${bwhy}, no worktree holds it`));
      counters.rows.push({ kind: 'branch', identity: br, tipSha, reason: bwhy });
      continue;
    }

    const restore = await pinTip(ctx, br);
    if (restore === null) {
      write(row('keep', br, 'could not pin the tip'));
      counters.kept += 1;
      continue;
    }

    const deleted = await ctx.trees.deleteBranch(br);
    if (deleted.ok) {
      write(row('deleted', br, `${bwhy}, local ref deleted, ${restore}`));
      counters.deleted += 1;
    } else {
      write(row('FAILED', br, 'git branch -D refused'));
      counters.kept += 1;
    }
  }

  return counters;
};

// ===========================================================================
// KIND 3 — ORPHANED CLAIM REFS
// ===========================================================================

interface ClaimCounters {
  swept: number;
  deleted: number;
  kept: number;
}

/**
 * Whether the plans gave a branch up: a plan deferred or moved it and no
 * Active-index plan still schedules it.
 *
 * Reads every plan under the plan directory, so a delivered or released plan
 * counts. A plan that cannot be listed, read or parsed is no evidence either way.
 */
const branchGivenUpByPlans = async (
  ctx: Context,
  planDir: string,
  activeDir: string,
  branch: string,
): Promise<boolean> => {
  const list = (dir: string): string[] => {
    try {
      return readdirSync(dir).filter((n) => n.endsWith('.md'));
    } catch {
      return [];
    }
  };
  // The Active index links the plans in the plan directory, so a name is read once;
  // a plan only the Active index holds is still read.
  const activeNames = new Set(list(activeDir));
  const candidates = new Map<string, string>();
  for (const dir of [planDir, activeDir]) {
    for (const name of list(dir)) if (!candidates.has(name)) candidates.set(name, path.join(dir, name));
  }
  const files: string[] = [];
  for (const file of candidates.values()) {
    try {
      if (readFileSync(file, 'utf8').includes(branch)) files.push(file);
    } catch {
      continue;
    }
  }
  const read = await ctx.plans.readPlans(files);
  if (!read.ok) return false;
  const plans = read.value.map((record) => ({
    active: activeNames.has(path.basename(record.file)),
    slices: record.slices,
  }));
  return branchGivenUp(branch, plans);
};

/** How the plans classified a claim: `abandoned` (given up) or `unresolved`. */
const claimDisposition = async (
  ctx: Context,
  planDir: string,
  activeDir: string,
  branch: string,
): Promise<'abandoned' | 'unresolved'> =>
  (await branchGivenUpByPlans(ctx, planDir, activeDir, branch)) ? 'abandoned' : 'unresolved';

export const runClaimKind = async (
  ctx: Context,
  args: Args,
  mode: RunMode,
  defaultBranch: string,
  planDir: string,
  activeDir: string,
  write: Printer,
): Promise<ClaimCounters & { rows: ReapRecordRow[] }> => {
  const counters: ClaimCounters & { rows: ReapRecordRow[] } = { swept: 0, deleted: 0, kept: 0, rows: [] };
  write('\n-- orphaned claim refs --\n');

  const branchesResult = await ctx.refs.listBranches(false);
  const branches = branchesResult.ok ? branchesResult.value : [];

  for (const br of branches) {
    if (br === defaultBranch) continue;

    const empty = await isWhollyEmptyClaim(ctx.refs, `origin/${defaultBranch}..${br}`);
    if (!empty) continue;

    const disp = await claimDisposition(ctx, planDir, activeDir, br);
    const refusal = firstClaimRefusal({ branch: br, isEmptyClaim: empty, disposition: disp });

    if (refusal !== null) {
      const reason =
        refusal === 'needs-judgment'
          ? 'still claimed, no commits → needs judgment (worker thinking, or dead)'
          : refusal === 'not-an-empty-claim'
            ? 'carries real work — not a claim'
            : 'rule could not be asked — keeping';
      write(row('keep', br, reason));
      counters.kept += 1;
      continue;
    }

    if (args.max > 0 && counters.swept >= args.max) {
      write(row('keep', br, `--max ${args.max} reached`));
      counters.kept += 1;
      continue;
    }

    const tipResolved = await ctx.refs.resolve(br);
    const tipSha = tipResolved.ok ? tipResolved.value : '';

    if (tipUnread(tipSha)) {
      write(row('keep', br, tipUnreadWhy(br)));
      counters.kept += 1;
      continue;
    }

    if (mode.kind === 'act-recorded') {
      const recorded = mode.index.get(recordKey('claim', br));
      const verdict = recordedBranchVerdict(recorded, { tipSha, checkedOut: false, defaultBranch });
      if (!verdict.act) {
        write(row('keep', br, recordedKeepWhy(verdict.refusals)));
        counters.kept += 1;
        continue;
      }
    } else if (mode.kind === 'act-scoped') {
      if (!mode.branches.has(br)) {
        write(row('keep', br, 'not in --plan-slug’s plan'));
        counters.kept += 1;
        continue;
      }
    } else if (mode.kind === 'act-none') {
      write(row('keep', br, 'no recorded dry run — run plot-reap --dry-run first'));
      counters.kept += 1;
      continue;
    }

    counters.swept += 1;
    if (mode.kind === 'dry-run') {
      write(row('would', br, 'abandoned claim (plan says deferred/moved)'));
      counters.rows.push({ kind: 'claim', identity: br, tipSha, reason: 'abandoned claim (plan says deferred/moved)' });
      continue;
    }

    const restore = await pinTip(ctx, br);
    if (restore === null) {
      write(row('keep', br, 'could not pin the tip'));
      counters.kept += 1;
      continue;
    }

    const deleted = await ctx.trees.deleteBranch(br);
    if (deleted.ok) {
      write(row('deleted', br, `abandoned claim — local ref deleted, ${restore}`));
      counters.deleted += 1;
    } else {
      write(row('FAILED', br, 'git branch -D refused'));
      counters.kept += 1;
    }
  }

  return counters;
};

// ===========================================================================
// KIND 4 — DIRTY TREES NOBODY OWNS (reported, never deleted)
// ===========================================================================

export const runDirtyKind = async (
  ctx: Context,
  manifestDir: string,
  write: Printer,
  reported: ReadonlySet<string>,
): Promise<number> => {
  let dirtyTrees = 0;
  const owned: string[] = [];
  const leftovers: string[] = [];

  const listed = await ctx.trees.list();
  if (!listed.ok) {
    write('\n-- dirty trees nobody owns --\n');
    return 0;
  }

  for (const tree of listed.value) {
    // The main checkout is a person's desk, and its dirt is work in progress.
    if (tree.isMain) continue;

    const dirtyPaths = await ctx.trees.dirtyPathsWithStatus(tree.path);
    const dirtyCount = dirtyPaths.ok
      ? dirtyPaths.value.filter((p) => !isRootMarkerLine(p)).length
      : 0;
    if (dirtyCount <= 0) continue;

    const pid = await deskWorkerPid(ctx.processes, tree.path, manifestDir);
    const m = manifestFor(manifestDir, canonical(tree.path));
    const manifest = m !== null ? path.basename(m) : '';

    const owner = dirtyTreeOwner({
      path: '',
      branch: '',
      dirtyCount: 1,
      workerPid: pid === '' ? null : pid,
      manifest,
    });
    const shown = dirtyTreeRow(owner, reported.has(tree.path));
    if (shown === 'skip') continue;
    if (shown === 'owned') {
      owned.push(
        row(
          'keep',
          tree.branch !== '' ? tree.branch : '(detached)',
          `${dirtyCount} uncommitted, owner: ${owner} — not a leftover: ${tree.path}`,
        ),
      );
      continue;
    }

    dirtyTrees += 1;
    leftovers.push(
      row(
        'LEFTOVER',
        tree.branch !== '' ? tree.branch : '(detached)',
        `${dirtyCount} uncommitted, owner: nobody — clear it by hand: ${tree.path}`,
      ),
    );
  }

  if (owned.length > 0) {
    write('\n-- dirty trees with an owner --\n');
    for (const line of owned) write(line);
  }
  write('\n-- dirty trees nobody owns --\n');
  for (const line of leftovers) write(line);

  if (dirtyTrees > 0) {
    write('  ^ ' + `${dirtyTrees} dirty tree(s) nobody owns. Nothing was deleted from them,\n`);
    write('    deliberately: where this guard is wrong, destruction cannot be undone.\n');
  }

  return dirtyTrees;
};

/**
 * Runs the four-kind sweep.
 *
 * @returns the process exit code.
 */
const runReap = async (ctx: Context, args: Args, write: Printer, warn: Printer): Promise<number> => {
  const hostDefault = await ctx.scripts.host(['default-branch']);
  const defaultBranch = hostDefault.ok && hostDefault.value.trim() !== '' ? hostDefault.value.trim() : 'main';

  await ctx.fetch(defaultBranch);
  const defaultBranchResolved = await ctx.refs.resolve(`origin/${defaultBranch}`);
  const defaultBranchSha = defaultBranchResolved.ok ? defaultBranchResolved.value : '';

  const manifestDirCfg = await ctx.scripts.config('Agent registry', '.plot/agents');
  const manifestDirRaw = manifestDirCfg.ok && manifestDirCfg.value.trim() !== '' ? manifestDirCfg.value.trim() : '.plot/agents';
  const manifestDir = path.isAbsolute(manifestDirRaw) ? manifestDirRaw : path.join(ctx.repoRoot, manifestDirRaw);

  // The desk root, resolved against the MAIN checkout — never the cwd's
  // worktree, which would resolve `.worktrees` beneath a desk that holds none.
  const wtRootCfg = await ctx.scripts.config('Worktree root', '');
  const wtRoot = deskRoot({ configured: wtRootCfg.ok ? wtRootCfg.value.trim() : '', repoRoot: ctx.repoRoot });
  if (wtRoot === '') {
    warn('plot-reap: cannot resolve the desk root — nothing was reaped.\n');
    return 2;
  }

  const activeDirCfg = await ctx.scripts.config('Active index', 'docs/plans/active/');
  const activeDirRaw = activeDirCfg.ok && activeDirCfg.value.trim() !== '' ? activeDirCfg.value.trim() : 'docs/plans/active/';
  const activeDir = path.isAbsolute(activeDirRaw) ? activeDirRaw : path.join(ctx.repoRoot, activeDirRaw);

  const planDirCfg = await ctx.scripts.config('Plan directory', 'docs/plans/');
  const planDirRaw = planDirCfg.ok && planDirCfg.value.trim() !== '' ? planDirCfg.value.trim() : 'docs/plans/';
  const planDir = path.isAbsolute(planDirRaw) ? planDirRaw : path.join(ctx.repoRoot, planDirRaw);

  // THE MODE, SETTLED ONCE. Everything below reads it; nothing re-derives
  // dry-run/act from `args` again.
  let mode: RunMode;
  if (args.planSlug !== null) {
    // `PLOT_PLAN_FILE` names a copy of a plan this checkout does not hold: one
    // from a planning clone, which fleetd writes after delivering it there.
    const given = process.env['PLOT_PLAN_FILE'] ?? '';
    const paths = given === '' ? await ctx.plans.listPlans() : null;
    const planPath = given !== '' ? given : paths !== null && paths.ok ? planPathFor(paths.value, planDirRaw, args.planSlug) : null;
    const planRead = planPath !== null ? await ctx.plans.readPlan(planPath) : null;
    if (planRead === null || !planRead.ok) {
      warn(`plot-reap: no plan found for '${args.planSlug}'${given === '' ? ` in ${planDirRaw}` : ` at ${given}`} — nothing was reaped.\n`);
    }
    const branches = planRead !== null && planRead.ok ? planRead.value.branches : [];
    mode = { kind: 'act-scoped', branches: new Set(branches) };
  } else if (args.yes) {
    const checksWaitCfg = await ctx.scripts.config('Checks wait', '3600');
    const checksWaitMs = checksWaitMsOf(checksWaitCfg.ok ? checksWaitCfg.value.trim() : '3600');
    const repoIdentity = await repoIdentityOf(ctx.repoRoot);
    const recordRead = await ctx.reapRecord.read();
    const snapshot = recordRead.ok ? recordRead.value : null;
    const refusal =
      snapshot === null || repoIdentity === null
        ? 'no-record'
        : recordRefusal(snapshot, repoIdentity, Date.now(), checksWaitMs);
    if (snapshot !== null && refusal === null) {
      mode = { kind: 'act-recorded', index: indexRows(snapshot.rows) };
    } else {
      warn(
        refusal === 'foreign-repo'
          ? 'plot-reap: the recorded dry run is from a different checkout — acting on nothing. Run plot-reap --dry-run here first.\n'
          : refusal === 'stale'
            ? 'plot-reap: the recorded dry run is too old — acting on nothing. Run plot-reap --dry-run again.\n'
            : 'plot-reap: no recorded dry run — acting on nothing. Run plot-reap --dry-run first.\n',
      );
      mode = { kind: 'act-none' };
    }
  } else {
    mode = { kind: 'dry-run' };
  }

  const wt = await runWorktreeKind(ctx, args, mode, defaultBranch, manifestDir, wtRoot, write, planDir, activeDir);
  const br = await runBranchKind(ctx, args, mode, defaultBranch, write);
  const cl = await runClaimKind(ctx, args, mode, defaultBranch, planDir, activeDir, write);
  const dirtyTrees = await runDirtyKind(ctx, manifestDir, write, wt.reported);

  if (acts(mode)) await ctx.pinnedTips.prune(PIN_MAX_AGE_MS, new Date());

  let recorded: ReturnType<typeof recordOutcome> | null = null;
  let recordIdentity: string | null = null;
  if (mode.kind === 'dry-run') {
    recordIdentity = await repoIdentityOf(ctx.repoRoot);
    const writeResult =
      recordIdentity !== null
        ? await ctx.reapRecord.write({
            repoIdentity: recordIdentity,
            defaultBranch,
            defaultBranchSha,
            at: new Date().toISOString(),
            rows: [...wt.rows, ...br.rows, ...cl.rows],
          })
        : null;
    recorded = recordOutcome(recordIdentity, writeResult);
  }

  const recordedField = recorded === null ? '' : ` recorded=${recorded === 'recorded' ? 1 : 0}`;
  write(
    `summary: reapable=${wt.reap} removed=${wt.removed} kept=${wt.kept} vanished=${wt.vanished} unplaced=${wt.unplaced} cleared=${wt.cleared} branches=${br.swept} branches_deleted=${br.deleted} branches_kept=${br.kept} claims=${cl.swept} claims_deleted=${cl.deleted} claims_kept=${cl.kept} dirty_trees=${dirtyTrees} dry_run=${mode.kind === 'dry-run' ? 1 : 0}${recordedField}\n`,
  );
  if (recorded !== null && recorded !== 'recorded') {
    const cause =
      recorded === 'no-repo-identity'
        ? 'no repo identity'
        : `the record write failed: ${recordPathOf(recordIdentity)}`;
    warn(
      `plot-reap: could not record this dry run (${cause}). Do not run --yes; fix the cause, then run plot-reap --dry-run again.\n`,
    );
    return 1;
  }
  return 0;
};

/**
 * Runs `plot-reap`.
 *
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
      write(HELP_TEXT);
      return 0;
    }
    warn(`plot-reap: ${parsed}\n`);
    return 2;
  }

  if (parsed.sweepTemp) {
    return runSweepTemp(parsed, cwd, scriptDir, write, warn);
  }

  const probe = await refsGit({ repoRoot: cwd, scriptDir }).repoRoot();
  if (!probe.ok) {
    warn('plot-reap: not a git repository\n');
    return 2;
  }

  // THE MAIN CHECKOUT, NEVER `--show-toplevel` ALONE. `probe` answers the
  // worktree the process runs FROM, which is the desk inside a linked
  // worktree when the reaper is dispatched from one — `plot-desk-root.sh:24-27`
  // names the exact failure this caused on 2026-09-10 ("every tree read as
  // unplaceable") and fixes it by preferring `--git-common-dir`'s parent.
  // `trees.list()`'s first entry is the same answer through the port this
  // entry already needs for every other reading — `isMain: trees.length === 0`
  // (`trees-git.ts`) and `deskFs`'s own `mainCheckoutPath` rely on the same
  // ordering, so this keeps one definition of "main" rather than a second.
  const bootstrapTrees = treesGit({ repoRoot: probe.value, scriptDir });
  const trees = await bootstrapTrees.list();
  const repoRoot = trees.ok ? (trees.value[0]?.path ?? probe.value) : probe.value;
  const context = { repoRoot, scriptDir };
  const remote = refsRemoteGit(context);
  const ctx: Context = {
    repoRoot,
    invokedFrom: probe.value,
    scriptDir,
    fetch: (branch) => remote.fetchRemoteHead(branch),
    refs: refsGit(context),
    host: hostShell(context),
    scripts: scriptsShell(context),
    trees: treesGit(context, undefined, undefined, continueLockHolder),
    processes: processesFiles(context),
    plans: planStoreShell(context),
    pinnedTips: pinnedTipsFile({ cwd: repoRoot }),
    reapRecord: reapRecordFile({ cwd: repoRoot }),
  };

  return runReap(ctx, parsed, write, warn);
};

// Only when RUN, never when imported. `pathToFileURL` over the realpath, for
// the reason `deliver.ts` records: `/tmp` is a symlink on macOS.
if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  const scriptDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  void endEntry(await run(process.argv.slice(2), process.cwd(), scriptDir));
}
