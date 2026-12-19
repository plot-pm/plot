import { z } from 'zod';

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
