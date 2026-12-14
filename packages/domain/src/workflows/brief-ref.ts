import type { Refs } from '../ports/refs.ts';
import { briefPath } from '../rules/brief-path.ts';
import { sliceBaseRef } from '../rules/slice-base.ts';
import { readRefFor, type RecordSource } from './record-listing.ts';

/** Where a slice's brief is read, and whether that ref holds it. */
export interface BriefReading {
  /** Whether the ref holds the brief's blob. A failed read answers false. */
  readonly present: boolean;
  /** The ref the brief was read at, for example `origin/main`. */
  readonly ref: string;
  /** The brief's repository-relative path. */
  readonly path: string;
}

/**
 * Names the ref and path a slice's brief is read at.
 *
 * A non-empty `home` reads `origin/<home>`, because
 * `plot-brief-book.mjs --branch` books the brief of a plan a sprint branch
 * holds on that sprint branch. A declared `Base:` does not move the brief:
 * it is read on the plan's home, never on the slice base. Every other slice reads at {@link readRefFor}'s ref: the state ref's
 * tip where `State branch` is declared and that ref holds the brief, and
 * `origin/<default>` otherwise. `plot-dispatch.sh`'s `brief_ref` asks the same
 * question through `plot-record-ref.mjs`.
 *
 * @param refs - the ref reader.
 * @param source - the `State branch` value (`''` where absent) and the default branch.
 * @param branch - the slice's branch.
 * @param home - the plan's home without `origin/`; `''` for the default branch.
 * @returns the ref and the path.
 */
export const briefRefOf = async (
  refs: Refs,
  source: RecordSource,
  branch: string,
  home: string,
): Promise<{ ref: string; path: string }> => {
  const path = briefPath(branch);
  if (home.trim() !== '') return { ref: sliceBaseRef(home, `origin/${source.defaultBranch}`), path };
  return { ref: await readRefFor(refs, source, path), path };
};

/**
 * Reads whether a slice's brief exists at the ref {@link briefRefOf} names.
 *
 * It asks whether the blob exists, not whether it is non-empty. The
 * hand-over's `brief_present` in `plot-dispatch.sh` refuses a zero-byte brief.
 *
 * @param refs - the ref reader.
 * @param source - the `State branch` value (`''` where absent) and the default branch.
 * @param branch - the slice's branch.
 * @param home - the plan's home without `origin/`; `''` for the default branch.
 * @returns the presence, the ref read and the path.
 */
export const readBrief = async (
  refs: Refs,
  source: RecordSource,
  branch: string,
  home: string,
): Promise<BriefReading> => {
  const { ref, path } = await briefRefOf(refs, source, branch, home);
  const answer = refs.fileExistsSync(ref, path);
  return { present: answer.ok && answer.value, ref, path };
};
