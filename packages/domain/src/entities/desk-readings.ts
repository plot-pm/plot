import { z } from 'zod';
import { LivenessBasisSchema, WorkerActivitySchema, WorkerStateSchema } from './fleet.ts';
import type { WorkerState, WorkerActivity } from './fleet.ts';

/**
 * What a caller already read of a desk in the same pass, so the worker-state
 * reader does not read it again.
 */
export interface KnownDeskReadings {
  /** Whether the dirt filter found uncommitted work; absent where the caller did not read it. */
  dirty?: boolean;
  /**
   * `true` where `HEAD` holds no commit outside every remote, so no commit is
   * ahead of the upstream; absent where the caller did not read it.
   */
  allPushed?: boolean;
}

/**
 * One reading of an agent's desk and the process on it.
 *
 * Named for the reading rather than for the worker because it is not purely a
 * worker's: four of the eight states are process-table observations, two
 * (`waiting`, `stalled`) are facts about what the AGENT still owes, `finished`
 * is a process fact the desk refines, and `elsewhere` is the machine's answer.
 * A caller reads all eight from here and the source of each is what decides
 * which entity it belongs to.
 *
 * The state, the pid and the exit code are facts and nothing here renders
 * them: two callers need different shapes of one computation, so this carries
 * the computation's result and neither of their formats.
 */
export interface ProcessReading {
  /** The state, across the six process observations and two task states. */
  state: WorkerState;
  /** The pid, or `''` where no record named one. */
  pid: string;
  /** The recorded exit code, or `''` where none was recorded. */
  exitCode: string;
  /** Whether a running worker's descendants are burning CPU. */
  activity: WorkerActivity;
  /** What the state's liveness rests on: the desk's token, or the start time; absent where the reader does not say. */
  basis?: 'token' | 'start-time';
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

/** One worktree as the `Trees` port lists it, with the commit its `HEAD` names where that was read. */
export const DeskEntrySchema = z.object({
  path: z.string(),
  branch: z.string(),
  detached: z.boolean(),
  isMain: z.boolean(),
  clean: z.boolean(),
  agentSession: z.string().nullable(),
  prunable: z.boolean(),
  /** The commit the desk's `HEAD` names; absent where it was not read. */
  head: z.string().optional(),
});
export type DeskEntry = z.infer<typeof DeskEntrySchema>;

/** What one desk's own files hold, as the `Agents` port's `desk` answers, keyed by the desk's absolute path. */
export const DeskFilesValueSchema = z.record(
  z.string(),
  z.object({
    question: z.string(),
    markers: z.array(z.string()).readonly(),
    pid: z.string(),
    exit: z.string().nullable(),
  }),
);
export type DeskFiles = z.infer<typeof DeskFilesValueSchema>;

/** One desk's process record and liveness, as the `Processes` port's `workerState` answers. */
export const DeskProcessReadingSchema = z.object({
  state: WorkerStateSchema,
  pid: z.string(),
  exitCode: z.string(),
  activity: WorkerActivitySchema,
  /** What the liveness rests on: the desk's token, or its start time; absent where the reader did not say. */
  basis: LivenessBasisSchema.exclude(['']).optional(),
});
export type DeskProcessReading = z.infer<typeof DeskProcessReadingSchema>;

/** One agent manifest from the registry directory, as the `Agents` port's `AgentManifest` reports it. */
export const RegistryEntrySchema = z.object({
  session: z.string(),
  resumeId: z.string(),
  branch: z.string(),
  slug: z.string(),
  worktree: z.string(),
  command: z.string(),
  startedAt: z.string(),
  pid: z.string(),
  previousPid: z.string(),
  relaunches: z.number(),
  attempts: z.number(),
});
export type RegistryEntry = z.infer<typeof RegistryEntrySchema>;
