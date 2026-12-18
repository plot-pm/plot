import { basename } from 'node:path';

import type { PlanStore } from '@plot-pm/domain/ports/plan-store';
import type { PlanBranchLine } from '@plot-pm/domain/rules/gates';

/** Branch to its plan line, the plan named by its file name without `.md`. */
export type PlanLines = ReadonlyMap<string, PlanBranchLine & { plan: string }>;

/** How long {@link heldPlanNames} reuses one read of the plans, in milliseconds. */
export const PLAN_NAMES_HOLD_MS = 60_000;

/**
 * Every plan line the estate holds, keyed by branch, or `null` where the plans
 * could not be read.
 *
 * Where two plans name one branch, the first plan read names it.
 *
 * @param plans - the plan store.
 * @returns branch to its plan line; `null` where `listPlans` or `readPlans` failed.
 */
export const readPlanLines = async (plans: Pick<PlanStore, 'listPlans' | 'readPlans'>): Promise<PlanLines | null> => {
  const lines = new Map<string, PlanBranchLine & { plan: string }>();
  const files = await plans.listPlans();
  if (!files.ok) return null;
  const records = await plans.readPlans(files.value);
  if (!records.ok) return null;
  for (const record of records.value) {
    for (const slice of record.slices) {
      for (const line of slice.branches) {
        // FIRST PLAN WINS, and a branch two plans name is the estate's own
        // `double_claims=` finding rather than this function's to resolve.
        if (lines.has(line.branch)) continue;
        lines.set(line.branch, {
          // THE PLAN'S FILE NAME WITHOUT `.md`, which keys the fresh-agent record.
          plan: basename(record.file, '.md'),
          // NOT the plan's `prs`: that array is every PR the plan annotates
          // anywhere, and attributing it to one line would report a branch as
          // annotated because a sibling was. `PlanRecordBranch` carries no
          // per-line PR numbers, so `gatesFor` drops the annotation gate — a
          // gate run on a reading nobody took fails every correct branch.
          prs: [],
          deferred: line.deferred,
          deferredReason: line.deferredReason,
        });
      }
    }
  }
  return lines;
};

/**
 * Every plan line the estate holds, keyed by branch.
 *
 * Read once per tick by fleetd, not once per agent: `listPlans` + `readPlans`
 * walks every plan file in the repository.
 *
 * @param plans - the plan store.
 * @returns branch to its plan line; empty where the plans cannot be read.
 */
export const planLinesFor = async (plans: Pick<PlanStore, 'listPlans' | 'readPlans'>): Promise<PlanLines> =>
  (await readPlanLines(plans)) ?? new Map();

/**
 * A lookup of the plan that names a branch, which reuses one read of the plans
 * for `holdMs`.
 *
 * A read that failed is not held: the next call reads again. A failed read and
 * a branch no plan names both answer `''`, so the lookup never names a wrong plan.
 *
 * @param read - reads the plan lines; `null` where the plans could not be read.
 * @param now - the clock, epoch milliseconds.
 * @param holdMs - how long one successful read is reused.
 * @returns the plan's file name without `.md`, or `''`; never rejects.
 */
export const heldPlanNames = (
  read: () => Promise<PlanLines | null>,
  now: () => number = Date.now,
  holdMs: number = PLAN_NAMES_HOLD_MS,
): ((branch: string) => Promise<string>) => {
  let held: { at: number; lines: Promise<PlanLines | null> } | null = null;
  return async (branch) => {
    if (branch === '') return '';
    const at = now();
    if (held === null || at - held.at >= holdMs) held = { at, lines: read().catch(() => null) };
    const pending = held;
    const lines = await pending.lines;
    if (lines === null) {
      if (held === pending) held = null;
      return '';
    }
    return lines.get(branch)?.plan ?? '';
  };
};
