import fs from 'node:fs';
import path from 'node:path';
import { listRecordBlobs } from '@plot-pm/domain/workflows/record-listing';
import { makeStageDir, removeStageDir } from '@plot-pm/domain/adapters/stage-dirs';
import type { RefState, Refs } from '@plot-pm/domain/ports/refs';
import { PlanMetaSchema, type PlanMeta } from '../contract/schema.ts';
import {
  blobIdOfBytes,
  defaultBranchOf,
  heldRefsFor,
  parsePlanMetaFiles,
  readConfigAsync,
  refsFor,
  scriptsFor,
  type BuildBoardOptions,
} from './board.ts';

/**
 * Stages plan files that are not on the default branch for the same parse.
 *
 * @param planDir - the configured plan directory.
 * @param refs - the ref reader.
 * @returns the files written and their directory, which the caller removes.
 */
export type DraftStager = (planDir: string, refs: Refs) => Promise<{ dir: string | null; files: string[] }>;

/** What {@link defaultPlanMetas} reads beyond the options. */
export interface DefaultPlanExtras {
  /** The refs fleetd's snapshot read; the reads are keyed by those oids, and no `for-each-ref` runs. */
  refEntries?: readonly RefState[];
  /** Stages the draft plans to parse beside the default branch's. Absent stages none. */
  drafts?: DraftStager;
}

/** Stages no draft plan. */
const noDrafts: DraftStager = async () => ({ dir: null, files: [] });

/**
 * Where plan files live, from `## Plot Config`.
 *
 * @returns the configured directory, or `docs/plans/` where it cannot be asked.
 */
const planDirectory = async (opts: BuildBoardOptions): Promise<string> => {
  try {
    const answer = await scriptsFor(opts).config('Plan directory', 'docs/plans/');
    if (!answer.ok) return 'docs/plans/';
    return answer.value.trim() || 'docs/plans/';
  } catch {
    return 'docs/plans/';
  }
};

/**
 * Every plan's parsed metadata, read from `origin/<default>` rather than the
 * local checkout, plus the draft plans `extra.drafts` stages — the single source
 * `ticketPlansOf`, `ticketLaneData` and `idea.ts`'s `referencedIssues` all call.
 *
 * A LOCAL CHECKOUT GOES STALE THE MOMENT A PLAN MERGES. Reading the working
 * tree answered "which plans name this issue" from whatever the worktree last
 * fetched, which can sit behind `origin/<default>` by any number of commits —
 * measured 2026-11-01: a plan 10 commits ahead of the checkout read as
 * unplanned. Resolving the default branch and listing/reading its tree answers
 * from the ref the Delivery tab already trusts.
 *
 * ONE LISTING, ONE BATCHED READ. `refs.listBlobs` is one `git ls-tree`;
 * `refs.readBlobs` is one `git cat-file --batch` over every blob the listing
 * named — the same pair `readPlansFromRef` (`board.ts:716`) uses, and the same
 * byte-length framing its own comment documents. `plot-plan-meta.sh` takes file
 * paths, not blobs, so every blob plus every open draft plan (`draftPlanFiles`)
 * is staged to one scratch directory before the single `planMeta` call.
 *
 * CACHED ON CONTENT, NEVER ON A REF NAME OR A CLOCK. Measured 2026-11-01 on
 * this machine: the working-tree parse this replaces took 598-673 ms for 623
 * plans, not the 132 ms a stale comment here once claimed for 59 — that figure
 * was never re-measured against this repo's current plan count. `ls-tree` +
 * `cat-file --batch` cost 63 ms for 623 blobs (7.5 MB); parsing the staged
 * blobs costs ~780 ms, slower than the stale figure, which is why a repeat read
 * at the same content MUST be a cache hit rather than a re-parse. Each plan is
 * held per blob: the key is the blob oid, the file's basename, a hash of
 * `plot-plan-meta.sh` and the `Tracker` config value (`parsePlanMetaFiles`).
 * An edit to one plan re-parses that plan only. Never a ref name, which would
 * hide a fast-forward, and never a TTL, which would serve a stale answer inside
 * its own window.
 *
 * NO REMOTE, NO FETCH YET: falls back to the working tree's plan directory —
 * `plan-walk-estate.ts:71-73`'s existing rule for the same situation, reused
 * rather than reinvented.
 *
 * NULL ON ANY FAILURE, NEVER AN EMPTY LIST. An unresolved ref, a listing or
 * blob-read or parse failure all answer null: an empty array would mean "no
 * plan references anything", which would surface every tracked issue as
 * unplanned. Every existing caller's null branch is unchanged.
 *
 * KEEPS Released, Rejected and Superseded plans. The pulse drops Released
 * plans for a reason that does not apply here — the pulse holds release scope,
 * this helper holds every decision ever made about an issue — so this helper
 * reads no pulse at all.
 *
 * @param opts - the board's repo root and scripts directory.
 * @param extra - the refs fleetd's snapshot read and the draft plans to stage beside the default branch's.
 * @returns one record per plan, or null when the plans cannot be read or a
 *   line fails the schema — which is not a claim that nothing is planned.
 */
export const defaultPlanMetas = async (
  opts: BuildBoardOptions,
  extra: DefaultPlanExtras = {},
): Promise<PlanMeta[] | null> => {
  const { refEntries, drafts = noDrafts } = extra;
  const refs = (await heldRefsFor(opts, refEntries)).refs;
  const planDir = await planDirectory(opts);
  const defaultBranch = await defaultBranchOf(opts, refs);
  const resolved = await refs.resolve(`origin/${defaultBranch}`);
  if (!resolved.ok || resolved.value === '') {
    return planMetasFromWorkingTree(opts, planDir, drafts);
  }
  // The union of the state ref and the default branch, the state ref winning per path.
  const stateBranch = await readConfigAsync(opts, 'State branch', '');
  const listing = await listRecordBlobs(refs, { stateBranch, defaultBranch }, resolved.value, planDir);
  if (!listing.ok) return null;
  const plans = listing.value.filter(
    (blob) => (blob.mode === '100644' || blob.mode === '100755') && blob.path.endsWith('.md'),
  );
  const blobs = plans.length === 0
    ? { ok: true as const, value: new Map<string, string>() }
    : await refs.readBlobs(plans.map((blob) => blob.sha));
  if (!blobs.ok) return null;
  const scratch = makeStageDir('plot-default-plans-');
  let draft: { dir: string | null; files: string[] } = { dir: null, files: [] };
  try {
    draft = await drafts(planDir, refs);
    // One subdirectory per blob keeps the real basename: `plot-plan-meta.sh`
    // reports the path it was given, and `ticketPlansOf` matches that
    // basename against the pulse's `file`. A blob's file is written only when
    // the parser is about to read it, so a plan already held costs no write.
    const files: Array<{ path: string; name: string; blobId: string | null }> = [];
    const content = new Map<string, string>();
    for (const plan of plans) {
      const text = blobs.value.get(plan.sha);
      if (text === undefined) continue;
      const target = path.join(scratch, String(files.length), path.basename(plan.path));
      content.set(target, text);
      files.push({ path: target, name: path.basename(plan.path), blobId: plan.sha });
    }
    for (const file of draft.files) {
      let id: string | null = null;
      try { id = blobIdOfBytes(fs.readFileSync(file)); } catch { /* unreadable: parsed, not held */ }
      files.push({ path: file, name: path.basename(file), blobId: id });
    }
    try {
      return await parsePlanMetaFiles(opts, files, (paths) => {
        for (const target of paths) {
          const text = content.get(target);
          if (text === undefined) continue;
          fs.mkdirSync(path.dirname(target));
          fs.writeFileSync(target, text);
        }
      });
    } catch {
      return null;
    }
  } finally {
    removeStageDir(scratch);
    if (draft.dir) removeStageDir(draft.dir);
  }
};

/**
 * The working-tree fallback for {@link planMetasAtDefault}, used only where
 * `origin/<default>` cannot be resolved — no remote, never fetched. The same
 * working-tree read the function this replaced always made, kept for exactly
 * that one situation rather than reinvented; see `plan-walk-estate.ts:71-73`
 * for the analogous rule in the domain's estate walk.
 */
const planMetasFromWorkingTree = async (
  opts: BuildBoardOptions,
  planDir: string,
  drafts: DraftStager,
): Promise<PlanMeta[] | null> => {
  const dir = path.join(opts.repoRoot, planDir);
  let files: string[];
  try {
    files = fs.readdirSync(dir)
      .filter((f) => f.endsWith('.md'))
      .map((f) => path.join(dir, f))
      .filter((f) => {
        try { return fs.statSync(f).isFile(); } catch { return false; }
      });
  } catch {
    return null; // no plan directory to read — not a claim that nothing is planned
  }
  const scratch = await drafts(planDir, refsFor(opts));
  try {
    files.push(...scratch.files);
    if (files.length === 0) return [];
    const metas: PlanMeta[] = [];
    try {
      const answer = await scriptsFor(opts).planMeta(files);
      if (!answer.ok) return null;
      for (const line of answer.value.split('\n')) {
        if (!line.trim()) continue;
        metas.push(PlanMetaSchema.parse(JSON.parse(line)));
      }
    } catch {
      return null;
    }
    return metas;
  } finally {
    if (scratch.dir) removeStageDir(scratch.dir);
  }
};
