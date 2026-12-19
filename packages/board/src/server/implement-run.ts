import fs from 'node:fs';
import path from 'node:path';
import {
  decodeImplementHolder,
  encodeImplementHolder,
  implementLockHeld,
  implementLockHolder,
  settlesCheckout,
  type ImplementHolder,
  type ImplementLockHolder,
  type ImplementRunKind,
  type LockedProcess,
  type ProcessProbe,
  type ProcessSighting,
} from '@plot-pm/domain';
import { processProbeSystem } from '@plot-pm/domain/adapters/process-probe/process-probe-system';
import { refFilesFs } from '@plot-pm/domain/adapters/refs/ref-files-fs';
import { branchKey } from '@plot-pm/domain/rules/branch-key';
import { treesGit } from '@plot-pm/domain/adapters/trees/trees-git';
import { agentLogPath, agentLogPathReadOnly } from './agent-log.ts';
import { markBoardRun, startBoardRun, writeState, type BoardConfigReader } from './board-run.ts';
import { readConfig, type ConfigReadOptions } from './config-reader.ts';
import { mainCheckout } from './main-checkout.ts';

/**
 * Starting `/plot-implement` for a plan and recording how the run ended — the
 * part of a dispatch that is not HTTP. The board's routes and the dispatch
 * command both start it here.
 */

/**
 * How the board runs `/plot-implement`. A runner key of its OWN, not a reuse of
 * `Idea command`.
 *
 * The plan asked for this: Implement is "read the way `Idea command` and
 * `Worker command` already are". It is its own capability — a repo may want a
 * different runner for *prepare a plan* than for *create one* — and the repo's
 * standing rule is one capability, one key. `/api/reslice` reuses
 * `Idea command` because reslicing IS the idea binding (the same agent that
 * turns an issue into a Draft); preparing an approved plan is a different act,
 * so it gets a different key rather than borrowing one that would then answer
 * for two.
 *
 * OPTIONAL, and an absent key is a REFUSAL that names itself. `/plot-implement`
 * is skill-only and cannot have a script — every step is judgement (is the plan
 * stale? which slice is next? what belongs in the brief?), which is exactly what
 * a script must not decide. So a board with no runner cannot act on this click,
 * and accepting it and doing nothing would be this repo's recurring defect (an
 * unobserved thing reported as observed) wearing a button.
 */
export const IMPLEMENT_COMMAND_KEY = 'Implement command';

/** Where the command's own words go — the neighbourhood `idea` established. */
export const implementLogPath = (repoRoot: string, slug: string): string =>
  agentLogPath(repoRoot, 'implement', slug, 'log');

/**
 * Where the outcome is recorded, so a later GET can read it back.
 *
 * `/api/implement`, `/api/dispatch` and the dispatch command write it for every
 * run they start: `running <pid>` while the run lives, its exit code after. The
 * status route and the dispatch command's start wait read it back.
 */
export const implementStatePath = (repoRoot: string, slug: string): string =>
  agentLogPath(repoRoot, 'implement', slug, 'state');

/**
 * Where the outcome of the run that briefed ONE branch is recorded, beside the
 * plan-keyed {@link implementStatePath}, keyed on {@link branchKey} of the full
 * branch name. Written only for a run that was given a branch; it holds
 * `running <pid>` while the run lives and the exit code after.
 */
export const implementBranchStatePath = (repoRoot: string, slug: string, branch: string): string =>
  agentLogPath(repoRoot, 'implement', `${slug}.${branchKey(branch)}`, 'state');

/**
 * Removes the state file {@link implementBranchStatePath} names. A missing
 * file and a failed removal leave nothing to report.
 *
 * @param repoRoot - absolute path to the repository root.
 * @param slug - the plan slug.
 * @param branch - the branch the run briefed.
 */
export const removeImplementBranchState = (repoRoot: string, slug: string, branch: string): void => {
  try {
    fs.rmSync(implementBranchStatePath(repoRoot, slug, branch), { force: true });
  } catch {
    /* the next pass removes it */
  }
};

/**
 * Where the branch the plan-keyed run was given is named. Absent for a run that
 * named no branch, which keeps the per-plan reading.
 */
export const implementBranchRecordPath = (repoRoot: string, slug: string): string =>
  `${implementStatePath(repoRoot, slug)}.branch`;

/**
 * The branch the plan-keyed run was given.
 *
 * @param repoRoot - absolute path to the repository root.
 * @param slug - the plan slug the run is keyed on.
 * @returns the branch, or `null` where the run named none or nothing is recorded.
 */
export const readImplementBranch = (repoRoot: string, slug: string): string | null => {
  try {
    return fs.readFileSync(implementBranchRecordPath(repoRoot, slug), 'utf8').trim() || null;
  } catch {
    return null;
  }
};

/**
 * The instruction handed to the runner: run `/plot-implement` on this slug,
 * in `--brief-only` mode.
 *
 * A natural-language prompt, not a shell command line — the runner is a
 * `claude -p`-style agent (see `Worker command`, `Idea command`), and its
 * `"$@"` argument is the prompt it acts on. The slug is `SLUG_RE`-bounded, so
 * even embedded in the prompt it carries nothing a shell would interpret; and
 * it travels as one argument, never spliced into the command string. The flag
 * rides INSIDE the prompt for the same reason: it is text the skill reads, not
 * an argv entry the shell parses.
 *
 * `--brief-only` writes the hand-off brief and the `Started:` record and stops.
 * It pushes no claim ref and cuts no worktree, because under the registry model
 * nobody works a claim this step pushed: `claimedBranches` reads the ref as
 * claimed, the queue drops the slice, and the agent later handed it reads its
 * own slice as double-assigned. The claim belongs to the agent, which pushes it
 * at take-up (`plot-worker-loop.sh`).
 *
 * `--branch <home>` names the sprint branch a plan lives on where only that
 * branch holds the plan file (`originPlanHome`). The skill then reads the plan
 * on `origin/<home>` and passes the flag to `plot-brief-book.mjs`.
 *
 * @param slug - the plan slug.
 * @param home - the plan's sprint branch without `origin/`; `''` for the default branch.
 * @returns the prompt.
 */
export const composeImplementPrompt = (slug: string, home = ''): string =>
  `Run /plot-implement ${slug} --brief-only${home === '' ? '' : ` --branch ${home}`} and follow it.`;

/**
 * How long a `/plot-implement` child may run before it is killed.
 *
 * The bound the synchronous dispatch already carried (`dispatch.ts:375`, *"a
 * hung implement must not block the board forever"*), kept when the wait moved
 * off the event loop. The reason changes and the number does not: nothing is
 * blocked now, but a hung implement still holds a slug's gate closed, so it
 * must end and say so.
 */
export const IMPLEMENT_TIMEOUT_MS = 5 * 60 * 1000;

/**
 * The longest an implement run's lock holds its slug, in milliseconds: the
 * run's own bound and one minute for the start and the record. A brief run's
 * lock has no age bound.
 */
export const IMPLEMENT_LOCK_BOUND_MS = IMPLEMENT_TIMEOUT_MS + 60_000;

/** How old a take's guard file must be before another take removes it, in milliseconds. */
const GUARD_STALE_MS = 10_000;

/**
 * Where the implement lock for a plan is: beside the state file of the main
 * checkout, so a call from a desk worktree and a call from the main checkout
 * name one file. It holds one {@link ImplementHolder} line while a run holds the
 * slug.
 */
export const implementLockPath = (repoRoot: string, slug: string): string =>
  `${implementStatePath(mainCheckout(repoRoot), slug)}.lock`;

/**
 * Where the `Brief command` run for one branch of a plan writes its log, keyed
 * on {@link branchKey} of the full branch name. `brief-ask.ts` re-exports it as
 * `askForBriefLogPath`, and `brief-ask-log.ts` reads the same path through it,
 * so the writer and the readers share one spelling.
 *
 * @param repoRoot - absolute path to the repository root.
 * @param slug - the plan slug.
 * @param branch - the branch the run writes the brief for.
 * @returns the log's absolute path.
 */
export const briefLogPath = (repoRoot: string, slug: string, branch: string): string =>
  path.join(repoRoot, `.plot-brief-${slug}.${branchKey(branch)}.log`);

/** The prefix every {@link briefLogPath} of one plan starts with. */
const briefLogPrefix = (slug: string): string => `.plot-brief-${slug}.`;

/**
 * The newest brief log of one plan in `tree`, or `null` where none exists or
 * the directory cannot be read.
 *
 * @param tree - the checkout the brief run works in.
 * @param slug - the plan slug.
 * @returns the log's absolute path, or `null`.
 */
const newestBriefLog = (tree: string, slug: string): string | null => {
  let newest: { file: string; at: number } | null = null;
  try {
    for (const name of fs.readdirSync(tree)) {
      if (!name.startsWith(briefLogPrefix(slug)) || !name.endsWith('.log')) continue;
      const file = path.join(tree, name);
      const at = fs.statSync(file).mtimeMs;
      if (newest === null || at > newest.at) newest = { file, at };
    }
  } catch {
    return null;
  }
  return newest?.file ?? null;
};

/**
 * The checkout path a lock records and compares: the real path where it
 * resolves, so a symlinked spelling and the real one name one checkout.
 */
const lockTree = (repoRoot: string): string => {
  try {
    return fs.realpathSync(repoRoot);
  } catch {
    return path.resolve(repoRoot);
  }
};

/** The seams a test replaces in the implement lock. */
export interface ImplementLockDeps {
  /** The process table; {@link processProbeSystem} where absent. */
  probe?: ProcessProbe;
  /** The clock the lock's age is read against; `Date.now` where absent. */
  now?: () => number;
  /**
   * Called inside a take that found a stale lock: `stale-read` after the lock
   * read stale and before the guard is taken, `guarded` after the guard is
   * taken and the lock read stale again, before it is replaced.
   */
  onStep?: (step: 'stale-read' | 'guarded') => void;
}

/** The lock file's text; `null` where there is none. */
const readLock = (lock: string): string | null => {
  try {
    return fs.readFileSync(lock, 'utf8');
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw err;
  }
};

/**
 * How long a lock record may hold its slug. A brief run has no time bound, so
 * its lock holds while its processes live; every other run's lock holds for
 * {@link IMPLEMENT_LOCK_BOUND_MS}.
 */
const lockBoundMs = (holder: ImplementHolder): number =>
  holder.run === 'brief' ? Number.POSITIVE_INFINITY : IMPLEMENT_LOCK_BOUND_MS;

/** The record the lock text names where that run still holds the slug; `null` where it holds nothing. */
const holdingRecord = (text: string, probe: ProcessProbe, now: number): ImplementHolder | null => {
  const holder = decodeImplementHolder(text);
  if (holder === null) return null;
  const sight = (recorded: LockedProcess): ProcessSighting => {
    const alive = probe.alive(recorded.pid);
    return { alive, startedAt: alive === true ? probe.startedAt(recorded.pid) : null };
  };
  const held = implementLockHeld(
    holder,
    {
      holder: sight(holder),
      agent: holder.agent === null ? null : sight(holder.agent),
      groupAlive: holder.pgid === null ? false : probe.groupAlive(holder.pgid),
    },
    now,
    lockBoundMs(holder),
  );
  return held ? holder : null;
};

/** Whether the lock text names a run that still holds the slug. A text that is no record holds nothing. */
const lockHolds = (text: string, probe: ProcessProbe, now: number): boolean => holdingRecord(text, probe, now) !== null;

/**
 * Publishes `text` under `lock` where no file has the name: written whole to a
 * scratch file, then linked into place, so a reader never sees a partial record.
 *
 * @returns `true` where the lock is now `text`, `false` where a file had the name.
 */
const publishLock = (lock: string, text: string): boolean => {
  const scratch = `${lock}.${process.pid}.tmp`;
  fs.writeFileSync(scratch, text, 'utf8');
  try {
    fs.linkSync(scratch, lock);
    return true;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'EEXIST') return false;
    throw err;
  } finally {
    fs.rmSync(scratch, { force: true });
  }
};

/**
 * Takes the guard that serialises replacing a stale lock: `guard` created with
 * `O_EXCL`. A guard older than {@link GUARD_STALE_MS} is moved aside and the
 * create tried once more; a guard moved aside that turns out fresh is linked
 * back.
 *
 * @returns `true` where this take holds the guard, `false` where another does.
 */
const takeGuard = (guard: string): boolean => {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      fs.writeFileSync(guard, '', { flag: 'wx' });
      return true;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err;
    }
    const aside = `${guard}.${process.pid}.stale`;
    try {
      if (Date.now() - fs.statSync(guard).mtimeMs < GUARD_STALE_MS) return false;
      fs.renameSync(guard, aside);
      if (Date.now() - fs.statSync(aside).mtimeMs < GUARD_STALE_MS) {
        fs.linkSync(aside, guard);
        return false;
      }
    } catch {
      /* another take moved or replaced the guard; the create is tried again */
    } finally {
      fs.rmSync(aside, { force: true });
    }
  }
  return false;
};

/**
 * Takes the implement lock for `slug` for this process.
 *
 * A free slug is taken by publishing the record. Where a lock exists and
 * {@link implementLockHeld} reads it as holding, the take answers `null`. A
 * stale lock is replaced only under the guard file, after reading it stale a
 * second time, so two takes that both read it stale cannot both replace it.
 *
 * @param repoRoot - absolute path to the checkout the run works in; the record names it.
 * @param slug - the plan slug.
 * @param deps - test seams.
 * @param run - which run takes the lock; the record names it.
 * @returns this process's record, or `null` where another run holds the slug.
 * @throws where the lock's directory cannot be read or written.
 */
export const takeImplementLock = (
  repoRoot: string,
  slug: string,
  deps: ImplementLockDeps = {},
  run: ImplementRunKind = 'implement',
): ImplementHolder | null => {
  const probe = deps.probe ?? processProbeSystem();
  const now = deps.now ?? Date.now;
  const lock = implementLockPath(repoRoot, slug);
  const self = probe.self();
  const mine: ImplementHolder = {
    pid: self.pid,
    startedAt: self.startedAt,
    pgid: self.leadsGroup ? self.pid : null,
    at: now(),
    agent: null,
    run,
    tree: lockTree(repoRoot),
  };
  const text = encodeImplementHolder(mine);
  if (publishLock(lock, text)) return mine;
  const seen = readLock(lock);
  if (seen !== null && lockHolds(seen, probe, now())) return null;
  deps.onStep?.('stale-read');
  const guard = `${lock}.guard`;
  if (!takeGuard(guard)) return null;
  try {
    const current = readLock(lock);
    if (current !== null && lockHolds(current, probe, now())) return null;
    deps.onStep?.('guarded');
    fs.rmSync(lock, { force: true });
    return publishLock(lock, text) ? mine : null;
  } finally {
    fs.rmSync(guard, { force: true });
  }
};

/** Whether the lock text is the record `mine` took. */
const isMine = (text: string | null, mine: ImplementHolder): boolean => {
  const holder = text === null ? null : decodeImplementHolder(text);
  return holder !== null && holder.pid === mine.pid && holder.at === mine.at && holder.startedAt === mine.startedAt;
};

/**
 * Adds the run's agent process to the lock `mine` took, so the lock holds while
 * the agent lives even where the holder is gone. A lock that is no longer
 * `mine` is left alone.
 *
 * @param repoRoot - absolute path to the repository root.
 * @param slug - the plan slug.
 * @param mine - the record {@link takeImplementLock} returned.
 * @param agent - the agent's pid and start time.
 * @param options - `asHolder` makes the agent the lock's holder, for a run that outlives its starter:
 *   the lock then holds while that run lives and frees when it dies.
 */
export const recordImplementAgent = (
  repoRoot: string,
  slug: string,
  mine: ImplementHolder,
  agent: LockedProcess,
  options: { readonly asHolder?: boolean } = {},
): void => {
  const lock = implementLockPath(repoRoot, slug);
  const scratch = `${lock}.${process.pid}.agent.tmp`;
  try {
    if (!isMine(readLock(lock), mine)) return;
    const record = options.asHolder ? { ...mine, pid: agent.pid, startedAt: agent.startedAt, pgid: null, agent } : { ...mine, agent };
    fs.writeFileSync(scratch, encodeImplementHolder(record), 'utf8');
    fs.renameSync(scratch, lock);
  } catch {
    /* the holder's own record still holds the slug */
  } finally {
    fs.rmSync(scratch, { force: true });
  }
};

/**
 * Removes the lock `mine` took. A lock that is no longer `mine` is left alone.
 *
 * @param repoRoot - absolute path to the repository root.
 * @param slug - the plan slug.
 * @param mine - the record {@link takeImplementLock} returned.
 */
export const releaseImplementLock = (repoRoot: string, slug: string, mine: ImplementHolder): void => {
  const lock = implementLockPath(repoRoot, slug);
  try {
    if (isMine(readLock(lock), mine)) fs.rmSync(lock, { force: true });
  } catch (err) {
    // An implement lock left behind frees on its age bound; a brief lock holds
    // until its holder exits, which for the board is a restart. Logged so that
    // case is visible.
    console.error(`could not release the implement lock for ${slug}: ${err instanceof Error ? err.message : String(err)}`);
  }
};

/**
 * Whether an implement run for `slug` holds its lock, in any process on this
 * machine.
 *
 * Reads the lock file {@link takeImplementLock} writes and decides through
 * {@link implementLockHeld}. A missing, unreadable or unparseable lock holds
 * nothing.
 *
 * @param repoRoot - absolute path to the repository root.
 * @param slug - the plan slug.
 * @param deps - test seams; `onStep` is not called.
 * @returns whether a run holds the slug's implement lock.
 */
export const implementRunning = (repoRoot: string, slug: string, deps: ImplementLockDeps = {}): boolean =>
  heldImplementLock(repoRoot, slug, deps) !== null;

/**
 * The record of the run that holds the implement lock for `slug`, read the way
 * {@link implementRunning} reads it.
 *
 * @param repoRoot - absolute path to the repository root.
 * @param slug - the plan slug.
 * @param deps - test seams; `onStep` is not called.
 * @returns the holding record, or `null` where no run holds the slug or the lock cannot be read.
 */
export const heldImplementLock = (
  repoRoot: string,
  slug: string,
  deps: ImplementLockDeps = {},
): ImplementHolder | null => {
  try {
    const text = readLock(implementLockPath(repoRoot, slug));
    return text === null ? null : holdingRecord(text, deps.probe ?? processProbeSystem(), (deps.now ?? Date.now)());
  } catch {
    return null;
  }
};

/** Who holds a slug's implement lock, and the sentence that says so. */
export interface ImplementLockRefusal {
  /** The holder, as seen from the asking checkout. */
  holder: ImplementLockHolder;
  /** The sentence to report, naming the log the holder writes where one is known. */
  detail: string;
  /** The log the holder writes; `null` where the holder is unknown. */
  log: string | null;
}

/**
 * Names the run that holds the implement lock for `slug`, as seen from the
 * checkout `repoRoot`, in the words a refusal reports.
 *
 * @param repoRoot - absolute path to the asking checkout.
 * @param slug - the plan slug.
 * @param holder - the holding record; `null` where the run released the lock before it was read.
 * @returns the holder's kind, the sentence to report and the holder's log. Naming
 *   another checkout's log creates nothing there.
 */
export const implementLockRefusal = (
  repoRoot: string,
  slug: string,
  holder: ImplementHolder | null,
): ImplementLockRefusal => {
  const kind = implementLockHolder(holder, lockTree(repoRoot));
  const tree = holder?.tree ?? repoRoot;
  const log = {
    implement: implementLogPath(repoRoot, slug),
    brief: newestBriefLog(tree, slug),
    desk: agentLogPathReadOnly(tree, 'implement', slug, 'log'),
    unknown: null,
  }[kind];
  const detail = {
    implement: `an implement for \`${slug}\` is already running — see ${log}`,
    brief: `a brief run for \`${slug}\` holds its implement lock${log === null ? '' : ` — see ${log}`}`,
    desk: `an implement for \`${slug}\` is already running in ${tree} — see ${log}`,
    unknown: `an implement or brief run for \`${slug}\` holds its implement lock`,
  }[kind];
  return { holder: kind, detail, log };
};

/**
 * `tree`'s current branch, by the same read `git status` uses — empty for a
 * detached HEAD, which is a real answer, not a failure.
 *
 * @param tree - the checkout to read.
 * @param scriptDir - the scripts directory the `Trees` port reads through.
 * @returns the branch name, or `null` where git could not answer at all.
 */
const checkedOutBranch = (tree: string, scriptDir: string): string | null => {
  const read = treesGit({ repoRoot: tree, scriptDir }).currentBranchSync(tree);
  return read.ok ? read.value : null;
};

/**
 * `tree`'s `git status --porcelain`, or `null` where git could not answer —
 * read the same way before and after a run so the two are comparable.
 *
 * @param tree - the checkout to read.
 * @param scriptDir - the scripts directory the `Trees` port reads through.
 */
const mainCheckoutStatus = (tree: string, scriptDir: string): string | null => {
  const read = treesGit({ repoRoot: tree, scriptDir }).statusSync(tree);
  return read.ok ? read.value : null;
};

/**
 * Logs the porcelain paths present after a run that were not present before
 * it, by name — observability for a run that writes into the main checkout
 * when it should not, not a guard. It removes nothing and blocks nothing: a
 * `--brief-only` run books the brief and the `Started:` record through
 * `plot-brief-book.sh` in a disposable worktree and should add no path here,
 * but a run that deviates leaves a trail in the log instead of a silent
 * leftover like the three runs on 2026-10-26 that prompted this check.
 *
 * @param tree - the checkout {@link startImplement} ran in.
 * @param before - this tree's porcelain status captured before the run.
 * @param scriptDir - the scripts directory the `Trees` port reads through.
 */
const logMainCheckoutDrift = (tree: string, before: string | null, scriptDir: string): void => {
  const after = mainCheckoutStatus(tree, scriptDir);
  if (before === null || after === null || after === before) return;
  const beforeLines = new Set(before.split('\n').filter((line) => line !== ''));
  const addedLines = after.split('\n').filter((line) => line !== '' && !beforeLines.has(line));
  if (addedLines.length === 0) return;
  console.error(`${tree} holds paths this run added and did not commit or remove: ${addedLines.join(', ')}`);
};

/**
 * Checks `branch` out in `tree`, the checkout {@link checkedOutBranch} read
 * before the run started. A plain `git checkout`: it moves `HEAD` and does not
 * undo an uncommitted write to the working tree.
 *
 * @param tree - the checkout to restore.
 * @param branch - the branch {@link checkoutRestore} answered; must exist.
 * @param scriptDir - the scripts directory the `Trees` port reads through.
 * @returns `null` where git checked the branch out, else git's refusal, or
 *   `git checkout failed` where git printed none.
 */
const restoreCheckedOutBranch = (tree: string, branch: string, scriptDir: string): string | null => {
  const result = treesGit({ repoRoot: tree, scriptDir }).checkoutSync(tree, branch);
  if (result.ok) return null;
  return result.reason?.replace(/\s*\n\s*/g, ' ') ?? 'git checkout failed';
};

/** What {@link checkoutRestore} reads at the end of a run that shared the main checkout. */
interface CheckoutRestoreInput {
  /** The branch the checkout was on when the run started; `''` for a detached HEAD. */
  readonly startedOn: string;
  /** Whether another implement or brief run held the same checkout when this run started. */
  readonly overlappedAtStart: boolean;
  /** The branch the checkout is on when the run ends; `''` for a detached HEAD or an unread branch. */
  readonly endedOn: string;
  /** The repository's default branch; `''` where it could not be read. */
  readonly defaultBranch: string;
  /** Whether another implement or brief run holds the same checkout when this run ends. */
  readonly siblingLive: boolean;
}

/** Where the checkout goes when a run ends: back to a branch, or kept with the reason. */
type CheckoutRestore =
  | { readonly kind: 'restore'; readonly to: string }
  | { readonly kind: 'keep'; readonly reason: 'another-run' | 'detached' | 'unchanged' };

/**
 * Where the main checkout goes when a run ends. A live sibling run keeps it; otherwise it returns to the branch the run started on, or to the default branch where another run held the checkout at the start.
 *
 * @param input - the readings at the run's start and end.
 * @returns `restore` with the target branch, or `keep` with the reason.
 */
const checkoutRestore = (input: CheckoutRestoreInput): CheckoutRestore => {
  if (input.siblingLive) return { kind: 'keep', reason: 'another-run' };
  const target = input.overlappedAtStart ? input.defaultBranch : input.startedOn;
  if (target === '') return { kind: 'keep', reason: 'detached' };
  if (input.endedOn === target) return { kind: 'keep', reason: 'unchanged' };
  return { kind: 'restore', to: target };
};

/** The lock file name {@link implementLockPath} gives a slug, with the slug captured. */
const IMPLEMENT_LOCK_NAME = /^plot-implement-(.+)\.state\.lock$/;

/**
 * How many runs for plans other than `exceptSlug` hold their lock on this
 * machine and settle the checkout when they end, read through
 * {@link heldImplementLock} and {@link settlesCheckout}. A brief run and a
 * detached run hold a lock but never settle the checkout, so they are left out:
 * a run that keeps its move for one of them leaves nothing to restore it. An
 * unreadable lock directory or lock counts as no run.
 *
 * @param repoRoot - absolute path to the repository root.
 * @param exceptSlug - the plan slug of the asking run, left out of the count.
 * @param deps - the implement lock's test seams.
 * @returns the number of live sibling runs that settle the checkout.
 */
export const liveCheckoutRuns = (repoRoot: string, exceptSlug: string, deps: ImplementLockDeps = {}): number => {
  let names: string[];
  try {
    names = fs.readdirSync(path.dirname(implementLockPath(repoRoot, exceptSlug)));
  } catch {
    return 0;
  }
  return names
    .map((name) => IMPLEMENT_LOCK_NAME.exec(name)?.[1])
    .filter((slug): slug is string => slug !== undefined && slug !== exceptSlug)
    .filter((slug) => {
      const holder = heldImplementLock(repoRoot, slug, deps);
      return holder !== null && settlesCheckout(holder);
    }).length;
};

/**
 * The repository's default branch, read from `refs/remotes/origin/HEAD`; `''`
 * where it cannot be read.
 *
 * @param tree - the checkout to read.
 */
const defaultBranchOf = (tree: string): string => {
  const read = refFilesFs(tree).defaultBranch();
  return read.ok ? read.value : '';
};

/**
 * Reads the checkout's branch, asks {@link checkoutRestore} where it goes, acts
 * on the answer, and appends one `checkout:` line to `log` that names the
 * branch found and what happened.
 *
 * @param tree - the main checkout the run shared.
 * @param scriptDir - the scripts directory the `Trees` port reads through.
 * @param log - the implement log the board shows.
 * @param reading - what the run read at its start, and whether a sibling holds the checkout now.
 */
const settleCheckout = (
  tree: string,
  scriptDir: string,
  log: string,
  reading: { startedOn: string; overlappedAtStart: boolean; siblingLive: boolean },
): void => {
  const endedOn = checkedOutBranch(tree, scriptDir) ?? '';
  const answer = checkoutRestore({
    ...reading,
    endedOn,
    defaultBranch: reading.overlappedAtStart ? defaultBranchOf(tree) : '',
  });
  const found = endedOn === '' ? '(detached)' : endedOn;
  let line: string;
  if (answer.kind === 'keep') {
    line = `checkout: found ${found}, kept (${answer.reason})`;
  } else {
    const refusal = restoreCheckedOutBranch(tree, answer.to, scriptDir);
    line = refusal === null ? `checkout: found ${found}, restored ${answer.to}` : `checkout: could not restore ${answer.to}: ${refusal}`;
  }
  try {
    fs.appendFileSync(log, `${line}\n`, 'utf8');
  } catch {
    console.error(line);
  }
};

/** What {@link startImplement} could not do before the child existed. */
export interface ImplementStartFailure {
  /** The message to report, already suitable for an operator. */
  detail: string;
  /** Set where another live run holds the slug's lock, so the caller refuses rather than fails. */
  running?: true;
  /** Who holds the lock, as seen from the starting checkout; set with `running`. */
  holder?: ImplementLockHolder;
  /** The log the holder writes; set with `running` where the holder is known. */
  log?: string;
}

/**
 * Start `/plot-implement <slug>` through the `agentRun` port, and record its
 * outcome where {@link readRunState} reads it back.
 *
 * ONE START FOR TWO ROUTES. `/api/implement` and `/api/dispatch` run the SAME
 * command through the SAME prompt into the SAME log, so the state file the
 * status route reads is written for both.
 *
 * The implement lock is TAKEN first ({@link takeImplementLock}), then the
 * state file reads `running <pid>`, and the log is truncated last: a start that
 * loses the race to a live run fails with `running` and `holder` set and has destroyed
 * nothing of the winner's. The lock names the agent process once it starts and
 * is removed when the run ends. Both the state file and the log are read back
 * as the answer, and a stale one reports a previous attempt's outcome for this
 * one. The run is bounded by {@link IMPLEMENT_TIMEOUT_MS}; a run ended on the
 * bound records `124`. A `detached` run on the `command` runner outlives this
 * process: its launcher records the exit code in the plan-keyed and the
 * branch-keyed state files, the lock names the run as its holder so it frees
 * when the run dies, and `onExit` and the checkout restore do not run.
 *
 * @param opts - where the repository and its scripts are; `repoRoot` names the log.
 * @param slug - the plan slug, already `SLUG_RE`-validated by the caller.
 * @param command - the usable `Implement command` fragment.
 * @param onExit - called with the run's recorded code once it ends, after the
 *   state file is written. Anything it throws is logged and recorded as `1`.
 * @param readCfg - the config reader for every other key; {@link readConfig} where absent.
 * @param branch - the branch the run briefs, chosen by the caller before the spawn;
 *   `null` leaves the run naming none. It is recorded beside the plan-keyed state,
 *   with its own `running <pid>` state, and passed to the run as `PLOT_BRIEF_BRANCH`.
 * @param lockDeps - the implement lock's test seams.
 * @param detached - `true` to start a `command` run that outlives this process.
 * @param home - the plan's sprint branch, which the prompt names as `--branch`;
 *   `''` for the default branch.
 * @returns the log path, or a failure where the lock or the log could not be written.
 */
export const startImplement = (
  opts: ConfigReadOptions,
  slug: string,
  command: string,
  onExit?: (code: number) => void,
  readCfg: BoardConfigReader = readConfig,
  branch: string | null = null,
  lockDeps: ImplementLockDeps = {},
  detached = false,
  home = '',
): { log: string } | { failure: ImplementStartFailure } => {
  const log = implementLogPath(opts.repoRoot, slug);
  const statePath = implementStatePath(opts.repoRoot, slug);
  const branchStatePath = branch === null ? null : implementBranchStatePath(opts.repoRoot, slug, branch);
  const cannotOpen = (err: unknown): { failure: ImplementStartFailure } => ({
    failure: { detail: `cannot open ${log}: ${err instanceof Error ? err.message : String(err)}` },
  });
  let mine: ImplementHolder | null;
  try {
    mine = takeImplementLock(opts.repoRoot, slug, lockDeps);
  } catch (err) {
    return cannotOpen(err);
  }
  if (mine === null) {
    const refusal = implementLockRefusal(opts.repoRoot, slug, heldImplementLock(opts.repoRoot, slug, lockDeps));
    return {
      failure: { detail: refusal.detail, running: true, holder: refusal.holder, ...(refusal.log === null ? {} : { log: refusal.log }) },
    };
  }
  const held = mine;
  const release = (): void => releaseImplementLock(opts.repoRoot, slug, held);
  try {
    markBoardRun(statePath, log);
  } catch (err) {
    release();
    return cannotOpen(err);
  }
  try {
    // Truncated, not appended — this log is read back AS the answer, and an
    // appended one would show a previous attempt's error after a later success.
    fs.rmSync(implementBranchRecordPath(opts.repoRoot, slug), { force: true });
    fs.writeFileSync(log, '', 'utf8');
    if (branch !== null && branchStatePath !== null) {
      fs.writeFileSync(implementBranchRecordPath(opts.repoRoot, slug), branch, 'utf8');
      markBoardRun(branchStatePath, log);
    }
  } catch (err) {
    writeState(statePath, 1);
    release();
    return cannotOpen(err);
  }

  // Captured before the agent runs and handed to `checkoutRestore` when it
  // ends. A detached HEAD reads as `''`. A run that starts while another run
  // holds the checkout may find it on that run's branch, so the rule then
  // targets the default branch instead of `startedOn`.
  const startedOn = checkedOutBranch(opts.repoRoot, opts.scriptsDir);
  const overlappedAtStart = liveCheckoutRuns(opts.repoRoot, slug, lockDeps) > 0;
  // Read alongside `startedOn`, for the same reason: compared against the
  // same checkout's status once the run ends, by {@link logMainCheckoutDrift}.
  const statusBefore = mainCheckoutStatus(opts.repoRoot, opts.scriptsDir);

  // NOTHING from the request is interpolated into a shell string: the prompt
  // names the slug, which is `SLUG_RE`-bounded, and travels as ONE argument.
  void startBoardRun(
    opts,
    {
      role: 'implement',
      fragmentKey: IMPLEMENT_COMMAND_KEY,
      // THE CALLER'S FRAGMENT, not a second read of the key: both callers have
      // already refused an unusable one.
      readCfg: (o, key, fallback) => (key === IMPLEMENT_COMMAND_KEY ? command : readCfg(o, key, fallback)),
      tree: opts.repoRoot,
      prompt: composeImplementPrompt(slug, home),
      env: {
        // THE DECLARATION, not a switch — the same one `idea.ts` sets. On drift
        // `/plot-implement` step 2 stops and reports rather than asking.
        PLOT_UNATTENDED: '1',
        // Marks a run that pushes no slice branch, for a push gate that reads it.
        PLOT_BRIEF_ONLY: '1',
        PLOT_PLAN_SLUG: slug,
        ...(branch === null ? {} : { PLOT_BRIEF_BRANCH: branch }),
      },
      logFile: log,
      statePath,
      boundSeconds: IMPLEMENT_TIMEOUT_MS / 1000,
      onStarted: (pid) => recordImplementAgent(opts.repoRoot, slug, held, { pid, startedAt: Date.now() }),
      ...(detached ? { detached: { alsoState: branchStatePath === null ? [] : [branchStatePath] } } : {}),
      onDetached: (pid) =>
        recordImplementAgent(opts.repoRoot, slug, held, { pid, startedAt: Date.now() }, { asHolder: true }),
    },
    (record) => {
      // Decided on every exit this callback sees — success, an agent
      // failure, and the `IMPLEMENT_TIMEOUT_MS` kill all end here — and
      // before `release()`. A run that ends while another run holds the
      // checkout keeps it; the run that ends last restores it.
      settleCheckout(opts.repoRoot, opts.scriptsDir, log, {
        startedOn: startedOn ?? '',
        overlappedAtStart,
        siblingLive: liveCheckoutRuns(opts.repoRoot, slug, lockDeps) > 0,
      });
      // Logging only — it removes nothing. See {@link logMainCheckoutDrift}.
      logMainCheckoutDrift(opts.repoRoot, statusBefore, opts.scriptsDir);
      // The plan-keyed state file already records the end; the branch-keyed
      // one and the lock follow before anything that can throw.
      writeState(branchStatePath, record.code);
      release();
      onExit?.(record.code);
    },
  ).then((runner) => {
    // A run this process left to the board calls no end handler.
    if (runner === 'refused') release();
  });
  return { log };
};
