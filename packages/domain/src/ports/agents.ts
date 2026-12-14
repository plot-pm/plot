import type { PortResult } from '../port-result.ts';

/**
 * What the dispatcher declared about one agent when it launched it.
 *
 * The manifest's fields, named for what they mean rather than for the JSON keys
 * they arrive under. Every field has an empty value that is a reading in its own
 * right: a manifest written by an older dispatcher states less, and an agent it
 * names must still be found.
 */
export interface AgentManifest {
  /** The session id the dispatcher minted — the identity everything joins on. */
  session: string;
  /** The handle a continuation resumes by; `''` where the manifest asserts none. */
  resumeId: string;
  /** The branch the agent holds; `''` between slices is a value, not a gap. */
  branch: string;
  /** That branch's plan slug; `''` where none travelled with the assignment. */
  slug: string;
  /** The desk it runs in, absolute. */
  worktree: string;
  /** The worker command as launched, verbatim. */
  command: string;
  /** When it launched, ISO-8601; `''` where the manifest recorded none. */
  startedAt: string;
  /** The pid recorded at launch — a launch fact, never alone meaning running. */
  pid: string;
  /** The pid this run displaced; `''` on a first dispatch. */
  previousPid: string;
  /** How often this desk's worker was relaunched — a person's record. */
  relaunches: number;
  /** How often the supervisor retried it — the budget's counter, never a person's. */
  attempts: number;
}

/**
 * What one desk holds, read without a manifest.
 *
 * **THE DESK IS ASKED BY PATH AND NOT BY SESSION, and that is the aggregate
 * boundary this slice measured rather than chose.** Three of the five callers
 * — `worker-question.ts`, `registryd-main.ts` and `continue.ts` — arrive holding
 * a worktree path from the pulse or from git and have never read a manifest.
 * A repository that could only be entered by session id would force each of
 * them to find one, and two of the three are about desks no manifest names.
 */
export interface AgentDesk {
  /**
   * The question a stopped agent left for a person; `''` where it left none.
   *
   * The FIRST LINE of the first `PLOT-BLOCKED*` file at the desk's root, which
   * is the whole of what a row can show. `''` is *no marker was read* and never
   * *not waiting*: the state is the deriver's to decide and this only annotates
   * it.
   */
  question: string;
  /** The `PLOT-BLOCKED*` filenames at the desk's root, without their directory. */
  markers: readonly string[];
  /** The pid the desk's own record names; `''` where it holds none usable. */
  pid: string;
  /**
   * The exit the wrapper recorded — `null` where no record exists, `''` where
   * one exists and says nothing.
   *
   * The two are kept apart because the shell keeps them apart: a worker killed
   * outright left no file, one whose wrapper died mid-write left a file saying
   * nothing. `rules/agent-state.ts` reads both as `ended` by different routes,
   * and collapsing them here would decide that on the repository's behalf.
   */
  exit: string | null;
}

/**
 * The agents Plot has launched, and the desks they were launched into.
 *
 * **A REPOSITORY, AND THE PATTERN IS PART OF THE CONTRACT.** It answers about
 * `Agent`s by identity and never about files: nothing outside its adapter knows
 * that a question is a file called `PLOT-BLOCKED.md`, that a pid sits in
 * `.plot-worker.pid`, or that a manifest is `<session>.json` under the
 * configured registry directory. The test is `plan-store`'s — can a caller use
 * it without knowing where the thing lives? — and a `read(path)` port fails that
 * by construction.
 *
 * **IT DOES NOT DERIVE STATE.** `rules/agent-state.ts` turns readings into one
 * of the eight words, and it takes readings as values. This supplies some of
 * those readings and decides nothing: a repository that answered `running`
 * would be a second deriver, which is the duplication
 * `an-agent-state-has-one-deriver` exists to refuse.
 *
 * ## `Agent` is not an aggregate root, and the callers say so
 *
 * The plan asks whether an agent's desk, worker, question and ending are loaded
 * and written together. **Measured on the five callers in `packages/board/src`:
 * they are not.**
 *
 * | caller | reads | joins the manifest? |
 * |---|---|---|
 * | `registry.ts:645` | the manifest directory | it *is* the manifest read |
 * | `worker-question.ts:markerIn` | a `PLOT-BLOCKED*` marker | no |
 * | `registryd-main.ts:414` | a `PLOT-BLOCKED*` marker | no |
 * | `registryd-main.ts:288,402` | `.plot-worker.pid` | no |
 * | `continue.ts:484` | `.plot-worker.log/.pid/.exit` | no |
 *
 * Four of the five reach a desk artefact having never seen a manifest, and they
 * arrive holding a worktree path rather than a session id. **A desk is
 * legitimately read alone**, so the manifest and the desk are two entries to one
 * repository rather than one root loading both — which is exactly the test the
 * plan asked to be decided by measurement rather than by preference.
 *
 * What the repository does own is that neither entry composes a path.
 */
/** What {@link Agents.register} needs to write a manifest. */
export interface AgentRegistration {
  /** The new agent's session id; also its first `resumeId` unless `resumeId` is given. */
  session: string;
  /** The branch it holds, or `''` for a free agent. */
  branch: string;
  /** The desk it works in, absolute. */
  worktree: string;
  /** The `Worker command` it runs. */
  command: string;
  /** The conversation to resume. Defaults to `session` — a fresh registration has no other to name. */
  resumeId?: string;
}

export interface Agents {
  /**
   * Every agent the dispatcher has declared.
   *
   * @returns one manifest per readable declaration, in no promised order. An
   *   empty list is an ANSWER — no dispatch has run through this registry —
   *   where `failed` means the registry could not be read at all.
   */
  declared(): Promise<PortResult<readonly AgentManifest[]>>;

  /**
   * What the dispatcher declared about one agent.
   *
   * @param session - the agent's session id.
   * @returns its manifest, or `failed` where none names it.
   */
  declaration(session: string): Promise<PortResult<AgentManifest>>;

  /**
   * What one desk holds right now.
   *
   * @param worktree - the desk's absolute path.
   * @returns its readings. A desk that is not there answers `failed`; a desk
   *   that is there and holds nothing answers with every field at its empty
   *   value, which is a reading and not a failure.
   */
  desk(worktree: string): Promise<PortResult<AgentDesk>>;

  /**
   * Raises a manifest's `attempts`, carrying the NEW value rather than an
   * increment.
   *
   * **THE VALUE IS CARRIED, NOT INCREMENTED**, matching {@link AgentAttemptWrite}
   * in `workflows/decision.ts`: applying this write twice must land the same
   * number, so a daemon SIGKILLed between deciding and writing does not spend a
   * budget on one retry. Matches `raise_manifest_attempts`
   * (`plot-agent-manifest.sh`), which raises `attempts` and touches nothing
   * else — in particular not `branch`, because the slice stays claimed across a
   * failed start.
   *
   * **ABSENT IS NOT A FAILURE.** A hand-started loop has no manifest, so there
   * is nothing to raise and nothing to report — matching the shell's own `[ -f
   * "$manifest" ] || return 0`.
   *
   * @param worktree - the manifest's own worktree, naming which desk's record
   *   to raise.
   * @param attempts - what `attempts` becomes.
   * @returns nothing; a failure means a manifest was found and the write to it
   *   failed, never that none was found.
   */
  raiseAttempts(worktree: string, attempts: number): Promise<PortResult<void>>;

  /**
   * Raises a manifest's `correctionAttempts`, carrying the NEW value.
   *
   * Its own counter, never `attempts`: matches {@link CorrectionCountWrite}'s
   * own reasoning and `raise_manifest_corrections` (`plot-agent-manifest.sh`).
   *
   * @param worktree - the manifest's own worktree.
   * @param correctionAttempts - what `correctionAttempts` becomes.
   * @returns nothing; absent is not a failure, matching {@link raiseAttempts}.
   */
  raiseCorrections(worktree: string, correctionAttempts: number): Promise<PortResult<void>>;

  /**
   * Clears a manifest's `branch` field — never the whole manifest.
   *
   * **NOT A DELETE.** Matches `clear_manifest_branch`: the agent keeps its
   * identity and its desk between slices; only the assignment goes. `worktree`
   * still names the desk, which has not moved.
   *
   * @param session - the agent's session id, naming its manifest.
   * @returns nothing; absent is not a failure, matching {@link raiseAttempts}.
   */
  clearAssignment(session: string): Promise<PortResult<void>>;

  /**
   * Records in a manifest's `cutFrom` field the base the desk was cut from.
   *
   * The value is `<base>@<sha>`, or `<base>` where the base tip was unread,
   * the same value the claim commit's `Plot-Base` trailer carries.
   * {@link clearAssignment} removes it with the branch.
   *
   * @param session - the agent's session id, naming its manifest.
   * @param cutFrom - the base the desk was cut from.
   * @returns nothing; absent is not a failure, matching {@link raiseAttempts}.
   */
  recordCut(session: string, cutFrom: string): Promise<PortResult<void>>;

  /**
   * Registers a new agent: writes its manifest, naming a desk it will work in.
   *
   * **A DECLARED TWIN OF `write_agent_manifest`** in the dispatcher, and the
   * pair is held by `corpus/agent-manifest.corpus.test.ts`. The fields and
   * their order are the shell's: `session`, `resumeId` (equal to `session` at
   * launch), `branch`, `worktree`, `command`, `pid` (empty: no process runs
   * yet), `attempts` (0) and `startedAt`. The file is `<session>.json` in the
   * registry directory, written through a temp file and a rename.
   *
   * @param agent - the identity, the desk and the command the agent runs.
   * @returns the manifest's path; `failed` where it could not be written.
   */
  register(agent: AgentRegistration): Promise<PortResult<string>>;

  /**
   * Removes the manifest {@link register} wrote.
   *
   * @param session - the agent's session id, naming its manifest.
   * @returns nothing; a manifest that is already absent is not a failure.
   */
  deregister(session: string): Promise<PortResult<void>>;
}
