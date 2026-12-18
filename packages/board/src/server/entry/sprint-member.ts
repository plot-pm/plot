import { refsGit } from '@plot-pm/domain/adapters/refs/refs-git';
import { planStoreShell } from '@plot-pm/domain/adapters/plan-store/plan-store-shell';
import { scriptsShell } from '@plot-pm/domain/adapters/scripts/scripts-shell';
import { treesGit } from '@plot-pm/domain/adapters/trees/trees-git';
import type { PlanStore, Scripts, Trees } from '@plot-pm/domain';
import { parseBranchPrefixes } from '@plot-pm/domain/rules/cross-repo-reference';
import { admittedReceiptKey, ADMITTED_FIELD_PREFIX, slugOf } from '@plot-pm/domain/rules/state-transition';
import { stateReceiptsFile } from '@plot-pm/domain/adapters/state-receipts/state-receipts-file';
import type { SprintFile } from '@plot-pm/domain/rules/sprint-membership';
import {
  addSprintMember,
  deferSprintMember,
  removeSprintMember,
  type SprintMemberContext,
  type SprintMemberResult,
  type SprintMemberTier,
} from '@plot-pm/domain/transitions/sprint-member';
import { sprintMemberRefusalText } from '@plot-pm/domain/rules/sprint-member-gate';
import { activeSprintMembers, admitByCycle, planNamingBranch, ticketSliceOf, type AdmitItem } from '@plot-pm/domain/rules/admit-by-cycle';
import { ticketRecordFile } from '@plot-pm/domain/adapters/ticket-record/ticket-record-file';
import { deskRoot, deskRootPlacement } from '@plot-pm/domain/rules/desk-root';
import type { Refs } from '@plot-pm/domain';
import { readConfig, type ConfigReadOptions } from '../config-reader.ts';
import { checkSprintMembers } from './sprint-member-check.ts';
import { commitAndPush, cutBooking, gitBlobOid, localDate, realLockFor, realPlanPath, recordStateReceipt, Refused, type PushLock, type Printer } from './ladder.ts';
import path from 'node:path';
import { readFileSync, realpathSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { endEntry } from '@plot-pm/domain/adapters/entry-exit';

/**
 * The `Auto-admit` switch: the boolean in `.plot/state/fleet-controls.json`
 * where the file holds one, else the `## Plot Config` key. Any value but the
 * literal `true` is off.
 *
 * @param opts - the repository and scripts directory to read through.
 * @returns whether the switch is on.
 */
const autoAdmitOn = (opts: ConfigReadOptions): boolean => {
  try {
    const raw: unknown = JSON.parse(readFileSync(path.join(opts.repoRoot, '.plot', 'state', 'fleet-controls.json'), 'utf8'));
    if (typeof raw === 'object' && raw !== null) {
      const v = (raw as Record<string, unknown>).autoAdmit;
      if (typeof v === 'boolean') return v;
    }
  } catch {
    // no file, or one that does not parse: the config answers
  }
  return readConfig(opts, 'Auto-admit', '').trim() === 'true';
};

/** A refusal naming the reason a caller branches on, printed as `<reason>\t<message>`. */
class NamedRefusal extends Error {
  constructor(public readonly reason: string, message: string) {
    super(message);
  }
}

/**
 * The `node` entry point that writes a plan's sprint membership.
 *
 * ```
 * plot-sprint-member.mjs add <sprint> <slug> --tier must|should|could [--reason "<text>"] [--no-commit]
 * plot-sprint-member.mjs defer <sprint> <slug> [--reason "<text>"] [--no-commit]
 * plot-sprint-member.mjs remove <sprint> <slug> [--reason "<text>"] [--no-commit]
 * plot-sprint-member.mjs admit <sprint> <slug> --pr <n>
 * plot-sprint-member.mjs check --base <sha>
 * ```
 *
 * `admit` adds an Approved plan to the running sprint's Should tier where
 * `admitByCycle` admits it: the plan's ticket comes from a `same-sprint`
 * finding on PR `<n>` of a current sprint item. It decides on
 * `origin/<default>`, books the write in a disposable worktree, and pushes
 * through `commitAndPush` under the default-branch push lock; a rejected push
 * re-cuts and asks the rule again. It is the one verb that runs under
 * `PLOT_UNATTENDED=1`, and there it refuses `auto-admit-off` unless the
 * `Auto-admit` switch is on. It leaves the caller's checkout untouched.
 *
 * `check` is read-only and structurally apart from the writers: it takes a
 * base commit instead of a sprint and a plan, diffs `HEAD` against it and
 * runs the sprint-member gate rule over the member lines the diff added or
 * moved onto an open sprint. It exits 1 with the refusal text on stderr when
 * a plan's `Sprint:` field disagrees, and 0 otherwise; a plan naming a sprint
 * that does not list it is a `::notice::` line and never a refusal. It runs
 * under `PLOT_UNATTENDED=1`, because it writes nothing.
 *
 * Writes the sprint's member line, the plan's `- **Sprint:**` field, and — in
 * a Committed or Active sprint — a dated `### Scope Changes` line, through
 * {@link addSprintMember}, {@link deferSprintMember} and
 * {@link removeSprintMember}. Both files are read from, and written to, the
 * caller's own checkout — this writer never resolves a branch or a PR, the
 * way `entry/needs-design.ts`'s `caller-checkout` target does.
 *
 * Stages exactly the plan file and the sprint file and commits the index. The
 * `Trees` port has no pathspec commit, so a commit run refuses
 * `staged-elsewhere` before it writes when the index already holds other
 * staged paths. `--no-commit` stages the two paths without committing, for
 * `/plot-sprint` creation to batch several plans into one skeleton commit.
 *
 * A person makes this move. The entry refuses under `PLOT_UNATTENDED=1`
 * before it reads anything, and no flag lifts that refusal — sprint scope is
 * a person's decision, the same refusal `entry/needs-design.ts:329` carries.
 * `admit` is exempt; it reads the `Auto-admit` switch instead.
 *
 * Exit 0 on a write or a no-op. Exit 1 on a refusal or a failure, with the
 * reason on stderr, `<reason>\t<message>` naming the slug and the sprint.
 */

/** The usage block `-h` prints. */
const USAGE = [
  '# Plot helper: write a plan into, out of, or around a sprint.',
  '# Usage: plot-sprint-member.mjs add <sprint> <slug> --tier must|should|could [--reason "<text>"] [--no-commit]',
  '#        plot-sprint-member.mjs defer <sprint> <slug> [--reason "<text>"] [--no-commit]',
  '#        plot-sprint-member.mjs remove <sprint> <slug> [--reason "<text>"] [--no-commit]',
  '#        plot-sprint-member.mjs admit <sprint> <slug> --pr <n>',
  '#        plot-sprint-member.mjs check --base <sha>',
  '#   --tier        where add places the member line (required for add)',
  '#   --reason      freeform note appended to the dated Scope Changes line',
  '#   --no-commit   stage the plan and sprint files without committing',
  '#   --base        check: the commit to diff HEAD against (the merge base)',
  '#   --pr          admit: the PR whose same-sprint finding opened the plan\'s ticket',
  '# Output: a `wrote:` or `noop:` line, then a machine-countable summary:',
  '#             summary: outcome=write commit=done',
  '#         Exit 0 on a write or a no-op; 1 on a refusal or a failure, with the',
  '#         reason on stderr as `<reason>\\t<message>`.',
  '#',
].join('\n');

/** What the command line asked for. */
interface Args {
  verb: 'add' | 'defer' | 'remove';
  sprint: string;
  slug: string;
  tier: SprintMemberTier | '';
  reason: string;
  commit: boolean;
}

const TIERS: readonly SprintMemberTier[] = ['must', 'should', 'could'];

/** What `check` asked for. */
interface CheckArgs {
  verb: 'check';
  base: string;
}

/** Parses `check`'s argv: `--base <sha>` and nothing else. */
const parseCheckArgs = (argv: readonly string[]): CheckArgs | string => {
  let base = '';
  for (let i = 1; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--base') base = argv[++i] ?? '';
    else if (arg === '-h' || arg === '--help') return '__help__';
    else return `unknown flag '${arg}'`;
  }
  if (base === '' || base.startsWith('-')) return 'check needs --base <sha>';
  return { verb: 'check', base };
};

/** What `admit` asked for. */
export interface AdmitArgs {
  verb: 'admit';
  sprint: string;
  slug: string;
  pr: number;
}

/** Parses `admit`'s argv: a sprint, a plan and `--pr <n>`. */
const parseAdmitArgs = (argv: readonly string[]): AdmitArgs | string => {
  const sprint = argv[1] ?? '';
  const slug = argv[2] ?? '';
  if (sprint === '' || sprint.startsWith('-')) return 'need a sprint slug';
  if (slug === '' || slug.startsWith('-')) return 'need a plan slug';
  let pr = 0;
  for (let i = 3; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--pr') {
      const named = argv[++i] ?? '';
      if (!/^[1-9][0-9]*$/.test(named)) return `--pr takes a PR number, not '${named}'`;
      pr = Number(named);
    } else if (arg === '-h' || arg === '--help') {
      return '__help__';
    } else {
      return `unknown flag '${arg}'`;
    }
  }
  if (pr === 0) return 'admit needs --pr <n>';
  return { verb: 'admit', sprint, slug, pr };
};

/** Parses argv; returns the message to refuse with, or `__help__`. */
const parseArgs = (argv: readonly string[]): Args | CheckArgs | AdmitArgs | string => {
  if (argv[0] === '-h' || argv[0] === '--help') return '__help__';
  if (argv[0] === 'check') return parseCheckArgs(argv);
  if (argv[0] === 'admit') return parseAdmitArgs(argv);
  const verb = argv[0];
  if (verb !== 'add' && verb !== 'defer' && verb !== 'remove') {
    return `expected a verb 'add', 'defer', 'remove', 'admit' or 'check', got '${verb ?? ''}'`;
  }
  const sprint = argv[1] ?? '';
  const slug = argv[2] ?? '';
  if (sprint === '' || sprint.startsWith('-')) return 'need a sprint slug';
  if (slug === '' || slug.startsWith('-')) return 'need a plan slug';

  let tier: SprintMemberTier | '' = '';
  let reason = '';
  let commit = true;
  for (let i = 3; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--tier') {
      const named = argv[++i] ?? '';
      if (!TIERS.includes(named as SprintMemberTier)) return `--tier takes 'must', 'should' or 'could', not '${named}'`;
      tier = named as SprintMemberTier;
    } else if (arg === '--reason') {
      reason = argv[++i] ?? '';
    } else if (arg === '--no-commit') {
      commit = false;
    } else if (arg === '-h' || arg === '--help') {
      return '__help__';
    } else {
      return `unknown flag '${arg}'`;
    }
  }
  if (verb === 'add' && tier === '') return "add needs --tier must|should|could";
  return { verb, sprint, slug, tier, reason, commit };
};

/** The ports this entry needs. */
interface Context {
  repoRoot: string;
  scriptDir: string;
  planStore: PlanStore;
  scripts: Scripts;
  trees: Trees;
}

/** The directories the move reads, as `## Plot Config` names them. */
interface Dirs {
  planDir: string;
  activeDir: string;
  sprintDir: string;
}

/** Reads one config key, falling back where the read fails. */
const configured = async (scripts: Scripts, key: string, fallback: string): Promise<string> => {
  const read = await scripts.config(key, fallback);
  return read.ok ? read.value.trim() : fallback;
};

/** Finds a plan's file by slug: the active index first, then the plan directory. */
const findPlanFile = async (planStore: PlanStore, dirs: Dirs, slug: string): Promise<string> => {
  const active = `${dirs.activeDir}${slug}.md`;
  const held = await planStore.readText(active);
  if (held.ok && held.value !== null) return active;
  const listed = await planStore.listDir(dirs.planDir);
  const hit = (listed.ok ? listed.value : []).filter((name) => name === `${slug}.md` || (/^\d{4}-\d{2}-\d{2}-/.test(name) && name.slice(11) === `${slug}.md`)).sort()[0];
  return hit === undefined ? '' : `${dirs.planDir}${hit}`;
};

/** Every dated sprint file under the sprint directory, read whole. */
const readSprintFiles = async (planStore: PlanStore, sprintDir: string): Promise<SprintFile[]> => {
  const listed = await planStore.listDir(sprintDir);
  const names = (listed.ok ? listed.value : []).filter((name) => name.endsWith('.md'));
  const files: SprintFile[] = [];
  for (const name of names) {
    const file = `${sprintDir}${name}`;
    const read = await planStore.readText(file);
    if (read.ok && read.value !== null) files.push({ file, content: read.value });
  }
  return files;
};

/** Finds the target sprint's file among the readings, by its slug. */
const sprintFileFor = (sprint: string, files: readonly SprintFile[]): SprintFile | undefined =>
  files.find((f) => slugOf('sprint', f.file) === sprint);

/**
 * Parses argv, reads the plan and sprint files, and performs the write.
 *
 * @param argv - the arguments after the script name.
 * @param cwd - a directory inside the repository.
 * @param scriptDir - the directory holding `plot-*.sh`.
 * @param write - where step and summary lines go.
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
  const parsed = parseArgs(argv);
  if (typeof parsed === 'string') {
    if (parsed === '__help__') {
      write(`${USAGE}\n`);
      return 0;
    }
    warn(`plot-sprint-member: ${parsed}\n`);
    return 1;
  }

  // `check` reads and writes nothing, so it runs where a writer would refuse.
  if (parsed.verb === 'check') return runCheck(parsed, cwd, scriptDir, warn);

  // `admit` is the one write that runs unattended, behind the Auto-admit switch.
  if (parsed.verb === 'admit') return runAdmit(parsed, cwd, scriptDir, write, warn);

  // Sprint scope is a person's decision — the same refusal `needs-design.ts:329`
  // carries, and no flag lifts it.
  if (process.env.PLOT_UNATTENDED === '1') {
    warn(`unattended\ta person moves a plan into, out of, or around a sprint, and this process runs under PLOT_UNATTENDED=1. Run '${parsed.verb}' from a session or the board.\n`);
    return 1;
  }

  const probe = await refsGit({ repoRoot: cwd, scriptDir }).repoRoot();
  if (!probe.ok) {
    warn("plot-sprint-member: not a git repository — run this from inside the checkout, or 'git init' one here\n");
    return 1;
  }
  const repoRoot = probe.value;
  const context = { repoRoot, scriptDir };
  const ctx: Context = {
    repoRoot,
    scriptDir,
    planStore: planStoreShell(context),
    scripts: scriptsShell(context),
    trees: treesGit(context),
  };

  try {
    return await perform(ctx, parsed as Args, write, warn);
  } catch (err) {
    if (err instanceof NamedRefusal) {
      warn(`${err.reason}\t${err.message}\n`);
      return 1;
    }
    if (err instanceof Refused) {
      warn(`plot-sprint-member: ${err.message}\n`);
      return 1;
    }
    throw err;
  }
};

/** The read-only `check` verb: the gate rule over `HEAD` against `--base`. */
const runCheck = async (args: CheckArgs, cwd: string, scriptDir: string, warn: Printer): Promise<number> => {
  const refs = refsGit({ repoRoot: cwd, scriptDir });
  const probe = await refs.repoRoot();
  if (!probe.ok) {
    warn("plot-sprint-member: not a git repository — run this from inside the checkout\n");
    return 1;
  }
  const context = { repoRoot: probe.value, scriptDir };
  const scripts = scriptsShell(context);
  const planDir = (await configured(scripts, 'Plan directory', 'docs/plans/')).replace(/\/+$/, '');
  const sprintDir = (await configured(scripts, 'Sprint directory', 'docs/sprints/')).replace(/\/+$/, '');

  const changed = await refs.changedFiles('HEAD', args.base);
  if (!changed.ok) {
    warn(`plot-sprint-member: could not diff HEAD against ${args.base}\n`);
    return 1;
  }
  const show = async (ref: string, path: string) => {
    const text = await refs.showFile(ref, path);
    return text.ok ? text.value : null;
  };
  const answer = await checkSprintMembers(
    {
      list: async (dir) => {
        const blobs = await refs.listBlobs('HEAD', dir);
        return (blobs.ok ? blobs.value : [])
          .map((blob) => blob.path)
          .filter((p) => p.endsWith('.md') && !p.slice(dir.length + 1).includes('/'));
      },
      before: (path) => show(args.base, path),
      after: (path) => show('HEAD', path),
    },
    changed.value,
    planDir,
    sprintDir,
  );
  for (const notice of answer.notices) {
    warn(`::notice::sprint-member: plan '${notice.slug}' names sprint '${notice.field}', which does not list it.\n`);
  }
  const text = sprintMemberRefusalText(answer.refusals);
  if (text === null) return 0;
  warn(`${text}\n`);
  return 1;
};

/** The write itself; a `Refused` thrown here becomes a refusal on stderr. */
const perform = async (ctx: Context, args: Args, write: Printer, _warn: Printer): Promise<number> => {
  const dirs: Dirs = {
    planDir: await configured(ctx.scripts, 'Plan directory', 'docs/plans/'),
    activeDir: await configured(ctx.scripts, 'Active index', 'docs/plans/active/'),
    sprintDir: await configured(ctx.scripts, 'Sprint directory', 'docs/sprints/'),
  };

  const planLink = await findPlanFile(ctx.planStore, dirs, args.slug);
  if (planLink === '') {
    throw new NamedRefusal('plan-not-found', `no plan file for '${args.slug}' in this checkout. This writer never checks out or writes another branch. Nothing was written.`);
  }
  const planFile = realPlanPath(ctx.repoRoot, planLink) ?? planLink;
  const planRead = await ctx.planStore.readText(planFile);
  if (!planRead.ok || planRead.value === null) {
    throw new NamedRefusal('plan-not-found', `${planFile} could not be read. Nothing was written.`);
  }
  const planText = planRead.value;
  // The branch `/plot-approve` annotates with: the parser's first branch.
  const parsed = await ctx.planStore.readPlan(planFile);
  const firstBranch = parsed.ok ? (parsed.value.branches[0] ?? '') : undefined;

  const sprintFiles = await readSprintFiles(ctx.planStore, dirs.sprintDir);
  const target = sprintFileFor(args.sprint, sprintFiles);
  if (target === undefined) {
    throw new NamedRefusal('sprint-not-found', `no sprint file for '${args.sprint}' under ${dirs.sprintDir}. Nothing was written.`);
  }
  const otherSprints = sprintFiles.filter((f) => f.file !== target.file);

  const prefixes = parseBranchPrefixes(await configured(ctx.scripts, 'Branch prefixes', ''));
  const memberCtx: SprintMemberContext = {
    sprint: args.sprint,
    slug: args.slug,
    otherSprints,
    date: localDate(),
    reason: args.reason,
    ...(firstBranch !== undefined ? { firstBranch } : {}),
    ...(prefixes.length > 0 ? { branchPrefixes: prefixes } : {}),
  };

  let result: SprintMemberResult;
  if (args.verb === 'add') {
    result = addSprintMember(target.content, planText, args.tier as SprintMemberTier, memberCtx);
  } else if (args.verb === 'defer') {
    result = deferSprintMember(target.content, planText, memberCtx);
  } else {
    result = removeSprintMember(target.content, planText, memberCtx);
  }

  if (result.outcome === 'refused') {
    throw new NamedRefusal(result.reason, result.detail);
  }
  if (result.outcome === 'noop') {
    write(`noop: '${args.slug}' already matches this ${args.verb} in '${args.sprint}'\n`);
    write('summary: outcome=noop commit=skipped\n');
    return 0;
  }

  // The Trees port has no pathspec commit: `commitStaged` commits the whole
  // index. A commit run therefore refuses before it writes when the index
  // already holds other staged paths, so they never land in this commit.
  if (args.commit) {
    const pending = await ctx.trees.hasStagedChanges(ctx.repoRoot);
    if (!pending.ok || pending.value) {
      throw new NamedRefusal('staged-elsewhere', 'the index already holds staged changes, and this commit would carry them. Commit or unstage them, or re-run with --no-commit. Nothing was written.');
    }
  }

  // No partial write: the plan is written first; on the sprint write's
  // failure the plan is restored from the text it was read with, and the
  // writer refuses — never a commit of only half the change.
  const planWritten = await ctx.planStore.writeText(planFile, result.planText);
  if (!planWritten.ok) {
    throw new NamedRefusal('write-failed', `could not write ${planFile}. Nothing was written. Check the file's permissions, then re-run this.`);
  }
  const sprintWritten = await ctx.planStore.writeText(target.file, result.sprintText);
  if (!sprintWritten.ok) {
    const restored = await ctx.planStore.writeText(planFile, planText);
    const restoredNote = restored.ok ? 'the plan has been restored' : 'the plan could NOT be restored — check it by hand';
    throw new NamedRefusal('write-failed', `could not write ${target.file}. ${restoredNote}. Re-run once the sprint file is writable.`);
  }

  const staged = await ctx.trees.stage(ctx.repoRoot, [planFile, target.file]);
  if (!staged.ok) {
    throw new NamedRefusal('stage-failed', `both files are written but could not be staged. See what git refused: git -C ${ctx.repoRoot} status. Stage them by hand, or restore them with git checkout.`);
  }
  write(`wrote: '${args.slug}' ${args.verb} in '${args.sprint}'\n`);

  if (!args.commit) {
    write('summary: outcome=write commit=skipped\n');
    return 0;
  }

  const preposition = args.verb === 'add' ? 'to' : 'from';
  const message = `plot: ${args.verb} ${args.slug} ${preposition} ${args.sprint}`;
  const committed = await ctx.trees.commitStaged(ctx.repoRoot, message);
  if (!committed.ok) {
    throw new NamedRefusal('commit-failed', `could not commit the ${args.verb}.\n  See what git refused: git -C ${ctx.repoRoot} status. The files are staged; re-run after fixing it, or commit by hand.`);
  }
  write('summary: outcome=write commit=done\n');
  return 0;
};

/** The ports and paths `admit` needs. */
export interface AdmitContext {
  repoRoot: string;
  scriptDir: string;
  planStore: PlanStore;
  refs: Refs;
  scripts: Scripts;
  trees: Trees;
  /** Sleeps between push attempts; the ladder's jittered wait where absent. */
  retryWait?: () => Promise<void>;
  /** The default-branch push lock; the ladder's real lock where absent. */
  lock?: PushLock;
}

/** What `admit` did: the summary line, or the refusal's reason and detail. */
export type AdmitOutcome =
  | { outcome: 'admitted'; summary: string }
  | { outcome: 'refused'; reason: string; detail: string };

/** Reads a tree's files by repository-relative path: `origin/<default>` or a booking worktree. */
interface TreeReader {
  /** The `.md` files directly under `dir`, by name; `null` where the listing failed. */
  list(dir: string): Promise<string[] | null>;
  /** A file's text; `null` where it is absent or unreadable. */
  read(rel: string): Promise<string | null>;
}

const originReader = (refs: Refs, ref: string): TreeReader => ({
  list: async (dir) => {
    const base = dir.replace(/\/+$/, '');
    const listed = await refs.listBlobs(ref, base);
    if (!listed.ok) return null;
    return listed.value
      .filter((b) => b.mode !== '120000' && b.path.endsWith('.md') && b.path.startsWith(`${base}/`) && !b.path.slice(base.length + 1).includes('/'))
      .map((b) => b.path.slice(base.length + 1));
  },
  read: async (rel) => {
    const shown = await refs.showFile(ref, rel);
    return shown.ok ? shown.value : null;
  },
});

const worktreeReader = (planStore: PlanStore, wt: string): TreeReader => ({
  list: async (dir) => {
    const listed = await planStore.listDir(path.join(wt, dir));
    return listed.ok ? listed.value.filter((name) => name.endsWith('.md')) : null;
  },
  read: async (rel) => {
    const read = await planStore.readText(path.join(wt, rel));
    return read.ok ? read.value : null;
  },
});

/** A plan file's name for a slug among a directory's names: `<slug>.md` or `YYYY-MM-DD-<slug>.md`. */
const planNameFor = (names: readonly string[], slug: string): string | undefined =>
  names.filter((name) => name === `${slug}.md` || (/^\d{4}-\d{2}-\d{2}-/.test(name) && name.slice(11) === `${slug}.md`)).sort()[0];

/** What one decision on a tree produced: the two files to write. */
interface Admission {
  planFile: string;
  planText: string;
  sprintFile: string;
  sprintText: string;
  item: string;
}

/** The fixed inputs of one `admit` run. */
interface AdmitInputs {
  args: AdmitArgs;
  planDir: string;
  sprintDir: string;
  prefixes: readonly string[];
  record: Awaited<ReturnType<ReturnType<typeof ticketRecordFile>['read']>>;
  date: string;
}

/**
 * Asks `admitByCycle` and `addSprintMember` on one tree's files.
 *
 * @throws NamedRefusal naming the rule's or the transition's reason.
 */
const decideAdmission = async (tree: TreeReader, inputs: AdmitInputs): Promise<Admission> => {
  const { args, planDir, sprintDir } = inputs;
  const nothing = 'Nothing was written.';
  const planNames = await tree.list(planDir);
  const sprintNames = await tree.list(sprintDir);
  if (planNames === null || sprintNames === null) {
    throw new NamedRefusal('unaskable', `could not list ${planDir} or ${sprintDir}. ${nothing}`);
  }
  const planName = planNameFor(planNames, args.slug);
  if (planName === undefined) throw new NamedRefusal('plan-not-found', `no plan file for '${args.slug}' under ${planDir}. ${nothing}`);
  const planFile = `${planDir}${planName}`;
  const planText = await tree.read(planFile);
  if (planText === null) throw new NamedRefusal('unaskable', `${planFile} could not be read. ${nothing}`);

  const sprints: SprintFile[] = [];
  for (const name of sprintNames) {
    const file = `${sprintDir}${name}`;
    const content = await tree.read(file);
    if (content === null) throw new NamedRefusal('unaskable', `${file} could not be read. ${nothing}`);
    sprints.push({ file, content });
  }
  const target = sprintFileFor(args.sprint, sprints);
  if (target === undefined) throw new NamedRefusal('sprint-not-found', `no sprint file for '${args.sprint}' under ${sprintDir}. ${nothing}`);

  if (!inputs.record.ok) throw new NamedRefusal('unaskable', `the ticket record of PR #${args.pr} could not be read. ${nothing}`);
  const record = inputs.record.value;
  let item: AdmitItem | null = null;
  const branch = typeof record === 'object' && record.ticket === 'opened' ? ticketSliceOf(record.id, sprints) : null;
  if (branch !== null) {
    const candidates: AdmitItem[] = [];
    for (const slug of activeSprintMembers(sprints)) {
      const name = planNameFor(planNames, slug);
      const text = name === undefined ? null : await tree.read(`${planDir}${name}`);
      if (text !== null) candidates.push({ slug, planText: text });
    }
    item = planNamingBranch(branch, candidates, inputs.prefixes);
  }

  const verdict = admitByCycle({ slug: args.slug, planText, pr: args.pr, ticketRecord: record, item, sprints });
  if (verdict.outcome === 'refused') throw new NamedRefusal(verdict.reason, `${verdict.detail} ${nothing}`);
  if (verdict.sprintFile !== target.file) {
    throw new NamedRefusal('item-not-in-sprint', `plan '${verdict.item}' is on a live line of ${verdict.sprintFile}, not of '${args.sprint}'. ${nothing}`);
  }

  const result = addSprintMember(target.content, planText, 'should', {
    sprint: args.sprint,
    slug: args.slug,
    otherSprints: sprints.filter((f) => f.file !== target.file),
    date: inputs.date,
    reason: verdict.reason,
    ...(inputs.prefixes.length > 0 ? { branchPrefixes: inputs.prefixes } : {}),
  });
  if (result.outcome === 'refused') throw new NamedRefusal(result.reason, `${result.detail} ${nothing}`);
  if (result.outcome === 'noop') throw new NamedRefusal('already-member', `'${args.slug}' already matches this admission in '${args.sprint}'. ${nothing}`);
  return { planFile, planText: result.planText, sprintFile: target.file, sprintText: result.sprintText, item: verdict.item };
};

/** The lock `admit` pushes under: the first `locked` answer refuses `push-locked` instead of waiting again. */
const refusingLock = (lock: PushLock): PushLock => ({
  take: async (holder, action, write) => {
    const answer = await lock.take(holder, action, write);
    if (answer === 'locked') {
      throw new NamedRefusal('push-locked', 'another writer held the default-branch push lock for the whole wait. Nothing was pushed; re-run this once the lock is free.');
    }
    return answer;
  },
  release: (holder) => lock.release(holder),
});

/**
 * Admits a plan into the running sprint and pushes the write to the default branch.
 *
 * Under `PLOT_UNATTENDED=1` it refuses `auto-admit-off` before it reads a plan
 * while the `Auto-admit` switch is off, read from `fleet-controls.json` first
 * and the `## Plot Config` key second. It decides on `origin/<default>`, so a
 * refusal cuts no worktree, then books in a disposable worktree, decides again
 * there, and pushes under the push lock. A rejected push re-cuts from the new
 * `origin/<default>` and decides again. The caller's checkout is untouched.
 *
 * @param ctx - the ports and paths.
 * @param args - the sprint, the plan and the PR.
 * @param write - where `step:` and `summary:` lines go.
 * @param env - the process environment; only `PLOT_UNATTENDED` is read.
 * @returns `admitted` with the summary line, or `refused` with its reason and detail.
 */
export const admitAt = async (
  ctx: AdmitContext,
  args: AdmitArgs,
  write: Printer,
  env: NodeJS.ProcessEnv = process.env,
): Promise<AdmitOutcome> => {
  try {
    return await performAdmit(ctx, args, write, env);
  } catch (err) {
    if (err instanceof NamedRefusal) return { outcome: 'refused', reason: err.reason, detail: err.message };
    if (err instanceof Refused) return { outcome: 'refused', reason: 'failed', detail: err.message };
    throw err;
  }
};

const performAdmit = async (ctx: AdmitContext, args: AdmitArgs, write: Printer, env: NodeJS.ProcessEnv): Promise<AdmitOutcome> => {
  const mainRootRead = await ctx.trees.mainRoot(ctx.repoRoot);
  const mainRoot = mainRootRead.ok ? mainRootRead.value : ctx.repoRoot;
  if (env.PLOT_UNATTENDED === '1' && !autoAdmitOn({ repoRoot: mainRoot, scriptsDir: ctx.scriptDir })) {
    throw new NamedRefusal('auto-admit-off', `the Auto-admit switch is off, and this process runs under PLOT_UNATTENDED=1. Nothing was read or written.`);
  }

  const inputs: AdmitInputs = {
    args,
    planDir: `${(await configured(ctx.scripts, 'Plan directory', 'docs/plans/')).replace(/\/+$/, '')}/`,
    sprintDir: `${(await configured(ctx.scripts, 'Sprint directory', 'docs/sprints/')).replace(/\/+$/, '')}/`,
    prefixes: parseBranchPrefixes(await configured(ctx.scripts, 'Branch prefixes', '')),
    record: await ticketRecordFile(mainRoot).read(args.pr),
    date: localDate(),
  };

  const local = await ctx.trees.originHead(ctx.repoRoot);
  const hosted = local.ok && local.value.trim() !== '' ? null : await ctx.scripts.host(['default-branch']);
  const main = local.ok && local.value.trim() !== '' ? local.value.trim() : (hosted?.ok && hosted.value.trim() !== '' ? hosted.value.trim() : 'main');
  const fetched = await ctx.trees.fetch(ctx.repoRoot, main);
  if (!fetched.ok) throw new NamedRefusal('unaskable', `git fetch origin ${main} failed. Nothing was written.`);

  const first = await decideAdmission(originReader(ctx.refs, `origin/${main}`), inputs);
  write(`step: admit ${args.slug} to Should of ${args.sprint} — finding on #${args.pr} of [${first.item}]\n`);

  const userName = await ctx.trees.userName(ctx.repoRoot);
  const who = (userName.ok ? userName.value.trim() : '') || 'plot';
  const deskReading = { configured: await configured(ctx.scripts, 'Worktree root', ''), repoRoot: mainRoot };
  const placement = deskRootPlacement(deskReading);
  if (placement.excludeLine) await ctx.trees.excludePath(mainRoot, placement.excludeLine);
  const tmpwt = path.join(deskRoot(deskReading), `.plot-admit-${args.slug}.${process.pid}`);
  const bookbr = `plot/admit-${args.slug}`;

  const added = await cutBooking(ctx, tmpwt, bookbr, main, 'add');
  if (!added.ok) {
    throw new NamedRefusal('failed', `could not prepare a booking worktree at ${tmpwt}. Check: git fetch origin ${main} && git worktree list. Nothing was written.`);
  }
  // The receipt names the one process that may write the admission line; it
  // clears a repair commit of that line in this run and is spent in `finally`,
  // so no receipt outlives the run, landed, refused or thrown.
  const receipt = { key: admittedReceiptKey(first.sprintFile, args.slug), value: `${ADMITTED_FIELD_PREFIX}${args.slug}` };
  try {
    const reapply = async (wt: string): Promise<void> => {
      const admission = await decideAdmission(worktreeReader(ctx.planStore, wt), inputs);
      const planWritten = await ctx.planStore.writeText(path.join(wt, admission.planFile), admission.planText);
      const sprintWritten = await ctx.planStore.writeText(path.join(wt, admission.sprintFile), admission.sprintText);
      if (!planWritten.ok || !sprintWritten.ok) throw new NamedRefusal('failed', `could not write the admission in ${wt}. Nothing was pushed.`);
      const staged = await ctx.trees.stage(wt, [admission.planFile, admission.sprintFile]);
      if (!staged.ok) throw new NamedRefusal('failed', `could not stage the admission in ${wt}. Nothing was pushed.`);
    };
    await reapply(tmpwt);
    const steps: string[] = [];
    const recording: Printer = (s) => {
      for (const line of s.split('\n')) if (line.startsWith('step:')) steps.push(line);
      write(s);
    };
    recordStateReceipt(ctx.repoRoot, receipt.key, receipt.value);
    const landed = await commitAndPush(
      { ...ctx, lock: refusingLock(ctx.lock ?? realLockFor(ctx.scripts, env)) },
      tmpwt,
      bookbr,
      main,
      who,
      `plot: admit ${args.slug} to ${args.sprint}`,
      'admission',
      `nothing to commit — ${args.slug} is already admitted to ${args.sprint} on ${main}`,
      reapply,
      recording,
    );
    if ('rejected' in landed) {
      throw new NamedRefusal('push-refused', `the admission did not reach ${main}. Nothing was pushed.\n  ${steps.join('\n  ')}`);
    }
    const summary = `summary: outcome=admit tier=should push=${landed.pushed}`;
    write(`${summary}\n`);
    return { outcome: 'admitted', summary };
  } finally {
    await stateReceiptsFile(ctx.repoRoot, gitBlobOid).spend(receipt.key, receipt.value);
    await ctx.trees.removeWithBranch(tmpwt, bookbr);
  }
};

/** The `admit` verb: real adapters, then {@link admitAt}. */
const runAdmit = async (args: AdmitArgs, cwd: string, scriptDir: string, write: Printer, warn: Printer): Promise<number> => {
  const probe = await refsGit({ repoRoot: cwd, scriptDir }).repoRoot();
  if (!probe.ok) {
    warn("plot-sprint-member: not a git repository — run this from inside the checkout\n");
    return 1;
  }
  const context = { repoRoot: probe.value, scriptDir };
  const answer = await admitAt(
    { ...context, planStore: planStoreShell(context), refs: refsGit(context), scripts: scriptsShell(context), trees: treesGit(context) },
    args,
    write,
  );
  if (answer.outcome === 'admitted') return 0;
  warn(`${answer.reason}\t${answer.detail}\n`);
  return 1;
};

// Runs only when launched as a program; a test imports `run` without starting it.
if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  const scriptDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  void endEntry(await run(process.argv.slice(2), process.cwd(), scriptDir));
}
