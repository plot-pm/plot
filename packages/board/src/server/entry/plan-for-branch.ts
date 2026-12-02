// Which plan names a branch, and under which slice heading — for
// `plot-open-pr.sh`. `record-pr.ts` runs the same `findPlanForBranch`.
//
//   node plot-plan-for-branch.mjs <branch>
//
// Prints `<absolute plan file>\t<slice name>\t<base>\t<plan title>` and exits
// 0, or exits 1 with nothing printed when no plan in `Plan directory` names the
// branch. `<base>` is the branch the slice is cut from (`planBaseFor`), empty
// for the default branch. `<plan title>` is the plan's first heading, with each
// tab and line break read as a space, and empty where the plan has none.
//
// With `Plan source` declared, the plan is searched in the planning clone at
// its `origin/<default>`, read offline, and `<base>` is empty: the slice's PR
// targets this repository's default branch. An unreadable clone exits 1.
import { refsGit } from '@plot-pm/domain/adapters/refs/refs-git';
import { planStoreShell } from '@plot-pm/domain/adapters/plan-store/plan-store-shell';
import { endEntry } from '@plot-pm/domain/adapters/entry-exit';
import { planningCloneGit, type PlanningClone } from '@plot-pm/domain/adapters/plan-store/planning-clone-git';
import { planForBranch } from '@plot-pm/domain/rules/plan-for-branch';
import { realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { findPlanForBranch, planBaseFor } from './plan-lookup.js';

/** One printed line: the plan file, the slice, the base and the title. */
const lineOf = (file: string, slice: string, base: string, title: string): string =>
  `${file}\t${slice}\t${base}\t${title.replace(/[\t\r\n]+/g, ' ').trim()}\n`;

/**
 * The line for the clone's plan naming `branch`, read at `origin/<default>`.
 *
 * @returns the line, or `undefined` where no plan there names it or the read fails.
 */
const cloneLine = async (clone: PlanningClone, branch: string): Promise<string | undefined> => {
  const store = clone.plans(`origin/${clone.mainBranch}`);
  const files = await store.listPlans();
  if (!files.ok) return undefined;
  const records = await store.readPlans(files.value);
  if (!records.ok) return undefined;
  const found = planForBranch(records.value, branch);
  if (found === undefined) return undefined;
  const title = records.value.find((r) => r.file === found.file)?.title ?? '';
  return lineOf(path.resolve(clone.root, found.file), found.sliceName, '', title);
};

/**
 * Prints the plan that names `branch` in the repository holding `cwd`, or in
 * its declared planning clone.
 *
 * @param branch - the branch to find.
 * @param cwd - a directory inside the repository.
 * @param scriptDir - the directory holding `plot-*.sh`.
 * @param write - where the answer goes.
 * @returns the process exit code: 0 found, 1 not found or not a repository.
 */
export const run = async (
  branch: string,
  cwd: string,
  scriptDir: string,
  write: (s: string) => void = (s) => process.stdout.write(s),
): Promise<number> => {
  const refs = refsGit({ repoRoot: cwd, scriptDir });
  const probe = await refs.repoRoot();
  if (!probe.ok) return 1;
  const source = await planningCloneGit({ repoRoot: probe.value, scriptDir }).read({ offline: true });
  if (source.kind === 'unknown') return 1;
  if (source.kind === 'source') {
    const line = await cloneLine(source, branch);
    if (line === undefined) return 1;
    write(line);
    return 0;
  }
  const store = planStoreShell({ repoRoot: probe.value, scriptDir });
  const read = await store.config('Plan directory', 'docs/plans/');
  const planDir = read.ok && read.value.trim() !== '' ? read.value.trim() : 'docs/plans/';
  const found = await findPlanForBranch(store, planDir, branch);
  if (found === undefined) return 1;
  const relative = path.relative(probe.value, path.resolve(probe.value, found.file));
  const base = await planBaseFor(refs, store, relative);
  const plan = await store.readPlans([relative]);
  write(lineOf(path.resolve(probe.value, found.file), found.sliceName, base, plan.ok ? (plan.value[0]?.title ?? '') : ''));
  return 0;
};

// Runs only when launched as a program; a test imports `run` without starting it.
if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  const [branch] = process.argv.slice(2);
  if (!branch) {
    process.stderr.write('usage: plot-plan-for-branch.mjs <branch>\n');
    void endEntry(2);
  } else {
    const scriptDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
    void endEntry(await run(branch, process.cwd(), scriptDir));
  }
}
