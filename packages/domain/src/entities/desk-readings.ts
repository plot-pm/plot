import { z } from 'zod';
import { LivenessBasisSchema, WorkerActivitySchema, WorkerStateSchema } from './fleet.ts';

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
