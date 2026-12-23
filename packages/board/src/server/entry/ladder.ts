// THE COMMIT+PUSH LADDER, SHARED. `plot-deliver.sh`'s mechanical half
// (`deliver.ts`) and `plot-approve.sh`'s (`approve.ts`) both stage a plan
// edit in a booking worktree, commit it attributed to a human, and push to
// the default branch, retrying on rejection. The steps and the receipt
// formats are one implementation; a second copy would be an undeclared
// duplicate of the pair `state-receipt.corpus.test.ts` already keeps in sync
// against the shell.
import { createHash } from 'node:crypto';
import { existsSync, lstatSync, mkdirSync, readdirSync, readlinkSync, realpathSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import type { PortResult, Refs, Scripts, Trees } from '@plot-pm/domain';
import type { Processes } from '@plot-pm/domain/ports/processes';
import { bookingLeftovers, staleBookingTree } from '@plot-pm/domain/rules/stale-booking';
import { cutRef, writeTarget, type StateWriteTarget } from '@plot-pm/domain/rules/write-target';
import { activeLinksOfPlan, type ActiveIndexEntry, type IndexSymlinkPlacement } from '@plot-pm/domain/rules/index-symlink';

/** Prints to stdout, matching the scripts' unprefixed `step:`/`summary:` lines. */
export type Printer = (s: string) => void;

/** Pins a branch tip under `refs/plot/reaped/<branch>/<sha>`, so a removed branch can be restored by name. */
export interface TipPin {
  /**
   * @param branch - the branch whose tip is pinned.
   * @param sha - the tip.
   * @returns the pin ref, or `failed` where the branch or sha is empty or `git update-ref` fails.
   */
  pin: (branch: string, sha: string) => Promise<PortResult<string>>;
}

/**
 * The {@link TipPin} that writes the pin ref with `git update-ref` in `cwd`.
 *
 * @param cwd - the repository the ref is written in.
 * @returns the pin.
 */
export const gitTipPin = (cwd: string): TipPin => ({
  pin: async (branch, sha) => {
    if (branch === '' || sha === '') return { ok: false, why: 'failed' };
    const ref = `refs/plot/reaped/${branch}/${sha}`;
    const { runProcess } = await import('@plot-pm/domain/adapters/run-script');
    const write = await runProcess('git', ['update-ref', ref, sha], { cwd });
    return write.code === 0 ? { ok: true, value: ref } : { ok: false, why: 'failed' };
  },
});

/**
 * Takes or releases the default-branch push lock for one holder.
 *
 * Swappable so the deterministic unit test can drive a FIFO fake lock with no
 * real subprocess and no real timers; {@link realLockFor} is the default and
 * is what every production caller and the real-repo test use.
 */
export interface PushLock {
  /**
   * @param write - how to print the one `step:` line naming the holder,
   *   where this call must wait rather than acquiring at once.
   * @returns `'held'` once acquired; `'locked'` on a no-progress timeout (exit 6).
   */
  take(holder: string, action: string, write: Printer): Promise<'held' | 'locked'>;
  release(holder: string): Promise<void>;
}

/** The ports `commitAndPush` and the receipt writers need from a caller's `Context`. */
export interface LadderContext {
  repoRoot: string;
  scripts: Scripts;
  trees: Trees;
  /** Sleeps between push attempts; the jittered 2 to 10 s wait where absent. */
  retryWait?: () => Promise<void>;
  /** The default-branch push lock; {@link realLockFor} where absent. */
  lock?: PushLock;
  /** Answers whether a leftover booking's pid is alive; `processesShell` where absent. */
  processes?: Pick<Processes, 'isAlive'>;
  /** Resolves a leftover booking branch's tip; `refsGit` where absent. */
  refs?: Pick<Refs, 'resolve'>;
  /** Pins a leftover booking branch's tip before its removal; {@link gitTipPin} where absent. */
  pinnedTips?: TipPin;
}

/** The maintainer's number (issue #1737): five attempts in total before `commitAndPush` gives up. */
const DEFAULT_ATTEMPTS = 5;

/** A jittered 2 to 10 second wait between attempts — the real clock `commitAndPush` sleeps by default. */
const defaultWait = async (): Promise<void> => {
  const ms = 2000 + Math.random() * 8000;
  await new Promise((resolve) => setTimeout(resolve, ms));
};

/**
 * The local calendar date of `now`, as `date +%Y-%m-%d` prints it.
 *
 * @param now - the instant to read; the current time when omitted.
 * @returns the date in the process's local time zone, `YYYY-MM-DD`.
 */
export const localDate = (now: Date = new Date()): string =>
  `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

/**
 * The git blob object name of a string, as `git hash-object --stdin` computes
 * it: `sha1("blob " + byteLength + "\0" + content)`.
 *
 * NOT {@link Refs.hashFilesSync} — that operation is `--stdin-paths`, which
 * hashes the CONTENT OF THE FILE each path names, where the shell's
 * `_receipt_file` hashes the PATH STRING ITSELF (`printf '%s' "$1" |
 * git hash-object --stdin`). The two answer different questions and a
 * corpus comparison against the shell is what caught the substitution.
 *
 * @param content - the bytes to hash, as `git hash-object` would receive them on stdin.
 * @returns the 40-character hex object name.
 */
export const gitBlobOid = (content: string): string => {
  const bytes = Buffer.from(content, 'utf8');
  const hash = createHash('sha1');
  hash.update(`blob ${bytes.length}\0`);
  hash.update(bytes);
  return hash.digest('hex');
};

/**
 * Writes a state receipt the way `plot-state-receipt.sh`'s `record_state_receipt`
 * does: one file per receipt, named by the git blob oid of the repo-relative
 * path, holding `<rel>\t<value>\n`.
 *
 * WRITTEN AGAINST THE MAIN REPOSITORY, not the booking worktree — a receipt is
 * read by `plot-state-gate.sh` in the caller's own checkout, and `.plot/state/`
 * is untracked, so the booking worktree's copy would vanish with it.
 */
export const recordStateReceipt = (repoRoot: string, relPath: string, value: string): void => {
  const oid = gitBlobOid(relPath);
  const dir = path.join(repoRoot, '.plot', 'state', 'state-receipts');
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, oid), `${relPath}\t${value}\n`);
};

/**
 * Spends the action receipt, the file `plot-controller-gate.sh`'s
 * `spend_action_receipt` deletes on completion.
 *
 * KEYED ON THE ACTION WORD (`approve`/`deliver`/`release`), NOT THE SCRIPT
 * NAME. The shell function takes either spelling and normalises through
 * `_action_of` before touching a path — `spend_action_receipt('plot-deliver.sh')`
 * deletes `.plot/state/action-receipts/deliver`, never a file literally named
 * `plot-deliver.sh`. These entries have no shell left to source that function
 * from, so each writes the already-normalised word directly: the caller
 * passes `'approve'`, `'deliver'` or `'release'`, never a `.sh` name.
 *
 * @param repoRoot - the main repository, where `.plot/state/` lives.
 * @param action - `'approve'`, `'deliver'` or `'release'`.
 */
export const spendActionReceipt = (repoRoot: string, action: 'approve' | 'deliver' | 'release'): void => {
  const file = path.join(repoRoot, '.plot', 'state', 'action-receipts', action);
  try {
    unlinkSync(file);
  } catch {
    // Not present — nothing to spend, and nothing this run should fail on.
  }
};

/** The `push:` outcome word `plot-push-main.sh` printed, or `'unknown'` where none was found. */
export const pushReportOf = (stdout: string): string => {
  for (const line of stdout.split('\n')) {
    const match = line.match(/^push: ([a-z]*)/);
    if (match) return match[1] || 'unknown';
  }
  return 'unknown';
};

/** A refusal carrying the sentence to print on stderr, and the exit code to use. */
export class Refused extends Error {}

/**
 * Counts this process's own lock holds, so concurrent `commitAndPush` calls in
 * one board process never share a holder identity.
 *
 * The board runs as one Node process handling several `/api/*` requests at
 * once — the measured incident (53 parallel `/api/release` calls) is exactly
 * that. `process.pid` alone would make every in-process call look like the
 * SAME holder to `plot-push-lock.ts`'s `PLOT_PUSH_LOCK_HOLDER` check, so two
 * unrelated pushes would each think the other had already taken the lock.
 */
let holderSeq = 0;

/**
 * A lock-holder id unique to one `commitAndPush` call, even across concurrent
 * calls in this process: `<pid>.<seq>`. `plot-push-lock.ts` reads the part
 * before the dot as the OS pid that keeps the lock alive.
 */
const nextHolderId = (): string => `${process.pid}.${++holderSeq}`;

/**
 * Pushes a ref at a target through the push lock.
 *
 * @param ctx - the ladder's script runner.
 * @param source - the ref or branch to push.
 * @param target - the branch or full ref to push it at.
 * @param env - extra environment for the script.
 * @returns the script's exit code and output.
 */
export const pushUnderLock = (
  ctx: LadderContext,
  source: string,
  target: string,
  env: Record<string, string> = {},
) => ctx.scripts.awaited('plot-push-main.sh', [source, target], { env });

/** The default-branch lock helper `plot-push-main.sh` also takes. */
const LOCK = 'plot-push-lock.ts';

/**
 * The outer bound on one `plot-push-lock.ts take`: its no-progress bound
 * (`PLOT_PUSH_LOCK_WAIT`, 120 s) plus its stale bound (`PLOT_PUSH_LOCK_STALE_S`,
 * 600 s) plus 60 s, so the helper's own exit 6 or stale break always comes
 * first. The `Scripts` port's 120 s default would end the take before either.
 *
 * @param env - the environment the helper inherits.
 * @returns the timeout in milliseconds.
 */
export const lockTakeTimeoutMs = (env: NodeJS.ProcessEnv = process.env): number => {
  const seconds = (name: string, fallback: number): number => {
    const value = Number(env[name] ?? fallback);
    return Number.isFinite(value) && value > 0 ? value : fallback;
  };
  return (seconds('PLOT_PUSH_LOCK_WAIT', 120) + seconds('PLOT_PUSH_LOCK_STALE_S', 600) + 60) * 1000;
};

/**
 * The real {@link PushLock}: `plot-push-lock.ts`, run through the `Scripts`
 * port's `awaited`, which runs a `.mjs` helper under Node in `repoRoot`.
 *
 * `take` makes one attempt per call; a 6 (`locked`, the wait outlived
 * `PLOT_PUSH_LOCK_WAIT` with no progress) is the caller's to decide on, not
 * retried in here — see `commitAndPush`'s own exit-6 branch, which loops back
 * to retake without spending an attempt.
 */
export const realLockFor = (scripts: Scripts, env: NodeJS.ProcessEnv = process.env): PushLock => ({
  take: async (holder, action, write) => {
    const ran = await scripts.awaited(LOCK, ['take', holder, action], { timeoutMs: lockTakeTimeoutMs(env) });
    if (ran.code === 0) return 'held';
    if (ran.code !== 6) {
      // A take cut short may have created the lock under `holder` before it
      // died; release removes it only where the owner line names `holder`.
      await scripts.awaited(LOCK, ['release', holder]);
      const why = ran.interrupted === undefined ? '' : ` (the helper was cut short by ${ran.interrupted})`;
      throw new Refused(`could not take the default-branch push lock${why}.\n${ran.stderr}`);
    }
    const held = ran.stderr.match(/held by pid (\S+) running (.+?);/);
    write(`step: waiting for the default-branch lock held by pid ${held?.[1] ?? 'unknown'} (${held?.[2] ?? 'an unknown action'})\n`);
    return 'locked';
  },
  release: async (holder) => {
    await scripts.awaited(LOCK, ['release', holder]);
  },
});

/**
 * Resolves the `State branch` key into the ref a booking is pushed at.
 *
 * @param ctx - the ladder's ports.
 * @param main - the default branch's short name.
 * @returns the state target, or `null` where no key is declared.
 * @throws {Refused} where the key is not a usable ref name.
 */
export const stateTargetOf = async (ctx: LadderContext, main: string): Promise<StateWriteTarget | null> => {
  const read = typeof ctx.scripts.config === 'function' ? await ctx.scripts.config('State branch', '') : null;
  const target = writeTarget(read?.ok ? read.value : '', main);
  if (target.kind === 'invalid') {
    throw new Refused(`the State branch key is refused: ${target.reason}.\n  Fix it in ## Plot Config; nothing was written.`);
  }
  return target.kind === 'state' ? target : null;
};

/**
 * Which branch a booking lands on: `default` is the default branch, which a
 * declared `State branch` key redirects to the state ref; `named` is the
 * branch the caller names, pushed as named with no redirect.
 */
export type BookingOnto = 'default' | 'named';

/** The ref a booking pushes at: the full state ref where one is declared, else `main`. */
export const pushTargetOf = (target: StateWriteTarget | null, main: string): string => (target === null ? main : target.pushRef);

/** A worktree that still holds the booking branch after {@link clearStaleBooking} ran. */
export interface KeptBooking {
  /** The worktree's path, as git lists it. */
  path: string;
  /** The pid its path names, or `null` where the path names none. */
  pid: number | null;
  /** The pid's liveness: `true` alive, `false` gone, `null` unasked or unanswered. */
  alive: boolean | null;
}

/** Writes one line to stderr. */
const toStderr: Printer = (s) => {
  process.stderr.write(s.endsWith('\n') ? s : `${s}\n`);
};

/** `tmpwt` with its directory resolved as git lists worktree paths, or as given where that directory does not resolve. */
const asListed = (tmpwt: string): string => {
  try {
    return path.join(realpathSync(path.dirname(tmpwt)), path.basename(tmpwt));
  } catch {
    return tmpwt;
  }
};

/**
 * Removes a leftover booking worktree that holds `bookbr` at the caller's own
 * path prefix with a pid that is gone, so the booking's cut can take the branch.
 *
 * Reads `Trees.list()` and `Processes.isAlive` per candidate pid, and asks
 * `staleBookingTree` which path to remove. It resolves `refs/heads/<bookbr>`
 * and pins it through `TipPin.pin` first; a tip that does not resolve or a
 * pin that does not land removes nothing. It then runs `Trees.removeOnly` and
 * `Trees.deleteBranch`, reads `Trees.list()` again, and prints the removal
 * line only where no worktree holds `bookbr` any more. A failed list, or a
 * `Trees` with no `list`, removes nothing.
 *
 * @param ctx - the ladder's ports.
 * @param tmpwt - the caller's own booking worktree, `<prefix>.<pid>`.
 * @param bookbr - the booking branch.
 * @param write - where the removal line goes; stderr where absent.
 * @returns the worktree that still holds `bookbr` and is not the main
 *   checkout, or `null` where none does or the list could not be read.
 */
export const clearStaleBooking = async (
  ctx: LadderContext,
  tmpwt: string,
  bookbr: string,
  write: Printer = toStderr,
): Promise<KeptBooking | null> => {
  if (typeof ctx.trees.list !== 'function') return null;
  const listed = await ctx.trees.list();
  if (!listed.ok) return null;
  const holder = listed.value.find((tree) => !tree.isMain && tree.branch === bookbr);
  if (holder === undefined) return null;

  const ownPath = asListed(tmpwt);
  // The adapters load here and not at the top: a module that imports this
  // file and never books, such as the state gate's test, loads none of them.
  const { shellContext } = await import('@plot-pm/domain/adapters/scripts');
  const { processesShell } = await import('@plot-pm/domain/adapters/processes/processes-shell');
  const processes = ctx.processes ?? processesShell(shellContext(ctx.repoRoot));
  const leftovers = bookingLeftovers(ownPath, bookbr, listed.value);
  const answers = new Map<number, boolean | null>();
  for (const leftover of leftovers) {
    const read = await processes.isAlive(leftover.pid);
    answers.set(leftover.pid, read.ok ? read.value : null);
  }
  const named = leftovers.find((leftover) => leftover.path === holder.path);
  const kept: KeptBooking = { path: holder.path, pid: named?.pid ?? null, alive: named === undefined ? null : (answers.get(named.pid) ?? null) };

  const stale = staleBookingTree({ ownPath, bookbr, trees: listed.value, alive: (pid) => answers.get(pid) ?? null });
  if (stale === null) return kept;

  const { refsGit } = await import('@plot-pm/domain/adapters/refs/refs-git');
  const refs = ctx.refs ?? refsGit(shellContext(ctx.repoRoot));
  const tip = await refs.resolve(`refs/heads/${bookbr}`);
  if (!tip.ok) return kept;
  const pinnedTips = ctx.pinnedTips ?? gitTipPin(ctx.repoRoot);
  const pinned = await pinnedTips.pin(bookbr, tip.value);
  if (!pinned.ok) return kept;

  const removed = await ctx.trees.removeOnly(stale);
  if (removed.ok) await ctx.trees.deleteBranch(bookbr);
  const after = await ctx.trees.list();
  if (!after.ok || after.value.some((tree) => !tree.isMain && tree.branch === bookbr)) return kept;
  write(`removed a leftover booking worktree ${stale} (pid ${kept.pid} is gone); its tip is pinned at ${pinned.value}`);
  return null;
};

/**
 * The refusal for a booking whose branch a leftover worktree still holds.
 *
 * @param kept - the worktree {@link clearStaleBooking} kept.
 * @param bookbr - the booking branch.
 * @returns the refusal text, naming the path, its pid, the pid's liveness and the command that clears it.
 */
export const keptBookingRefusal = (kept: KeptBooking, bookbr: string): string => {
  const liveness = kept.alive === true ? 'alive' : kept.alive === false ? 'gone' : 'liveness unknown';
  const pid = kept.pid === null ? 'its path names no pid' : `pid ${kept.pid}, ${liveness}`;
  return `a leftover booking worktree ${kept.path} holds ${bookbr} (${pid}).\n  Once that process is no booking, clear it: git worktree remove --force ${kept.path} && git branch -D ${bookbr}`;
};

/**
 * Cuts the booking branch for a lifecycle write, in `tmpwt`.
 *
 * With no `State branch` key the branch starts at `origin/<main>`, as every
 * entry did before the key existed. With one, the branch starts at the state
 * ref's tip (at `origin/<main>` where the origin has no state ref yet, which
 * the push then creates) and `origin/<main>` is merged in, so the state ref
 * stays a descendant of the default branch. The entry's own write follows.
 *
 * @param ctx - the ladder's ports.
 * @param tmpwt - the booking worktree; created when `mode` is `add`, reset when `reset`.
 * @param bookbr - the booking branch.
 * @param main - the default branch's short name.
 * @param mode - `add` for the entry's first cut, `reset` for a retry's re-cut.
 * @returns `ok: false` where the cut could not be prepared; the caller's own refusal follows.
 * @throws {Refused} where the key is invalid, the origin could not be asked about the state ref,
 *   or the forward merge conflicts, naming the files. A first cut removes its own worktree before it throws on a conflict.
 */
export const cutBooking = async (
  ctx: LadderContext,
  tmpwt: string,
  bookbr: string,
  main: string,
  mode: 'add' | 'reset',
): Promise<{ ok: boolean }> => {
  const target = await stateTargetOf(ctx, main);
  const kept = mode === 'add' ? await clearStaleBooking(ctx, tmpwt, bookbr) : null;
  const cut = async (start: string): Promise<{ ok: boolean }> => {
    const done = mode === 'add' ? await ctx.trees.addBranch(tmpwt, bookbr, start) : await ctx.trees.resetBranch(tmpwt, bookbr, start);
    if (!done.ok && kept !== null) throw new Refused(keptBookingRefusal(kept, bookbr));
    return done;
  };
  if (target === null) return cut(`origin/${main}`);

  const state = await ctx.trees.fetchRef(ctx.repoRoot, target.pushRef, target.trackRef);
  if (!state.ok) {
    throw new Refused(`could not ask the origin whether ${target.pushRef} exists.\n  Nothing was written; re-run this once the origin answers.`);
  }
  const defaults = await ctx.trees.fetchRef(ctx.repoRoot, `refs/heads/${main}`, target.defaultRef);
  if (!defaults.ok || !defaults.value) return { ok: false };
  const cutOk = await cut(cutRef(target, state.value));
  if (!cutOk.ok) return { ok: false };
  const merged = await ctx.trees.mergeIn(tmpwt, target.defaultRef, 'plot');
  if (!merged.ok) return { ok: false };
  if (merged.value.length > 0) {
    if (mode === 'add') await ctx.trees.removeWithBranch(tmpwt, bookbr);
    throw new Refused(`merging ${main} into ${target.pushRef} conflicts in ${merged.value.join(', ')}.\n  No record was written. Merge ${main} into ${target.pushRef} by hand, push it, and re-run this.`);
  }
  return { ok: true };
};

/**
 * Runs a booking commit+push: commit whatever the caller already staged
 * (attributed to `who`), push to the default branch, and retry on rejection
 * — the ladder every lifecycle write in `deliver.ts` and `approve.ts` climbs.
 *
 * The staged-change check, the commit and the direct push onto `bookbr` all
 * go through the `trees` port rather than a raw `git` call —
 * {@link LadderContext.trees}'s `hasStagedChanges`/`commitAs`/`push`, so this
 * module adds no new process-reach site.
 *
 * A REJECTED PUSH IS RETRIED, NEVER REPUSHED. The commit that lost the race
 * was cut from a stale base, so retrying it verbatim would still conflict.
 * Each retry fetches the default branch, resets `bookbr` in `tmpwt` to the
 * fresh tip with {@link Trees.resetBranch}, and calls `reapply(tmpwt)`. The
 * caller's `reapply` reads the reset files and runs its transition again on
 * that text, then stages the result. The loop then commits and pushes again.
 * A re-applied write that `main` already holds (`hasStagedChanges` false)
 * reports `nothing-to-commit` rather than a failure, so a re-run is
 * idempotent.
 *
 * Every step that stops a retry prints a `step:` line naming it: a failed
 * fetch, a failed reset, and a `reapply` that throws. A `reapply` error
 * propagates to the caller after its line is printed.
 *
 * @param reapply - redoes the caller's write and staging against the reset
 *   `tmpwt`, from the files it now holds; called before every attempt after
 *   the first.
 * @param attempts - the number of pushes to try in total; five is the
 *   maintainer's number (issue #1737), lowered in a test so it runs in
 *   milliseconds.
 * @param wait - sleeps between attempts; `ctx.retryWait` where given, else a
 *   jittered 2 to 10 s wait.
 * @param onto - `default` where `main` is the default branch, so a declared
 *   `State branch` takes the push; `named` where `main` is a branch the caller
 *   named, which the push and every retry's re-cut target as named.
 * @returns the push outcome word, or `rejected` where every attempt was
 *   refused or a retry step failed.
 */
export const commitAndPush = async (
  ctx: LadderContext,
  tmpwt: string,
  bookbr: string,
  main: string,
  who: string,
  message: string,
  noun: 'approval' | 'delivery' | 'release' | 'verification' | 'design move' | 'PR record' | 'brief booking' | 'supersession' | 'story status' | 'admission',
  nothingMessage: string,
  reapply: (tmpwt: string) => Promise<void>,
  write: Printer,
  attempts: number = DEFAULT_ATTEMPTS,
  wait: () => Promise<void> = ctx.retryWait ?? defaultWait,
  onto: BookingOnto = 'default',
): Promise<{ pushed: string } | { rejected: true }> => {
  const holder = nextHolderId();
  const pushTarget = onto === 'default' ? pushTargetOf(await stateTargetOf(ctx, main), main) : main;
  const action = `push ${bookbr}`;
  const lock = ctx.lock ?? realLockFor(ctx.scripts);
  // The lock spans the fetch/commit/push, not just the push line (the-push-
  // lock-spans-the-booking): a queued writer must not read a base that goes
  // stale the instant another writer's push lands. Taken before the
  // staged-change check (attempt 1) or the fetch (a retry), released as soon
  // as the push outcome for THIS attempt is known — never held across the
  // inter-attempt `wait()`, which is where another writer's turn happens.
  // Exit 6 (`locked`) loops back to retake without spending an attempt or
  // touching fetch/reset — the base did not move, so there is nothing to re-cut.
  const locked = async <T>(body: () => Promise<T>): Promise<T> => {
    while ((await lock.take(holder, action, write)) === 'locked');
    try {
      return await body();
    } finally {
      await lock.release(holder);
    }
  };

  // Attempt 1 has nothing to re-fetch or reset, so it only commits and pushes.
  // Every later attempt holds the lock across fetch → reset → reapply →
  // commit → push as ONE span (the-push-lock-spans-the-booking): splitting
  // the fetch/reset from the commit/push into two separate `locked()` calls
  // would release the lock across `reapply`, leaving a window where another
  // writer's push lands and makes the just-reset base stale again before
  // this attempt ever pushes.
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    const outcome = await locked(async () => {
      if (attempt > 1) {
        const fetched = await ctx.trees.fetch(ctx.repoRoot, main);
        if (!fetched.ok) {
          write(`step: retry stopped — git fetch origin ${main} failed in ${ctx.repoRoot}\n`);
          return { done: true as const, result: { rejected: true as const } };
        }
        const reset = onto === 'default' ? await cutBooking(ctx, tmpwt, bookbr, main, 'reset') : await ctx.trees.resetBranch(tmpwt, bookbr, `origin/${main}`);
        if (!reset.ok) {
          write(`step: retry stopped — could not reset '${bookbr}' to ${pushTarget === main ? `origin/${main}` : pushTarget} in ${tmpwt}\n`);
          return { done: true as const, result: { rejected: true as const } };
        }
        try {
          await reapply(tmpwt);
        } catch (err) {
          write(`step: retry stopped — re-applying the ${noun} to origin/${main} failed\n`);
          throw err;
        }
      }

      const diff = await ctx.trees.hasStagedChanges(tmpwt);
      if (diff.ok && !diff.value) {
        write(`step: ${nothingMessage}\n`);
        return { done: true as const, result: { pushed: 'nothing-to-commit' } };
      }

      const commit = await ctx.trees.commitAs(tmpwt, who, message);
      if (!commit.ok) throw new Refused(`could not commit the ${noun}.\n  See what git refused: git -C ${tmpwt} status\n  Nothing was pushed; re-run this — it is idempotent.`);

      const pushOut = await pushUnderLock(ctx, bookbr, pushTarget, { PLOT_PUSH_LOCK_HOLDER: holder });
      for (const line of `${pushOut.stdout}${pushOut.stderr}`.split('\n')) {
        if (line.length > 0) write(`  ${line}\n`);
      }
      if (pushOut.code === 0) {
        return { done: true as const, result: { pushed: pushReportOf(pushOut.stdout) } };
      }

      // Exit 3 or 4: the Writer App refused before it ever attempted a push
      // (repo unresolvable, token exchange failed, or a malformed/unreadable
      // key). Retrying the identical push cannot succeed, unlike a rejection —
      // so this stops the ladder rather than spending the remaining attempts.
      if (pushOut.code === 3 || pushOut.code === 4) {
        write(`step: push refused (exit ${pushOut.code}) — not retrying\n`);
        return { done: true as const, result: { rejected: true as const } };
      }

      return { done: false as const };
    });
    if (outcome.done) return outcome.result;

    if (attempt === attempts) break;
    write(`step: push rejected — retrying (attempt ${attempt} of ${attempts})\n`);
    await wait();
  }

  write(`step: push rejected after ${attempts} attempts\n`);
  return { rejected: true };
};

/** Resolves a plan path's symlink to the canonical file it names, repository-relative. */
export const realPlanPath = (repoRoot: string, relPath: string): string | null => {
  const abs = path.join(repoRoot, relPath);
  let dir = path.dirname(abs);
  let base = path.basename(abs);
  try {
    const target = readlinkSync(abs);
    const targetAbs = path.isAbsolute(target) ? target : path.join(dir, target);
    dir = path.dirname(targetAbs);
    base = path.basename(targetAbs);
  } catch {
    // Not a symlink — use the path as given.
  }
  const real = path.join(dir, base);
  if (!real.startsWith(`${repoRoot}${path.sep}`) && real !== repoRoot) return null;
  return path.relative(repoRoot, real);
};

/** Removes a scratch file, ignoring an error — it may already be gone. */
export const unlinkSyncSafe = (file: string): void => {
  try {
    unlinkSync(file);
  } catch {
    // Already gone — nothing this run should fail on.
  }
};

/** Whether a path is a symlink, without following it. */
const isSymlink = (p: string): boolean => {
  try {
    return lstatSync(p).isSymbolicLink();
  } catch {
    return false;
  }
};

/**
 * Reads the active index directory's entries with their link targets.
 *
 * @returns the entries, an empty list where the directory does not exist, and
 *   `null` where it exists and cannot be read.
 */
const readActiveIndex = (dirAbs: string): ActiveIndexEntry[] | null => {
  let names: string[];
  try {
    names = readdirSync(dirAbs);
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'ENOENT' ? [] : null;
  }
  return names.map((name) => {
    try {
      return { name, target: readlinkSync(path.join(dirAbs, name)) };
    } catch {
      return { name, target: null };
    }
  });
};

/**
 * Moves a plan's index link from the active index to the delivered index in
 * the booking worktree `wt`, and stages every link path it touches.
 *
 * Creates the delivered link where it is absent and removes every active link
 * whose target is the plan, whatever its name (`activeLinksOfPlan`). Where the
 * active index cannot be read, or the delivered link cannot be created,
 * nothing changes and the active links stay.
 *
 * @param trees - the trees port that stages the links.
 * @param wt - the booking worktree, absolute.
 * @param placement - the link paths and target `indexSymlinkPlacement` computed.
 * @returns `moved` where this call created the delivered link, `already` where
 *   it was present, and `skipped` where the active index could not be read or
 *   the delivered link could not be created.
 */
export const moveIndexLink = async (
  trees: Trees,
  wt: string,
  placement: IndexSymlinkPlacement,
): Promise<'moved' | 'already' | 'skipped'> => {
  const entries = readActiveIndex(path.join(wt, placement.activeDir));
  if (entries === null) return 'skipped';
  const deliveredAbs = path.join(wt, placement.deliveredLink);
  mkdirSync(path.dirname(deliveredAbs), { recursive: true });
  const present = existsSync(deliveredAbs) || isSymlink(deliveredAbs);
  if (!present) {
    try {
      symlinkSync(placement.target, deliveredAbs);
    } catch {
      return 'skipped';
    }
  }
  const activeLinks = activeLinksOfPlan(placement.activeDir, entries, placement.target);
  for (const link of activeLinks) unlinkSyncSafe(path.join(wt, link));
  // A path git never tracked and that is absent fails to stage; that leaves nothing to record.
  for (const link of [placement.activeLink, ...activeLinks]) await trees.stage(wt, [link]);
  await trees.stage(wt, [placement.deliveredLink]);
  return present ? 'already' : 'moved';
};
