// Which plan names a branch, and under which slice heading — for
// `plot-open-pr.sh`. `record-pr.ts` runs the same `findPlanForBranch`.
//
//   node plot-plan-for-branch.mjs <branch> [--base <branch>]
//
// Exit codes:
//   0  prints `<absolute plan file>\t<slice name>\t<base>\t<plan title>`.
//   1  no plan in `Plan directory` names the branch; prints nothing, on stdout
//      or stderr.
//   2  the lookup did not read, or the base refuses. Prints one line on
//      stderr. It names what did not read: no git repository, an unreadable
//      planning clone, a plan directory that does not list, a plan parse that
//      fails, a default branch that does not resolve, or a plan file that does
//      not read on its home. It names `base-unreadable` where the plan's
//      `Base:` names a branch whose `origin/` ref is absent or does not read,
//      and `base-mismatch` where `--base` names another branch than `Base:`.
//      A missing branch argument also exits 2, with the usage line.
//
// `<base>` is the branch the slice is cut from and its PR targets
// (`planBaseFor`): the plan's `Base:`, read from the plan on `origin/<home>`,
// where it declares one, else its home; empty for the default branch. A
// one-slice `Impl: same branch` plan that only its work branch holds is read
// there, and its base is empty unless it declares `Base:`. With
// `--base` and no `Base:`, the printed base is the home, and the caller's
// `--base` decides. `<plan title>` is the plan's first heading, with each tab and
// line break read as a space, and empty where the plan has none. A plan file
// whose text does not read counts as one that does not name the branch.
//
// With `Plan source` declared, the plan is searched in the planning clone at
// its `origin/<default>`, read offline, and `<base>` is empty: the slice's PR
// targets this repository's default branch. `Base:` is not read there, because
// it names a branch of the planning clone, and `--base` is not compared.
import { refsGit } from '@plot-pm/domain/adapters/refs/refs-git';
import { planStoreShell } from '@plot-pm/domain/adapters/plan-store/plan-store-shell';
import { endEntry } from '@plot-pm/domain/adapters/entry-exit';
import { planningCloneGit, type PlanningClone } from '@plot-pm/domain/adapters/plan-store/planning-clone-git';
import { planForBranch } from '@plot-pm/domain/rules/plan-for-branch';
import { realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { findPlanForBranch, planBaseFor } from './plan-lookup.ts';

/** One printed line: the plan file, the slice, the base and the title. */
const lineOf = (file: string, slice: string, base: string, title: string): string =>
  `${file}\t${slice}\t${base}\t${title.replace(/[\t\r\n]+/g, ' ').trim()}\n`;

/** What a clone read answers: the printed line, no plan naming the branch, or a failed read. */
type CloneAnswer = { readonly line: string } | { readonly none: true } | { readonly unread: string };

/** Formats a failed port read as `<what>`, with the port's reason where it gave one. */
const unreadOf = (what: string, reason: string | undefined): { readonly unread: string } => ({
  unread: reason ? `${what}: ${reason}` : what,
});

/**
 * The line for the clone's plan naming `branch`, read at `origin/<default>`.
 *
 * @returns the line; `none` where no plan there names it; `unread` where
 *   listing or parsing the clone's plans fails.
 */
const cloneLine = async (clone: PlanningClone, branch: string): Promise<CloneAnswer> => {
  const ref = `origin/${clone.mainBranch}`;
  const store = clone.plans(ref);
  const files = await store.listPlans();
  if (!files.ok) return unreadOf(`cannot list the plans in ${clone.root} at ${ref}`, files.reason);
  const records = await store.readPlans(files.value);
  if (!records.ok) return unreadOf(`cannot parse the plans in ${clone.root} at ${ref}`, records.reason);
  const found = planForBranch(records.value, branch);
  if (found === undefined) return { none: true };
  const title = records.value.find((r) => r.file === found.file)?.title ?? '';
  return { line: lineOf(path.resolve(clone.root, found.file), found.sliceName, '', title) };
};

/**
 * Prints the plan that names `branch` in the repository holding `cwd`, or in
 * its declared planning clone.
 *
 * @param branch - the branch to find.
 * @param cwd - a directory inside the repository.
 * @param scriptDir - the directory holding `plot-*.sh`.
 * @param write - where the answer goes.
 * @param warn - where the one line of an exit 2 goes.
 * @param explicitBase - the caller's `--base`, or `''` where none was given.
 * @returns the process exit code: 0 found, 1 no plan names the branch, 2 the
 *   repository, its planning clone, its plan directory, a plan parse, the
 *   default branch or the plan file on its home did not read, or the base
 *   refused as `base-unreadable` or `base-mismatch`.
 */
export const run = async (
  branch: string,
  cwd: string,
  scriptDir: string,
  write: (s: string) => void = (s) => process.stdout.write(s),
  warn: (s: string) => void = (s) => process.stderr.write(s),
  explicitBase = '',
): Promise<number> => {
  const unread = (what: string): number => {
    warn(`plot-plan-for-branch: ${what.replace(/[\r\n]+/g, ' ').trim()}\n`);
    return 2;
  };
  const refs = refsGit({ repoRoot: cwd, scriptDir });
  const probe = await refs.repoRoot();
  if (!probe.ok) return unread(`${cwd} is not inside a readable git repository`);
  const source = await planningCloneGit({ repoRoot: probe.value, scriptDir }).read({ offline: true });
  if (source.kind === 'unknown') return unread(`the planning clone did not read (${source.reason}): ${source.sentence}`);
  if (source.kind === 'source') {
    const answer = await cloneLine(source, branch);
    if ('unread' in answer) return unread(answer.unread);
    if ('none' in answer) return 1;
    write(answer.line);
    return 0;
  }
  const store = planStoreShell({ repoRoot: probe.value, scriptDir });
  const read = await store.config('Plan directory', 'docs/plans/');
  const planDir = read.ok && read.value.trim() !== '' ? read.value.trim() : 'docs/plans/';
  const found = await findPlanForBranch(store, planDir, branch);
  if (found.kind === 'unread') return unread(found.reason);
  if (found.kind === 'none') return 1;
  const relative = path.relative(probe.value, path.resolve(probe.value, found.plan.file));
  const based = await planBaseFor(refs, store, relative);
  if (based.kind === 'unread') return unread(based.reason);
  if (based.kind === 'held') return unread(`base-unreadable: ${relative} declares Base: ${based.declared}, and origin/${based.declared} does not read`);
  if (based.declared && explicitBase !== '' && explicitBase !== based.base) {
    return unread(`base-mismatch: --base ${explicitBase}, and ${relative} declares Base: ${based.base} — edit Base: to change it`);
  }
  const plan = await store.readPlans([relative]);
  write(lineOf(path.resolve(probe.value, found.plan.file), found.plan.sliceName, based.base, plan.ok ? (plan.value[0]?.title ?? '') : ''));
  return 0;
};

// Runs only when launched as a program; a test imports `run` without starting it.
if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  const [branch, flag, explicitBase] = process.argv.slice(2);
  const usable = branch !== undefined && branch !== '' && !branch.startsWith('-')
    && (flag === undefined || (flag === '--base' && explicitBase !== undefined && explicitBase !== '' && !explicitBase.startsWith('-')));
  if (!usable) {
    process.stderr.write('usage: plot-plan-for-branch.mjs <branch> [--base <branch>]\n');
    void endEntry(2);
  } else {
    const scriptDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
    void endEntry(await run(branch, process.cwd(), scriptDir, undefined, undefined, explicitBase ?? ''));
  }
}
