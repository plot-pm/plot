import type { PlanRecord } from '@plot-pm/domain/ports/plan-store';
import type { Refs } from '@plot-pm/domain/ports/refs';
import { planStoreRef } from '@plot-pm/domain/adapters/plan-store/plan-store-ref';
import { planStoreShell } from '@plot-pm/domain/adapters/plan-store/plan-store-shell';
import { planForBranch, plansMentioning } from '@plot-pm/domain/rules/plan-for-branch';
import { planSlug } from '@plot-pm/domain/rules/release-scope';
import { chooseSprintPlans, SPRINT_BRANCH_PREFIX, type BasedPlan } from '@plot-pm/domain/rules/slice-base';
import { readSliceBase } from '@plot-pm/domain/workflows/slice-base-reader';
import { answered, failed, type PortResult } from '@plot-pm/domain';

/** Plan files under `planDir` on `ref` whose slices name `branch`, and that `keep` accepts. */
const plansNaming = async (
  refs: Refs,
  context: { repoRoot: string; scriptDir: string },
  ref: string,
  planDir: string,
  branch: string,
  keep: (record: PlanRecord) => boolean = () => true,
): Promise<PortResult<readonly PlanRecord[]>> => {
  const listing = await refs.listBlobs(ref, planDir);
  if (!listing.ok) return failed<readonly PlanRecord[]>();
  const blobs = listing.value.filter((blob) => (blob.mode === '100644' || blob.mode === '100755') && blob.path.endsWith('.md'));
  if (blobs.length === 0) return answered<readonly PlanRecord[]>([]);
  const texts = await refs.readBlobs(blobs.map((blob) => blob.sha));
  if (!texts.ok) return failed<readonly PlanRecord[]>();
  const candidates = plansMentioning(
    blobs.map((blob) => ({ file: blob.path, text: texts.value.get(blob.sha) ?? '' })),
    branch,
  );
  if (candidates.length === 0) return answered<readonly PlanRecord[]>([]);
  const records = await planStoreRef(refs, context, ref, planDir).readPlans(candidates);
  if (!records.ok) return failed<readonly PlanRecord[]>();
  return answered(records.value.filter((record) => record.error === undefined && planForBranch([record], branch) !== undefined && keep(record)));
};

/** Reads the plans one ref holds that a lookup selects. */
type PlansOn = (ref: string, planDir: string) => Promise<PortResult<readonly PlanRecord[]>>;

/**
 * What {@link originPlanBy} found: the chosen plan with its home and slice
 * base, the home of a plan whose declared base is unreadable, `none`, or
 * `unreadable`.
 */
type OriginPlanChoice =
  | { kind: 'chosen'; plan: BasedPlan & { readonly home: string } }
  | { kind: 'held'; home: string }
  | { kind: 'none' }
  | { kind: 'unreadable' };

/**
 * The plan `plansOn` selects, read on `origin/<default>` first and then on
 * each `origin/sprint/*` tip the default branch does not contain.
 * `chooseSprintPlans` picks the sprint branch where several hold the plan,
 * and `readSliceBase` reads the chosen plan's `Base:` on its home.
 */
const originPlanBy = async (
  refs: Refs,
  context: { repoRoot: string; scriptDir: string },
  plansOn: PlansOn,
): Promise<OriginPlanChoice> => {
  const main = await refs.defaultBranch();
  if (!main.ok || main.value === '') return { kind: 'unreadable' };
  const configured = await planStoreShell(context).config('Plan directory', 'docs/plans/');
  const planDir = configured.ok && configured.value.trim() !== '' ? configured.value.trim() : 'docs/plans/';
  const onMain = await plansOn(`origin/${main.value}`, planDir);
  if (!onMain.ok) return { kind: 'unreadable' };
  if (onMain.value.length > 0) return basedChoice(refs, onMain.value[0]!, '', main.value);
  const tips = await refs.branchTips([`refs/remotes/origin/${SPRINT_BRANCH_PREFIX}*`]);
  if (!tips.ok) return { kind: 'unreadable' };
  const candidates: BasedPlan[] = [];
  for (const tip of [...tips.value].sort((a, b) => (a.branch < b.branch ? -1 : 1))) {
    // plot-ancestry: prefilter — a contained tip only SKIPS reading its plans,
    // the rule `sprintPlansOf` applies: every file it holds is in the default
    // branch's history, which was already read; an unknown answer reads it.
    const contained = await refs.contains(tip.sha, `origin/${main.value}`);
    if (contained.ok && contained.value === 'yes') continue;
    const records = await plansOn(`origin/${tip.branch}`, planDir);
    if (!records.ok) return { kind: 'unreadable' };
    for (const record of records.value) candidates.push({ record, base: tip.branch });
  }
  const chosen = chooseSprintPlans(candidates)[0];
  return chosen === undefined ? { kind: 'none' } : basedChoice(refs, chosen.record, chosen.base, main.value);
};

/**
 * The choice for a plan found on `home`, with the slice base its `Base:` declares.
 *
 * @param refs - the ref reader.
 * @param record - the plan.
 * @param home - the branch the plan was read from, without `origin/`; `''` for the default branch.
 * @param defaultBranch - the default branch's name.
 * @returns `chosen` with the home and the base, or `held` with the home where
 *   the declared base is unreadable.
 */
const basedChoice = async (refs: Refs, record: PlanRecord, home: string, defaultBranch: string): Promise<OriginPlanChoice> => {
  const answer = await readSliceBase(refs, {
    record,
    onDefault: home === '',
    carriers: home === '' ? [] : [home],
    defaultBranch,
  });
  return answer.kind === 'based'
    ? { kind: 'chosen', plan: { record, home: answer.home, base: answer.base } }
    : { kind: 'held', home: answer.home };
};

/** Plan files under `planDir` on `ref` whose slug is `slug`. */
const plansSlugged = async (
  refs: Refs,
  context: { repoRoot: string; scriptDir: string },
  ref: string,
  planDir: string,
  slug: string,
): Promise<PortResult<readonly PlanRecord[]>> => {
  const listing = await refs.listBlobs(ref, planDir);
  if (!listing.ok) return failed<readonly PlanRecord[]>();
  const files = listing.value
    .filter((blob) => (blob.mode === '100644' || blob.mode === '100755') && blob.path.endsWith('.md') && planSlug(blob.path) === slug)
    .map((blob) => blob.path);
  if (files.length === 0) return answered<readonly PlanRecord[]>([]);
  const records = await planStoreRef(refs, context, ref, planDir).readPlans(files);
  if (!records.ok) return failed<readonly PlanRecord[]>();
  return answered(records.value.filter((record) => record.error === undefined));
};

/**
 * The branch a plan lives on: its home, where its file and briefs are read,
 * read on `origin/<default>` first and then on each `origin/sprint/*` tip. A declared `Base:` does not move it.
 *
 * With `branch`, the plan is the one whose slice names that branch. Without,
 * it is the plan file whose slug is `slug`.
 *
 * @param refs - the ref reader.
 * @param context - where the scripts live and which repository to parse in.
 * @param slug - the plan slug.
 * @param branch - a branch of the plan, or `null`.
 * @returns the sprint branch without `origin/`; `''` for the default branch,
 *   where no plan is found, and where a listing fails.
 */
export const originPlanHome = async (
  refs: Refs,
  context: { repoRoot: string; scriptDir: string },
  slug: string,
  branch: string | null,
): Promise<string> => {
  const found = await originPlanBy(refs, context, (ref, planDir) =>
    branch === null ? plansSlugged(refs, context, ref, planDir, slug) : plansNaming(refs, context, ref, planDir, branch),
  );
  if (found.kind === 'chosen') return found.plan.home;
  return found.kind === 'held' ? found.home : '';
};
