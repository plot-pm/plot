import type { Ending, EndingReading, EndingReason } from '../entities/ending.js';
import type { CommitReading } from './sample.js';
import type { DeskDeadAnswer } from './desk-dead.js';

/**
 * What one tick read of a desk whose worker ended, for {@link endingAction}
 * alone to answer.
 *
 * **THE DESK, NOT THE REGISTRY.** A manifest is gone by the time a worker's
 * loop has ended, so a rule keyed on a registry entry never sees this ending
 * at all.
 */
export interface EndingActionReadings {
  /**
   * The ending this desk's worker wrote, or `null` where none was written or
   * it could not be read. A worker that exited non-zero with no ending reaches
   * this rule as `unreadable` once {@link killedWorkerEnding} has written one.
   */
  readonly ending: EndingReason | null;
  /** The branch the ending names. */
  readonly branch: string;
  /**
   * The assignment a take-up refused because the desk held unlanded work, as
   * the ending recorded it; `''` for every other ending.
   */
  readonly refusedAssignment: string;
  /**
   * Whether a manifest already names this desk.
   *
   * **A DESK THE TICK IS ABOUT TO START IS NOT A DESK WITH NO MANIFEST.**
   * The ending and the manifest's removal are not one atomic write, so a
   * desk a start already has in flight answers `leave` for every reason —
   * acting on the ending here would race that start.
   */
  readonly hasManifest: boolean;
  /**
   * How many fresh sessions this slice already had, from
   * `.plot/state/fresh-agents.tsv`, counted across every ending reason.
   *
   * **A MISSING OR UNREADABLE RECORD IS `0`, NEVER A REFUSAL AND NEVER A
   * SECOND SESSION'S PROOF.** Absence can start one session too many; it
   * must never be read as *this slice already had one*, which would strand
   * it at a person for a record this estate never wrote.
   */
  readonly priorFreshSessions: number;
  /**
   * Whether the branch holds a commit beyond its claim, or an open PR —
   * `nothing-done`'s own two readings, carried here rather than re-asked.
   *
   * `commitBeyondClaim: 'unanswerable'` takes the same branch as `'yes'`:
   * releasing a claim on a failed git read is the destructive direction.
   */
  readonly commitBeyondClaim: CommitReading;
  /**
   * Whether an open pull request still carries the branch; `'unanswerable'`
   * where the host could not be asked, which takes the same arm as `true`.
   */
  readonly prOpen: PrOpenReading;
  /**
   * Whether the desk's worktree holds dirty paths, from `Trees.dirtyPaths` —
   * a `bound`, `unreadable` or `quiet` ending's own third reading, alongside
   * `commitBeyondClaim` and `prOpen`.
   *
   * A time-out can strand a dirty tree with no commit at all, which
   * `commitBeyondClaim` alone cannot see. `'unanswerable'` takes the same arm
   * as `'yes'`, for the reason every other reading here does: an unreadable
   * tree is not a clean tree, and the destructive answer must never follow a
   * failed read.
   */
  readonly dirtyTree: CommitReading;
  /**
   * Whether the desk's checkout holds a commit no remote-tracking ref holds,
   * from `Trees.unpushedCommits`.
   *
   * Read by the `holding-work` row where the PR merged and the tree is clean:
   * `dirtyTree` lists dirty paths and cannot see a committed-but-unpushed
   * change, which an `unpushed-commits` ending also reaches this row for.
   * `'unanswerable'` where the read failed, which takes the same arm as
   * `'some'` — an unreadable range is not an empty one.
   */
  readonly unpushedCommits: UnpushedReading;
  /**
   * Whether the host merged a PR for the branch; `'unanswerable'` where the
   * host could not be asked, which takes the same arm as `'not-merged'`.
   *
   * Read by the five outright `needs-a-person` rows and the
   * `bound`/`unreadable`/`quiet` row: a merged slice answers `leave` there, because a
   * marker or a fresh session on a merged desk reaches no person, has nothing
   * left to continue, and refuses the reap.
   */
  readonly prMerged: PrMergedReading;
  /**
   * Whether a person was already asked about this very ending: a record of
   * an earlier ask names the same plan, branch and ending time.
   *
   * A `needs-a-person` answer becomes `leave` where this is true. The answer
   * a person gives deletes the `PLOT-BLOCKED.md` marker and leaves the ending
   * file, so the marker cannot say whether the ending was already asked
   * about. A missing or unreadable record is `false`.
   */
  readonly endingAsked: boolean;
  /**
   * Whether the desk carries a `PLOT-BLOCKED` marker: a question to a person
   * that nobody answered yet.
   *
   * Read by the `bound`/`unreadable`/`quiet` row only. A fresh session there
   * takes the marker as its prompt's question and answers it with the
   * supervisor's text, so a desk with a marker answers `leave` instead — the
   * question stays the person's.
   */
  readonly blockedMarker: boolean;
  /**
   * Whether the desk's own records say this `unreadable` ending closed a
   * FREE wait rather than a slice mid-run: {@link freeWaitEnded}'s own
   * `unreadable`/`supervisor`/exit-124 signature, or a sealed `ok`
   * declaration left by the slice this desk held before the wait began.
   *
   * **READ BY THE `bound`/`unreadable`/`quiet` ROW ONLY, AND IT WINS FIRST.**
   * `true` answers `leave` before {@link boundBranchHoldsWork} is asked at
   * all — an open PR, a commit beyond the claim or a dirty tree there belongs
   * to the PRIOR slice this desk held, never to the free wait that just
   * ended, so neither `start-fresh` nor `release-claim` is this tick's to
   * answer. `'unanswerable'` takes the same arm as `true`, for the reason
   * every other reading here does: a desk the records cannot clear of
   * holding a slice must not be assumed clear of one.
   */
  readonly freeWait: boolean | 'unanswerable';
  /**
   * Whether a dirty path of the desk changed after its ending was written:
   * `true` where any path `Trees.dirtyPaths` lists has a modification time
   * later than the ending file's, `false` where none has.
   *
   * A deleted path reads through its nearest existing parent directory. The
   * reading is `'unanswerable'` where the ending file's time or a path's time
   * could not be read for a reason other than a missing path.
   *
   * Read by the after-prompt `holding-work` row and the
   * `bound`/`unreadable`/`quiet` row, each before
   * {@link EndingActionReadings.priorFreshSessions}: `true` answers `leave`,
   * because the change belongs to someone who worked on the desk after its
   * worker ended. `'unanswerable'` takes the same arm as `true`.
   */
  readonly editedAfterEnding: boolean | 'unanswerable';
}

/** Whether an open PR carries a branch, or `'unanswerable'` where the host could not be asked. */
export type PrOpenReading = boolean | 'unanswerable';

/** Whether a checkout holds a commit no remote has, or `'unanswerable'` where git could not be asked. */
export type UnpushedReading = 'none' | 'some' | 'unanswerable';

/** Whether the host merged a PR for a branch, or `'unanswerable'` where the host could not be asked. */
export type PrMergedReading = 'merged' | 'not-merged' | 'unanswerable';

/**
 * What the supervisor's tick should do about a desk whose worker ended.
 *
 * - `release-claim` — a claim is this tick's to release through
 *   `ClaimRelease`; {@link endingReleaseBranch} names which. For
 *   `nothing-done`, and for a first `bound`/`unreadable`/`quiet` ending, it
 *   is the ending's branch, which holds no commit beyond the claim, no open
 *   PR and no dirty tree. For a take-up `holding-work` it is the refused
 *   assignment, which the desk never started.
 * - `start-fresh` — the first fresh session this slice has had, for
 *   `corrections-spent`, `turn-limit`, an after-prompt `holding-work` (one
 *   that refused no assignment, or refused its own branch), or a first
 *   `bound`/`unreadable`/`quiet` ending whose branch holds a commit beyond
 *   its claim, an open PR, or a dirty tree.
 * - `needs-a-person` — a second fresh session would be owed on the same
 *   slice (whichever of `corrections-spent`, `turn-limit`,
 *   `bound`/`unreadable`/`quiet`, or an after-prompt `holding-work` asks for
 *   it — one fresh session per slice, shared across every ending reason that
 *   can trigger one, never one allowance per reason); or the ending is one of `blocked`, `spend-limit`, `unstarted`, `run-limit`,
 *   `checks-unanswered` — none of which earns a fresh session at all; a
 *   person is asked the first time any of these five is seen, unless the
 *   branch's PR merged. Every way, at most once per ending: an ending a
 *   person was already asked about answers `leave`.
 * - `leave` — every other case, including a desk a manifest already names,
 *   and the default where no row of this table answers otherwise: `spent`,
 *   `limited`, `unregistered`, `stopped`, a take-up `holding-work` whose desk
 *   never started, and a `bound`/`unreadable`/`quiet` ending whose branch's
 *   PR merged, whose desk carries a `PLOT-BLOCKED` marker, or whose desk's own
 *   records say the ending closed a free wait rather than a slice.
 */
export type EndingActionVerdict = 'release-claim' | 'start-fresh' | 'needs-a-person' | 'leave';

/**
 * The two ending reasons that earn a slice one fresh session without a
 * condition. An after-prompt `holding-work` earns one only after a prompt, and
 * `bound`, `unreadable` and `quiet` earn one only where the branch holds
 * something beyond its claim.
 */
const FRESH_SESSION_ENDINGS = new Set<EndingReason>(['corrections-spent', 'turn-limit']);

/**
 * The three ending reasons that strand a desk's work without the agent
 * landing it: the floor firing with a transcript to explain it (`bound`) and
 * without one (`unreadable`), and the monitor finding the agent idle
 * (`quiet`).
 *
 * `unreadable` and `quiet` share `bound`'s row exactly — the work stranded on
 * the desk is the same whichever way the session stopped, and only the
 * explanation differs. A worker that exited non-zero with no ending reaches
 * this row as `unreadable`, through the ending {@link killedWorkerEnding}
 * composes.
 */
export const BOUND_ENDINGS: ReadonlySet<EndingReason> = new Set<EndingReason>(['bound', 'unreadable', 'quiet']);

/**
 * Whether an ending is one of the {@link BOUND_ENDINGS} — the reasons a
 * session stops with its work still on the desk, and {@link endingAction}'s
 * own `release-claim`/`start-fresh` split.
 *
 * @param ending - the desk's ending reason, or `null` where none was read.
 * @returns true for `bound`, `unreadable` and `quiet`; false for every other
 *   reason and for `null`.
 */
export const isBoundEnding = (ending: EndingReason | null): boolean =>
  ending !== null && BOUND_ENDINGS.has(ending);

/**
 * Whether any of a `bound`/`unreadable`/`quiet` desk's three readings shows
 * something beyond the claim: a commit, an open PR, or a dirty tree.
 *
 * Every one of the three takes `'unanswerable'` on the same arm as its
 * positive value — a failed read must never point toward `release-claim`,
 * the destructive answer.
 */
/**
 * Whether {@link endingAction}'s `bound`/`unreadable`/`quiet` row reads a
 * desk's three work readings — `commitBeyondClaim`, `prOpen` and `dirtyTree`.
 *
 * That row reads them only after its free-wait, merged and marker arms have
 * passed. Where this answers `false` for a bound ending, the verdict is the
 * same whatever the three readings say, so a caller asks neither git nor the
 * host for them. A `nothing-done` ending reads two of them on its own row,
 * which this does not cover.
 *
 * @param readings - the ending, the free-wait reading, the merge reading and the marker.
 * @returns true for a bound ending with `freeWait` `false`, `prMerged` not
 *   `'merged'` and no marker; false otherwise.
 */
export const boundWorkDecides = (
  readings: Pick<EndingActionReadings, 'ending' | 'freeWait' | 'prMerged' | 'blockedMarker'>,
): boolean =>
  isBoundEnding(readings.ending) &&
  readings.freeWait === false &&
  readings.prMerged !== 'merged' &&
  !readings.blockedMarker;

const boundBranchHoldsWork = (readings: EndingActionReadings): boolean =>
  readings.commitBeyondClaim !== 'no' || readings.prOpen !== false || readings.dirtyTree !== 'no';

/**
 * The six ending reasons that go straight to a person, never a fresh
 * session.
 *
 * Unlike {@link FRESH_SESSION_ENDINGS}, none of these draws on
 * {@link EndingActionReadings.priorFreshSessions} — a broken invocation
 * (`unstarted`), a budget already spent (`spend-limit`, `run-limit`), an
 * unanswered build (`checks-unanswered`), an agent that already said it
 * could not proceed (`blocked`), or a worker refused every write it tried
 * (`permission-denied`) is not made right by starting the slice over, so the
 * first tick that sees one of these asks a person rather than spending a
 * fresh session on it. `permission-denied` joins this set rather than
 * {@link FRESH_SESSION_ENDINGS} for the reason `spend-limit` already
 * settles: a fresh session meets the same refused permissions, so retrying
 * spends a session without changing the answer.
 */
export const NEEDS_PERSON_ENDINGS: ReadonlySet<EndingReason> = new Set<EndingReason>([
  'blocked',
  'spend-limit',
  'unstarted',
  'run-limit',
  'checks-unanswered',
  'permission-denied',
]);

/**
 * Whether an ending is one of the six {@link NEEDS_PERSON_ENDINGS}, whose
 * `needs-a-person` answer reads {@link EndingActionReadings.prMerged}.
 *
 * @param ending - the desk's ending reason, or `null` where none was read.
 * @returns true for `blocked`, `spend-limit`, `unstarted`, `run-limit`,
 *   `checks-unanswered` and `permission-denied`; false for every other reason
 *   and for `null`.
 */
export const endingAsksPersonOutright = (ending: EndingReason | null): boolean =>
  ending !== null && NEEDS_PERSON_ENDINGS.has(ending);

/**
 * Whether a `holding-work` ending came from a take-up that refused an
 * assignment other than the desk's own branch.
 *
 * An assignment equal to the ending's branch is the desk's own branch, so
 * releasing it would reach the unlanded work the ending reports.
 */
const takeUpRefused = (refusedAssignment: string, branch: string): boolean =>
  refusedAssignment !== '' && refusedAssignment !== branch;

/**
 * Decides what the supervisor's tick should do about a desk whose worker
 * ended: `release-claim` for `nothing-done`, for a take-up `holding-work`,
 * and for a first `bound`/`unreadable`/`quiet` ending whose branch holds nothing
 * beyond its claim; `start-fresh` or `needs-a-person` for `corrections-spent`,
 * `turn-limit`, an after-prompt `holding-work`, and a `bound`/`unreadable`/`quiet`
 * ending whose branch holds something beyond its claim; `needs-a-person`
 * outright for `blocked`, `spend-limit`, `unstarted`, `run-limit`, and
 * `checks-unanswered`; `leave` for everything else.
 *
 * **THE LOOP ENDS, THE TICK RELEASES, AND THE TICK STARTS.** `agentLoop`
 * cannot tell a live peer from itself, and `releaseClaim` refuses an
 * `agent-live` read from the manifests — so an ending only ever names what to
 * do; this rule's verdict is the tick's instruction, never a release or a
 * session already performed.
 *
 * **A MANIFEST-NAMED DESK ANSWERS `leave` FOR EVERY REASON.** The ending and
 * the manifest's removal are not one atomic write, so a desk a start already
 * has in flight must not have its claim released, or a second session
 * started, out from under it.
 *
 * **ONE FRESH SESSION PER SLICE, SHARED ACROSS SIX ENDINGS.**
 * `corrections-spent`, `turn-limit`, an after-prompt `holding-work` (one that
 * refused no assignment, or refused its own branch), and a `bound`,
 * `unreadable` or `quiet` ending whose branch holds something beyond its
 * claim all draw on the same {@link EndingActionReadings.priorFreshSessions}
 * count: the first one of the six a slice reaches answers `start-fresh`, and
 * any of the six reached afterward — on the same slice, whichever ending —
 * answers `needs-a-person`. A take-up `holding-work` is not in this set: it answers
 * `release-claim` from {@link takeUpRefused} before the fresh-session rows
 * are reached at all. A `bound`/`unreadable`/`quiet` ending whose branch holds
 * nothing beyond its claim answers `release-claim` the same way, and never
 * draws on the count either.
 *
 * **ONE ASK PER ENDING.** Every `needs-a-person` answer becomes `leave`
 * where {@link EndingActionReadings.endingAsked} says a person was already
 * asked about this ending. An outright `needs-a-person` ending and a
 * `bound`/`unreadable`/`quiet` ending answer `leave` where
 * {@link EndingActionReadings.prMerged} is `'merged'`.
 *
 * **A FREE WAIT CARRIES NO SLICE TO ACT ON.** A `bound`/`unreadable`/`quiet`
 * desk whose {@link EndingActionReadings.freeWait} is not `false` answers
 * `leave` before {@link boundBranchHoldsWork} is even read — issue #1917. The
 * only `unreadable` an empty (unassigned) loop can produce is the
 * supervisor's synthesized one for an exit-124 free wait
 * ({@link killedWorkerEnding}), and whatever that branch holds beyond its
 * claim belongs to the slice the desk held BEFORE the wait began, never to
 * this ending. `'unanswerable'` takes the same arm as `true`: a desk the
 * records cannot clear of holding a slice must not be assumed clear of one.
 *
 * **`free-wait-expired` ANSWERS `leave` FOR EVERY READING.** The loop wrote it
 * for a free wait that reached `Worker bound`, so the desk holds no slice of
 * its own. An open PR, a commit beyond the claim or a dirty tree belongs to
 * the slice the desk held before the wait began (#1917), and the row never
 * reaches {@link boundBranchHoldsWork}.
 *
 * **A MARKER KEEPS THE QUESTION WITH A PERSON.** A `bound`/`unreadable`/`quiet`
 * desk whose {@link EndingActionReadings.blockedMarker} is true answers
 * `leave`, never `start-fresh` or `release-claim`: a fresh session would
 * answer the marker's question with the supervisor's text, and
 * `releaseClaim` refuses a desk with a marker. `leave` rather than
 * `needs-a-person`, because the question is already asked: `leave` records no
 * ask, so once the person removes the marker the row answers from the
 * desk's readings again, and a later second ending still reaches a person.
 *
 * **AN EDIT AFTER THE ENDING STAYS WITH ITS AUTHOR.** An after-prompt
 * `holding-work` desk past its take-up and merged-and-clean arms, and a
 * `bound`/`unreadable`/`quiet` desk past its free-wait, merged and marker
 * arms, answer `leave` where {@link EndingActionReadings.editedAfterEnding}
 * is `true` or `'unanswerable'`, before the fresh-session count is read. A
 * fresh session there would commit or discard a change made after the
 * worker ended. `leave` writes no marker.
 *
 * **ABSENT IS NOT FALSE.** A missing or unreadable ending answers `leave`;
 * `commitBeyondClaim: 'unanswerable'` takes the same arm as `'yes'`,
 * `prOpen: 'unanswerable'` the same arm as `true`, `dirtyTree:
 * 'unanswerable'` the same arm as `'yes'`, `editedAfterEnding: 'unanswerable'`
 * the same arm as `true`, and `prMerged: 'unanswerable'` the same arm as
 * `'not-merged'`, for the same reason `priorFreshSessions` reads
 * `0` rather than refusing — a failed read must never point toward the
 * destructive or escalating action.
 *
 * Pure: it reads no disk and holds nothing between calls.
 *
 * @param readings - what the tick measured of one desk.
 * @returns what the tick should do about it.
 */
export const endingAction = (readings: EndingActionReadings): EndingActionVerdict => {
  const verdict = endingTableAnswer(readings);
  return verdict === 'needs-a-person' && readings.endingAsked ? 'leave' : verdict;
};

/**
 * Whether a `nothing-done` desk with no manifest holds only its claim while
 * the host could not say whether a PR carries the branch.
 *
 * {@link endingAction} answers `leave` for that desk, because an unanswered
 * PR reading never licenses a release. This answers `true` when the desk's
 * own commits are the evidence instead: `commitBeyondClaim` read `'no'`. The
 * caller releases through `releaseClaim`, which re-reads the host and defers
 * to any answer it gets, and through the script's own refusals for a live
 * worker, unpushed or dirty desk work and a `PLOT-BLOCKED` marker.
 *
 * @param readings - the same readings {@link endingAction} takes.
 * @returns `true` only for `nothing-done`, no manifest, `commitBeyondClaim`
 *   `'no'` and `prOpen` `'unanswerable'`.
 */
export const claimOnlyOnLocalEvidence = (readings: EndingActionReadings): boolean =>
  !readings.hasManifest &&
  readings.ending === 'nothing-done' &&
  readings.commitBeyondClaim === 'no' &&
  readings.prOpen === 'unanswerable';

/** The table {@link endingAction} answers from, before the already-asked guard. */
const endingTableAnswer = (readings: EndingActionReadings): EndingActionVerdict => {
  if (readings.hasManifest) return 'leave';
  if (readings.ending === 'free-wait-expired') return 'leave';
  if (readings.ending === 'holding-work') {
    if (takeUpRefused(readings.refusedAssignment, readings.branch)) return 'release-claim';
    if (readings.prMerged === 'merged' && readings.dirtyTree === 'no') {
      // A merged PR leaves a fresh session nothing to continue, so a commit the
      // merge did not carry is stranded work only a person can judge.
      return readings.unpushedCommits === 'none' ? 'leave' : 'needs-a-person';
    }
    if (readings.editedAfterEnding !== false) return 'leave';
    return readings.priorFreshSessions > 0 ? 'needs-a-person' : 'start-fresh';
  }
  if (readings.ending !== null && FRESH_SESSION_ENDINGS.has(readings.ending)) {
    return readings.priorFreshSessions > 0 ? 'needs-a-person' : 'start-fresh';
  }
  if (isBoundEnding(readings.ending)) {
    if (readings.freeWait !== false) return 'leave';
    if (readings.prMerged === 'merged') return 'leave';
    if (readings.blockedMarker) return 'leave';
    if (readings.editedAfterEnding !== false) return 'leave';
    if (!boundBranchHoldsWork(readings)) return 'release-claim';
    return readings.priorFreshSessions > 0 ? 'needs-a-person' : 'start-fresh';
  }
  if (endingAsksPersonOutright(readings.ending)) {
    return readings.prMerged === 'merged' ? 'leave' : 'needs-a-person';
  }
  if (readings.ending !== 'nothing-done') return 'leave';
  if (readings.commitBeyondClaim !== 'no') return 'leave';
  if (readings.prOpen !== false) return 'leave';
  return 'release-claim';
};

/**
 * Whether a desk's ending is one {@link endingAction} answers `start-fresh`
 * for while the slice has had no fresh session: `corrections-spent`,
 * `turn-limit`, `bound`, `unreadable`, `quiet`, or an after-prompt
 * `holding-work`, written for `branch`.
 *
 * A fresh start reads this as its precondition in place of a `PLOT-BLOCKED`
 * marker. `holding-work`, `turn-limit`, `bound`, `unreadable` and `quiet` end
 * with no marker in the tree, so a precondition that asks only for a marker
 * refuses every such start.
 *
 * **THIS FUNCTION DOES NOT READ THE BRANCH'S WORK.** `bound`/`unreadable`/`quiet`'s
 * `start-fresh` answer from {@link endingAction} is conditional on
 * {@link EndingActionReadings.commitBeyondClaim}, `prOpen` and `dirtyTree` —
 * readings this function has no access to, by design: it answers only
 * whether a fresh start is an ending this reason *could* ask for, not
 * whether the tick's own readings actually asked for one. A `bound` ending
 * whose branch held nothing answers `release-claim` from the rule itself and
 * starts no continuation at all, so a `true` answer here never strands a
 * clean branch — nothing calls `continueOnDesk` with `fresh: true` for it.
 *
 * @param ending - the desk's `.plot-worker.ending.json`, read as a value.
 * @param branch - the branch the start is for.
 * @returns true where the ending was read, names `branch`, and is one of the
 *   six; false for an absent or unreadable ending, another branch, a
 *   take-up `holding-work`, and every other reason.
 */
export const endingAsksFreshStart = (ending: EndingReading, branch: string): boolean => {
  if (ending.read !== 'ended' || ending.ending.branch !== branch) return false;
  const { reason, refusedAssignment } = ending.ending;
  if (reason === 'holding-work') return !takeUpRefused(refusedAssignment, branch);
  return FRESH_SESSION_ENDINGS.has(reason) || BOUND_ENDINGS.has(reason);
};

/**
 * The branch whose claim a `release-claim` answer from {@link endingAction}
 * releases.
 *
 * @param readings - the same readings {@link endingAction} answered.
 * @returns the refused assignment for a take-up `holding-work` ending, and
 *   the ending's own branch for every other ending.
 */
export const endingReleaseBranch = (readings: EndingActionReadings): string =>
  readings.ending === 'holding-work' ? readings.refusedAssignment : readings.branch;

/**
 * Composes the one fresh session's answer for an after-prompt `holding-work`
 * ending: commit, check, and push the work the prompt left behind, naming
 * every file the desk still holds.
 *
 * **NOT `freshAgentAnswer` OR `freshAgentTurnLimitAnswer`, BECAUSE NEITHER
 * FITS.** Nothing was spent and no run failed — the desk simply never landed
 * what a prompt left in its tree, so this names the held files instead of a
 * correction history or a run that does not exist for this ending.
 *
 * **THE FILES ARE A VALUE, NEVER A READ THIS FUNCTION TAKES ITSELF.** The
 * same purity {@link freshAgentAnswer} and {@link freshAgentTurnLimitAnswer}
 * keep: the tick takes a live `Trees.dirtyPaths` read of the desk and hands
 * the result here as `heldFiles`, so a restarted supervisor composes the same
 * answer from the same files rather than this function reaching the
 * worktree on its own.
 *
 * **`null` IS NOT `[]`.** An unreadable listing composes a line saying the
 * files could not be listed; an empty array composes no file at all — never
 * answers the fresh session with silence where disk gave no answer.
 *
 * @param branch - the branch the desk holds.
 * @param heldFiles - every dirty path `Trees.dirtyPaths` read for this desk,
 *   or `null` where the read failed.
 * @returns the answer, ready to hand to a continuation alongside its brief.
 */
export const holdingWorkAnswer = (branch: string, heldFiles: readonly string[] | null): string => {
  const parts: string[] = [
    `The previous session on \`${branch}\` left work uncommitted or unpushed: commit it, run the checks it touches, and push before you do anything else.`,
    '',
  ];
  parts.push('## Files this desk still holds', '');
  if (heldFiles === null) {
    parts.push('The held files could not be listed — read the worktree yourself before starting.');
  } else if (heldFiles.length === 0) {
    parts.push('No file was listed as held, though the ending reported unlanded work — read the worktree yourself before starting.');
  } else {
    parts.push(...heldFiles.map((file) => `- ${file}`));
  }
  return parts.join('\n');
};

/**
 * Composes the one fresh session's answer for a `bound`, `unreadable` or
 * `quiet` ending: commit, check and push what the interrupted session left, naming
 * every file the desk still holds, then continue the slice.
 *
 * **NOT {@link holdingWorkAnswer}, BECAUSE THE CAUSE DIFFERS.** A
 * `holding-work` desk refused a prompt's assignment; a `bound`/`unreadable`/`quiet`
 * desk stopped mid-session. The instruction to commit,
 * check, push and continue is the same shape, but the opening sentence names
 * the interrupted session rather than a refused prompt.
 *
 * **`null` IS NOT `[]`**, for the same reason {@link holdingWorkAnswer}
 * keeps them apart: an unreadable listing says so, and an empty one lists no
 * file at all — never silence where disk gave no answer.
 *
 * @param branch - the branch the desk holds.
 * @param heldFiles - every dirty path `Trees.dirtyPaths` read for this desk,
 *   or `null` where the read failed.
 * @returns the answer, ready to hand to a continuation alongside its brief.
 */
export const boundAnswer = (branch: string, heldFiles: readonly string[] | null): string => {
  const parts: string[] = [
    `The previous session on \`${branch}\` ended mid-session (time bound, idle, or killed): commit what it left, run the checks it touches, push, and continue the slice.`,
    '',
  ];
  parts.push('## Files this desk still holds', '');
  if (heldFiles === null) {
    parts.push('The held files could not be listed — read the worktree yourself before starting.');
  } else if (heldFiles.length === 0) {
    parts.push('No file was listed as held — read the worktree yourself before starting.');
  } else {
    parts.push(...heldFiles.map((file) => `- ${file}`));
  }
  return parts.join('\n');
};

/**
 * Composes the `PLOT-BLOCKED.md` text for a slice that reached
 * `corrections-spent`, `turn-limit`, `bound`, `unreadable`, `quiet`, or an
 * after-prompt `holding-work` after its one fresh session already ran.
 *
 * @param ending - the ending reason the slice reached again.
 * @param branch - the branch the desk holds.
 * @returns the marker text, ready for `Desk.writeBlockedMarker`.
 */
export const secondFreshSessionMarker = (ending: EndingReason, branch: string): string =>
  `The slice on \`${branch}\` already had its one fresh session (${ending}) and reached it again. Decide how it should proceed.`;

/**
 * Composes the `PLOT-BLOCKED.md` text for any ending {@link endingAction}
 * answers `needs-a-person` for, naming the reason and the one decision a
 * person owes it.
 *
 * **ONE SENTENCE OF DECISION PER REASON, NOT ONE SHARED SENTENCE.** A broken
 * invocation is fixed by a different hand than a spent budget: `unstarted`
 * names a prompt or command to repair, `spend-limit` and `run-limit` name
 * money or a run count already spent and ask whether to continue, and
 * `checks-unanswered` names a build that never answered. Collapsing these
 * into one sentence would read correctly for none of them.
 *
 * **`checks-unanswered` READS `detail`,** because the ending's three
 * readings — `no-answer`, `tip-moved` and `timed-out` — are different
 * problems: the first is a build nobody watched, the second is work a later
 * push shadowed, the third is a build that hit its own `timeout-minutes`. No
 * other reason here branches on `detail`.
 *
 * **`corrections-spent`, `turn-limit`, `bound`, `unreadable`, `quiet` AND
 * `holding-work` COMPOSE {@link secondFreshSessionMarker}.** Those six answer
 * `needs-a-person` only after a fresh session already ran, so their question
 * is a different one.
 *
 * @param ending - the ending reason; one of {@link NEEDS_PERSON_ENDINGS} or
 *   the six fresh-session endings, or it throws.
 * @param branch - the branch the desk holds.
 * @param detail - the ending's own `detail`, verbatim.
 * @returns the marker text, ready for `Desk.writeBlockedMarker`.
 */
export const needsPersonMarker = (ending: EndingReason, branch: string, detail: string): string => {
  switch (ending) {
    case 'unstarted':
      return (
        `The worker on \`${branch}\` never ran a slice: its command exited before doing any work ` +
        `(${detail || 'no detail was recorded'}). Decide: fix the prompt or command this worker launches, then restart it.`
      );
    case 'permission-denied':
      return (
        `The worker on \`${branch}\` was refused every write it tried (${detail || 'no detail was recorded'}). ` +
        `A fresh session would meet the same refusals. Decide: fix the worker command's permissions, then restart it.`
      );
    case 'spend-limit':
      return (
        `The worker on \`${branch}\` stopped on a spend limit (${detail || 'no detail was recorded'}). ` +
        `A fresh session would spend against the same slice. Decide: raise the spend limit, or leave this slice as it stands.`
      );
    case 'run-limit':
      return (
        `The worker on \`${branch}\` stopped on a run limit (${detail || 'no detail was recorded'}): the slice has used every run it was allowed. ` +
        `Decide: raise the run limit, or leave this slice as it stands.`
      );
    case 'checks-unanswered':
      if (detail.includes('tip-moved')) {
        return (
          `No build ever answered for \`${branch}\`'s own work: the branch's remote tip moved to a commit this worker did not push (${detail}). ` +
          `Decide: whether the newer commit is this worker's to continue from, or someone else's.`
        );
      }
      if (detail.includes('timed-out')) {
        return (
          `The build for \`${branch}\`'s pushed commit hit its own timeout-minutes before a conclusion (${detail}). ` +
          `Decide: re-run the build, raise the job's timeout-minutes, or resume without a CI answer.`
        );
      }
      // `mergeable=conflicting` NAMES THE CAUSE A GENERIC SENTENCE WOULD HIDE:
      // the host starts no build for a merge ref that conflicts, so "nothing
      // from the build connector" is true but misleading when the host
      // already said why. `unknown` is not evidence either way (a host can
      // compute it lazily) and falls through to the same wording as no
      // mergeability at all.
      return detail.includes('mergeable=conflicting')
        ? `No build ever answered for \`${branch}\` (${detail}): the host starts no build for a PR that cannot merge. ` +
            `Decide: resolve the conflict (merge the default branch into \`${branch}\`), or resume without a CI answer.`
        : `No build ever answered for \`${branch}\` (${detail || 'no detail was recorded'}): the wait for CI ran out with nothing from the build connector. ` +
            `Decide: whether to wait longer, check the build connector, or resume without a CI answer.`;
    case 'blocked':
      return (
        `The worker on \`${branch}\` stopped and cannot proceed on its own (${detail || 'no detail was recorded'}) — ` +
        `either the agent said so, or its background work was dropped twice. Decide how it should proceed, or close out the slice.`
      );
    case 'corrections-spent':
    case 'turn-limit':
    case 'holding-work':
    case 'bound':
    case 'unreadable':
    case 'quiet':
      return secondFreshSessionMarker(ending, branch);
    default:
      throw new Error(`needsPersonMarker does not compose for ending "${ending}"`);
  }
};

/** Whether the host holds a pull request for a branch, in any state. */
export type BranchPrReading = 'none' | 'some' | 'unanswerable';

/** What the tick read of a desk the fleet launched whose worker exited 0 or left no exit record. */
export interface DeadDeskReadings {
  /** The desk's `.plot-worker.pid`, verbatim; `null` where the file is absent. */
  readonly launchPid: string | null;
  /** {@link deskDead}'s answer for the desk. */
  readonly dead: DeskDeadAnswer;
  /** `Trees.commitBeyondClaim` for the desk. */
  readonly commitBeyondClaim: CommitReading;
  /** The host's `prState` for the branch: `'none'` only for a successful answer of no pull request. */
  readonly pr: BranchPrReading;
}

/** What the supervisor's tick read of a desk no manifest names, for {@link killedWorkerEnding}. */
export interface KilledWorkerReadings {
  /** The desk's `.plot-worker.ending.json`, read as a value. */
  readonly ending: EndingReading;
  /** The desk's `.plot-worker.exit` text, verbatim; `null` where the file is absent. */
  readonly exit: string | null;
  /** Whether `deskLoopAlive` names a live loop on the desk. */
  readonly loopAlive: boolean;
  /** The branch the desk holds; `''` for a detached desk. */
  readonly branch: string;
  /** The readings the exit-0 and no-exit-record arm needs; absent where the tick did not take them. */
  readonly deadDesk?: DeadDeskReadings;
}

/**
 * The ending the supervisor writes for a desk whose worker wrote no ending,
 * or `null` where the desk needs none.
 *
 * Two arms compose an `unreadable` ending with actor `supervisor`;
 * {@link endingAction}'s `bound`/`unreadable`/`quiet` row decides what the
 * desk gets. The tick writes it to the desk, so `continueOnDesk`, the ending
 * time and the ask record read the same file every other ending gives them.
 *
 * - **Non-zero exit:** the ending file is absent, the exit record holds a
 *   non-zero code, and no loop is alive on the desk.
 * - **Exit 0, or no exit record:** the ending file is absent, no loop is
 *   alive, the desk names a branch, and `deadDesk` shows a launch record
 *   holding a positive integer, a dead desk, a commit beyond the claim and
 *   no pull request in any state.
 *
 * An ending that exists, a person's `stopped` ending among them, is the
 * desk's own account, and an unparseable one is not overwritten. An empty or
 * non-numeric exit record composes nothing. A failed or unanswerable reading
 * composes nothing.
 *
 * @param readings - the desk's ending, exit record, loop, branch and dead-desk readings.
 * @returns the ending to write, or `null`.
 */
export const killedWorkerEnding = (readings: KilledWorkerReadings): Ending | null => {
  if (readings.ending.read !== 'absent' || readings.loopAlive || readings.branch === '') return null;
  const exited = readings.exit === null ? null : readings.exit.trim();
  if (exited !== null && !/^[0-9]+$/.test(exited)) return null;
  if (exited !== null && Number(exited) !== 0) {
    return supervisorEnding(readings.branch, `the worker exited ${exited} and wrote no ending`);
  }
  const desk = readings.deadDesk;
  if (desk === undefined || !/^\s*[1-9][0-9]*\s*$/.test(desk.launchPid ?? '')) return null;
  if (!desk.dead.dead || desk.commitBeyondClaim !== 'yes' || desk.pr !== 'none') return null;
  return supervisorEnding(
    readings.branch,
    exited === null
      ? 'the worker left no exit record and no ending; its branch holds work and no pull request'
      : 'the worker exited 0 and wrote no ending; its branch holds work and no pull request',
  );
};

const supervisorEnding = (branch: string, detail: string): Ending => ({
  reason: 'unreadable',
  actor: 'supervisor',
  branch,
  detail,
  refusedAssignment: '',
  resumeId: '',
});
