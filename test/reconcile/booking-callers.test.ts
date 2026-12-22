// Every caller of `commitAndPush` is listed with the test that shows it decides
// on the plan text it writes onto, or with the issue that owns its fix.
//
// The rule is `[decision-book-on-the-text-written-onto]` in
// docs/plans/2026-12-19-adopt-formal-models.md, stated in CLAUDE.md under "A
// Booking Decides On The Text It Writes Onto". A grep cannot tell a caller that
// decides on the booked text from one that decides on the caller's checkout:
// the difference is what the answer flows into. So the author writes the list,
// and this test only proves the list is complete: it parses every `.ts` file
// under `packages/*/src`, finds each call of `commitAndPush`, and fails on a
// call the list does not name and on a list entry with no call behind it.
//
// A call is named by its file and its `noun` argument (`'approval'`,
// `'delivery'`, ...), which names the booking. Comments and strings that only
// mention the function are not calls: the TypeScript parser reads them as what
// they are.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

/** One caller of `commitAndPush`: a scenario test that shows it holds, or the issue that owns its fix. */
interface Caller {
  /** The source file, relative to the repository root. */
  readonly file: string;
  /** The literal `noun` argument of the call. */
  readonly noun: string;
  /** A test file, relative to the repository root, whose stale-checkout case refuses or keeps. */
  readonly scenario?: string;
  /** The `plot-pm/plot` issue number that owns the fix or the missing scenario test. */
  readonly ticket?: number;
}

/**
 * THE LIST. The table in the plan's `## Notes` holds the reading behind each
 * entry. A new caller gets an entry here before it merges: its scenario test,
 * or the issue that owns its fix.
 */
const CALLERS: readonly Caller[] = [
  { file: 'packages/board/src/server/entry/approve.ts', noun: 'approval', scenario: 'test/reconcile/approve-decides-on-the-booked-plan.test.ts' },
  { file: 'packages/board/src/server/entry/deliver.ts', noun: 'delivery', scenario: 'test/reconcile/deliver-checks-the-booked-plan.test.ts' },
  { file: 'packages/board/src/server/entry/deliver.ts', noun: 'release', scenario: 'test/reconcile/release-resolves-its-tag-on-the-booked-plan.test.ts' },
  { file: 'packages/board/src/server/entry/needs-design.ts', noun: 'design move', scenario: 'test/reconcile/needs-design-decides-on-the-booked-plan.test.ts' },
  { file: 'packages/board/src/server/entry/record-pr.ts', noun: 'PR record', scenario: 'test/reconcile/record-pr-decides-on-the-booked-plan.test.ts' },
  { file: 'packages/board/src/server/entry/release-finish.ts', noun: 'release', scenario: 'test/reconcile/release-finish-decides-on-the-booked-plan.test.ts' },
  { file: 'packages/board/src/server/entry/story-status-move.ts', noun: 'story status', scenario: 'test/reconcile/story-status-decides-on-the-booked-story.test.ts' },
  { file: 'packages/board/src/server/entry/supersession.ts', noun: 'supersession', scenario: 'test/reconcile/supersession-decides-on-the-booked-plan.test.ts' },
];

/** One call of `commitAndPush` found in the source tree. */
interface Site {
  readonly file: string;
  readonly line: number;
  /** The literal `noun` argument; null where the seventh argument is not a string literal. */
  readonly noun: string | null;
}

/** The `.ts` and `.tsx` files under `dir`, recursively; throws where a directory does not read. */
const sourceFiles = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(full);
    return entry.isFile() && /\.tsx?$/.test(entry.name) && !entry.name.endsWith('.d.ts') ? [full] : [];
  });

/** The calls of `commitAndPush` in one source text, as the TypeScript parser reads them. */
const callsIn = (file: string, text: string): Site[] => {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const found: Site[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'commitAndPush') {
      const noun = node.arguments[6];
      found.push({
        file,
        line: source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1,
        noun: noun !== undefined && ts.isStringLiteral(noun) ? noun.text : null,
      });
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
};

/**
 * Scans `packages/*\/src` under `root` for calls of `commitAndPush`.
 *
 * @param root - the tree to scan: the repository, or a fixture.
 * @returns every call, with its repository-relative file and line.
 * @throws where `packages/` or a `src/` directory does not read.
 */
const scanCallSites = (root: string): Site[] => {
  const packages = path.join(root, 'packages');
  return readdirSync(packages, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && existsSync(path.join(packages, entry.name, 'src')))
    .flatMap((entry) => sourceFiles(path.join(packages, entry.name, 'src')))
    .flatMap((full) => callsIn(path.relative(root, full).split(path.sep).join('/'), readFileSync(full, 'utf8')));
};

/**
 * Compares the call sites with the list.
 *
 * @param sites - the calls the scan found.
 * @param callers - the list.
 * @param root - where a named scenario test must exist.
 * @returns one sentence per problem; empty where the list and the tree agree.
 */
const problemsOf = (sites: readonly Site[], callers: readonly Caller[], root: string): string[] => {
  if (sites.length === 0) {
    return ['the scan found no call of commitAndPush under packages/*/src: a broken scan, not a clean tree — check the glob and the function name'];
  }
  const problems: string[] = [];
  const keyOf = (file: string, noun: string): string => `${file} :: ${noun}`;
  const listed = new Map(callers.map((caller) => [keyOf(caller.file, caller.noun), caller]));
  const seen = new Set<string>();
  for (const site of sites) {
    if (site.noun === null) {
      problems.push(`${site.file}:${site.line} calls commitAndPush with a noun that is not a string literal, so the list cannot name it`);
      continue;
    }
    const key = keyOf(site.file, site.noun);
    if (seen.has(key)) problems.push(`${site.file}:${site.line} is a second commitAndPush call with the noun '${site.noun}' in one file, so the list cannot tell the two apart`);
    seen.add(key);
    if (!listed.has(key)) problems.push(`${site.file}:${site.line} calls commitAndPush ('${site.noun}') and the list does not name it — add its scenario test or the issue that owns its fix`);
  }
  for (const caller of callers) {
    const key = keyOf(caller.file, caller.noun);
    if (!seen.has(key)) problems.push(`the list names ${caller.file} ('${caller.noun}'), and no commitAndPush call with that noun exists there any more`);
    const hasScenario = caller.scenario !== undefined && caller.scenario.trim() !== '';
    const hasTicket = caller.ticket !== undefined && Number.isInteger(caller.ticket) && caller.ticket > 0;
    if (hasScenario === hasTicket) {
      problems.push(`the list entry ${caller.file} ('${caller.noun}') must name exactly one of a scenario test and an issue number`);
    } else if (hasScenario && !existsSync(path.join(root, caller.scenario!))) {
      problems.push(`the list entry ${caller.file} ('${caller.noun}') names the scenario test ${caller.scenario}, and no such file exists`);
    }
  }
  return problems;
};

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const made: string[] = [];
after(() => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true });
});

/** A fixture tree holding `files`, repository-relative, and its root. */
const fixture = (files: Record<string, string>): string => {
  const root = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'plot-booking-callers-')));
  made.push(root);
  mkdirSync(path.join(root, 'packages'), { recursive: true });
  for (const [rel, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    writeFileSync(path.join(root, rel), text);
  }
  return root;
};

const callText = (noun: string): string =>
  `import { commitAndPush } from './ladder.ts';\n\nexport const book = async () => {\n  await commitAndPush(ctx, wt, br, 'main', 'who', \`plot: x\`, '${noun}', 'nothing', reapply, write);\n};\n`;

const SCENARIO = 'test/reconcile/a-scenario.test.ts';

test('a fixture caller the list does not name fails, and the message names the file and line', () => {
  const root = fixture({ 'packages/one/src/entry/new-booking.ts': callText('approval') });
  const problems = problemsOf(scanCallSites(root), [], root);
  assert.equal(problems.length, 1, problems.join('\n'));
  assert.match(problems[0]!, /packages\/one\/src\/entry\/new-booking\.ts:4 calls commitAndPush \('approval'\) and the list does not name it/);
});

test('a listed fixture caller with an existing scenario test passes', () => {
  const root = fixture({ 'packages/one/src/a.ts': callText('approval'), [SCENARIO]: '' });
  assert.deepEqual(problemsOf(scanCallSites(root), [{ file: 'packages/one/src/a.ts', noun: 'approval', scenario: SCENARIO }], root), []);
});

test('a list entry whose call site is gone fails', () => {
  const root = fixture({ 'packages/one/src/a.ts': callText('approval') });
  const problems = problemsOf(scanCallSites(root), [
    { file: 'packages/one/src/a.ts', noun: 'approval', ticket: 1 },
    { file: 'packages/one/src/gone.ts', noun: 'delivery', ticket: 2 },
  ], root);
  assert.equal(problems.length, 1, problems.join('\n'));
  assert.match(problems[0]!, /the list names packages\/one\/src\/gone\.ts \('delivery'\), and no commitAndPush call with that noun exists there any more/);
});

test('a scan of a tree with no commitAndPush call fails with the scan\'s own message', () => {
  const root = fixture({ 'packages/one/src/a.ts': 'export const nothing = 1;\n' });
  const problems = problemsOf(scanCallSites(root), [], root);
  assert.deepEqual(problems.length, 1);
  assert.match(problems[0]!, /the scan found no call of commitAndPush.*a broken scan, not a clean tree/);
});

test('a tree with no packages directory throws rather than reading as empty', () => {
  const root = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'plot-booking-callers-')));
  made.push(root);
  assert.throws(() => scanCallSites(root), /ENOENT/);
});

test('an entry with neither a scenario test nor an issue number fails, and so does a free-text ticket', () => {
  const root = fixture({ 'packages/one/src/a.ts': callText('approval'), 'packages/one/src/b.ts': callText('delivery') });
  const problems = problemsOf(scanCallSites(root), [
    { file: 'packages/one/src/a.ts', noun: 'approval' },
    { file: 'packages/one/src/b.ts', noun: 'delivery', ticket: 'TODO' as unknown as number },
  ], root);
  assert.equal(problems.length, 2, problems.join('\n'));
  for (const problem of problems) assert.match(problem, /must name exactly one of a scenario test and an issue number/);
});

test('an entry that names a scenario test that does not exist fails', () => {
  const root = fixture({ 'packages/one/src/a.ts': callText('approval') });
  const problems = problemsOf(scanCallSites(root), [{ file: 'packages/one/src/a.ts', noun: 'approval', scenario: SCENARIO }], root);
  assert.equal(problems.length, 1, problems.join('\n'));
  assert.match(problems[0]!, /names the scenario test test\/reconcile\/a-scenario\.test\.ts, and no such file exists/);
});

test('a mention in a comment, a doc string, a string or a type is not a call site', () => {
  const root = fixture({
    'packages/one/src/ladder.ts': [
      '/** The ports `commitAndPush` and the receipt writers need. */',
      '// A retry after a rejected push: `commitAndPush(` has reset the tree.',
      "const said = 'commitAndPush(ctx)';",
      'let result: Awaited<ReturnType<typeof commitAndPush>>;',
      'export const commitAndPush = async (a: unknown) => a;',
      '',
    ].join('\n'),
    'packages/one/src/a.ts': callText('approval'),
  });
  const sites = scanCallSites(root);
  assert.deepEqual(sites, [{ file: 'packages/one/src/a.ts', line: 4, noun: 'approval' }]);
});

test('a call whose noun is not a string literal fails, because the list cannot name it', () => {
  const root = fixture({ 'packages/one/src/a.ts': callText('approval').replace("'approval'", 'noun') });
  const problems = problemsOf(scanCallSites(root), [], root);
  assert.equal(problems.length, 1, problems.join('\n'));
  assert.match(problems[0]!, /packages\/one\/src\/a\.ts:4 calls commitAndPush with a noun that is not a string literal/);
});

test('every commitAndPush call in packages/*/src is on the list, and every list entry has its call', () => {
  const problems = problemsOf(scanCallSites(repoRoot), CALLERS, repoRoot);
  assert.deepEqual(problems, [], `the list and the tree disagree:\n  ${problems.join('\n  ')}`);
});
