import { declaredBaseOf } from '../entities/plan.ts';
import type { PlanRecord } from '../ports/plan-store.ts';
import type { RemoteHeadAnswer, Refs } from '../ports/refs.ts';
import {
  planBaseOf,
  sliceBaseOf,
  sliceBaseRef,
  type DeclaredBaseReading,
  type SliceBase,
} from '../rules/slice-base.ts';

/** What {@link readSliceBase} reads for one plan. */
export interface SliceBaseInput {
  /** The plan, as the plan store parsed it; its `file`, `sprint`, `impl` and `branches` are read. */
  readonly record: PlanRecord;
  /** Whether `origin/<default>` holds the plan file. */
  readonly onDefault: boolean;
  /** The sprint branches that hold the plan file off the default branch, in ref order. */
  readonly carriers: readonly string[];
  /**
   * Whether `origin/<work branch>` holds the plan file, for a plan that names
   * exactly one slice branch; absent reads as `false`.
   */
  readonly onWorkBranch?: boolean;
  /** The default branch's name, without `origin/`. */
  readonly defaultBranch: string;
}

/**
 * Reads a plan's home and slice base through the `Refs` port.
 *
 * It reads the plan's `Base:` line from the plan file on `origin/<home>`, never
 * from the record's own copy, which may come from a desk cut before `Base:`
 * was added. Where the plan declares a base, it asks `Refs.remoteHead` for
 * that branch. It spawns nothing itself and hands the readings to
 * {@link sliceBaseOf}. A one-slice `Impl: same branch` plan that only its
 * work branch holds is read on that branch, and its base stays the default
 * branch unless it declares `Base:`.
 *
 * @param refs - the ref reader.
 * @param input - the plan record, where its file is held, and the default branch.
 * @returns {@link sliceBaseOf}'s answer. A plan file that does not read on
 *   its home, and a declared base whose head reads `absent`, `unknown` or
 *   fails, answer `held` with `base-unreadable`.
 */
export const readSliceBase = async (refs: Refs, input: SliceBaseInput): Promise<SliceBase> => {
  const held = {
    onDefault: input.onDefault,
    sprint: input.record.sprint,
    carriers: input.carriers,
    impl: input.record.impl,
    branches: input.record.branches,
    onWorkBranch: input.onWorkBranch ?? false,
  };
  const home = planBaseOf(held);
  const text = await refs.showFile(sliceBaseRef(home, `origin/${input.defaultBranch}`), input.record.file).catch(() => null);
  const declaredName = text !== null && text.ok ? declaredBaseOf(text.value) : null;
  const declared: DeclaredBaseReading =
    declaredName === null
      ? { kind: 'unread' }
      : declaredName === ''
        ? { kind: 'none' }
        : { kind: 'declared', base: declaredName };
  let baseHead: RemoteHeadAnswer | 'failed' | null = null;
  if (declared.kind === 'declared') {
    const answer = await refs.remoteHead(declared.base).catch(() => null);
    baseHead = answer !== null && answer.ok ? answer.value : 'failed';
  }
  return sliceBaseOf({ ...held, declared, baseHead });
};
