import { z } from 'zod';

/**
 * Why a worker stopped.
 *
 * SIX REASONS, AND `bound` IS NOT THE OTHERS. Until this record existed a
 * worker ended for two reasons and both were time — the bound expired or the
 * monitor reported idle — so an operator reading a desk could not tell a clock
 * from a finding.
 *
 * - `bound` — the wall clock ran out. It says only that time passed, and the
 *   floor fires precisely when nothing else could say why.
 * - `quiet` — the WorkerMonitor found the agent idle: alive, committed, its
 *   transcript silent past the window with nothing burning CPU behind it,
 *   across two passes. A verdict rather than an alarm.
 * - `unreadable` — the bound ended it and no transcript could be read, so
 *   nothing distinguished a thinking agent from a stopped one. The reason is an
 *   ABSENCE of a reading, which is an adopter's `.plot/worker-prompt.sh` to fix
 *   rather than an agent's fault.
 * - `spent` — the agent's context ran out. Nothing is wrong with it; it simply
 *   should not be handed another slice.
 * - `unstarted` — the prompt never ran. The command the agent launched exited
 *   non-zero before doing any work, so no slice was attempted and no watcher
 *   fired. `detail` carries the runtime's own words, which is the whole
 *   diagnosis: measured 2026-09-05, three agents handed a second slice were
 *   refused with *"Session ID … is already in use"* and the loop read each
 *   sub-second exit as a completed slice.
 * - `limited` — the harness stopped on the account's usage limit, and no wait
 *   was allowed: the limit named no reset the rule could read, the reset lay
 *   past the `Worker bound`, or the limit returned without the desk gaining a
 *   commit. The slice stays claimed and the work stays in the desk; a
 *   `--restart` after the limit lifts resumes it. Measured 2026-10-01 in #1141,
 *   this exit read as `unstarted` and its marker told a person to fix a prompt
 *   file that worked.
 * - `unregistered` — a FREE loop's manifest vanished out from under it while it
 *   waited. `#1101` measured a continuation that spawned a loop with no
 *   `PLOT_MANIFEST_FILE` at all, which is `unset` and keeps waiting — this is
 *   the other shape: a NAME that pointed at a manifest the registry has since
 *   removed. The loop itself finds this, between polls, which is why its actor
 *   is `agent` alongside `unstarted` and `limited` rather than a third watcher.
 * - `holding-work` — the loop's own desk held uncommitted changes or unpushed
 *   commits after a prompt exited `ran`, with no `PLOT-BLOCKED` marker naming a
 *   question to a person. The loop asks `desk_reset_refusal` about its desk
 *   right after the prompt and again right before it seals the slice; on
 *   either answer it keeps the desk, writes this ending and exits 0.
 * - `blocked` — the agent wrote its own `PLOT-BLOCKED` marker, the
 *   correction budget is spent and the checks still fail, or a turn ended
 *   with its background work dropped after the loop already resumed one.
 *   `agentLoop` also writes a `declaration` with `status: 'blocked'` for
 *   each, which is what lets `supervise` answer `needs-a-person` instead of
 *   handing the agent a correction for a question it already asked; the
 *   shell loop writes the marker and the ending, and no declaration. A prompt that never started past its retries
 *   ends `unstarted`, and a usage limit with no wait allowed ends `limited`.
 * - `checks-unanswered` — the loop's own CI wait ended with no usable answer:
 *   `detail` names which of two readings stopped it, `no-answer` (the wait
 *   reached `Checks wait` with nothing from the build connector) or
 *   `tip-moved` (the branch's remote tip is no longer the commit the agent
 *   pushed, so no build the loop could read would be about that agent's work).
 *   #1199 is `tip-moved`'s case: a person pushed `0e64fafd` on top of the
 *   agent's `f743e573`, and a build of `0e64fafd` belongs to that person, not
 *   to the wait the agent is owed an answer to. #1255 is `no-answer`'s: a
 *   continued agent's wait expired after 1,800 s reading "no CI answer" while
 *   CI had already failed, because nothing watched the build for it.
 * - `corrections-spent` — the slice's own `Correction budget` ran out: the
 *   build failed again after every correction this slice is owed was handed
 *   back, and the loop stops rather than spend a budget that is not its own to
 *   extend. Until this value existed the ending was `unstarted`, which already
 *   meant something else — a prompt that never ran — and the two were told
 *   apart only by reading `detail`'s prose. `endingAction`
 *   (`rules/ending-action.ts`) is the one reader of this value: it answers
 *   `start-fresh` the first time a slice reaches it and `needs-a-person`
 *   thereafter, which is the one-fresh-session-then-a-person rule
 *   `a-spent-correction-budget-gets-a-fresh-agent` settles.
 * - `turn-limit` — an SDK run reached `Agent max turns`. The supervisor
 *   starts one fresh session for the slice before it asks a person: a
 *   session that grew too long is fixed by a short prompt, not by more of
 *   the same session.
 * - `run-limit` — a slice reached `Slice max runs`: `runLimitRefusal` decided
 *   before a run was even started that the slice had spent its count, so no
 *   watcher measured an agent that was running — the loop's own count did.
 * - `spend-limit` — an SDK run or a slice reached `Agent max spend` or
 *   `Slice max spend`. Unlike `turn-limit`, this goes to a person directly:
 *   a fresh session would read the same slice spend or start a new count
 *   against the same work, and a person decides whether to spend more.
 * - `nothing-done` — a turn exited `ran` with the claim commit still its only
 *   commit, no PR open and no marker. `holding-work` already covers unlanded
 *   work and `blocked` already covers a question; this is the third thing
 *   ROW 12a could find and the one the old table sealed as if the slice had
 *   finished — `#1274` measured a claimed ref left stuck behind a seal that
 *   freed the loop but never released it. The loop ends here and writes no
 *   seal; the supervisor's tick is the one that may release the claim, since
 *   `releaseClaim` refuses a live peer the loop cannot see from inside itself.
 * - `permission-denied` — a turn ended with the harness reporting a tool call
 *   refused and no commit beyond the claim. `nothing-done` already covers a
 *   turn that ran cleanly to an empty result; this is kept apart because the
 *   repair differs — a fresh session meets the same refused permissions
 *   rather than an agent that simply found nothing to do, which is the same
 *   reasoning `spend-limit` already settles for a limit a retry cannot clear.
 *   A turn with a denial that still committed real work beyond the claim does
 *   not end here; it ends wherever that work's own reading takes it, because a
 *   refusal beside landed work is not the same finding as a refusal with
 *   nothing to show for it.
 * - `stopped` — a person stopped the worker through `plot-dispatch.sh --stop`.
 *   The stop keeps the desk and the claim, and the supervisor's tick leaves
 *   the desk alone: the person who stopped it decides what happens next. Its
 *   actor is `operator`.
 * - `free-wait-expired` — a FREE loop waited `Worker bound` with no slice
 *   offered and ended itself. No prompt ran and the loop held no branch, so no
 *   clock cut work short: this is a planned end, not `bound`. The loop exits
 *   124 and writes this ending with branch `''` and actor `agent`. Whatever
 *   the desk still holds belongs to the slice it held before the wait began.
 *
 * `unstarted`, `limited`, `unregistered`, `holding-work`, `blocked`,
 * `checks-unanswered`, `corrections-spent`, `turn-limit`, `run-limit`,
 * `spend-limit`, `nothing-done`, `permission-denied` AND `free-wait-expired`
 * ARE THE REASONS NO WATCHER PRODUCED. The other four are the floor firing or
 * the monitor publishing; these thirteen are the agent's own loop reporting what it found,
 * which is why their actor is `agent`. `stopped` is a person's act, written by
 * `plot-dispatch.sh --stop` with actor `operator`.
 *
 * **THEY ARE KEPT APART BECAUSE THE REPAIR DIFFERS.** Both are a non-zero
 * prompt exit, and collapsing them is exactly what #1141 reported: `unstarted`
 * says the invocation is broken and asks for a prompt fix, while `limited` says
 * the invocation worked and asks for time. One is an adopter's prompt file to
 * repair; the other needs nothing repaired at all.
 *
 * `unreadable` IS KEPT APART FROM `bound` DELIBERATELY. Both are the floor
 * firing, and they differ in what was known WHILE the worker ran rather than in
 * what stopped it — collapsing them claims a measurement was made and came back
 * empty, when Plot never had the reading at all.
 */
// plot-state: classification — WHY one worker ended, recorded once at the end.
//                              An ending is terminal by construction, so no
//                              reason follows another.
export const EndingReasonSchema = z.enum([
  'bound',
  'quiet',
  'unreadable',
  'spent',
  'unstarted',
  'limited',
  'unregistered',
  'holding-work',
  'blocked',
  'checks-unanswered',
  'corrections-spent',
  'turn-limit',
  'run-limit',
  'spend-limit',
  'nothing-done',
  'permission-denied',
  'stopped',
  'free-wait-expired',
]);

export type EndingReason = z.infer<typeof EndingReasonSchema>;

/**
 * Who ended the worker.
 *
 * The reason says WHY; the actor says which party acted, and they do not
 * determine each other. The floor ends a worker for `bound` and for
 * `unreadable` alike; the monitor ends one it found `quiet` and one it found
 * `spent`.
 *
 * - `bound` — the wall-clock watchdog.
 * - `monitor` — the WorkerMonitor.
 * - `agent` — the agent's own process reported the ending: a command that
 *   failed to start, or the agent's loop finding its own desk holding
 *   unlanded work.
 * - `operator` — a person stopped the worker with `plot-dispatch.sh --stop`.
 *   It writes `stopped` and nothing else.
 * - `supervisor` — the supervisor's tick found a desk whose worker exited
 *   non-zero, left no ending and no live loop, and no person stopped it. It
 *   writes `unreadable` for that desk, so the tick acts on a recorded ending
 *   rather than on an absent file.
 *
 * **THE `agent` ACTOR WAS REMOVED AND IS BACK FOR ONE REASON.** It was admitted
 * from the start, documented as *"the agent stopped itself"*, and written by
 * nothing; `a-lifecycle-is-enforced-by-a-test` removed it on that measurement
 * and on the reading `transitions/agent.ts` states — *an agent does not decide
 * to stop; something measures it and stops it, and the ending records that
 * party.*
 *
 * **That reading holds for every ending a WATCHER produced, and `unstarted` is
 * not one.** `bound` and `unreadable` are the floor firing, `quiet` and `spent`
 * are the monitor publishing. For a prompt whose command exited non-zero
 * without running, no watcher fired at all: the agent's own process launched
 * the command and received the refusal, and there is no third party to name.
 * `bound` would claim a clock expired and `monitor` a finding was published,
 * and both would be false.
 *
 * **No actor names the runtime**, because `detail` is where the text that
 * separates one ending from another already goes — *"Session ID … is already in
 * use"* is the whole diagnosis, and it is a sentence rather than a party.
 *
 * `ENDING_ACTORS` in `transitions/agent.ts` is the list a reader off disk is
 * checked against, and it carries all five for the same reason.
 */
// plot-state: classification — WHICH PARTY ended the worker, recorded once
//                              beside the reason and not determined by it.
//                              transitions/agent.ts holds ENDING_ACTORS and the
//                              attribution rule.
export const EndingActorSchema = z.enum(['bound', 'monitor', 'agent', 'operator', 'supervisor']);

export type EndingActor = z.infer<typeof EndingActorSchema>;

/**
 * What the idle watch read at the check that ended a worker `quiet`.
 *
 * A `quiet` ending carries it, so it can be told from a `bound` ending, which
 * also exits 124.
 */
export const IdleInputsSchema = z.object({
  /** `.plot-worker.log`'s size in bytes at the check; `null` where the log was not there. */
  logBytes: z.number().nullable(),
  /** `.plot-worker.log`'s mtime, epoch milliseconds; `null` where the log was not there. */
  logMtimeMs: z.number().nullable(),
  /** What the log answered against the check before: `working`, `idle`, or `''` with nothing to compare. */
  // plot-state: reading — what the log answered at one idle check; the next
  //                       check reads it again.
  log: z.enum(['working', 'idle', '']),
  /** Whether the check read the process table; it reads it only on a log that did not move. */
  cpuRead: z.boolean(),
  /** CPU centiseconds the agent's subtree gained since the last table read; `null` where none was measured. */
  cpuDeltaCentis: z.number().nullable(),
});

export type IdleInputs = z.infer<typeof IdleInputsSchema>;

