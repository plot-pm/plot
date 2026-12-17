import { z } from 'zod';

import { SprintsValueSchema, StoriesValueSchema } from './board-readings.ts';
import { DefaultBranchReadingSchema } from './default-branch.ts';
import { IssueIndexRowSchema } from './issue-index.ts';
import { PrIndexRowSchema } from './pr-index.ts';
import {
  BranchDatesValueSchema,
  BranchTextValueSchema,
  QuestionsValueSchema,
  UnmergedValueSchema,
  WalkValueSchema,
} from './view-readings.ts';
import { readingSchema, BranchPlansValueSchema, PlansValueSchema, RefsValueSchema } from './plan-readings.ts';
import { RegistryEntrySchema, DeskProcessReadingSchema, DeskFilesValueSchema, DeskEntrySchema } from './desk-readings.ts';

/**
 * The reading keys of a {@link RepoSnapshot}, one per source the snapshot holds.
 */
export const READING_KEYS = [
  'refs',
  'desks',
  'deskFiles',
  'workers',
  'plans',
  'registry',
  'prs',
  'issues',
  'defaultBranch',
  'config',
  'walk',
  'branchDates',
  'ideaPlans',
  'releaseVersions',
  'unmerged',
  'questions',
  'branchPlans',
  'sprints',
  'stories',
] as const;

// plot-state: classification — names a source, not a state; no key moves into
//                              another, and every snapshot holds all of them.
export const ReadingKeySchema = z.enum(READING_KEYS);
export type ReadingKey = z.infer<typeof ReadingKeySchema>;

/**
 * One repository's readings: every answer the fleet and the board derive their
 * verdicts from, and no verdict.
 *
 * `generation` grows by one whenever a reading's content changes.
 */
export const RepoSnapshotSchema = z.object({
  generation: z.number().int().nonnegative(),
  readings: z.object({
    refs: readingSchema(RefsValueSchema),
    desks: readingSchema(z.array(DeskEntrySchema).readonly()),
    deskFiles: readingSchema(DeskFilesValueSchema),
    workers: readingSchema(z.record(z.string(), DeskProcessReadingSchema)),
    plans: readingSchema(PlansValueSchema),
    registry: readingSchema(z.array(RegistryEntrySchema).readonly()),
    prs: readingSchema(z.array(PrIndexRowSchema).readonly()),
    issues: readingSchema(z.array(IssueIndexRowSchema).readonly()),
    defaultBranch: readingSchema(DefaultBranchReadingSchema),
    config: readingSchema(z.record(z.string(), z.string())),
    walk: readingSchema(WalkValueSchema),
    branchDates: readingSchema(BranchDatesValueSchema),
    ideaPlans: readingSchema(BranchTextValueSchema),
    releaseVersions: readingSchema(BranchTextValueSchema),
    unmerged: readingSchema(UnmergedValueSchema),
    questions: readingSchema(QuestionsValueSchema),
    branchPlans: readingSchema(BranchPlansValueSchema),
    sprints: readingSchema(SprintsValueSchema),
    stories: readingSchema(StoriesValueSchema),
  }),
});
export type RepoSnapshot = z.infer<typeof RepoSnapshotSchema>;
export type Readings = RepoSnapshot['readings'];

/**
 * The snapshot before any read: every key `unread`, generation 0.
 *
 * @returns a new snapshot.
 */
export const emptySnapshot = (): RepoSnapshot => ({
  generation: 0,
  readings: Object.fromEntries(READING_KEYS.map((key) => [key, { state: 'unread' }])) as Readings,
});

export { type SnapshotReading, readingSchema, type BranchPlansValue, BranchPlansValueSchema, type PlansValue, PlansValueSchema, type PlanEntry, PlanEntrySchema, type RefsValue, RefsValueSchema, type RefEntry, RefEntrySchema } from './plan-readings.ts';

export { type RegistryEntry, RegistryEntrySchema, type DeskProcessReading, DeskProcessReadingSchema, type DeskFiles, DeskFilesValueSchema, type DeskEntry, DeskEntrySchema } from './desk-readings.ts';

export { readingValue } from './plan-readings.ts';
