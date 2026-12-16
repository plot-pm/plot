import { z } from 'zod';
import { answerSchema, DeliveredInputSchema } from './board-readings.ts';

/**
 * The value a reading holds.
 *
 * @param reading - any reading of the snapshot.
 * @returns `{ value }` for a `read` reading, including an empty one, and
 *   `unknown` for an `unread` or `failed` one.
 */
export const readingValue = <T>(reading: SnapshotReading<T>): { value: T } | 'unknown' =>
  reading.state === 'read' ? { value: reading.value } : 'unknown';

/** One ref and the object it points at; the same fields as the `Refs` port's `RefState`. */
export const RefEntrySchema = z.object({
  ref: z.string(),
  sha: z.string(),
  head: z.literal(true).optional(),
});
export type RefEntry = z.infer<typeof RefEntrySchema>;

/**
 * Every ref with its object, in `for-each-ref` order, and the digest that
 * differs whenever any ref moved: the data fields of the walk cache's
 * `RefSnapshot`. `snapshotOf(entries)` in `workflows/plan-walk-cache.ts`
 * rebuilds its lookup.
 */
export const RefsValueSchema = z.object({
  entries: z.array(RefEntrySchema).readonly(),
  digest: z.string(),
});
export type RefsValue = z.infer<typeof RefsValueSchema>;

const PlanBranchSchema = z.object({
  branch: z.string(),
  deferred: z.boolean(),
  deferredReason: z.string(),
  claimed: z.string(),
  waitsOn: z.array(z.string()).readonly(),
  spike: z.boolean().optional(),
  commits: z.array(z.string()).readonly().optional(),
  /** The branch's first claim line, verbatim from the plan's text; absent where the store read no text. */
  line: z.string().optional(),
});

/** One plan, sprint or story file as the `PlanStore` port's `PlanRecord` reports it. */
export const PlanEntrySchema = z.object({
  file: z.string(),
  format: z.string(),
  phase: z.string(),
  phaseRaw: z.string(),
  type: z.string(),
  title: z.string(),
  sprint: z.string(),
  story: z.string(),
  assignee: z.string(),
  branches: z.array(z.string()).readonly(),
  prs: z.array(z.number()).readonly(),
  deferredPrs: z.array(z.number()).readonly(),
  slices: z.array(z.object({ name: z.string(), branches: z.array(PlanBranchSchema).readonly() })).readonly(),
  tracer: z.boolean().optional(),
  review: z.string(),
  impl: z.string(),
  approvedRaw: z.string(),
  spikeApprovedRaw: z.string(),
  deliveredRaw: z.string(),
  releasedRaw: z.string(),
  startedRaw: z.array(z.string()).readonly(),
  rejectedRaw: z.string(),
  /** The branch the plan's `Base:` line declares; absent where the record carries none. */
  base: z.string().optional(),
  unreadBranchItems: z.array(z.object({ wave: z.string(), branch: z.string(), line: z.string() })).readonly(),
  issues: z.array(z.string()).readonly(),
  designRaw: z.string(),
  verifiedRaw: z.string(),
  rounds: z.number().optional(),
  /** Why the parser could not read the file; such a record holds its `file` and no plan. */
  error: z.string().optional(),
});
export type PlanEntry = z.infer<typeof PlanEntrySchema>;

/** The plan files read at one ref, with the plan authors and the Delivered plans' verification inputs at that ref. */
export const PlansValueSchema = z.object({
  /** The ref the files were read at, such as `origin/main`, or `worktree`. */
  ref: z.string(),
  /** The commit `ref` resolved to when the files were read, or `''` where the checkout was read. */
  resolved: z.string(),
  records: z.array(PlanEntrySchema).readonly(),
  /** Plan path → the git author of the commit that first added it, as `Refs.planAuthors` answers. */
  authors: answerSchema(z.record(z.string(), z.string())),
  /**
   * Plan path → the verification inputs of each plan in phase `delivered`. A
   * plan whose text or delivery commit could not be read is absent.
   */
  delivered: answerSchema(z.record(z.string(), DeliveredInputSchema)),
});
export type PlansValue = z.infer<typeof PlansValueSchema>;

/**
 * The plans on prefixed branches that the default branch does not hold, as
 * `branchPlanSet` selects them, each with the branch it was read from, its
 * parsed record, and the git author of the commit on that branch that added
 * it, as `Refs.branchPlanAuthors` answers. `author` is `''` where the read
 * answered and no commit on the branch added the file, and absent where the
 * branch's author read failed.
 */
export const BranchPlansValueSchema = z
  .array(z.object({ branch: z.string(), path: z.string(), record: PlanEntrySchema, author: z.string().optional() }))
  .readonly();
export type BranchPlansValue = z.infer<typeof BranchPlansValueSchema>;

/**
 * Builds the schema of one reading: `read` with its value, `unread`, or
 * `failed` with a reason.
 *
 * @param value - the schema of the value a `read` reading holds.
 * @returns the reading schema. `readAt` is epoch milliseconds: when the held
 *   content was read.
 */
export const readingSchema = <T extends z.ZodType>(value: T) =>
  z.discriminatedUnion('state', [
    z.object({ state: z.literal('read'), readAt: z.number(), value }),
    z.object({ state: z.literal('unread') }),
    z.object({ state: z.literal('failed'), readAt: z.number(), reason: z.string().min(1) }),
  ]);

/** A reading of any value: `read` holds the value, `unread` and `failed` hold none. */
export type SnapshotReading<T> =
  | { state: 'read'; readAt: number; value: T }
  | { state: 'unread' }
  | { state: 'failed'; readAt: number; reason: string };
