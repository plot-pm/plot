// THROUGH THE NARROW PATHS, not the package roots, so the bundle carries the
// two adapters and the one rule it uses.
import { refsGit } from '@plot-pm/domain/adapters/refs/refs-git';
import { scriptsShell } from '@plot-pm/domain/adapters/scripts/scripts-shell';
import { boundedRunProcess } from '@plot-pm/domain/adapters/bounded-run/bounded-run-process';
import { processesShell } from '@plot-pm/domain/adapters/processes/processes-shell';
import {
  baseCandidateBranches,
  baseLine,
  baseRefusal,
  localChecksBase,
  type BaseCandidate,
  type LocalChecksBase,
  type LocalChecksBaseRefusal,
} from '@plot-pm/domain/rules/local-checks-base';
import { failedCheck, printedCommands } from '@plot-pm/domain/rules/local-checks-run';
import {
  DEFAULT_LOCAL_CHECKS_LIMIT,
  ESTATE_CORPUS_READERS,
  candidateTests,
  ciSelection,
  corpusGlobs,
  corpusReadersCommand,
  definitionOfDoneChecks,
  entryInputs,
  globRoot,
  globToRegExp,
  launcherBundles,
  LOCK_FILES,
  localChecks,
  packageManager,
  parseList,
  parseBundleInputs,
  parseLocalChecks,
  planOnlyChange,
  planOnlyChecks,
  planOnlyReaders,
  testsNaming,
  type BundleInputs,
  type DefinitionOfDoneAnswer,
  type LauncherMap,
  type LocalChecksAnswer,
  type ScriptFile,
  type TestFile,
} from '@plot-pm/domain/rules/local-checks';
import { ciSuiteRefusal } from '@plot-pm/domain/rules/ci-suite';
import { pushSelectionBase } from '@plot-pm/domain/rules/push-selection-base';
import { DEFAULT_RELEASE_DIR } from '@plot-pm/domain/rules/state-sync';
import { endEntry } from '@plot-pm/domain/adapters/entry-exit';
import { BOARD_BUNDLE_ENTRIES } from '../../contract/bundles.generated.ts';
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

/**
 * The checks a branch's change needs — `localChecks` reached without HTTP, for
 * an agent before it pushes.
 *
 * ```
 * node <plot scripts>/board/plot-local-checks.mjs
 * node --test test/reconcile/reap.test.ts
 * pnpm --filter @plot-pm/domain exec tsc --noEmit
 * # CI runs these: skills/plot/scripts/plot-dispatch.sh is named by 69 test files
 * # untested here, CI runs it: docs/plans/x.md
 * # CI suites: pnpm run test:contracts; pnpm run test:board
 * summary: commands=2 tests=1 over_limit=1 untested=1
 * ```
 *
 * It runs in the current directory's repository and reads the branch's changes
 * against the default branch plus the working tree, the `Local checks`,
 * `Local checks limit` and `CI suites` config keys, and the `-merge` attribute
 * for each changed path. One command goes out per line, then the report as
 * `#` lines, then a `summary:` line. Exit 0 always; 2 outside a git repository.
 * An untracked file is not a changed path: the working-tree changes are read
 * without the paths `Refs.untrackedPaths` lists. Where that reading fails, a
 * warning goes to stderr and every working-tree change counts.
 *
 * Where `Local checks` declares no check and the change is neither plan-only
 * nor empty, the commands come from the `Definition of Done` key instead, as
 * `definitionOfDoneChecks` answers it over the root `package.json` scripts and
 * the manager `packageManager` reads from its `packageManager` field and the
 * root lock files. After the base line come
 * `# Definition of Done: <n> command(s), no Local checks key`, one
 * `# not run: …` line per entry `package.json` does not define, the commands,
 * and the report, where one
 * `# the Definition of Done commands above cover <n> changed path(s)` line
 * replaces the `# untested here` lines when at least one command prints.
 *
 * A plan-only change (`planOnlyChange`: every changed path under the plan,
 * sprint, story or panel directories) selects no test file by name. It runs
 * the declared checks whose command holds no `{tests}` (`planOnlyChecks`) and
 * the estate readers `planOnlyReaders` names: the contract readers through
 * the declared `{tests}` checks, and the corpus readers present in the
 * repository through `corpusReadersCommand`. It prints the line
 * `# plan-only change: CI runs gates and the estate readers` first, or
 * `# plan-only change: CI runs gates only` where it names no reader, then the
 * commands and the report.
 *
 * The changes are read against the branch's base, which `localChecksBase`
 * chooses: the `--base` argument, as `<branch>` or `origin/<branch>` where
 * `origin` holds the branch, else as the commit it resolves to, and exit 2
 * naming the accepted forms where it resolves to none; else whichever of `origin/<default>` and
 * every `origin/sprint/*` HEAD sits the fewest commits past, a tie going to
 * the default branch. The first output line names the base and the reason,
 * unless the fallback line below precedes it.
 * No host is asked.
 *
 * A changed path selects the tests that name every bundle holding it, as the
 * bundle input map `packages/board/dist/bundle-inputs.json` lists them; the
 * board build writes the map. Where the map is missing or does not parse, the
 * selection reads the bundle entry pairs instead, and a `# bundle inputs:`
 * line naming that fallback comes first, before the base line; with `--ci` it
 * goes to stderr, so standard output stays one line of JSON.
 *
 * `--run` runs each printed command through `bash -c`, in order, and stops at
 * the first failure: it prints the command and the last 80 lines of its output
 * and exits 1. A pass exits 0.
 *
 * `--files <path>` reads the changed paths from that file, one per line, instead
 * of the branch and the working tree.
 *
 * `--ci` prints the `ciSelection` answer as one line of JSON instead, for a CI
 * job to write as its outputs: `suites`, `checks` (each `suite`, `command`,
 * `tests`, `always`), `tests`, `corpus`, `untested`, `estateTests`,
 * `planDataOnly`, `planOnly` and `planOnlyReaders`. It reads the
 * `Plan directory` and `Sprint directory` keys for the corpus globs, and
 * those two with `Active index` and `Delivered index` for `planDataOnly`. It
 * combines with `--files`.
 *
 * `--corpus <glob>`, with `--ci`, names the corpus tier's files, such as
 * `packages/domain/corpus/**`. A changed path one of them names selects the
 * tier. Without it, only plan data selects the tier. Any other argument exits 2.
 *
 * `--push-base <green.json> <first-parent.txt>` asks `pushSelectionBase` and
 * prints `base=<sha>` or `every=<reason>`. `green.json` holds the Actions API
 * answer for the newest successful `CI` push run on `main`
 * (`{"workflow_runs":[{"head_sha":…}]}`); a missing or unparseable file reads
 * as a failed call, and an empty `workflow_runs` as no green run.
 * `first-parent.txt` holds `git rev-list --first-parent -n 50 HEAD`, one SHA
 * per line; an unreadable file reads as an empty line. It reads no repository
 * and exits 0.
 */

/** The bundle input map the board build writes, relative to the repository root. */
export const BUNDLE_INPUTS_FILE = 'packages/board/dist/bundle-inputs.json';

/**
 * Reads the bundle input map, or falls back to the bundle entry pairs.
 *
 * @param repoRoot - the repository root.
 * @returns the map, and `null` as `fallback`; or the entry pairs as a map, and
 *   the line naming the fallback, where the file is missing or does not parse.
 */
export const readBundleInputs = (repoRoot: string): { bundles: readonly BundleInputs[]; fallback: string | null } => {
  const text = readOrNull(path.join(repoRoot, BUNDLE_INPUTS_FILE));
  const rows = parseBundleInputs(text);
  if (rows !== null) return { bundles: rows, fallback: null };
  const reason = text === null ? 'missing' : 'unparseable';
  return {
    bundles: entryInputs(BOARD_BUNDLE_ENTRIES),
    fallback: `# bundle inputs: ${BUNDLE_INPUTS_FILE} is ${reason}; selecting by bundle entry sources (BOARD_BUNDLE_ENTRIES) — run pnpm build:board for the full map`,
  };
};

/** The directory whose shell files are read as launchers, relative to the repository root. */
export const LAUNCHER_ROOT = 'skills';

/**
 * Reads the launchers of each bundle from the shell files tracked at `HEAD`
 * under {@link LAUNCHER_ROOT}, plus the changed `.sh` paths under it. A file
 * that cannot be read is left out, and a listing that fails reads no file, so
 * the map holds fewer launchers and the selection continues.
 *
 * @param refs - the git adapter.
 * @param repoRoot - the repository root.
 * @param changed - the changed paths.
 * @returns the launcher map.
 */
export const readLaunchers = async (
  refs: Pick<ReturnType<typeof refsGit>, 'listBlobs'>,
  repoRoot: string,
  changed: readonly string[],
): Promise<LauncherMap> => {
  const blobs = await refs.listBlobs('HEAD', LAUNCHER_ROOT);
  const paths = [...(blobs.ok ? blobs.value.map((blob) => blob.path) : []), ...changed].filter(
    (file) => file.startsWith(`${LAUNCHER_ROOT}/`) && file.endsWith('.sh'),
  );
  const scripts = [...new Set(paths)].flatMap((file): ScriptFile[] => {
    try {
      return [{ path: file, text: readFileSync(path.join(repoRoot, file), 'utf8') }];
    } catch {
      return [];
    }
  });
  return launcherBundles(scripts);
};

/** The exit codes the caller reads. */
export const EXIT = {
  /** The answer was written. */
  ok: 0,
  /** The current directory is not inside a git repository. */
  notRepository: 2,
  /** `--ci-suite-refusal`: the command runs a suite only CI runs. */
  refused: 3,
  /** `--run`: a printed command failed. */
  failed: 1,
  /** An argument this command does not know, or `--files` without a readable path. */
  usage: 2,
} as const;

/**
 * Renders the answer.
 *
 * @param answer - what `localChecks` answered.
 * @param ciSuites - the `CI suites` entries.
 * @param cover - a line that replaces the `# untested here` lines, or `null`.
 * @returns the lines to print.
 */
export const render = (answer: LocalChecksAnswer, ciSuites: readonly string[], cover: string | null = null): string => {
  const lines = [...answer.commands];
  for (const entry of answer.overLimit) {
    lines.push(`# CI runs these: ${entry.path} is named by ${entry.count} test files`);
  }
  if (cover !== null) lines.push(cover);
  else for (const entry of answer.untested) lines.push(`# untested here, CI runs it: ${entry}`);
  if (ciSuites.length > 0) lines.push(`# CI suites: ${ciSuites.join('; ')}`);
  lines.push(
    `summary: commands=${answer.commands.length} tests=${answer.tests.length} over_limit=${answer.overLimit.length} untested=${answer.untested.length}`,
  );
  return `${lines.join('\n')}\n`;
};

/**
 * One path as git prints it, unquoted: the outer `"…"` removed and the C-style
 * escapes (`\NNN` octal bytes, `\"`, `\\`, `\t`, `\n` and the other
 * single-letter escapes) decoded, the bytes read as UTF-8. A path with no
 * escape is returned as given.
 *
 * @param file - the path from `git status --porcelain` or `git ls-files`.
 * @returns the path's name on disk.
 */
export const unquotedPath = (file: string): string => {
  const inner = /^"(.*)"$/.exec(file)?.[1] ?? file;
  if (!inner.includes('\\')) return inner;
  const escapes: Record<string, number> = { a: 7, b: 8, t: 9, n: 10, v: 11, f: 12, r: 13, '"': 34, '\\': 92 };
  const raw = Buffer.from(inner, 'utf8');
  const bytes: number[] = [];
  for (let i = 0; i < raw.length; i += 1) {
    const octal = raw[i] === 92 ? /^[0-3][0-7]{2}/.exec(raw.subarray(i + 1, i + 4).toString('latin1')) : null;
    const letter = raw[i] === 92 && i + 1 < raw.length ? escapes[String.fromCharCode(raw[i + 1] ?? 0)] : undefined;
    if (octal !== null) {
      bytes.push(Number.parseInt(octal[0], 8));
      i += 3;
    } else if (letter !== undefined) {
      bytes.push(letter);
      i += 1;
    } else bytes.push(raw[i] ?? 0);
  }
  return Buffer.from(bytes).toString('utf8');
};

/**
 * Removes the untracked paths from the working-tree changes, comparing both
 * readings unquoted by {@link unquotedPath}.
 *
 * @param working - the paths `Refs.workingChanges` answered.
 * @param untracked - the paths `Refs.untrackedPaths` answered.
 * @returns the working-tree changes that are tracked or staged, as given.
 */
export const trackedChanges = (working: readonly string[], untracked: readonly string[]): string[] => {
  const drop = new Set(untracked.map(unquotedPath));
  return working.filter((file) => !drop.has(unquotedPath(file)));
};

/**
 * Reads the `Definition of Done` key, the root `package.json` and the root
 * lock-file names, and asks {@link definitionOfDoneChecks}.
 *
 * @param scripts - the config reader.
 * @param repoRoot - the repository root.
 * @returns the answer, or `null` where the key names no entry.
 */
const readDefinitionOfDone = async (
  scripts: ReturnType<typeof scriptsShell>,
  repoRoot: string,
): Promise<DefinitionOfDoneAnswer | null> => {
  const raw = await scripts.config('Definition of Done', '');
  const pkg = packageJsonReading(readOrNull(path.join(repoRoot, 'package.json')));
  const locks = LOCK_FILES.map(([file]) => file).filter((file) => existsSync(path.join(repoRoot, file)));
  const answer = definitionOfDoneChecks(raw.ok ? raw.value : '', pkg.scripts, packageManager(pkg.field, locks));
  return answer.commands.length + answer.notRun.length === 0 ? null : answer;
};

/**
 * Reads the script names and the `packageManager` field from a `package.json` text.
 *
 * @param text - the file's text, or `null` where it could not be read.
 * @returns the script names, `null` where the text is missing or is not a JSON
 *   object; and the field, `null` where it is absent or not a string.
 */
export const packageJsonReading = (text: string | null): { scripts: string[] | null; field: string | null } => {
  if (text === null) return { scripts: null, field: null };
  try {
    const parsed: unknown = JSON.parse(text);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return { scripts: null, field: null };
    const { scripts, packageManager: field } = parsed as { scripts?: unknown; packageManager?: unknown };
    return {
      scripts: typeof scripts === 'object' && scripts !== null && !Array.isArray(scripts) ? Object.keys(scripts) : [],
      field: typeof field === 'string' ? field : null,
    };
  } catch {
    return { scripts: null, field: null };
  }
};

/** The first line of the report for a plan-only change with no estate reader. */
export const PLAN_ONLY_LINE = '# plan-only change: CI runs gates only';

/** The first line of the report for a plan-only change that runs the estate readers. */
export const PLAN_ONLY_READERS_LINE = '# plan-only change: CI runs gates and the estate readers';

/**
 * Reads the text of each file the rule may map a changed path to: the tracked
 * files at `HEAD` under each placeholder check's glob root, plus the changed
 * paths, as {@link candidateTests} keeps them. A file that cannot be read,
 * such as a deleted one, is left out.
 *
 * @param refs - the git adapter.
 * @param repoRoot - the repository root.
 * @param checks - the declared checks.
 * @param changed - the changed paths.
 * @returns the test files with their text.
 */
const readTests = async (
  refs: ReturnType<typeof refsGit>,
  repoRoot: string,
  checks: ReturnType<typeof parseLocalChecks>,
  changed: readonly string[],
): Promise<TestFile[]> => {
  const roots = [
    ...new Set(
      checks
        .filter((check) => check.command.includes('{tests}') || check.command.includes('{changed}'))
        .map((check) => globRoot(check.glob)),
    ),
  ];
  const listed = await Promise.all((roots.includes('.') ? ['.'] : roots).map((root) => refs.listBlobs('HEAD', root)));
  const paths = [...listed.flatMap((blobs) => (blobs.ok ? blobs.value.map((blob) => blob.path) : [])), ...changed];
  return candidateTests(paths, checks).flatMap((file) => {
    try {
      return [{ path: file, text: readFileSync(path.join(repoRoot, file), 'utf8') }];
    } catch {
      return [];
    }
  });
};

/**
 * Reads the text of the corpus tier's files: the tracked files at `HEAD` under
 * the glob, plus the changed paths under it. A file that cannot be read is
 * left out.
 *
 * @param refs - the git adapter.
 * @param repoRoot - the repository root.
 * @param glob - the corpus glob.
 * @param changed - the changed paths.
 * @returns the corpus files with their text.
 */
const readCorpus = async (
  refs: ReturnType<typeof refsGit>,
  repoRoot: string,
  glob: string,
  changed: readonly string[],
): Promise<TestFile[]> => {
  const pattern = globToRegExp(glob);
  const blobs = await refs.listBlobs('HEAD', globRoot(glob));
  const paths = [...(blobs.ok ? blobs.value.map((blob) => blob.path) : []), ...changed];
  return [...new Set(paths)]
    .filter((file) => pattern.test(file))
    .sort()
    .flatMap((file) => {
      try {
        return [{ path: file, text: readFileSync(path.join(repoRoot, file), 'utf8') }];
      } catch {
        return [];
      }
    });
};

/**
 * Reads the branch and the config, asks the rule, and prints the answer.
 *
 * @param cwd - a directory inside the repository.
 * @param scriptDir - the directory holding `plot-*.sh`.
 * @param write - where the answer goes.
 * @param warn - where an error goes.
 * @param filesFrom - a file listing the changed paths, one per line; when given,
 *   it replaces the branch and working-tree reading.
 * @param ci - true prints the CI selection as JSON instead of the commands.
 * @param corpusGlob - with `ci`, the glob naming the corpus tier's files.
 * @param base - the `--base` branch, or `null` to resolve it from the branch's plan.
 * @param runChecks - true runs the printed commands and stops at the first failure.
 * @returns the process exit code.
 */
export const run = async (
  cwd: string,
  scriptDir: string,
  write: (s: string) => void = (s) => process.stdout.write(s),
  warn: (s: string) => void = (s) => process.stderr.write(s),
  filesFrom: string | null = null,
  ci = false,
  corpusGlob: string | null = null,
  base: string | null = null,
  runChecks = false,
): Promise<number> => {
  let listed: string[] | null = null;
  if (filesFrom !== null) {
    try {
      listed = readFileSync(filesFrom, 'utf8')
        .split('\n')
        .map((line) => line.trim())
        .filter((line) => line !== '');
    } catch {
      warn(`plot-local-checks: cannot read the file list ${filesFrom}\n`);
      return EXIT.usage;
    }
  }
  const probe = await refsGit({ repoRoot: cwd, scriptDir }).repoRoot();
  if (!probe.ok) {
    warn('plot-local-checks: not inside a git repository\n');
    return EXIT.notRepository;
  }
  let repoRoot = probe.value;
  try {
    repoRoot = realpathSync(probe.value);
  } catch {
    /* the root may be gone mid-run; fill still has a value to join against */
  }
  const context = { repoRoot, scriptDir };
  const refs = refsGit(context);
  const scripts = scriptsShell(context);

  const resolved = listed === null ? await resolveBase(refs, base) : null;
  if (resolved !== null && 'refused' in resolved.base) {
    warn(baseRefusal(resolved.base.refused));
    return EXIT.usage;
  }
  const chosen = resolved === null || 'refused' in resolved.base ? null : { base: resolved.base, candidates: resolved.candidates };
  const against = chosen?.base.base;

  const reachesTree = listed === null && !ci;
  const [committed, working, untracked, rawChecks, rawLimit, rawSuites, rawPlans, rawSprints] = await Promise.all([
    listed === null ? refs.changedFiles('HEAD', against) : Promise.resolve({ ok: true as const, value: [] as string[] }),
    listed === null ? refs.workingChanges() : Promise.resolve({ ok: true as const, value: [] as string[] }),
    reachesTree ? refs.untrackedPaths(null) : Promise.resolve({ ok: true as const, value: [] as readonly string[] }),
    scripts.config('Local checks', ''),
    scripts.config('Local checks limit', String(DEFAULT_LOCAL_CHECKS_LIMIT)),
    scripts.config('CI suites', ''),
    scripts.config('Plan directory', 'docs/plans/'),
    scripts.config('Sprint directory', 'docs/sprints/'),
  ]);
  const [rawActive, rawDelivered] = ci
    ? await Promise.all([scripts.config('Active index', 'docs/plans/active/'), scripts.config('Delivered index', 'docs/plans/delivered/')])
    : [null, null];
  if (listed === null && !committed.ok) warn(`plot-local-checks: could not read the branch against ${against ?? 'its base'}; reading the working tree only\n`);

  if (reachesTree && !untracked.ok) warn('plot-local-checks: could not read the untracked files; counting every working-tree change\n');
  const workingPaths = working.ok ? (untracked.ok ? trackedChanges(working.value, untracked.value) : working.value) : [];
  const changed = listed ?? [...new Set([...(committed.ok ? committed.value : []), ...workingPaths])];
  const checks = parseLocalChecks(rawChecks.ok ? rawChecks.value.trim() : '');
  const limit = Number.parseInt(rawLimit.ok ? rawLimit.value.trim() : '', 10);

  const unset = await refs.mergeUnset(changed);
  const generated = unset.ok ? unset.value : [];
  const generatedSet = new Set(generated);
  const tests = await readTests(refs, repoRoot, checks, changed);

  const corpus = corpusGlobs(rawPlans.ok ? rawPlans.value : '', rawSprints.ok ? rawSprints.value : '');
  const { bundles, fallback } = readBundleInputs(repoRoot);
  const launchers = await readLaunchers(refs, repoRoot, changed);

  if (ci) {
    const selection = ciSelection({
      changed,
      generated,
      checks,
      tests,
      corpus,
      corpusFiles: corpusGlob === null ? [] : await readCorpus(refs, repoRoot, corpusGlob, changed),
      sync: {
        planDir: rawPlans.ok ? rawPlans.value : 'docs/plans/',
        activeIndex: rawActive?.ok ? rawActive.value : 'docs/plans/active/',
        deliveredIndex: rawDelivered?.ok ? rawDelivered.value : 'docs/plans/delivered/',
        sprintDir: rawSprints.ok ? rawSprints.value : 'docs/sprints/',
        releaseDir: DEFAULT_RELEASE_DIR,
      },
      root: repoRoot,
      bundles,
      launchers,
    });
    if (fallback !== null) warn(`${fallback}\n`);
    write(`${JSON.stringify(selection)}\n`);
    return EXIT.ok;
  }

  const ciSuites = parseList(rawSuites.ok ? rawSuites.value.trim() : '');
  const dirs = {
    planDir: rawPlans.ok ? rawPlans.value : 'docs/plans/',
    sprintDir: rawSprints.ok ? rawSprints.value : 'docs/sprints/',
  };
  const planOnly = planOnlyChange(changed, generated, dirs);
  const readers = planOnlyReaders(
    planOnly,
    changed.filter((file) => !generatedSet.has(file)),
    dirs,
    tests,
    ESTATE_CORPUS_READERS.filter((file) => existsSync(path.join(repoRoot, file))).map((file) => ({ path: file, text: '' })),
  );
  const data = corpus.map(globToRegExp);
  const references = testsNaming(
    changed.filter((file) => !generatedSet.has(file) && !data.some((pattern) => pattern.test(file))),
    tests,
  );

  const answer = localChecks({
    changed,
    generated,
    references: planOnly ? new Map() : references,
    corpus,
    tests: planOnly ? [] : tests,
    bundles: planOnly ? [] : bundles,
    launchers,
    checks: planOnly ? planOnlyChecks(checks) : checks,
    limit: Number.isFinite(limit) && limit >= 0 ? limit : DEFAULT_LOCAL_CHECKS_LIMIT,
    root: repoRoot,
  });
  // The contract readers run through the declared `{tests}` checks, each
  // reader standing as its own changed path; the corpus readers through
  // CI's corpus command.
  const contractAnswer = localChecks({
    changed: readers.contracts,
    generated: [],
    references: new Map(),
    tests: [],
    checks: checks.filter((check) => check.command.includes('{tests}')),
    limit: Number.POSITIVE_INFINITY,
    root: repoRoot,
  });
  const corpusCommand = corpusReadersCommand(readers.corpus);
  const withReaders: LocalChecksAnswer = {
    ...answer,
    commands: [...new Set([...answer.commands, ...contractAnswer.commands, ...(corpusCommand === null ? [] : [corpusCommand])])],
    tests: [...new Set([...answer.tests, ...contractAnswer.tests, ...readers.corpus])].sort(),
  };
  const readersRun = readers.contracts.length > 0 || readers.corpus.length > 0;
  const done = checks.length === 0 && !planOnly && answer.untested.length > 0 ? await readDefinitionOfDone(scripts, repoRoot) : null;
  const doneLines =
    done === null
      ? ''
      : [
          `# Definition of Done: ${done.commands.length} command(s), no Local checks key`,
          ...done.notRun.map((entry) => `# not run: the Definition of Done names ${entry}, which package.json does not define`),
        ].join('\n') + '\n';
  const reported: LocalChecksAnswer = done === null ? withReaders : { ...withReaders, commands: [...done.commands] };
  const cover =
    done !== null && done.commands.length > 0 ? `# the Definition of Done commands above cover ${answer.untested.length} changed path(s)` : null;
  const output = `${planOnly ? `${readersRun ? PLAN_ONLY_READERS_LINE : PLAN_ONLY_LINE}\n` : ''}${doneLines}${render(reported, ciSuites, cover)}`;
  const head = [...(fallback === null ? [] : [fallback]), ...(chosen === null ? [] : [baseLine(chosen.base, chosen.candidates)])];
  write(`${head.map((line) => `${line}\n`).join('')}${output}`);
  return runChecks ? runPrinted(context, printedCommands(output), write) : EXIT.ok;
};

/**
 * Reads what {@link localChecksBase} decides from, and asks it.
 *
 * @param refs - the git adapter.
 * @param flag - the `--base` argument, or `null`.
 * @returns the chosen base, or the refusal of the `--base` argument, and the counts it compared.
 */
const resolveBase = async (
  refs: ReturnType<typeof refsGit>,
  flag: string | null,
): Promise<{ base: LocalChecksBase | LocalChecksBaseRefusal; candidates: readonly BaseCandidate[] }> => {
  const [main, remote] = await Promise.all([refs.defaultBranch(), refs.listBranches(true)]);
  const defaultBranch = main.ok ? main.value : 'main';
  const remoteBranches = remote.ok ? remote.value : [];
  if (flag !== null) {
    // `^{commit}` peels a tag and refuses a tree, so the answer is always a commit's full id.
    const object = await refs.resolve(`${flag.trim()}^{commit}`);
    return {
      base: localChecksBase({ flag, flagObject: object.ok ? object.value : null, manifestBase: null, defaultBranch, remoteBranches, candidates: [] }),
      candidates: [],
    };
  }
  const candidates: BaseCandidate[] = await Promise.all(
    baseCandidateBranches(defaultBranch, remoteBranches).map(async (branch) => {
      const ahead = await refs.countAhead(`origin/${branch}`);
      return { branch, ahead: ahead.ok ? ahead.value : null };
    }),
  );
  return { base: localChecksBase({ flag: null, flagObject: null, manifestBase: null, defaultBranch, remoteBranches, candidates }), candidates };
};

/**
 * Runs the printed commands in order and stops at the first failure.
 *
 * @param context - the repository root, where each command runs, and the script directory.
 * @param commands - the printed commands.
 * @param write - where progress and the failure go.
 * @returns 0 when every command passed, 1 at the first that did not.
 */
const runPrinted = async (context: { repoRoot: string; scriptDir: string }, commands: readonly string[], write: (s: string) => void): Promise<number> => {
  const boundedRun = boundedRunProcess(processesShell(context));
  const dir = mkdtempSync(path.join(os.tmpdir(), 'plot-local-checks-run-'));
  const outFile = path.join(dir, 'out');
  try {
    for (const command of commands) {
      writeFileSync(outFile, '');
      write(`run: ${command}\n`);
      const ran = await boundedRun.run('bash', ['-c', command], { cwd: context.repoRoot, boundSeconds: 0, outFile });
      if (!ran.ok || ran.value.status !== 0) {
        const failure = failedCheck(command, readFileSync(outFile, 'utf8'));
        write(`FAILED: ${command}\n${failure.passed ? '' : failure.tail}\n`);
        return EXIT.failed;
      }
    }
    write(`passed: ${commands.length} commands\n`);
    return EXIT.ok;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

/**
 * Answers `--ci-suite-refusal`: whether the command on stdin runs a suite the
 * project's `CI suites` key leaves to CI. `plot-controller-gate.sh` asks it for
 * an unattended agent at a fleet desk.
 *
 * @param cwd - a directory inside the repository.
 * @param scriptDir - the directory holding `plot-*.sh`.
 * @param command - the command line.
 * @param write - where the refusal goes.
 * @returns `refused` when the command runs a listed suite, `ok` otherwise.
 */
export const refuse = async (
  cwd: string,
  scriptDir: string,
  command: string,
  write: (s: string) => void = (s) => process.stdout.write(s),
): Promise<number> => {
  const raw = await scriptsShell({ repoRoot: cwd, scriptDir }).config('CI suites', '');
  const refusal = ciSuiteRefusal(command, parseList(raw.ok ? raw.value.trim() : ''));
  if (refusal === null) return EXIT.ok;
  const checks = path.join(scriptDir, 'board', 'plot-local-checks.mjs');
  write(
    [
      `plot-controller-gate: \`${refusal.suite}\` is a CI suite, and CI runs it on every pull request.`,
      '',
      '  Run the checks your change touches instead:',
      `      node ${checks}`,
      '  and run what it prints. A failure CI finds comes back to you as a correction.',
      '',
      '  The suites only CI runs are listed in the `CI suites` key of this repository\'s Plot Config.',
      '',
    ].join('\n'),
  );
  return EXIT.refused;
};

/**
 * Reads the green head from the Actions API answer.
 *
 * @param text - the file's text, or `null` where it could not be read.
 * @returns the head SHA, `''` for an empty run list, `null` for a failed call.
 */
export const greenHeadOf = (text: string | null): string | null => {
  if (text === null) return null;
  try {
    const parsed: unknown = JSON.parse(text);
    const runs = (parsed as { workflow_runs?: unknown }).workflow_runs;
    if (!Array.isArray(runs)) return null;
    if (runs.length === 0) return '';
    const head = (runs[0] as { head_sha?: unknown }).head_sha;
    return typeof head === 'string' ? head : null;
  } catch {
    return null;
  }
};

const readOrNull = (file: string): string | null => {
  try {
    return readFileSync(file, 'utf8');
  } catch {
    return null;
  }
};

/**
 * Answers `--push-base`: the base a `main` push run's selection diffs from.
 *
 * @param greenFile - the Actions API answer for the newest successful `CI` push run.
 * @param firstParentFile - the head's first-parent line, one SHA per line.
 * @param write - where the answer goes.
 * @returns {@link EXIT.ok}.
 */
export const pushBase = (greenFile: string, firstParentFile: string, write: (s: string) => void = (s) => process.stdout.write(s)): number => {
  const firstParent = (readOrNull(firstParentFile) ?? '')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '');
  const answer = pushSelectionBase({ greenHead: greenHeadOf(readOrNull(greenFile)), firstParent });
  write('base' in answer ? `base=${answer.base}\n` : `every=${answer.every}\n`);
  return EXIT.ok;
};

/** The arguments {@link run} takes from the command line. */
export interface Args {
  readonly ci: boolean;
  readonly files: string | null;
  readonly corpus: string | null;
  readonly base: string | null;
  readonly run: boolean;
}

/**
 * Reads the command line: `--ci`, `--files <path>`, `--base <branch>`, `--run`
 * and, with `--ci`, `--corpus <glob>`, each at most once. `--run` does not
 * combine with `--ci`.
 *
 * @param argv - the arguments after the script.
 * @returns the arguments, or the first one this command does not take.
 */
export const parseArgs = (argv: readonly string[]): Args | { readonly unknown: string } => {
  let ci = false;
  let files: string | null = null;
  let corpus: string | null = null;
  let base: string | null = null;
  let run = false;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const value = argv[i + 1];
    if (arg === '--ci' && !ci) ci = true;
    else if (arg === '--files' && files === null && value !== undefined) {
      files = value;
      i += 1;
    } else if (arg === '--base' && base === null && value !== undefined && value.trim() !== '') {
      base = value;
      i += 1;
    } else if (arg === '--run' && !run) run = true;
    else if (arg === '--corpus' && corpus === null && value !== undefined) {
      corpus = value;
      i += 1;
    } else return { unknown: arg };
  }
  if (corpus !== null && !ci) return { unknown: '--corpus' };
  if (run && ci) return { unknown: '--run' };
  return { ci, files, corpus, base, run };
};

// Only when RUN as plot-local-checks.mjs, never when imported — the gate bundle
// bundles this module and shares its `import.meta.url`. `pathToFileURL` on the realpath, because
// `import.meta.url` is realpath-resolved and `process.argv[1]` is not. The
// scripts sit one directory above the bundle, in a repository and under a
// plugin install alike.
if (
  process.argv[1] &&
  path.basename(process.argv[1]) === 'plot-local-checks.mjs' &&
  import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href
) {
  const scriptDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  if (process.argv[2] === '--ci-suite-refusal') {
    const chunks: Buffer[] = [];
    for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
    void endEntry(await refuse(process.cwd(), scriptDir, Buffer.concat(chunks).toString('utf8')));
  } else if (process.argv[2] === '--push-base') {
    const [green, firstParent, ...rest] = process.argv.slice(3);
    if (green === undefined || firstParent === undefined || rest.length > 0) {
      process.stderr.write('usage: plot-local-checks.mjs --push-base <green.json> <first-parent.txt>\n');
      void endEntry(EXIT.usage);
    } else {
      void endEntry(pushBase(green, firstParent));
    }
  } else {
    const parsed = parseArgs(process.argv.slice(2));
    if ('unknown' in parsed) {
      process.stderr.write(
        `plot-local-checks: unknown argument ${parsed.unknown}\nusage: plot-local-checks.mjs [--ci [--corpus <glob>]] [--files <path>] [--base <branch>] [--run]\n       plot-local-checks.mjs --push-base <green.json> <first-parent.txt>\n`,
      );
      void endEntry(EXIT.usage);
    } else {
      void endEntry(await run(process.cwd(), scriptDir, undefined, undefined, parsed.files, parsed.ci, parsed.corpus, parsed.base, parsed.run));
    }
  }
}
