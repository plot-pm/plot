// The plan lookup `plan-for-branch.ts` and `record-pr.ts` share. A module of
// its own, with no run-when-launched block: bundling an entry's block into
// another entry would run it there too.
import type { PlanStore } from '@plot-pm/domain';
import type { Refs } from '@plot-pm/domain/ports/refs';
import { planForBranch, plansMentioning, type PlanForBranch } from '@plot-pm/domain/rules/plan-for-branch';
import { sliceBaseRef, sprintPlanReads, SPRINT_BRANCH_PREFIX, type SliceBase } from '@plot-pm/domain/rules/slice-base';
import { readSliceBase } from '@plot-pm/domain/workflows/slice-base-reader';
import path from 'node:path';

/**
 * What a plan lookup answers: the plan naming the branch, no plan naming it, or
 * a plan directory or parse that did not read.
 */
export type PlanLookup =
  | { readonly kind: 'found'; readonly plan: PlanForBranch }
  | { readonly kind: 'none' }
  | { readonly kind: 'unread'; readonly reason: string };

/**
 * Finds the plan under `planDir` whose slices name `branch`.
 *
 * Only the plans whose text contains the branch name are parsed: measured
 * 2026-09-09, parsing all 253 plans took 103 s against 0.6 s for a text
 * search first. A plan file whose text does not read counts as one that does
 * not mention the branch.
 *
 * @param store - a plan store rooted at the tree to search.
 * @param planDir - the `Plan directory` value, relative to the store's root or absolute.
 * @param branch - the branch to find.
 * @returns `found` with the plan file, as `planDir` spells it, and the slice
 *   name; `none` where no plan names the branch; `unread` where listing
 *   `planDir` or parsing the candidates fails.
 */
export const findPlanForBranch = async (store: PlanStore, planDir: string, branch: string): Promise<PlanLookup> => {
  const listed = await store.listDir(planDir);
  if (!listed.ok) return { kind: 'unread', reason: `cannot list ${planDir}${listed.reason ? `: ${listed.reason}` : ''}` };
  const files = listed.value.filter((name) => name.endsWith('.md')).map((name) => path.join(planDir, name));
  const texts = [];
  for (const file of files) {
    const read = await store.readText(file);
    if (read.ok && read.value !== null) texts.push({ file, text: read.value });
  }
  const parsed = await store.readPlans(plansMentioning(texts, branch));
  if (!parsed.ok) return { kind: 'unread', reason: `cannot parse the plans in ${planDir}${parsed.reason ? `: ${parsed.reason}` : ''}` };
  const plan = planForBranch(parsed.value, branch);
  return plan === undefined ? { kind: 'none' } : { kind: 'found', plan };
};

/**
 * What {@link planBaseFor} answers: the shared reader's `based` or `held`
 * answer, or `unread` where the default branch, the plan file's place or the
 * plan file itself did not read.
 */
export type PlanBase =
  | Extract<SliceBase, { readonly kind: 'based' }>
  | (Extract<SliceBase, { readonly kind: 'held' }> & { readonly declared: string })
  | { readonly kind: 'unread'; readonly reason: string };

/**
 * A plan's home and its slice base, read by `readSliceBase` — the answer
 * fleetd hands an agent, decided by the same rules.
 *
 * Reads whether `origin/<default>` holds the plan file, which `origin/sprint/*`
 * tips hold it, and whether the default branch already contains each tip.
 * `sprintPlanReads` selects the carriers. Where neither holds it and the plan
 * is `Impl: same branch` with exactly one slice branch, it reads whether
 * `origin/<that branch>` holds it. The plan's `Sprint:`, `Impl:` and slice
 * branches are read through `store`; its `Base:` is read by `readSliceBase`
 * from the plan file on `origin/<home>`, never from `store`'s tree.
 *
 * @param refs - the ref reader of the repository.
 * @param store - a plan store rooted at the tree to read the plan's `Sprint:` from.
 * @param file - the plan file, relative to the repository root.
 * @returns `based` with the home, the base, each without `origin/` and
 *   `''` for the default branch, and whether `Base:` decided the base; `held` with `base-unreadable` and the
 *   declared base where that base's ref is absent or does not read; `unread`
 *   where the default branch does not resolve, where whether it holds the
 *   plan file does not read, or where the plan file does not parse or does
 *   not read on its home. `unread` never stands for the default branch.
 */
export const planBaseFor = async (
  refs: Refs,
  store: Pick<PlanStore, 'readPlans'>,
  file: string,
): Promise<PlanBase> => {
  const main = await refs.defaultBranch();
  if (!main.ok || main.value.trim() === '') return { kind: 'unread', reason: 'the default branch does not resolve' };
  const defaultBranch = main.value.trim();
  const held = refs.fileExistsSync(`origin/${defaultBranch}`, file);
  if (!held.ok) return { kind: 'unread', reason: `cannot tell whether origin/${defaultBranch} holds ${file}` };
  const onDefault = held.value;
  const carriers: string[] = [];
  if (!onDefault) {
    const tips = await refs.branchTips([`refs/remotes/origin/${SPRINT_BRANCH_PREFIX}*`]);
    const sorted = tips.ok ? [...tips.value].sort((a, b) => (a.branch < b.branch ? -1 : 1)) : [];
    const listings = [];
    for (const tip of sorted) {
      const has = refs.fileExistsSync(`origin/${tip.branch}`, file);
      // plot-ancestry: prefilter — a contained tip only SKIPS a carrier, the
      // same rule fleetd applies before reading a sprint branch's plans.
      const contained = await refs.contains(tip.sha, `origin/${defaultBranch}`);
      listings.push({
        branch: tip.branch,
        files: has.ok && has.value ? [file] : [],
        inDefault: contained.ok && contained.value === 'yes',
      });
    }
    carriers.push(...sprintPlanReads([], listings).map((read) => read.branch));
  }
  const plan = await store.readPlans([file]);
  const record = plan.ok ? plan.value[0] : undefined;
  if (record === undefined) return { kind: 'unread', reason: `cannot parse ${file}` };
  // A one-slice `Impl: same branch` plan lives on its work branch until that
  // branch merges: the one place left to look where no shared branch holds it.
  const work = !onDefault && carriers.length === 0 && record.impl === 'same-branch' && record.branches.length === 1
    ? refs.fileExistsSync(`origin/${record.branches[0]}`, file)
    : null;
  const onWorkBranch = work !== null && work.ok && work.value;
  const answer = await readSliceBase(refs, { record, onDefault, carriers, onWorkBranch, defaultBranch });
  if (answer.kind === 'based') return answer;
  if (answer.declared === null) {
    return { kind: 'unread', reason: `${file} does not read on ${sliceBaseRef(answer.home, `origin/${defaultBranch}`)}` };
  }
  return { ...answer, declared: answer.declared };
};
