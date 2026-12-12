/**
 * Asking for a hand-off brief — the spawn auto-dispatch makes when it skips a
 * plan as `no-brief`.
 *
 * **ASK, DO NOT AWAIT.** The caller reports that it asked; it never waits for
 * the brief. `plot-dispatch.sh` states the same distinction for the shell side
 * — *"`brief_asked=N` COUNTS COMMANDS STARTED, NEVER BRIEFS WRITTEN."* A pass
 * that blocked on one `claude -p` session of unknown length would hold every
 * later branch behind it, and the brief has to reach `origin/main` before a
 * claim can happen anyway.
 *
 * A leaf module beside {@link ./brief-path.js} for the same reason that one is
 * one: the spawn is the only impure thing here, and keeping it out of
 * `auto-dispatch.ts` leaves that file's own rule intact — every read and write
 * in `maybeAutoDispatch`, and `planAutoDispatch` pure.
 */
import fs from 'node:fs';
import { MAIN_CHECKOUT_WRITER_ENV } from '@plot-pm/domain/rules/main-checkout-write';

import { readConfig } from './config-reader.ts';
import type { ActOptions } from './action-log.ts';
import { startBoardRun } from './board-run.ts';
import {
  briefLogPath,
  heldImplementLock,
  implementLockRefusal,
  recordImplementAgent,
  releaseImplementLock,
  takeImplementLock,
  type ImplementLockDeps,
} from './implement-run.ts';
import { usableCommand } from './usable-command.ts';
import { briefPath } from '@plot-pm/fleet/shared/brief-path';

/** The `## Plot Config` key naming the command that writes a brief. */
export const BRIEF_COMMAND_KEY = 'Brief command';

/**
 * The configured brief command, or `''` when there is none to run.
 *
 * **READ FRESH EVERY PASS, never cached at startup**, the rule
 * `readFleetSettings` already follows: a key added while the board runs takes
 * effect on the next pulse rather than on the next restart.
 *
 * `none` answers `''` through {@link usableCommand} — the repo's established
 * spelling for *asked, and we do this by hand*. Running it would spawn `none:
 * command not found` and log that as the reason a brief does not exist.
 *
 * @param opts - the board's options, carrying the repo root and scripts dir.
 * @returns the command as a shell fragment, or `''` when unset or `none`.
 */
export const briefCommand = (opts: ActOptions): string =>
  usableCommand(readConfig(opts, BRIEF_COMMAND_KEY, ''));

/**
 * What the brief writer is told to do.
 *
 * **IT ASKS FOR `/plot-implement`, AND NEVER FOR A BRIEF IN THE AGENT'S OWN
 * WORDS.** `/plot-implement` step 4 owns brief authorship; a prompt describing
 * the brief here would be a second author, and the two would drift. The wording
 * matches `brief_prompt()` in `plot-dispatch.sh` because the two ask the same
 * thing of the same skill.
 *
 * **IT SAYS COMMIT AND PUSH, because the gate reads `origin/<main>`.** A brief
 * left in a working tree is invisible to the gate that asked for it, so the next
 * pass would ask again — writing a file every pulse and never starting a worker.
 *
 * **IT PINS THE PLAN AT A SHA.** `--at <sha>` makes `/plot-implement` read
 * the plan from that commit of `origin/<main>`, the commit the gate read, and
 * not from the working tree of the checkout the run starts in.
 *
 * @param slug - the plan slug, as `/plot-implement` takes it.
 * @param branch - the branch whose brief is missing.
 * @param main - the default branch's name, as the pulse reports it.
 * **A PLAN IN A PLANNING CLONE IS READ AND BOOKED THERE.** With `home`, the
 * sha and `main` are the clone's, and the prompt names the clone's path and
 * repository: `--at <sha>` resolves only in the clone, and the gate reads the
 * clone's refs.
 *
 * @param sha - the commit `origin/<main>` named when the pass read it.
 * @param home - the planning clone that holds the plan; absent for a plan in this repository.
 * @returns the prompt, as one argument.
 */
export const briefAskPrompt = (
  slug: string,
  branch: string,
  main: string,
  sha: string,
  home?: { readonly root: string; readonly repo: string },
): string =>
  home === undefined
    ? `/plot-implement ${slug} --at ${sha} — write the hand-off brief for branch \`${branch}\` at ` +
      `${briefPath(branch)}, then commit and push it to ${main}. The dispatch gate reads ` +
      `that path on origin/${main}, so a brief left uncommitted is invisible to it.`
    : `/plot-implement ${slug} --at ${sha} — the plan lives in the planning repository ${home.repo}, ` +
      `in its clone at ${home.root}: run this in that clone, where ${sha} resolves. Write the hand-off brief ` +
      `for branch \`${branch}\` at ${briefPath(branch)} there, then commit and push it to ${main} of ${home.repo}. ` +
      `The dispatch gate reads that path on the clone's origin/${main}, so a brief left uncommitted is invisible to it.`;

/**
 * Where `askForBrief` writes its log for one branch of a plan.
 * `brief-ask-log.ts` reads the same path through this function, so the writer
 * and the readers share one spelling.
 *
 * @param repoRoot - absolute path to the repository root.
 * @param slug - the plan slug.
 * @param branch - the branch the brief is asked for.
 * @returns the log's absolute path.
 */
export const askForBriefLogPath = briefLogPath;

/**
 * Starts the configured brief command for one branch of a plan through the `agentRun`
 * port, and returns without waiting for it.
 *
 * **THE COMMAND IS A SHELL FRAGMENT AND THE PROMPT IS AN ARGUMENT.** The
 * configured fragment is the key's value; the prompt is its own argument, so
 * it cannot be read as shell however it is spelt.
 *
 * **NOTHING WAITS ON IT.** The next pulse reads `origin/<main>` for the brief,
 * not this run's outcome, so the run records no state file. It stays in the
 * process group of the process that started it: a board stop ends it, and the
 * next pass asks again.
 *
 * **IT TAKES THE PLAN'S IMPLEMENT LOCK** ({@link takeImplementLock}) before it
 * opens anything, and releases it when the run ends. A brief and an implement
 * for one slug cannot both run, so they cannot both write a brief; a brief that
 * loses the lock logs who holds it and returns `null`. The run has no time
 * bound, because a bound turns a usage-limit wait into an end; so its lock has
 * no age bound either and holds while the run's processes live.
 *
 * **A start failure is reported and never thrown.** This runs inside the
 * scan's success path, and an unstartable command must not take a pulse down
 * with it — the plan stays `no-brief` and the next pass asks again.
 *
 * @param opts - the board's options; the command runs from the repo root.
 * @param command - the configured fragment, already checked usable.
 * @param slug - the plan slug, for the lock and the log path.
 * @param branch - the branch the brief is asked for, for the log path.
 * @param prompt - the assembled prompt, passed as one argument.
 * @param onLimit - called with the reset epoch (seconds) when the run ends at the account's usage limit.
 * @param onEnd - called when the run ends with no usage-limit reset, whatever its code. A start that
 *   returns no runner, a start that throws and a run left to the board call neither callback.
 * @param lockDeps - the implement lock's test seams.
 * @returns the log path the session writes to, `null` when another run holds the lock, or `''` when the lock or the log cannot be opened.
 */
export const askForBrief = (
  opts: ActOptions,
  command: string,
  slug: string,
  branch: string,
  prompt: string,
  onLimit?: (resetEpoch: number) => void,
  onEnd?: () => void,
  lockDeps: ImplementLockDeps = {},
): string | null => {
  const log = askForBriefLogPath(opts.repoRoot, slug, branch);
  const couldNot = (why: string): '' => {
    console.log(`auto-dispatch: could not ask for ${slug}'s brief: ${why}`);
    return '';
  };
  let mine;
  try {
    mine = takeImplementLock(opts.repoRoot, slug, lockDeps, 'brief');
  } catch (err) {
    return couldNot(err instanceof Error ? err.message : String(err));
  }
  if (mine === null) {
    const refusal = implementLockRefusal(opts.repoRoot, slug, heldImplementLock(opts.repoRoot, slug, lockDeps));
    console.log(`auto-dispatch: did not ask for ${slug}'s brief: ${refusal.detail}`);
    return null;
  }
  const held = mine;
  const release = (): void => releaseImplementLock(opts.repoRoot, slug, held);
  try {
    fs.appendFileSync(log, '', 'utf8');
  } catch (err) {
    release();
    return couldNot(err instanceof Error ? err.message : String(err));
  }
  void startBoardRun(
    opts,
    {
      role: 'brief',
      fragmentKey: BRIEF_COMMAND_KEY,
      readCfg: (o, key, fallback) => (key === BRIEF_COMMAND_KEY ? command : readConfig(o, key, fallback)),
      tree: opts.repoRoot,
      prompt,
      // The brief is committed in the main checkout by design, so the
      // `main-checkout` gate allows this run.
      env: { [MAIN_CHECKOUT_WRITER_ENV]: '1' },
      logFile: log,
      statePath: null,
      onStarted: (pid) => recordImplementAgent(opts.repoRoot, slug, held, { pid, startedAt: Date.now() }),
    },
    (record) => {
      release();
      if (record.code !== 0) console.log(`auto-dispatch: the brief command for ${slug} ended: ${record.line || `code ${record.code}`}`);
      if (record.resetEpoch !== undefined) onLimit?.(record.resetEpoch);
      else onEnd?.();
    },
  ).then(
    (runner) => {
      // A run this process left to the board calls no end handler.
      if (runner === 'refused') release();
    },
    (err: unknown) => {
      // A start that threw calls no end handler either, and a brief lock has no
      // age bound, so nothing else would free the slug while this process lives.
      release();
      console.log(`auto-dispatch: could not ask for ${slug}'s brief: ${err instanceof Error ? err.message : String(err)}`);
    },
  );
  return log;
};
