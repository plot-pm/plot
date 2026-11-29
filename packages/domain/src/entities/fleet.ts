import { z } from "zod";

import { SpikeUnlicensedSchema } from "./card-facts.js";

/**
 * PLOT'S ENTITY GRAPH — the plans, slices and branches the fleet is about.
 *
 * Moved here from the board's `contract/schema.ts`. These shapes were never
 * the board's: they are what a plan, a slice and a branch ARE, and they were
 * only in `contract/` because the board was the first thing to need a name for
 * them. The board imports them back and re-exports them, so its 53 importers
 * keep their paths and the definitions live where they can be depended on.
 *
 * A MOVE, NOT A COPY. There is no second implementation and no window in which
 * two answers exist — the board resolves these from here or not at all.
 *
 * The imports are `zod` and a sibling entity schema, and that is the boundary the purity gate pins: a
 * schema and its type are ONE fact, so the validator moves with the shape
 * rather than being split from it. Nothing under `src/` may reach a disk, a
 * process or a network.
 */

// --- Fleet: what agents are doing, and what they wait for -------------------
//
// A different time axis from the board's view schemas: minutes rather than
// days, processes rather than artifacts.

/**
 * The scan's INTERNAL vocabulary, not the prose labels people read.
 *
 * `unknown` is what the scan says when it COULD NOT ASK — the git host was
 * throttled or failed, so whether the branch merged was never established. It
 * is deliberately not `open`: reporting a branch as unfinished because nobody
 * could be asked is a guess presented as an answer, and it counted merged work
 * among the unfinished on 2026-08-30.
 *
 * It is therefore a state no consumer may treat as a merge verdict. `open` and
 * `merged` are readings; this is the absence of one.
 *
 * `waiting` and `blocked` come from a branch's `waits:` annotation rather than
 * from git. `waiting` means the prerequisite branch has not merged — a wait with
 * an end. `blocked` means the host has never seen a PR for it — a typo in the
 * plan, which resolves by editing the plan and not by waiting. Both replace
 * `open` or `unknown` only, so a branch carrying work keeps the state its work
 * earned.
 *
 * `foreign` comes from the slice line rather than from git: the plan places the
 * branch in another repository, so no ref, claim or PR of this repository is
 * about it, and nothing here claims or dispatches it.
 *
 * `blocked` here is a BRANCH state and shares only its spelling with
 * {@link SliceVerdictSchema}'s `blocked`, which is about wave ordering. The two
 * travel in different fields and are counted separately.
 */
// plot-state: lifecycle branch — open, claimed, wip, merged, plus the two the
//                                host answers for. 'merged' and 'deferred'
//                                replace only 'open' or 'unknown', which is
//                                what a rule would refuse. The BRANCH's alone;
//                                the slice declares its own. NO RULE YET — debt.
export const BranchStateSchema = z.enum([
  'open',
  'wip',
  'merged',
  'claimed',
  'deferred',
  'unknown',
  'waiting',
  'blocked',
  'foreign',
]);
export type BranchState = z.infer<typeof BranchStateSchema>;

/**
 * What the scan says about a slice — whether a dispatch could take it.
 *
 * `complete`   every non-deferred branch of this slice has merged
 * `eligible`   a dispatch would take this: prior slices landed AND the plan is approved
 * `blocked`    an earlier slice has not landed yet
 * `unapproved` the plan is not approved, so nothing here may be dispatched
 * `empty`      the slice names no branch at all
 *
 * `eligible` asserts BOTH ordering and approval, so a reader may act on it
 * directly. `blocked` and `unapproved` are kept apart because they resolve
 * differently: the first by merging work, the second by a person approving the
 * plan.
 *
 * DECLARED `classification` UNTIL 2026-09-06, on the reasoning that *"the
 * slice's own lifecycle is its branch's"*. `DESIGN-slice.md` §4 corrects
 * exactly that: an earlier draft of the spec called the verdict a reading and
 * was overruled — *"the verdict is what the board tracks a slice's progress
 * by … functionally it is the slice's state."* Derived every pulse and stored
 * nowhere is a statement about WHO writes it, not about whether it moves.
 *
 * `empty` IS THE MALFORMED ANSWER, and it is a word rather than a silence. A
 * slice naming no branch counted zero outstanding branches and read `complete`
 * — finished work that never existed — because the count cannot tell *all
 * merged* from *none named*. It resolves by editing the plan: giving the
 * heading a branch, or deleting it. Neither merging nor approving does it, so
 * it may not share a word with `blocked` or `unapproved`.
 */
//
// `empty` sits outside that order: a malformed slice, not a stage anything
// passes through, and only an edit to the plan leaves it.
// plot-state: lifecycle slice — unapproved -> blocked -> eligible -> complete,
//                               per `diagrams/slice-lifecycle.mmd`.
//                               `transitions/slice.ts` refuses a backward move,
//                               a skipped ordering gate, and a prerequisite
//                               nobody asked the host about.
export const SliceVerdictSchema = z.enum(['complete', 'eligible', 'blocked', 'unapproved', 'empty']);
export type SliceVerdict = z.infer<typeof SliceVerdictSchema>;

/**
 * What the scan found out about a worker on a branch — `worker_state()`'s five
 * outcomes, plus the case where this machine has nowhere to look.
 *
 * The scan's INTERNAL vocabulary, like `BranchStateSchema`: prose belongs to the
 * row, and a board that parsed a human sentence would break on a reworded one.
 *
 * All five of `worker_state()`'s outcomes are kept apart because collapsing them
 * re-creates the defect this exists to fix — `failed` and `finished` are
 * opposite actions, restart versus review. `elsewhere` is the sixth: no worktree
 * here, so the question cannot be answered rather than answered "no".
 */
// plot-state: lifecycle worker — the scan's vocabulary for the same eight the
//                                Agent carries, read per branch. The rule it
//                                wants is transitions/agent.ts: the duplication
//                                is the known Wave/Slice-shaped defect, not a
//                                second lifecycle. NO RULE YET — counted as debt.
export const WorkerStateSchema = z.enum([
  'running', 'finished', 'failed', 'ended', 'none', 'elsewhere',
  // Two TASK states beside the six PROCESS states above, added 2026-08-18.
  // Both arrive where the process exited 0 and the tree says the task did not
  // finish with it — see `worker` below for why the exit code cannot tell.
  'waiting', 'stalled',
]);
export type WorkerState = z.infer<typeof WorkerStateSchema>;

/**
 * Whether a RUNNING worker's child is actually doing work — the secondary cue
 * that says WHICH kind of running a `running` worker is in.
 *
 * A CUE, NOT A STATE, and that distinction is the whole point. `worker` is the
 * state; this is an attribute of one of its values. `running` is honest and
 * coarse — measured across the fleet 2026-08-25 it covered a worker mid-thought,
 * a worker between tasks, and a worker whose child had crashed hours earlier
 * while the loop waited on it, with 11 of 13 workers in that last, worst case.
 * This tells the first from the last WITHOUT promoting `idle` to a ninth
 * `worker` state and WITHOUT adding it to `AgentStateSchema`, whose members are
 * pinned by a test: an idle worker with a live child still IS running.
 *
 * `working` when the worker's descendant CPU is advancing, `idle` when its clock
 * is frozen. `''` is the ONLY value beside every state but `running` — the cue
 * answers nothing there, and empty is the one absent-value shape the other
 * worker sibling fields (`worker_exit`, `worker_dirty_paths`) already use.
 *
 * THE DISCRIMINATOR IS THE CHILD'S CPU, NOT THE SHELL'S. The loop shell waits on
 * its child and burns near-zero CPU in every case, so `plot-worker-state.sh`
 * samples the whole descendant tree twice and compares — the growth is the
 * signal. Measured on the process table with no new bookkeeping.
 */
// plot-state: reading — two CPU samples of the descendant tree, compared. A
//                       cue on 'running' and deliberately not a ninth state.
export const WorkerActivitySchema = z.enum(['working', 'idle', '']);
export type WorkerActivity = z.infer<typeof WorkerActivitySchema>;

// plot-state: reading — what the liveness of one desk read rested on: the desk's
//                       token, or the start time for a desk with none. Re-read
//                       every scan; a desk moves to `token` on its next launch.
export const LivenessBasisSchema = z.enum(['token', 'start-time', '']);
export type LivenessBasis = z.infer<typeof LivenessBasisSchema>;

/**
 * A branch a plan names, and everything a scan measured about it.
 *
 * Identity: a natural key — the branch name, which git enforces as unique
 * within a repository. State: derived, so it goes stale and is re-run rather
 * than stored.
 *
 * A Branch is not a Slice. They are 1:1, and what keeps them apart is who
 * writes them: a plan writes the Slice and git writes the Branch. A deferred
 * Slice whose Branch does not exist is the case that proves neither derives
 * from the other.
 *
 * Named `SourceBranch` until 2026-09-06, when the rules that judge a branch
 * moved onto it — see {@link ../rules/reapable.js}.
 */
export const BranchSchema = z.object({
  /** The branch's name — the identity. */
  branch: z.string(),
  state: BranchStateSchema,
  /**
   * The branch's state before its plan's `waits:` prerequisite is considered.
   *
   * Equal to `state` except where a prerequisite replaced it: a `waiting` or
   * `blocked` branch reads `open` or `unknown` here. `unknown` means the host
   * could not be asked, so the branch may hold merged work.
   *
   * Absent on a pulse from a scan that predates the field.
   */
  own_state: BranchStateSchema.optional(),
  deferred: z.boolean(),
  /**
   * WHY the branch was deferred, as the plan recorded it — "" where nothing
   * was, and "" on every branch that is not deferred. `deferred` says which.
   *
   * Defaulted, so a pulse from a scan predating the field still validates: an
   * older scan cannot report a reason, and absent is the same answer it gave
   * before the field existed.
   */
  deferred_reason: z.string().default(''),
  /**
   * Every branch this one waits on, as the plan's `waits:` annotation names
   * them — `[]` where it declares nothing.
   *
   * THE DECLARATION, NOT THE VERDICT. It is present whatever `state` says, so a
   * branch whose prerequisite has merged still reports it: the plan still
   * declares the dependency, and a reader who sees a cleared one learns why the
   * slice became startable. `state` is what says whether the wait is live.
   *
   * READ IN BOTH SHAPES. `plot-fleet-scan.sh` still emits one name as a bare
   * string — `"bug/a"` — read here as `["bug/a"]`, and `""` as `[]`. A schema
   * with no preprocess refuses the persisted pulse of every running board, since
   * `.plot/state/last-pulse.json` holds the old shape until a fresh scan
   * overwrites it. The array shape itself passes through unchanged, for the
   * scan version that emits one once `the-parser-reads-every-wait` lands.
   *
   * Defaulted, so a pulse from a scan predating the field still validates — the
   * same reason `deferred_reason` is.
   */
  waits_on: z.preprocess(
    (value) => (typeof value === 'string' ? (value === '' ? [] : [value]) : value),
    z.array(z.string()),
  ).default([]),
  /**
   * The repository the plan places this branch in, `owner/repo`, where that is
   * not this one; "" for a branch of this repository. Set exactly where `state`
   * is `foreign`; absent on a branch of this repository and on a pulse from a
   * scan predating the field.
   */
  foreign_repo: z.string().optional(),
  /**
   * Each prerequisite in `waits_on` that its plan places in another repository,
   * mapped to that repository. Absent where no prerequisite is foreign.
   */
  waits_foreign: z.record(z.string(), z.string()).optional(),
  /**
   * When the stored answer this branch's merge was read from was read,
   * ISO-8601 in UTC, where the host could not refresh it. Absent on a fresh
   * answer, and on a pulse from a scan predating the field.
   */
  reading_age: z.string().optional(),
  /** Claim note from the plan, or "" — never null (house style). */
  claimed: z.string(),
  /**
   * A local worktree for this branch has uncommitted changes.
   *
   * The one thing the refs cannot see: an agent that has edited files and not
   * committed has written nothing git can report, so a branch someone is
   * actively working reads as abandoned. The scan runs on the machine that owns
   * the worktrees and reports what it finds there.
   *
   * STRICTLY ONE-DIRECTIONAL, and that is what lets it coexist with
   * refs-as-truth: `classify` may only use it to LIFT a branch out of quiet,
   * never to downgrade an answer. On a machine with no worktree for the branch
   * — every detached worker, every teammate's laptop, every CI run — it is
   * false, which is exactly the answer that changes nothing.
   *
   * Defaults to false so a pulse from an older scan still validates: absent and
   * "no worktree here" are the same statement, and both mean "answer from refs".
   */
  local_dirty: z.boolean().default(false),
  /**
   * Seconds since the newest write in this worktree, or null where none was
   * observed — `changed_ago_seconds` on the wire.
   *
   * THE FIELD THAT MAKES A WRITE AN EVENT. `local_dirty` is a SWITCH: it flips
   * once and stays flipped for as long as anything is uncommitted, so a change
   * detector watching it fires on the first keystroke of a session and never
   * again. Measured on the live board: three modified files, zero flashes in
   * 40 seconds.
   *
   * A timestamp does not have that shape. Every save moves it, so `true → true`
   * is still a change when the number beneath it moved — which is what the
   * reader means by *show me that writing is happening*.
   *
   * The scan has computed this per worktree all along (`changed_ago_of`); the
   * board simply never read it.
   */
  changed_ago_seconds: z.number().nullable().default(null),
  /**
   * The epoch second of that same newest evidence — what a CHANGE detector must
   * watch. `changed_ago_seconds` is recomputed against `now` on every scan, so
   * it moves once a second whether or not anything happened; watching it fires
   * on every pulse forever. This moves only when a commit lands, a file is
   * written, or the worker's log grows. Null wherever the age is null.
   */
  changed_at: z.number().nullable().default(null),
  /**
   * A local worktree for this branch is holding `.git/index.lock` — a write is
   * in progress THIS INSTANT.
   *
   * A THIRD signal beside `local_dirty` and `local_ahead`, answering a third
   * question. The three are neighbours and none of them is a flavour of another:
   * *someone is editing*, *finished work nobody else can see*, *a write is
   * happening right now*. Collapsing any pair would be the one-label-two-states
   * defect this story keeps finding.
   *
   * It is the most informative state a worktree can be in, and until #167 it was
   * the one the board could not see. `git status` fails under a lock, the scan
   * skipped the worktree in silence, and the branch answered from refs as if this
   * machine had none — so the row read *claimed, no commits yet* while an agent
   * was committing to it. The branch that looked least active was the busiest.
   *
   * LOCKED IS NOT MISSING. Both fail `git status` with identical empty output;
   * the scan interrogates the failure rather than assuming it, and a worktree
   * that has genuinely vanished still reports nothing at all.
   *
   * STRICTLY ONE-DIRECTIONAL, like its two neighbours: `classify` may only use it
   * to LIFT a branch out of quiet, never to downgrade an answer. False on every
   * machine that holds no worktree for the branch, which is exactly the answer
   * that changes nothing.
   *
   * Defaults to false so a pulse from an older scan still validates: absent and
   * "nothing is being written here" are the same statement, and both mean
   * "answer from refs".
   */
  local_locked: z.boolean().default(false),
  /**
   * Where this branch is checked out on THIS machine, or "".
   *
   * Kept although `local_dirty` is what moves the group, because it answers a
   * different question — *where did I put this* — and the plan modal is where
   * that gets asked. Shown for CLEAN worktrees too: dirtiness is evidence of
   * work, presence is evidence of location.
   *
   * True on this machine and meaningless on any other, so a reader elsewhere
   * gets "" and no path at all — a path that does not exist where you are
   * reading is worse than no path.
   */
  local_worktree: z.string().default(''),
  /**
   * A local worktree holds this branch AND its tip has not merged — somebody
   * holds it.
   *
   * THE DERIVATION `local_worktree` IS ONE INPUT TO, not a rename of it.
   * `local_worktree` answers *where is this checked out here*; `held` answers
   * *is that checkout evidence the branch is taken*. They diverge on exactly one
   * branch: a CLEAN worktree left on a branch whose work has landed. That is a
   * leftover directory — several exist on any machine that has run a fleet — and
   * reading it as *someone is working here* is the merged-leftover misread that
   * put shipped plans in WORKING. The scan excludes `merged` before it sets this,
   * so a consumer reads one boolean instead of re-deriving `!merged` itself.
   *
   * THE CLAIM REF STAYS PRIMARY. Held is additive and cannot lower an answer:
   * it is the only local signal a detached worker on another host cannot
   * produce, so a branch claimed and worked elsewhere reports `held: false` here
   * and answers from its claim ref exactly as before. Worktree evidence can only
   * move a branch from free to held, never the reverse.
   *
   * NEVER AN INPUT TO SLICE ELIGIBILITY. A slice settles on `merged` alone; a
   * held branch neither completes its own slice nor opens the next. Holding is a
   * fact the board reports, not a state the arithmetic reads.
   *
   * Defaults to false so a pulse from an older scan still validates: absent and
   * "nothing here holds it" are the same statement, and both mean "answer from
   * refs and the claim ref".
   */
  held: z.boolean().default(false),
  /**
   * A ref on the remote holds this branch — `origin/<branch>` exists.
   *
   * THE GIT FACT `plot-dispatch.sh` TESTS WHEN IT CLAIMS. Plot's whole locking
   * mechanism is a push of an empty commit that a non-fast-forward refuses, so
   * a branch whose ref already exists is one no dispatch can take. The scan
   * reads the refs to derive `merged` and `wip` already; this publishes the
   * fact instead of leaving each consumer to infer it.
   *
   * NOT A RENAME OF ITS NEIGHBOURS. `claimed` is the PLAN FILE's annotation —
   * "a reflection of a claim, not the claim itself; where the two disagree, git
   * wins" — and this is the git side of that disagreement. `held` is about a
   * WORKTREE on the scanning machine. This one is about a REF, so it is the
   * only claim signal that reads the same from everywhere: a branch claimed by
   * a detached worker on another host reports `held: false` and `ref_held:
   * true`, and that is the population the measured misread came from.
   *
   * WHY NOT KEEP INFERRING IT FROM `state`. `state === 'wip'` implies a ref and
   * is what auto-dispatch reads today, but the implication is one-way and lossy
   * at both ends: a MERGED PR overrides `wip` to `merged` while the ref
   * survives (a squash merge leaves the branch permanently ahead, and a
   * worktree can push it back after the host deletes it), and a `claimed`
   * branch is a ref carrying only claim commits that no `wip` test sees. Both
   * are refs a dispatch would be refused against.
   *
   * A STATEMENT ABOUT THE REF AND NOTHING ELSE. It does not assert the work is
   * unfinished, that a worker is alive, or that the branch should be left
   * alone. A merged branch whose ref outlived the merge reports true, because a
   * ref does hold it; what that means for dispatch is the consumer's judgement.
   * Keeping the interpretation out is what stops this becoming a second copy of
   * the state vocabulary, drifting against the first.
   *
   * NEVER AN INPUT TO SLICE ELIGIBILITY, like `held`: a slice settles on
   * `merged` alone.
   *
   * Defaults to false so a pulse from a scan predating the field still
   * validates. Note the default is the SAFE direction only for readers that
   * treat true as "do not dispatch": an older scan reports every branch as
   * unheld, which is the answer they got before this field existed.
   */
  ref_held: z.boolean().default(false),
  /**
   * Commits on the local branch that the remote does not have.
   *
   * The half `local_dirty` cannot answer, by construction: dirtiness reports
   * *someone is editing*, and committing CLEARS it. So the moment a worker
   * finishes tidily and pauses before pushing, the worktree is clean, the flag
   * is false, and the row reads *claimed, no commits yet* for a branch holding a
   * complete implementation — measured on the very branch that fixed the other
   * half, at 3 commits ahead and 0 dirty files.
   *
   * A REF fact, not a worktree fact — the distinction the scan is built on, and
   * the reason it is a separate field rather than a flavour of `local_dirty`.
   * Worktrees share one ref database, so a local branch with NO worktree still
   * holds commits nobody else can see, and this reports them.
   *
   * AHEAD ONLY. Being *behind* is not an invisible state — it is in the remote
   * for anyone to read — so this never speaks about divergence.
   *
   * Like `local_dirty`, strictly ONE-DIRECTIONAL: `classify` may only use it to
   * LIFT a branch out of quiet. 0 on a machine with no local ref for the branch
   * — every detached worker, every teammate's laptop, every CI run — which is
   * exactly the answer that changes nothing.
   *
   * Defaults to 0 so a pulse from an older scan still validates: absent and
   * "nothing unpushed here" are the same statement, and both mean "answer from
   * refs".
   */
  local_ahead: z.number().default(0),
  /**
   * Whether anything is actually RUNNING on this branch.
   *
   * A claim is a push: it says a dispatcher TOOK the branch, and nothing more.
   * Three rows sat in WORKING with a pulsing dot on 2026-08-17 while nobody was
   * working on any of them — the claim was real, the worker was never started.
   *
   * EIGHT VALUES, and every one of them earns its place by naming a different
   * next move:
   *
   * | value       | the reader's move                                 |
   * |-------------|---------------------------------------------------|
   * | `running`   | leave it alone                                    |
   * | `finished`  | review it                                         |
   * | `waiting`   | answer it — a marker in the tree asks a question  |
   * | `stalled`   | resume it — work is on the floor and has no PR    |
   * | `failed`    | restart it — `worker_exit` says how it died       |
   * | `ended`     | read the log; the exit status was not recorded    |
   * | `none`      | a worktree is here, but no pid — look in it       |
   * | `elsewhere` | no worktree here — ask the machine that took it   |
   *
   * THE MOVES ARE WHY THE VALUES ARE SEPARATE, NOT WHAT THE ROW SAYS. This
   * column is the argument for eight values — two states that take one move
   * would not need two names — and it is read here and nowhere else. Two
   * surfaces render from these states and they say different kinds of thing on
   * purpose: `AttentionItem` gives ADVICE (`action: 'restart it'`, beside the
   * `verdict` a consumer branches on and the `evidence` it traces to, which is
   * that endpoint's declared job), while a row's `note` states only what was
   * OBSERVED — an exit code, a stalled marker, a log's location. So *restart
   * it* is right in the first and wrong in the second, and the three broken
   * states (`failed`, `ended`, `stalled`) stopped saying it in notes on
   * 2026-08-20: whether a crash is worth restarting depends on its log and on
   * what else is in flight, neither of which the classifier can see.
   *
   * `waiting` AND `stalled` SPLIT WHAT `finished` USED TO COVER, and they
   * arrive only where the process exited 0. Measured across seven worktrees in
   * a four-agent fleet run: EVERY worker exited 0 — the one that opened its PR,
   * the one that stopped rather than claim a test run it had not seen, and the
   * one that stopped to ask which retry semantics were wanted. All three read
   * `finished`, whose move is *review it*, and two of the three needed an
   * answer instead. The exit code reports how a process TERMINATED, never
   * whether the task is DONE; only the tree separates them.
   *
   * Their moves are as opposite as `failed` and `finished`: *answer it* sends a
   * person to a question, *resume it* sends a worker back to work. Reporting
   * `waiting` as `stalled` is the worse direction — it invites a restart into
   * the same wait, which is a loop rather than a rescue, and was measured
   * happening twice to one branch — so a marker outranks work on the floor.
   *
   * `failed` and `finished` stay apart because their actions are OPPOSITE —
   * restart versus review — and one label over both sends the reader to a log to
   * find out which. That is the same one-label-two-states shape as `no commits
   * yet` covering both an idle branch and a finished-but-unpushed one.
   *
   * `none` means **unknown, never "nobody"**. `plot-dispatch` writes the pid
   * only where it started the worker itself, so a hand-started worker leaves
   * none — and hand-starting is the normal case for as long as `Worker command`
   * is unset. Five agents were started that way in one session; reading a
   * missing pid as "nobody is working" would report every one of them dead.
   * Absent is not false, the rule this file applies to every other missing
   * signal.
   *
   * `elsewhere` is a THIRD state, not a flavour of the second: the pid lives in
   * the worktree, so a branch claimed on another machine has no path to look at
   * at all. Looking and finding nothing differs from having nowhere to look, and
   * the actions differ with it.
   *
   * Defaults to `elsewhere` so a pulse from an older scan still validates:
   * a scan that reports nothing is a scan that could not look, which is exactly
   * what `elsewhere` says. It licenses no claim about a worker either way.
   */
  worker: WorkerStateSchema.default('elsewhere'),
  /**
   * The worker's pid as the SCAN read it, or "".
   *
   * Carried as a value rather than as something to re-derive, and that is the
   * whole point: `kill -0 0` signals the entire process GROUP and succeeds, so a
   * pid of `0` read naively is alive forever. The scan rejects it exactly as
   * `worker_state()` does and reports `none`, so `0` can never arrive here
   * beside `running`. Re-deriving liveness on this side would spring the trap
   * again.
   *
   * A string, not a number: it is an identifier to show a reader, never
   * arithmetic, and "" is the honest rendering of "no pid was recorded".
   */
  worker_pid: z.string().default(''),
  /**
   * The exit code of a worker that stopped, or "".
   *
   * Present with `failed` (and `"0"` with `finished`); empty with `ended`, which
   * is precisely the state that means *the status was not recorded*. Empty is
   * therefore never read as success — guessing `finished` from an absent record
   * is the one answer that tells a reader to stop looking.
   */
  worker_exit: z.string().default(''),
  /**
   * What a `stalled` worker left on the floor — the uncommitted files by name.
   *
   * NAMES RATHER THAN A COUNT, and the count was the cheaper option. `stalled`
   * exists so a person can decide whether to resume a branch, and "3
   * uncommitted files" does not support that decision: three scratch notes and
   * three half-finished modules read identically. The names make the row
   * actionable without a second command, which is the only reason to report
   * this rather than merely count it.
   *
   * EMPTY ON EVERY OTHER STATE, deliberately. Beside `finished` the same list
   * is whatever leftovers a merged branch happens to hold, and showing it would
   * invite exactly the reading `stalled` was added to prevent. Editor leftovers
   * (`.tmp*`, `.swp`, `.orig`, `.rej`, `.bak`) and Plot's own `.plot-worker.*`
   * records are already excluded upstream — they are not work.
   */
  worker_dirty_paths: z.array(z.string()).default([]),
  /**
   * Whether a `running` worker's child is doing work — `working`, `idle`, or "".
   *
   * The secondary cue beside `worker: 'running'`. `running` is honest and coarse
   * — it covers a worker mid-thought and a worker whose child crashed hours ago
   * while the loop waited on it — and this says which, without a sixth `worker`
   * state. Empty on every other state, the same absent-value shape
   * `worker_dirty_paths` above uses beside every state but `stalled`: the cue
   * answers nothing where a worker is not running.
   *
   * Measured, not tracked. `plot-worker-state.sh` samples the worker's whole
   * descendant CPU twice and reports the growth — the loop shell is near-zero
   * CPU in every case, so only the CHILD's clock separates a busy worker from a
   * dead one. Defaults to "" so a pulse from an older scan still validates.
   */
  worker_activity: WorkerActivitySchema.default(''),
  /**
   * What the worker reading's liveness rests on: `token` for a desk whose
   * liveness token answered, `start-time` for a desk with none, `""` where no
   * desk was read. Absent in a pulse from an older scan, which reads as "".
   */
  worker_basis: LivenessBasisSchema.optional(),
  /**
   * The files that would collide merging this branch into the default branch.
   *
   * A SET, not a yes/no. `plot-merge-queue.sh` has predicted conflicts since it
   * was written and throws the file list away — the right question for a merge
   * ORDER and the wrong one here: on 2026-08-17 two branches (#176, #177)
   * conflicted in exactly one file, the board artifact, whose resolution is
   * mechanical, while a third needed a person. A boolean cannot tell those
   * apart, and every consumer that wanted to would have had to re-run
   * `merge-tree` itself.
   *
   * Computed by `git merge-tree --write-tree`, which merges ENTIRELY IN MEMORY:
   * no working tree, no index, nothing written. So the conflict is FORESEEN
   * rather than present — nothing here has merged anything.
   *
   * EMPTY MEANS NOTHING ON ITS OWN. Read it only beside `conflicts_known`; the
   * two together are what keep "merges cleanly" and "nobody could ask"
   * distinguishable, and reading this list alone turns every unanswerable branch
   * into a mergeable one.
   *
   * Defaults to [] so a pulse from an older scan still validates — and paired
   * with `conflicts_known`'s own false default, that older pulse says exactly
   * what it knows: nothing.
   */
  conflicts: z.array(z.string()).default([]),
  /**
   * Whether this branch's conflict set was OBSERVED — never whether it is empty.
   *
   * `false` is *not looked at*, and every way of reaching it is the same
   * statement: a git too old for `merge-tree --write-tree` (before 2.38 the
   * command exists and answers a DIFFERENT question, so it succeeds while
   * reporting every branch conflict-free), no ref for the branch, or nothing
   * unlanded to merge — a merged branch, or a bare claim, whose only commit
   * touches no file.
   *
   * Absent is not clean — the rule every other signal in this schema follows,
   * and the one hardest to hold here, because an empty list is the shape both
   * answers arrive in.
   */
  conflicts_known: z.boolean().default(false),
  /**
   * The files this branch changes relative to the default branch, capped.
   *
   * EVIDENCE, never a verdict — one of the three facts a CI failure is reported
   * with (*this branch changes only .md*), so a reader can weigh a failing step
   * against what the branch actually touched.
   *
   * REPORTED, but no longer PRINTED IN THE ROW. Since 2026-08-20 the row states
   * the step and the run history and puts this list behind the `⋯` menu: it is
   * the one of the three that is unbounded and consulted rarely, and six wrapped
   * paths of prose made every reader scroll past it. The field is unchanged and
   * so is the rule — the evidence travels with the state, and the menu is one
   * click on the same pulse, with no fetch.
   *
   * Nothing maps steps to paths, deliberately. That mapping is a table nobody
   * maintains and it goes silently wrong the first time a workflow is
   * restructured; Principle 3 puts the split here — scripts collect and report,
   * humans and skills interpret.
   *
   * Capped by the scan (see `PLOT_CHANGED_PATHS_LIMIT`): two hundred paths tell
   * a reader nothing they can hold in their head, and shipping them through a
   * 5 s poll costs without buying.
   */
  changed_paths: z.array(z.string()).default([]),
  /**
   * What proved this branch merged, where the proof is weaker than the host's.
   *
   * `'subject'` means a merge commit on the default branch names the branch,
   * and the host has not confirmed it. `undefined` means the state needs no
   * qualifier: the host answered, or the branch did not read `merged` at all.
   *
   * DECLARED HERE OR THE RULE READS NOTHING. {@link BranchSchema} is a plain
   * `z.object`, which STRIPS a key it does not declare. A scan emitting this
   * field against a schema without it would reach
   * {@link ../rules/deliverable.js}'s `allSlicesConfirmed` with the field gone,
   * the rule would answer as `allSlicesMerged` does, and a test building its
   * pulse as a typed literal would stay green while the refusal never fired.
   *
   * NOT A STATE. The branch still reads `merged`, and the wave arithmetic is
   * unchanged — a subject settles a slice and opens the next one, which is
   * reversible work. What reads this is the confirmation rule in front of
   * delivery, which is not.
   *
   * Optional rather than defaulted, because absence is the ordinary answer and
   * a default word would make every branch carry a qualifier it does not need.
   */
// plot-state: reading — what proved the landing, re-read every scan. A branch
//                        does not progress from `subject` to another word: the
//                        field is simply absent once the host confirms, which
//                        is the ordinary answer and not a later state.
  evidence: z.enum(['subject']).optional(),
  /**
   * Why a merge subject naming this branch proved nothing.
   *
   * `'predates-plan'` means a subject names the branch and its merge is
   * contained in the commit that added the plan file — a branch name reused by
   * a later plan, whose earlier merge says nothing about work this plan names.
   * The branch then reads as it would with no subject at all.
   *
   * Reported so `--why-nothing` and an operator can tell the two cases apart:
   * a slice with no subject and a slice whose subject was refused for age both
   * read `unknown` under a refused host, and only the second has an
   * explanation.
   */
// plot-state: reading — why a measurement was refused, re-read every scan.
//                        Nothing transitions: the branch reads as it would
//                        with no subject at all, and this explains that
//                        reading rather than naming a position in an order.
  subjectIgnored: z.enum(['predates-plan']).optional(),
});
export type Branch = z.infer<typeof BranchSchema>;

/**
 * One branch's worth of a plan, plus its place in an order.
 *
 * A Slice holds the branches a plan wants landed together and belongs to
 * exactly one plan, which is what distinguishes it from a Wave: a Wave is the
 * FLEET's Wave — slices drawn from several plans, sized by the agents
 * available, assembled at dispatch and persisted nowhere. That entity does not
 * exist in code, and nothing in this package should be read as naming it
 * ([DESIGN-slice.md](../../../../docs/stories/the-master-agent-holds-the-fleet/DESIGN-slice.md)).
 */
export const PlanSliceSchema = z.object({
  name: z.string(),
  verdict: SliceVerdictSchema,
  branches: z.array(BranchSchema),
});
export type PlanSlice = z.infer<typeof PlanSliceSchema>;

/**
 * Rewrites a `waves` key to `slices` on one object, so both wire spellings
 * parse to the same shape.
 *
 * `plot-fleet-scan.sh` is a separate process that ships separately and still
 * emits `waves`, so a board built from this package must read either. Used as a
 * `z.preprocess` step: it runs before validation, leaving Zod to report a
 * malformed value under whichever key carried it.
 *
 * @param value The raw object about to be validated. Anything that is not a
 *   plain object — including `null` and arrays — is returned untouched, so the
 *   schema behind it reports the type error rather than this function.
 * @returns `value` unchanged when it already has `slices` or has neither key;
 *   otherwise a copy with `waves` renamed to `slices`.
 */
const readEitherSpelling = (value: unknown): unknown => {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return value;
  const object = value as Record<string, unknown>;
  if ('slices' in object || !('waves' in object)) return value;
  const { waves, ...rest } = object;
  return { ...rest, slices: waves };
};

/**
 * A plan and the slices it wants landed, as the scan reports them.
 *
 * Reads `slices` or the older `waves` off the wire and resolves to `slices`.
 * The parsed object exposes `slices` only: `plot-fleet-scan.sh` still emits
 * `waves`, so the inbound tolerance stays, but nothing downstream reads that
 * spelling.
 */
export const PlanSchema = z.preprocess(readEitherSpelling, z.object({
  file: z.string(),
  /**
   * The plan's own lifecycle state, as `plot-plan-meta.sh` normalizes it
   * (draft|approved|delivered|released|…). Half of a row's phase; the branch's
   * git state is the other half, and the two are composed by `rowPhase` rather
   * than by either source.
   *
   * The plan's `Started:` COUNT deliberately does not travel with it. A row is a
   * statement about one branch, and whether THAT branch has work is a question
   * git answers per branch — see `rowPhase`. The count is still what the board's
   * CARD reads, because a card is a statement about the plan.
   *
   * Defaults to "" so a pulse from an older scan still validates — and ""
   * yields no row phase at all, which renders as nothing rather than as a
   * guessed column.
   */
  phase: z.string().default(''),
  /**
   * Whether the plan's `## Status` says `Tracer: yes`.
   *
   * Defaults to false so a pulse from an older scan still validates. The scan
   * emits the key only for a tracer plan, so false here is also the reading of
   * a plan that said nothing.
   */
  tracer: z.boolean().default(false),
  slices: z.array(PlanSliceSchema),
  /**
   * A non-claim list item in a slice section that names a branch no claim
   * reads, as `plot-plan-meta.sh` reports it on `PlanRecord.unreadBranchItems`.
   *
   * Defaults to `[]` so a pulse from an older scan still validates — absent is
   * not empty, but it is read the same way: no items, never a refusal and
   * never proof that none exist.
   */
  unreadBranchItems: z.array(z.object({
    wave: z.string(),
    branch: z.string(),
    line: z.string(),
  })).default([]),
  /**
   * Why a Design plan's `Spike approved:` record licenses no branch.
   *
   * Null for a licensed record, a plan not in Design and a plan with no
   * single spike; a consumer reads null as no reason to show, never as
   * licensed. Defaults to null so a pulse from an older scan still validates.
   */
  spikeUnlicensed: SpikeUnlicensedSchema.nullable().default(null),
}));

/** The raw `plot-fleet-scan.sh --json` document, parsed. */
export const FleetReadingSchema = z.object({
  main: z.string(),
  /**
   * The LOCAL CHECKOUT, and only ever that — despite the name.
   *
   * `head` is `git rev-parse --short HEAD` in the scan, which is the tree the
   * operator is standing on, NOT the ref the scan read (`origin/<main>`). On
   * `main` after a fetch the two agree, which is why the misnomer survived.
   *
   * Kept because the scan still emits it, and read ONLY as a fallback for
   * `local_head` — never for `read_ref`. Mapping it to the ref that was read is
   * the precise bug this pair of fields exists to end.
   */
  head: z.string(),
  /**
   * The ref the scan actually READ — `origin/<main>`, not the local checkout.
   *
   * Optional because it postdates the scan that emits only `head`: a pulse from
   * an older scan (or a bridge file written by one) must still validate. Absent
   * means THE SCAN DID NOT SAY, which is not the same as "the local head", and
   * the two must never collapse — see `readRef` on `FleetSchema`.
   *
   * The scan reports the string `unknown` when `origin/<main>` cannot be
   * resolved at all (no remote, fresh clone). That is a said-so-explicitly
   * absence rather than a silent one, and it is deliberately NOT rewritten to
   * `HEAD`: substituting the local ref where the read ref is unknown
   * reintroduces the original defect exactly where it is hardest to notice.
   */
  read_ref: z.string().optional(),
  /**
   * The local checkout under its honest name, once the scan distinguishes the
   * two. Optional for the same reason as `read_ref`; `head` is its fallback,
   * because `head` has always carried this value.
   */
  local_head: z.string().optional(),
  plans: z.array(PlanSchema),
  /**
   * The scan's tallies, one counter per thing it counted.
   *
   * `waves` keeps its wire name here. This plan renames the ENTITY and the
   * plan's own list of them; the summary is a tally the board both parses and
   * BUILDS (`partialSummary`, `EMPTY_SUMMARY`), so its counter moves with those
   * producers rather than ahead of them.
   *
   * `FleetReadingSchema` is a plain `z.object` for a reason: the board's Fleet
   * view reuses this field through `FleetReadingSchema.shape.summary`, and a
   * preprocessed or transformed schema exposes no `.shape`.
   */
  summary: z.object({
    plans: z.number(),
    waves: z.number(),
    branches: z.number(),
    claimed: z.number(),
    eligible: z.number(),
    blocked: z.number(),
    deferred: z.number(),
    /**
     * Branches held by a `waits:` annotation — `waiting` where the prerequisite
     * has not merged, `prereq_missing` where the host has never seen a PR for
     * it.
     *
     * BRANCH counters beside `blocked`, which counts WAVES. Nothing is in both.
     *
     * Defaulted rather than required, because the board BUILDS this object as
     * well as parsing it (`partialSummary`, `EMPTY_SUMMARY`): a required counter
     * would make every producer here a compile error for a number they do not
     * have, and 0 is what a scan predating the field honestly reported.
     */
    waiting: z.number().default(0),
    prereq_missing: z.number().default(0),
    /**
     * Whether the git host answered when the scan asked it about PRs.
     *
     * The EVIDENCE field beside the counters: it says whether they can be
     * believed. `pr-list` is one GraphQL call in place of ~186 REST calls, so
     * throttling takes out every PR answer at once rather than degrading row by
     * row — the whole fleet then reads unmerged and every wave stays blocked,
     * which is indistinguishable from work genuinely in flight.
     *
     * THE THREE FAILURES ARE KEPT APART because they need different responses:
     * `throttled` is a spent budget that refills at a reset minutes away,
     * `secondary` a burst refusal that clears in seconds and is fixed by
     * lowering concurrency, `failed` a host that cannot be reached and will not
     * clear by waiting.
     *
     * `secondary` arrived 2026-09-02. Before it the scan reported `throttled`
     * for both limits, so an operator was told to wait out a ceiling that had
     * already cleared — and told nothing about the one lever that helps.
     *
     * `.catch('unknown')` rather than a bare enum, because this field is
     * PARSED (`pulse-bridge.ts`) rather than cast: a word a later scan adds
     * would otherwise throw and take the whole pulse down, trading a missing
     * notice for a dead board. An unrecognised word reads as *the scan did not
     * say something we understand*, which renders no notice — silence is never
     * a claim, the direction every degradation in this plan takes.
     *
     * Defaults to `unknown` so a pulse from an older scan still validates, and
     * so the two summaries built without a scan behind them (`partialSummary`
     * mid-stream, `EMPTY_SUMMARY` on a cold cache) are not made to assert a
     * health they have no evidence for.
     */
    // plot-state: reading — how the host answered during ONE scan. It recovers
    //                       and degrades between pulses in any order, and an
    //                       unrecognised word reads as 'unknown' rather than
    //                       throwing.
    host: z.enum(['ok', 'throttled', 'secondary', 'failed', 'unknown']).catch('unknown').default('unknown'),
    /**
     * Where a `throttled` host came from: `ceiling` is this machine's hourly
     * ceiling in `bb`'s ledger, `paused` is `bb`'s pause after a 429, and
     * `host` is the host's own refusal. Absent where `host` is not
     * `throttled`, and in a pulse from a scan that predates the field; an
     * unrecognised word reads as absent.
     */
    // plot-state: reading — why the host refused during ONE scan; the next
    //                       scan reads it again, and an unrecognised word
    //                       reads as absent rather than throwing.
    hostCause: z.enum(['ceiling', 'paused', 'host']).optional().catch(undefined),
  }),
  /**
   * Whether the scan's `git fetch` of the ref failed during this pass.
   *
   * The scan keeps running on a failed fetch, so `read_ref` and every plan in
   * `plans` can still be as stale as the last SUCCESSFUL fetch. Absent means
   * the fetch succeeded — an older scan predates this field and never failed
   * silently, so "no answer" and "it worked" must read the same way.
   */
  fetch_failed: z.boolean().optional(),
  /**
   * Where the scan read its plans: `ref` from `origin/<main>`, `worktree`
   * from the checkout where `origin/<main>` did not resolve. Absent means
   * `ref`.
   */
  // plot-state: reading — where ONE scan read its plans; the next scan reads
  //                       it again.
  plan_source: z.enum(['ref', 'worktree']).optional(),
});
export type FleetReading = z.infer<typeof FleetReadingSchema>;
