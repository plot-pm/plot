import { z } from 'zod';

/**
 * The version word a fixer attempts record carries.
 *
 * A literal, so a future format's file fails the parse rather than the
 * reader — a wrong-version record must read as UNREADABLE, never as an empty
 * one, so a budget check never spends an attempt fresh out of a format it
 * cannot read.
 */
export const FIXER_ATTEMPTS_VERSION = 1;

/**
 * What a fixer answered the attempt with, named so two attempts on the same
 * finding can be told from two on different ones.
 *
 * A HIGH review carries the findings' hash; a CI-red start carries the run id
 * it answered; a conflict start carries the PR's head and the base tip it
 * conflicted with, because a conflict is a fact about those two commits. None
 * is derived here — the caller computes it and the record only keeps what it
 * was given.
 *
 * A build that predates the `conflict` arm reads a record holding one as
 * unreadable, and holds every fixer on that PR.
 */
export const FixerFindingSchema = z.union([
  z.object({ kind: z.literal('high'), hash: z.string().min(1) }).strict(),
  z.object({ kind: z.literal('ci'), runId: z.string().min(1) }).strict(),
  z.object({ kind: z.literal('conflict'), head: z.string().min(1), baseTip: z.string().min(1) }).strict(),
]);
export type FixerFinding = z.infer<typeof FixerFindingSchema>;

/**
 * A fixer still running, or the last one that was.
 *
 * Written BEFORE the fixer starts, by the same caller that appends the
 * attempt — see {@link FixerAttempt}. Carries no end time: the caller that
 * ends a fixer removes this mark from the attempt it belongs to, rather than
 * stamping a completion the way `ReaderClaim.released` does, because a
 * fixer's attempt is immutable once it is spent (see the record's own
 * contract on `FixerAttemptsRecordSchema`).
 */
export const FixerInFlightSchema = z
  .object({
    pid: z.number().int().positive(),
    /** ISO-8601, this machine's clock. */
    startedAt: z.string().min(1),
  })
  .strict();
export type FixerInFlight = z.infer<typeof FixerInFlightSchema>;

/**
 * Where a fixer sent the HIGH findings of a head it did not fix: `ticket` or
 * `next-sprint`, with the reason the fixer gave in its `PLOT-REROUTE` file.
 */
export const FixerRerouteSchema = z
  .object({
    // plot-state: reading — what one fixer wrote when it ended; set once per attempt and never moved.
    route: z.enum(['ticket', 'next-sprint']),
    reason: z.string().min(1),
  })
  .strict();
export type FixerReroute = z.infer<typeof FixerRerouteSchema>;

/**
 * One fixer attempt on one PR.
 *
 * WRITTEN ONCE, BEFORE THE FIXER STARTS. A fixer that ends without a push
 * still spent this attempt, because an attempt is spent by starting, not by
 * succeeding. Four fields change after the write: `inFlight` is present while
 * the fixer runs and absent once it has ended; `start` is set once, to
 * `'failed'`, by the tick that settles an attempt whose CLI refused its
 * arguments before any agent ran; `pushedSha` and `rerouted` are each set once
 * by the tick that settles the ended attempt. A `start: 'failed'` attempt
 * spends no budget. A rerouted attempt spends its budget like any other.
 */
export const FixerAttemptSchema = z
  .object({
    /** The head SHA the fixer was started for. */
    headSha: z.string().min(1),
    /** The finding this attempt answered. */
    finding: FixerFindingSchema,
    /** Present while the fixer this attempt describes is still running. */
    inFlight: FixerInFlightSchema.optional(),
    /** `'failed'` where the CLI refused the run before any agent started; absent otherwise. */
    start: z.literal('failed').optional(),
    /**
     * The head the PR carried when the tick that ended this attempt settled it,
     * written only where that head differs from {@link headSha}. Optional, so a
     * record written before the field existed still decodes at version 1.
     */
    pushedSha: z.string().min(1).optional(),
    /**
     * The route the fixer gave the head's HIGH findings in its `PLOT-REROUTE`
     * file, written only where the attempt pushed no commit. Optional, so a
     * record written before the field existed still decodes at version 1.
     */
    rerouted: FixerRerouteSchema.optional(),
  })
  .strict();
export type FixerAttempt = z.infer<typeof FixerAttemptSchema>;

/**
 * What the host answered when the tick asked it to re-run a head's failed CI
 * jobs; `no-failed-run` where the head had no run concluded `failure` or
 * `cancelled` to re-run.
 */
// plot-state: reading — the answer of one re-run call on a head; the tick
//   writes `asked` before the call and rewrites it once with the call's answer,
//   or writes `no-failed-run` with no call where no run concluded `failure` or
//   `cancelled`.
export const FixerRerunAnswerSchema = z.enum(['asked', 'failed', 'unaskable', 'no-failed-run']);
export type FixerRerunAnswer = z.infer<typeof FixerRerunAnswerSchema>;

/**
 * What the tick read as the cause of the failed runs it re-ran: `runner`
 * where `runFailureCause` answered `runner`.
 */
// plot-state: reading — `runFailureCause` over the head's runs, read once by the
//   tick that writes the re-run entry and never rewritten; the tick counts the
//   `runner` entries on a head to bound the re-runs it asks for that head.
export const FixerRerunCauseSchema = z.literal('runner');
export type FixerRerunCause = z.infer<typeof FixerRerunCauseSchema>;

/**
 * One re-run of a head's failed CI jobs. A head can carry several; the last
 * entry naming a head is the current one.
 *
 * Written with `answer: 'asked'` before the call, and rewritten as `failed` or
 * `unaskable` where the call answers so; the rewrite keeps `headSha` and `at`.
 * Written as `no-failed-run`, with no call, where no run on `headSha`
 * concluded `failure` or `cancelled`. `cleared` is the time the tick first
 * read `pending` or `green` on `headSha` after `at`. `cause` is `runner` where
 * the tick read the failed runs as caused by the runner. A re-run spends no
 * fixer attempt.
 */
export const FixerRerunSchema = z
  .object({
    /** The head whose failed jobs were re-run. */
    headSha: z.string().min(1),
    /** ISO-8601, this machine's clock: when the tick asked for the re-run. */
    at: z.string().min(1),
    answer: FixerRerunAnswerSchema,
    /** ISO-8601: the first `pending` or `green` reading on `headSha` after `at`. */
    cleared: z.string().min(1).optional(),
    /**
     * `runner` where the tick read the failed runs as caused by the runner;
     * absent otherwise. Optional, so a record written before the field existed
     * still decodes at version 1.
     */
    cause: FixerRerunCauseSchema.optional(),
  })
  .strict();
export type FixerRerun = z.infer<typeof FixerRerunSchema>;

/**
 * One PR's fixer attempts, keyed by PR NUMBER rather than by head.
 *
 * **PER PR, NOT PER HEAD.** The plan's budget is two attempts across every
 * head a PR carries; a per-head key would grant a fresh budget on every push,
 * which is exactly the loophole this schema exists to close. `attempts` is
 * read as a whole regardless of which head is asking.
 */
export const FixerAttemptsRecordSchema = z
  .object({
    v: z.literal(FIXER_ATTEMPTS_VERSION),
    pr: z.number().int().positive(),
    attempts: z.array(FixerAttemptSchema),
    /** The CI re-runs, in the order they were asked; absent where none was recorded. */
    reruns: z.array(FixerRerunSchema).optional(),
  })
  .strict();
export type FixerAttemptsRecord = z.infer<typeof FixerAttemptsRecordSchema>;

/**
 * Parses a record file's text.
 *
 * **THREE OUTCOMES, NOT TWO — missing/empty text is `'none'`, a version
 * mismatch or any other malformed content is `'unreadable'`, and valid text
 * is the record.** The plan requires these to stay apart: a missing file
 * reads as zero attempts (the safe direction for a budget that must not grant
 * free retries), while a corrupt or wrong-version file reads as unreadable —
 * carried through rather than silently treated as zero, so a caller holding
 * the in-flight question (see {@link fixerInFlight}) never mistakes "cannot
 * read this" for "nothing is running".
 *
 * @param text - the file's contents; `''` for a file that does not exist.
 * @returns `'none'` for empty text, `'unreadable'` for text that is not a
 *   record this version recognises, or the decoded record.
 */
export const decodeFixerAttempts = (text: string): FixerAttemptsRecord | 'none' | 'unreadable' => {
  if (text.trim() === '') return 'none';
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return 'unreadable';
  }
  const result = FixerAttemptsRecordSchema.safeParse(parsed);
  return result.success ? result.data : 'unreadable';
};

/**
 * Renders a record as the text written to disk.
 *
 * @param record - the record to render.
 * @returns the file's contents, newline-terminated.
 */
export const encodeFixerAttempts = (record: FixerAttemptsRecord): string =>
  `${JSON.stringify(record, null, 2)}\n`;
