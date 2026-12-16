import { z } from 'zod';

/**
 * One PR as the store holds it — exactly what the host answered, and nothing
 * the board inferred.
 *
 * **EVERY OPTIONAL FIELD IS OPTIONAL HERE BECAUSE IT IS ABSENT THERE.** The
 * host adapter omits `mergeable` on an older `gh`, omits `failing_checks` on
 * Bitbucket, and omits `url` on both when the CLI predates it. `refreshPrs`
 * normalizes each to a DIFFERENT absent value — `""`, `"unknown"`, `[]` — and
 * the store round-trips whichever it was handed rather than inventing a fourth.
 * Writing `false` or `"none"` for a field the host never answered manufactures
 * the verdict `an-unasked-host-is-not-an-absent-pr` exists to remove.
 *
 * **NO `.default()` ANYWHERE.** A default is how a cold store stops being
 * byte-identical to no store: the file round-trips a field the host never
 * answered, and the board reads an invented value as a measurement.
 */
export const PrIndexRowSchema = z
  .object({
    /** The PR's number — the store's key, and the only field it is keyed by. */
    number: z.number(),
    /** The head branch; a PR whose head the host omitted carries `''`. */
    head: z.string(),
    /** OPEN · MERGED · CLOSED · unknown, exactly as the adapter normalized it. */
    state: z.string(),
    /** The branch the PR merges into. Absent where the host did not answer; never stored as `''`. */
    base: z.string().optional(),
    draft: z.boolean(),
    /** green · pending · failing · none · unknown. */
    checks: z.string(),
    review: z.string(),
    url: z.string(),
    /** Absent where the adapter did not answer it; never defaulted to a word. */
    mergeable: z.string().optional(),
    /** Absent where the adapter did not answer it; never defaulted to `[]`. */
    failing_checks: z.array(z.string()).optional(),
    /**
     * The author's handle as the host spelled it. Absent where the host did not
     * answer; never stored as `''`.
     */
    author: z.string().optional(),
    /**
     * When the host last saw this PR change, ISO-8601 as the host spelled it.
     *
     * **THE HOST'S CLOCK, NEVER THIS MACHINE'S**, and optional because an
     * adapter that does not answer it leaves the store unable to advance rather
     * than advancing it wrongly. A row with no `updatedAt` contributes nothing
     * to the watermark.
     */
    updatedAt: z.string().optional(),
    /**
     * The commit the PR's head pointed at when the host answered. Absent where
     * the host did not answer; never stored as `''`.
     */
    headSha: z.string().optional(),
    /**
     * When the fold first saw this `headSha`, ISO-8601.
     *
     * **THIS MACHINE'S CLOCK, UNLIKE `updatedAt`.** Carried forward unchanged
     * while `headSha` is unchanged and reset when it moves. Absent on a row with
     * no `headSha`.
     */
    headSince: z.string().optional(),
    /**
     * The commit `checks` was computed for. Present only where the adapter binds
     * the checks to a commit (the GitHub rollup); absent for Jenkins, the plain
     * listing and Bitbucket.
     */
    checksSha: z.string().optional(),
    /** When the host merged the PR, as the host spelled it; absent on a PR it has not merged. */
    mergedAt: z.string().optional(),
    /**
     * `'skipped'` where the cap (`SHA_LOOKUPS_PER_PASS`) left this row out —
     * never named for a sha lookup this pass. `'broken'` where the row WAS
     * named and the lookup then broke early (Jenkins unreachable mid-pass) —
     * a different fact: the colour may belong to a commit this PR no longer
     * carries, same as `'skipped'`, but for a different reason, so the two
     * are not collapsed. Neither is where Jenkins itself answered. Absent
     * everywhere else, including every non-Jenkins adapter; never a value
     * that collides with `checks`.
     */
    // plot-state: reading — what one pass's Jenkins lookup did with this row,
    //                       not an order either value passes through. Re-read
    //                       fresh every pass; a row named 'broken' this pass
    //                       may be 'skipped' or absent the next.
    checksLookup: z.enum(['skipped', 'broken']).optional(),
    /**
     * The `plot/review` status context's state, read from the GitHub rollup.
     *
     * **`'absent'` MEANS ASKED AND NOT FOUND — A DIFFERENT FACT FROM MISSING.**
     * A missing field means this row's adapter never requested a rollup
     * (Jenkins, Bitbucket, the plain listing) — "I don't know." `'absent'`
     * means the rollup WAS read in full and carried no `plot/review` context —
     * "confirmed no review." Collapsing the two reintroduces the ambiguity
     * ("no review" and "review success" both reading `green` on `checks`) this
     * field exists to remove. Never written on a failed or partial rollup read.
     */
    // plot-state: reading — the status context's state as the rollup answered
    //                       it this pass, not an order a review passes through.
    //                       Re-read fresh every pass; bound to plotReviewSha.
    plotReview: z.enum(['success', 'failure', 'pending', 'error', 'absent']).optional(),
    /**
     * The commit the rollup named for the `plot/review` status context.
     * Present only alongside a `plotReview` other than `'absent'`; absent
     * everywhere `plotReview` itself is absent.
     */
    plotReviewSha: z.string().optional(),
    /**
     * The `plot/review` status context's `startedAt`, ISO-8601 as the host
     * spelled it. Present only alongside a `plotReview` other than `'absent'`;
     * absent everywhere `plotReview` itself is absent.
     */
    plotReviewAt: z.string().optional(),
    /**
     * The `plot/review` state judged against the Review app's bot login, kept
     * beside the rollup's `plotReview` because the rollup carries no writer and
     * a later rollup write would overwrite a judgment held in `plotReview`.
     * Absent until fleetd judges a `success` or `failure` rollup, and absent
     * again once the rollup moves on (see `plotReviewCheckedAt`).
     */
    // plot-state: reading — the writer check's answer for the head it names in
    //                       plotReviewCheckedSha, not an order a review passes
    //                       through. Re-judged whenever the rollup's status moves.
    plotReviewJudged: z.enum(['success', 'failure', 'pending', 'absent', 'error']).optional(),
    /** The head `plotReviewJudged` read. Present only alongside `plotReviewJudged`. */
    plotReviewCheckedSha: z.string().optional(),
    /**
     * The rollup's `plotReviewAt` when the judgment was made. A rollup whose
     * `plotReviewAt` still equals it names the status the judgment read.
     * Present only alongside `plotReviewJudged`.
     */
    plotReviewCheckedAt: z.string().optional(),
    /**
     * The GitHub rollup folded the same way `checks` is, but with the
     * `plot/review` context excluded — green · pending · failing · none ·
     * unknown. Bound to `checksSha`, the same commit `checks` is bound to.
     * Absent everywhere the adapter did not request a rollup (Jenkins,
     * Bitbucket, the plain listing); never defaulted to a word.
     */
    // plot-state: reading — the rollup's colour excluding plot/review, as this
    //                       pass answered it, not an order a PR passes through.
    //                       Re-read fresh every pass; bound to checksSha.
    ciChecks: z.enum(['green', 'pending', 'failing', 'none', 'unknown']).optional(),
    /**
     * A person's unanswered comment, as fleetd's merge pass held it when it
     * refused the PR `human-comment-open`. `head` is the commit (`headSha`'s
     * kind, never the branch name); `at` is the later of the conversation's
     * newest time and the row's `updatedAt` then.
     *
     * **ABSENT MEANS NEVER ASKED, NOT "NO COMMENT".** A repository with no merge
     * pass, a PR whose CI never passed, and every row `plot-pr-reader.mjs`
     * writes carry none. A reader binds it with `personCommentHolds`.
     */
    // plot-state: reading — fleetd's held merge-pass answer, not an order a PR
    //                       passes through. Bound to head and time by its reader.
    personComment: z.object({ head: z.string(), at: z.string() }).strict().optional(),
  })
  .strict();
export type PrIndexRow = z.infer<typeof PrIndexRowSchema>;
