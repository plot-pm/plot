import { basename } from 'node:path';

import type { ReleaseChangeset, ReleaseUnbookedReadings } from '@plot-pm/domain';
import { planSlug } from '@plot-pm/domain/rules/release-scope';
import {
  releaseScopeSprintOf,
  type ReleaseScopeSprint,
  type ReleaseScopePlan,
  type ReleaseTagSlices,
} from '@plot-pm/domain/rules/release-scope';
import { parseChangeset } from '@plot-pm/domain/rules/changeset';
import type { PlanRecord, PlanStore } from '@plot-pm/domain/ports/plan-store';
import type { Refs } from '@plot-pm/domain/ports/refs';

import { readTagSlices, type TagSlicesPlan } from './release-tag-slices.ts';

/** What the unbooked-release reading reads through. */
export interface ReleaseReadingWorld {
  readonly refs: Refs;
  readonly plans: Pick<PlanStore, 'listPlans' | 'readPlans'>;
  /** The revision the plans, sprint and changesets are read at. */
  readonly ref: string;
  /** The configured `Sprint directory`, without a trailing slash; `null` where the read failed. */
  readonly sprintDir?: string | null;
}

/** The `.changeset/*.md` paths a commit's diff names, README excluded. */
const changesetPaths = (files: readonly string[]): readonly string[] =>
  files.filter((f) => /^\.changeset\/[^/]+\.md$/.test(f) && f !== '.changeset/README.md');

/**
 * What `releaseUnbooked` reads, from local git at `world.ref`.
 *
 * The tag is the newest `vN.N.N` tag merged into the ref. The sprints are every
 * sprint file at the ref outside `active/`. The changesets are the files the
 * tag's merge removed, each read at `<tag>^1`. The tag reading covers the
 * Delivered plans with no `Released:` record, through {@link readTagSlices}
 * over the ref; it is an empty map where no release tag exists. An empty plan
 * list answers `unaskable`: the fleet's plan store answers no plans where the
 * default branch did not read.
 *
 * @param world - the adapters.
 * @returns the readings, each `unaskable` where its read failed.
 */
export const releaseUnbookedReadingsFor = async (
  world: ReleaseReadingWorld,
): Promise<ReleaseUnbookedReadings> => {
  const tags = await world.refs.releaseTagsMerged(world.ref);
  const newest = tags.ok ? (tags.value.at(-1) ?? null) : undefined;
  const dated = newest === undefined || newest === null ? null : await world.refs.tagDate(newest);
  const tag: ReleaseUnbookedReadings['tag'] =
    newest === undefined ? 'unaskable' : newest === null ? 'none' : dated?.ok ? { tag: newest, date: dated.value } : 'unaskable';

  const sprints = async (): Promise<readonly ReleaseScopeSprint[] | 'unaskable'> => {
    if (world.sprintDir === null || world.sprintDir === undefined) return 'unaskable';
    const dir = world.sprintDir.replace(/\/+$/, '');
    const blobs = await world.refs.listBlobs(world.ref, dir);
    if (!blobs.ok) return 'unaskable';
    const files = blobs.value.filter((b) => b.mode !== '120000' && b.path.endsWith('.md') && !b.path.slice(dir.length + 1).includes('/'));
    const texts = await world.refs.readBlobs(files.map((b) => b.sha));
    if (!texts.ok) return 'unaskable';
    return files.map((b) => releaseScopeSprintOf(b.path, texts.value.get(b.sha) ?? ''));
  };

  const records = async (): Promise<readonly PlanRecord[] | 'unaskable'> => {
    const files = await world.plans.listPlans();
    if (!files.ok || files.value.length === 0) return 'unaskable';
    const read = await world.plans.readPlans(files.value);
    return read.ok ? read.value : 'unaskable';
  };

  const plans = (read: readonly PlanRecord[] | 'unaskable'): readonly ReleaseScopePlan[] | 'unaskable' =>
    read === 'unaskable'
      ? 'unaskable'
      : read.map((r) => ({
          slug: planSlug(basename(r.file)),
          file: r.error === undefined ? r.file : '',
          phase: r.phase.toLowerCase(),
          releasedRecord: r.releasedRaw,
        }));

  // Only a Delivered plan with no Released record can be booked, so only those are read.
  const tagSlices = async (read: readonly PlanRecord[] | 'unaskable'): Promise<ReleaseTagSlices> => {
    if (read === 'unaskable') return 'unaskable';
    const owing = read.filter((r) => r.error === undefined && r.phase.toLowerCase() === 'delivered' && r.releasedRaw.trim() === '');
    const asked: TagSlicesPlan[] = [];
    for (const r of owing) {
      const text = await world.refs.showFile(world.ref, r.file);
      if (!text.ok) return 'unaskable';
      asked.push({ slug: planSlug(basename(r.file)), text: text.value, branches: r.slices.flatMap((s) => s.branches) });
    }
    return readTagSlices(world.refs, asked, world.ref);
  };

  const shipped = async (): Promise<readonly ReleaseChangeset[] | 'unaskable'> => {
    if (typeof tag !== 'object') return [];
    const changed = await world.refs.commitFiles(`${tag.tag}^{commit}`);
    if (!changed.ok) return 'unaskable';
    const out: ReleaseChangeset[] = [];
    for (const file of changesetPaths(changed.value)) {
      const text = await world.refs.showFile(`${tag.tag}^1`, file);
      if (!text.ok) return 'unaskable';
      out.push({ file: basename(file), plan: planOfChangeset(text.value) });
    }
    return out;
  };

  const [s, r, c] = await Promise.all([sprints(), records(), shipped()]);
  return { tag, sprints: s, plans: plans(r), shipped: c, tagSlices: typeof tag === 'object' ? await tagSlices(r) : new Map() };
};

/** The `plan:` line of a changeset's trailing comment block, or `''`. */
export const planOfChangeset = (text: string): string => parseChangeset(text).plan ?? '';
