// `plot-record-pr.sh`'s mechanical half: append a slice's PR number to its
// line in the plan that names it, and write, commit and push that edit in ONE
// disposable worktree cut from `origin/<default>`, or from the sprint branch
// that holds the plan. The main checkout is never opened, so the bytes on disk
// and the bytes in the commit are the same bytes.
//
//   node plot-record-pr.mjs [--branch <name>] <branch> <pr-number>
//
// --branch <name> cuts the worktree from `origin/<name>` and pushes there, as
// `plot-brief-book.mjs --branch` does. Without it, the plan's home decides
// (`planBaseFor`): a plan that only a sprint branch holds is recorded on that
// sprint branch, and a plan's `Base:` never moves the record off its home. A
// default branch or plan file that does not read refuses.
//
// With `Plan source` declared, the record goes to the planning clone's plan
// file, in the long form `→ owner/repo#N` with this repository's `owner/repo`,
// and is pushed to the clone's origin. An unreadable clone writes nothing.
//
// Exit 0 recorded, 1 refused, 2 usage.
import { refsGit } from '@plot-pm/domain/adapters/refs/refs-git';
import type { PlanStore } from '@plot-pm/domain';
import type { Refs } from '@plot-pm/domain/ports/refs';
import { deskRoot, deskRootPlacement } from '@plot-pm/domain/rules/desk-root';
import { annotateSlicePr } from '@plot-pm/domain/rules/slice-pr-annotation';
import { recordReference, type RecordHome } from '@plot-pm/domain/rules/record-home';
import { endEntry } from '@plot-pm/domain/adapters/entry-exit';
import { realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { clearStaleBooking, commitAndPush, cutBooking, keptBookingRefusal, Refused, type LadderContext, type Printer } from './ladder.ts';
import { findPlanForBranch, planBaseFor } from './plan-lookup.ts';
import { readRecordHome, recordLadder, type RecordSource } from './record-home.ts';

const USAGE = 'usage: plot-record-pr.sh [--branch <name>] <branch> <pr-number>';

/** The ports and paths this entry needs. */
export interface RecordPrContext extends LadderContext {
  /** A plan store rooted at a directory — the booking worktree, once it exists. */
  planStoreAt: (root: string) => PlanStore;
  /** Names the booking worktree apart from a concurrent run's. */
  pid: number;
  /** The ref reader `planBaseFor` asks where the plan file is held. */
  refs: Refs;
  /** The planning clone the record goes to; absent records in this repository. */
  source?: RecordSource;
}

/** The arguments, validated. */
export interface RecordPrArgs {
  branch: string;
  pr: string;
  /** The branch to record on, from `--branch`; absent reads the plan's base. */
  target?: string;
}

/**
 * Validates `[--branch <name>] <branch> <pr-number>`.
 *
 * @param argv - the arguments after the script name.
 * @returns the arguments, or the usage sentence to print.
 */
export const parseRecordPrArgs = (argv: readonly string[]): RecordPrArgs | string => {
  let rest = argv;
  let target: string | undefined;
  if (rest[0] === '--branch') {
    target = rest[1] ?? '';
    if (target === '' || target.startsWith('-')) return USAGE;
    rest = rest.slice(2);
  }
  const [branch = '', pr = ''] = rest;
  if (branch === '' || pr === '') return USAGE;
  if (!/^[0-9]+$/.test(pr)) return `<pr-number> must be numeric, got '${pr}'`;
  return target === undefined ? { branch, pr } : { branch, pr, target };
};

/**
 * The home of the plan naming `branch`: `planBaseFor`'s home over the plan
 * file `findPlanForBranch` finds in the caller's tree. A plan whose `Base:`
 * names another branch is still recorded on its home, never on that base.
 *
 * @returns the branch without `origin/`; `''` for the default branch, and where
 *   the caller's tree holds no plan naming `branch`. Throws {@link Refused}
 *   where the caller's plan directory, the default branch or the plan file
 *   does not read.
 */
const planHome = async (ctx: RecordPrContext, branch: string): Promise<string> => {
  const store = ctx.planStoreAt(ctx.repoRoot);
  const planDir = await configured(store, 'Plan directory', 'docs/plans/');
  const found = await findPlanForBranch(store, planDir, branch);
  // An unread plan directory refuses: answering the default branch would
  // record the PR on a base nobody read.
  if (found.kind === 'unread') throw new Refused(`${found.reason} — cannot tell which branch the plan naming '${branch}' lives on`);
  if (found.kind === 'none') return '';
  const read = await planBaseFor(ctx.refs, store, path.relative(ctx.repoRoot, path.resolve(ctx.repoRoot, found.plan.file)));
  if (read.kind === 'unread') throw new Refused(`${read.reason} — cannot tell which branch the plan naming '${branch}' lives on`);
  return read.home;
};

/** Reads one config key in `root`, falling back where the read fails or is empty. */
const configured = async (store: PlanStore, key: string, fallback: string): Promise<string> => {
  const read = await store.config(key, fallback);
  const value = read.ok ? read.value.trim() : '';
  return value === '' ? fallback : value;
};

/** The default branch: `Main branch` where configured, then `origin/HEAD`, then `main`. */
const resolveMain = async (ctx: RecordPrContext): Promise<string> => {
  const declared = await configured(ctx.planStoreAt(ctx.repoRoot), 'Main branch', '');
  if (declared !== '') return declared;
  const local = await ctx.trees.originHead(ctx.repoRoot);
  return local.ok && local.value.trim() !== '' ? local.value.trim() : 'main';
};

/** The plan file in `tmpwt` whose slices name `branch`, as `planDir` spells it, or a refusal. */
const findPlan = async (store: PlanStore, planDir: string, branch: string, where: string): Promise<string> => {
  const found = await findPlanForBranch(store, planDir, branch);
  if (found.kind === 'unread') throw new Refused(`${found.reason}${where} — cannot tell which plan names branch '${branch}'`);
  if (found.kind === 'none') throw new Refused(`no plan in ${planDir}${where} names branch '${branch}'`);
  return found.plan.file;
};

/** Records `<pr>` on the branch's heading or bullet in `tmpwt` and stages it, or refuses. */
const annotate = async (
  store: PlanStore,
  ctx: RecordPrContext,
  tmpwt: string,
  rel: string,
  args: RecordPrArgs,
  repo: string,
): Promise<void> => {
  const read = await store.readText(rel);
  if (!read.ok || read.value === null) throw new Refused(`could not read ${rel} in ${tmpwt}`);
  const result = annotateSlicePr(read.value, args.branch, args.pr, repo);
  if (result.outcome === 'refused') {
    if (result.reason === 'branch-claimed-twice') {
      throw new Refused(`${rel} names ${args.branch} on lines ${result.lines.join(', ')} — refusing to pick one`);
    }
    const sentences = {
      'already-annotated': `${rel} already carries a PR annotation on the ${args.branch} line — refusing to add a second`,
      'heading-takes-no-repo': `${rel} names ${args.branch} in a heading, which reads PR: #N only — refusing to write ${repo}#${args.pr}`,
      'branch-unaddressed': `${rel} carries no heading or bulleted line for ${args.branch} in a slice section`,
    } as const;
    throw new Refused(sentences[result.reason]);
  }
  const written = await store.writeText(rel, result.content);
  if (!written.ok) throw new Refused(`could not write ${rel} in ${tmpwt}`);
  const staged = await ctx.trees.stage(tmpwt, [rel]);
  if (!staged.ok) throw new Refused(`could not stage ${rel} in ${tmpwt}`);
};

/**
 * Records `args.pr` on `args.branch`'s line and pushes it to the branch the
 * plan lives on: `args.target` where `--branch` names one, else the plan's
 * sprint branch where only a sprint branch holds it, else the default branch.
 *
 * @param ctx - the ports, rooted at the caller's repository.
 * @param args - the validated branch, PR number and optional target.
 * @param write - where step lines and the push report go.
 * @returns the process exit code; a refusal is thrown as {@link Refused}.
 */
export const recordPr = async (ctx: RecordPrContext, args: RecordPrArgs, write: Printer): Promise<number> => {
  const reference = recordReference(ctx.source === undefined ? { kind: 'own' } : { kind: 'source', root: ctx.repoRoot, ...ctx.source }, ctx.source?.codeRepo ?? null);
  if (reference.kind === 'refused') throw new Refused(reference.sentence);
  const where = ctx.source === undefined ? '' : ` of ${ctx.source.repo}`;
  // A planning clone's plan is recorded on its default branch: the sprint
  // lookup reads this repository's refs, which hold no such plan.
  const home = args.target ?? (ctx.source === undefined ? await planHome(ctx, args.branch) : '');
  const named = home !== '';
  const main = named ? home : (ctx.source?.mainBranch ?? (await resolveMain(ctx)));
  await ctx.trees.fetch(ctx.repoRoot, main);

  const mainRootRead = await ctx.trees.mainRoot(ctx.repoRoot);
  const mainRoot = mainRootRead.ok ? mainRootRead.value : ctx.repoRoot;
  const deskReading = { configured: await configured(ctx.planStoreAt(mainRoot), 'Worktree root', ''), repoRoot: mainRoot };
  const placement = deskRootPlacement(deskReading);
  if (placement.excludeLine) await ctx.trees.excludePath(mainRoot, placement.excludeLine);

  const slugPart = args.branch.slice(args.branch.lastIndexOf('/') + 1);
  const bookbr = `plot/record-pr-${slugPart}`;
  const tmpwt = path.join(deskRoot(deskReading), `.plot-record-pr-${slugPart}.${ctx.pid}`);

  // A named branch is cut and pushed as given: the `State branch` route
  // belongs to the default branch only, as in `plot-brief-book.mjs`.
  const kept = named ? await clearStaleBooking(ctx, tmpwt, bookbr) : null;
  const added = named ? await ctx.trees.addBranch(tmpwt, bookbr, `origin/${main}`) : await cutBooking(ctx, tmpwt, bookbr, main, 'add');
  if (!added.ok) throw new Refused(kept === null ? `could not prepare a booking worktree at ${tmpwt}` : keptBookingRefusal(kept, bookbr));
  try {
    // Read inside the booking worktree, so the search sees origin/<main>'s
    // plan directory and nothing a dirty main checkout holds.
    const store = ctx.planStoreAt(tmpwt);
    const planDir = ctx.source?.planDir ?? (await configured(store, 'Plan directory', 'docs/plans/'));
    const planFile = await findPlan(store, planDir, args.branch, where);
    const rel = path.relative(tmpwt, path.resolve(tmpwt, planFile));
    const reapply = (wt: string): Promise<void> => annotate(ctx.planStoreAt(wt), ctx, wt, rel, args, reference.repo);
    await reapply(tmpwt);

    const userName = await ctx.trees.userName(ctx.repoRoot);
    const who = userName.ok && userName.value.trim() !== '' ? userName.value.trim() : 'plot';
    const landed = await commitAndPush(
      ctx,
      tmpwt,
      bookbr,
      main,
      who,
      `plot: record PR ${reference.repo}#${args.pr} for ${slugPart}`,
      'PR record',
      `nothing to commit — ${rel} may already carry PR ${reference.repo}#${args.pr}`,
      reapply,
      write,
      undefined,
      undefined,
      named ? 'named' : 'default',
    );
    if ('rejected' in landed) throw new Refused(`the PR record for ${args.branch} could not reach ${main}${where}; re-run this once the push works`);
    if (landed.pushed === 'nothing-to-commit') return 1;
    return 0;
  } finally {
    await ctx.trees.removeWithBranch(tmpwt, bookbr);
  }
};

/**
 * Parses argv, builds the ports for the caller's repository, and records the PR.
 *
 * @param argv - the arguments after the script name.
 * @param cwd - a directory inside the repository.
 * @param scriptDir - the directory holding `plot-*.sh`.
 * @param write - where step lines go.
 * @param warn - where refusals go.
 * @returns the process exit code.
 */
export const run = async (
  argv: readonly string[],
  cwd: string,
  scriptDir: string,
  write: Printer = (s) => process.stdout.write(s),
  warn: Printer = (s) => process.stderr.write(s),
): Promise<number> => {
  const args = parseRecordPrArgs(argv);
  if (typeof args === 'string') {
    warn(args === USAGE ? `${USAGE}\n` : `plot-record-pr: ${args}\n`);
    return 2;
  }

  const probe = await refsGit({ repoRoot: cwd, scriptDir }).repoRoot();
  if (!probe.ok) {
    warn('plot-record-pr: not a git repository\n');
    return 1;
  }
  const repoRoot = probe.value;
  const home: RecordHome = await readRecordHome({ repoRoot, scriptDir });
  if (home.kind === 'refused') {
    warn(`plot-record-pr: ${home.sentence}\n`);
    return 1;
  }
  const ladder = await recordLadder(repoRoot, scriptDir, home);
  const ctx: RecordPrContext = { ...ladder, pid: process.pid, refs: refsGit({ repoRoot: ladder.repoRoot, scriptDir }) };

  try {
    return await recordPr(ctx, args, write);
  } catch (err) {
    if (err instanceof Refused) {
      warn(`plot-record-pr: ${err.message}\n`);
      return 1;
    }
    throw err;
  }
};

// Runs only when launched as a program; a test imports `run` without starting it.
if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  const scriptDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  void endEntry(await run(process.argv.slice(2), process.cwd(), scriptDir));
}
