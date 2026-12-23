import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ciSelection,
  corpusGlobs,
  definitionOfDoneChecks,
  packageManager,
  corpusReadersCommand,
  estateReaders,
  globToRegExp,
  localChecks,
  plotReads,
  parseList,
  parseLocalChecks,
  planOnlyChecks,
  ESTATE_CORPUS_READERS,
  searchTerms,
  shellWord,
  testsNaming,
  type BundleInputs,
  entryInputs,
  parseBundleInputs,
  launcherBundles,
  type LocalChecksReadings,
  type SelectionReadings,
  type TestFile,
} from '../src/rules/local-checks.ts';

const CHECKS = parseLocalChecks(
  'test/reconcile/*.test.ts = node --test {tests}; ' +
    'packages/domain/** = pnpm --filter @plot-pm/domain exec vitest related --run {changed}; ' +
    'packages/domain/src/** = pnpm --filter @plot-pm/domain exec tsc --noEmit',
);

const readings = (over: Partial<LocalChecksReadings>): LocalChecksReadings => ({
  changed: [],
  generated: [],
  references: new Map(),
  checks: CHECKS,
  limit: 20,
  ...over,
});

describe('parseLocalChecks', () => {
  it('reads `;`-separated `glob = command` pairs in order', () => {
    expect(CHECKS.map((check) => check.glob)).toEqual([
      'test/reconcile/*.test.ts',
      'packages/domain/**',
      'packages/domain/src/**',
    ]);
    expect(CHECKS[0].command).toBe('node --test {tests}');
  });

  it('skips a pair without `=` or with an empty side, and an empty value', () => {
    expect(parseLocalChecks('nothing here; = cmd; glob = ; a/** = run')).toEqual([{ glob: 'a/**', command: 'run' }]);
    expect(parseLocalChecks('')).toEqual([]);
  });

  it('keeps a command that itself contains `=`', () => {
    expect(parseLocalChecks('a/** = FOO=1 run')).toEqual([{ glob: 'a/**', command: 'FOO=1 run' }]);
  });
});

describe('parseList', () => {
  it('reads a `;`-separated list', () => {
    expect(parseList(' pnpm run test:e2e ; pnpm run test:board;')).toEqual(['pnpm run test:e2e', 'pnpm run test:board']);
  });
});

describe('globToRegExp', () => {
  it('keeps `*` inside one segment and lets `**` cross segments', () => {
    expect(globToRegExp('test/reconcile/*.test.ts').test('test/reconcile/host.test.ts')).toBe(true);
    expect(globToRegExp('test/reconcile/*.test.ts').test('test/reconcile/sub/host.test.ts')).toBe(false);
    expect(globToRegExp('packages/domain/**').test('packages/domain/src/rules/x.ts')).toBe(true);
    expect(globToRegExp('**/*.test.ts').test('a.test.ts')).toBe(true);
    expect(globToRegExp('**/*.test.ts').test('packages/a/b.test.ts')).toBe(true);
  });

  it('lets `?` match one character inside a segment', () => {
    expect(globToRegExp('v?.ts').test('v1.ts')).toBe(true);
    expect(globToRegExp('v?.ts').test('v12.ts')).toBe(false);
    expect(globToRegExp('a?b').test('a/b')).toBe(false);
  });

  it('treats regex characters in a glob literally', () => {
    expect(globToRegExp('a+b.(c)').test('a+b.(c)')).toBe(true);
    expect(globToRegExp('a+b.(c)').test('aab.c')).toBe(false);
  });
});

describe('searchTerms', () => {
  it('searches a script by its basename', () => {
    expect(searchTerms('skills/plot/scripts/plot-dispatch.sh')).toEqual(['plot-dispatch.sh']);
  });

  it('searches a TypeScript source also by its `.js` import form', () => {
    expect(searchTerms('packages/domain/src/rules/queue.ts')).toEqual(['queue.ts', 'queue.js']);
  });
});

describe('localChecks', () => {
  it('a changed script selects every test file naming it inside the runner glob, and no typecheck', () => {
    const answer = localChecks(
      readings({
        changed: ['skills/plot/scripts/plot-reap.sh'],
        references: new Map([
          ['skills/plot/scripts/plot-reap.sh', ['test/reconcile/reap.test.ts', 'test/reconcile/sweep.test.ts', 'docs/x.md']],
        ]),
      }),
    );
    expect(answer.commands).toEqual(['node --test test/reconcile/reap.test.ts test/reconcile/sweep.test.ts']);
    expect(answer.untested).toEqual([]);
  });

  it('a changed domain rule runs the related tests on it and the typecheck', () => {
    const answer = localChecks(readings({ changed: ['packages/domain/src/rules/queue.ts'] }));
    expect(answer.commands).toEqual([
      'pnpm --filter @plot-pm/domain exec vitest related --run packages/domain/src/rules/queue.ts',
      'pnpm --filter @plot-pm/domain exec tsc --noEmit',
    ]);
  });

  it('a changed test file selects itself', () => {
    const answer = localChecks(readings({ changed: ['test/reconcile/reap.test.ts'] }));
    expect(answer.commands).toEqual(['node --test test/reconcile/reap.test.ts']);
    expect(answer.tests).toEqual(['test/reconcile/reap.test.ts']);
  });

  it('a generated path selects nothing and is not reported', () => {
    const answer = localChecks(
      readings({
        changed: ['skills/plot/scripts/board/board-server.mjs'],
        generated: ['skills/plot/scripts/board/board-server.mjs'],
        references: new Map([['skills/plot/scripts/board/board-server.mjs', ['test/reconcile/a.test.ts']]]),
      }),
    );
    expect(answer).toEqual({ commands: [], tests: [], overLimit: [], estateTests: [], untested: [] });
  });

  it('a path named by more test files than the limit is reported, and selects none of them', () => {
    const many = Array.from({ length: 21 }, (_, i) => `test/reconcile/t${i}.test.ts`);
    const answer = localChecks(
      readings({
        changed: ['skills/plot/scripts/plot-dispatch.sh'],
        references: new Map([['skills/plot/scripts/plot-dispatch.sh', many]]),
      }),
    );
    expect(answer.commands).toEqual([]);
    expect(answer.overLimit).toEqual([{ path: 'skills/plot/scripts/plot-dispatch.sh', count: 21 }]);
    expect(answer.untested).toEqual([]);
  });

  it('exactly the limit still selects', () => {
    const twenty = Array.from({ length: 20 }, (_, i) => `test/reconcile/t${i}.test.ts`);
    const answer = localChecks(
      readings({ changed: ['skills/plot/scripts/x.sh'], references: new Map([['skills/plot/scripts/x.sh', twenty]]) }),
    );
    expect(answer.tests).toHaveLength(20);
    expect(answer.overLimit).toEqual([]);
  });

  it('a path no check reaches is reported untested', () => {
    const answer = localChecks(readings({ changed: ['docs/plans/x.md', 'skills/plot/scripts/y.sh'] }));
    expect(answer.commands).toEqual([]);
    expect(answer.untested).toEqual(['docs/plans/x.md', 'skills/plot/scripts/y.sh']);
  });

  it('no declared checks select nothing and report every path untested', () => {
    const answer = localChecks(readings({ checks: [], changed: ['a.ts', 'b.sh'] }));
    expect(answer.commands).toEqual([]);
    expect(answer.untested).toEqual(['a.ts', 'b.sh']);
  });

  it('lists each test once when two changed paths name it, and each command once', () => {
    const answer = localChecks(
      readings({
        changed: ['skills/plot/scripts/a.sh', 'skills/plot/scripts/b.sh'],
        references: new Map([
          ['skills/plot/scripts/a.sh', ['test/reconcile/both.test.ts']],
          ['skills/plot/scripts/b.sh', ['test/reconcile/both.test.ts']],
        ]),
      }),
    );
    expect(answer.commands).toEqual(['node --test test/reconcile/both.test.ts']);
  });

  it('fills the placeholders with absolute paths when the root is given', () => {
    const answer = localChecks(
      readings({ root: '/repo/', changed: ['packages/domain/src/a.ts', 'test/reconcile/t.test.ts'] }),
    );
    expect(answer.commands).toEqual([
      'node --test /repo/test/reconcile/t.test.ts',
      'pnpm --filter @plot-pm/domain exec vitest related --run /repo/packages/domain/src/a.ts',
      'pnpm --filter @plot-pm/domain exec tsc --noEmit',
    ]);
    expect(answer.tests).toEqual(['test/reconcile/t.test.ts']);
  });

  it('a check with no placeholder runs once for many matching paths', () => {
    const answer = localChecks(
      readings({ changed: ['packages/domain/src/a.ts', 'packages/domain/src/b.ts'], checks: [CHECKS[2]] }),
    );
    expect(answer.commands).toEqual(['pnpm --filter @plot-pm/domain exec tsc --noEmit']);
  });
});

describe('shellWord', () => {
  it('keeps a plain path as written and single-quotes one the shell would split or expand', () => {
    expect(shellWord('packages/domain/src/a-b_c.ts')).toBe('packages/domain/src/a-b_c.ts');
    expect(shellWord('docs/a b.md')).toBe("'docs/a b.md'");
    expect(shellWord("docs/it's $HOME.md")).toBe("'docs/it'\\''s $HOME.md'");
  });

  it('quotes a changed path with a space where {changed} fills it', () => {
    const answer = localChecks(readings({ changed: ['packages/domain/src/a b.ts'] }));
    expect(answer.commands[0]).toBe("pnpm --filter @plot-pm/domain exec vitest related --run 'packages/domain/src/a b.ts'");
  });
});

describe('declaration order', () => {
  it('prints commands in the order the key declares them, whatever order the paths arrive in', () => {
    const checks = parseLocalChecks('src/** = echo first; test/*.test.ts = node --test {tests}; ** = echo last');
    const references = new Map([['src/a.ts', ['test/a.test.ts']]]);
    const forward = localChecks(readings({ checks, changed: ['src/a.ts', 'test/a.test.ts'], references }));
    const reverse = localChecks(readings({ checks, changed: ['test/a.test.ts', 'src/a.ts'], references }));
    expect(forward.commands).toEqual(reverse.commands);
    expect(forward.commands[0]).toBe('echo first');
    expect(forward.commands.at(-1)).toBe('echo last');
  });
});

describe('estate readers', () => {
  const CORPUS = corpusGlobs('docs/plans/', 'docs/sprints/');
  const PLAN = 'docs/plans/x.md';
  const PLANS_READER: TestFile = { path: 'test/reconcile/parser.test.ts', text: '// plot-reads: docs/plans\nreaddirSync(plansDir);\n' };
  const SPRINTS_READER: TestFile = { path: 'test/reconcile/sprint.test.ts', text: '// plot-reads: docs/sprints\n' };
  const UNMARKED: TestFile = { path: 'test/reconcile/walk.test.ts', text: "readdirSync(path.join(repoRoot, 'docs', 'plans'));\n" };
  const BASENAME: TestFile = { path: 'test/reconcile/fixture.test.ts', text: "const plan = 'x.md';\n" };
  const TESTS = [PLANS_READER, SPRINTS_READER, UNMARKED, BASENAME];

  const local = (changed: readonly string[], tests: readonly TestFile[]) =>
    localChecks({ ...readings({ changed }), references: new Map(changed.map((path) => [path, tests.map((t) => t.path)])), corpus: CORPUS, tests });
  const ci = (changed: readonly string[], tests: readonly TestFile[]) =>
    ciSelection({
      changed,
      generated: [],
      checks: CHECKS,
      tests,
      corpus: CORPUS,
      corpusFiles: [],
      sync: { planDir: 'docs/plans/', activeIndex: 'docs/plans/active/', deliveredIndex: 'docs/plans/delivered/', sprintDir: 'docs/sprints/', releaseDir: 'docs/releases/' },
    } satisfies SelectionReadings);

  it('reads one directory per `// plot-reads:` line, without `./` or a trailing `/`', () => {
    expect(plotReads('// plot-reads: ./docs/plans/\n  // plot-reads: docs/sprints\nconst x = 1; // plot-reads: nope\n')).toEqual([
      'docs/plans',
      'docs/sprints',
    ]);
  });

  it('a changed plan selects a test marked `docs/plans` and not an unmarked one', () => {
    expect(estateReaders([PLAN, 'skills/plot/a.sh'], CORPUS, TESTS)).toEqual(new Map([[PLAN, [PLANS_READER.path]]]));
    expect(local([PLAN], TESTS).estateTests).toEqual([PLANS_READER.path]);
    expect(ci([PLAN], TESTS).estateTests).toEqual([PLANS_READER.path]);
  });

  it('a test marked `docs/sprints` is not selected by a plan path, and is by a sprint path', () => {
    expect(local([PLAN], [SPRINTS_READER]).estateTests).toEqual([]);
    expect(ci([PLAN], [SPRINTS_READER]).estateTests).toEqual([]);
    expect(ci(['docs/sprints/s.md'], TESTS).estateTests).toEqual([SPRINTS_READER.path]);
  });

  it('a plan path selects no test that only names its basename, in localChecks and in ciSelection', () => {
    const answer = local([PLAN], [BASENAME]);
    expect(answer.commands).toEqual([]);
    expect(answer.tests).toEqual([]);
    expect(answer.untested).toEqual([PLAN]);
    const selected = ci([PLAN], [BASENAME]);
    expect(selected.tests).toEqual([]);
    expect(selected.estateTests).toEqual([]);
  });

  it('runs the estate readers locally through the check whose glob holds them', () => {
    const answer = local([PLAN], TESTS);
    expect(answer.commands).toEqual(['node --test test/reconcile/parser.test.ts']);
    expect(answer.untested).toEqual([]);
  });

  it('selects 25 marked tests, and reports none of them in overLimit', () => {
    const marked = Array.from({ length: 25 }, (_, i): TestFile => ({
      path: `test/reconcile/estate-${String(i).padStart(2, '0')}.test.ts`,
      text: '// plot-reads: docs/plans\n',
    }));
    const answer = local([PLAN], marked);
    expect(answer.estateTests).toEqual(marked.map((t) => t.path));
    expect(answer.overLimit).toEqual([]);
    expect(answer.commands).toEqual([`node --test ${marked.map((t) => t.path).join(' ')}`]);
    expect(ci([PLAN], marked).estateTests).toEqual(marked.map((t) => t.path));
  });

  it('localChecks and ciSelection answer the same estateTests for one input', () => {
    const changed = [PLAN, 'docs/sprints/s.md', 'skills/plot/scripts/plot-host.sh'];
    expect(local(changed, TESTS).estateTests).toEqual(ci(changed, TESTS).estateTests);
    expect(ci(changed, TESTS).estateTests).toEqual([PLANS_READER.path, SPRINTS_READER.path]);
  });

  it('keeps the estate readers out of the CI checks, which the job map reads apart', () => {
    const selected = ci([PLAN], TESTS);
    expect(selected.checks.every((check) => check.tests.length === 0)).toBe(true);
    expect(selected.corpus).toBe(true);
  });
});

describe('bundle inputs', () => {
  const ENTRY = 'packages/board/src/server/entry/needs-design.ts';
  const [PAIR] = entryInputs([{ entry: ENTRY, shipped: 'skills/plot/scripts/board/plot-needs-design.mjs' }]) as [BundleInputs];
  const BUNDLE_TEST: TestFile = {
    path: 'test/reconcile/needs-design-entry.test.ts',
    text: "const bundle = path.join(repoRoot, 'skills/plot/scripts/board/plot-needs-design.mjs');\n",
  };
  const OTHER: TestFile = { path: 'test/reconcile/other.test.ts', text: "spawnSync('plot-ask.mjs');\n" };
  const TESTS = [BUNDLE_TEST, OTHER];
  const BOARD_CHECKS = parseLocalChecks('test/reconcile/*.test.ts = node --test {tests}; packages/board/** = vitest related --run {changed}');

  const local = (changed: readonly string[], bundles?: readonly BundleInputs[]) =>
    localChecks({ ...readings({ changed, checks: BOARD_CHECKS }), references: testsNaming(changed, TESTS), tests: TESTS, bundles });
  const ci = (changed: readonly string[], bundles?: readonly BundleInputs[]) =>
    ciSelection({
      changed,
      generated: [],
      checks: BOARD_CHECKS,
      tests: TESTS,
      corpus: [],
      corpusFiles: [],
      sync: { planDir: 'docs/plans/', activeIndex: 'docs/plans/active/', deliveredIndex: 'docs/plans/delivered/', sprintDir: 'docs/sprints/', releaseDir: 'docs/releases/' },
      bundles,
    } satisfies SelectionReadings);

  it('adds the shipped basename to the search terms of an entry source', () => {
    expect(searchTerms(ENTRY, [PAIR])).toEqual(['needs-design.ts', 'needs-design.js', 'plot-needs-design.mjs']);
  });

  it('a path no bundle holds gains no term', () => {
    expect(searchTerms('packages/domain/src/workflows/needs-design.ts', [PAIR])).toEqual(['needs-design.ts', 'needs-design.js']);
    expect(ci(['packages/board/src/server/entry/approve.ts'], [PAIR]).tests).toEqual([]);
  });

  it('a changed entry source selects a test that names its bundle', () => {
    expect(ci([ENTRY], [PAIR]).tests).toEqual([BUNDLE_TEST.path]);
    expect(local([ENTRY], [PAIR]).tests).toEqual([BUNDLE_TEST.path]);
    expect(local([ENTRY], [PAIR]).commands).toContain(`node --test ${BUNDLE_TEST.path}`);
  });

  it('with no map it selects nothing new', () => {
    expect(ci([ENTRY]).tests).toEqual([]);
    expect(ci([ENTRY], []).tests).toEqual([]);
    expect(local([ENTRY]).tests).toEqual([]);
    expect(local([ENTRY], []).tests).toEqual([]);
  });

  it('selects the bundle test where the caller read no references for the entry', () => {
    const answer = localChecks({ ...readings({ changed: [ENTRY], checks: BOARD_CHECKS }), tests: TESTS, bundles: [PAIR] });
    expect(answer.tests).toEqual([BUNDLE_TEST.path]);
  });

  it('a generated entry source and an absent tests reading select nothing', () => {
    expect(localChecks({ ...readings({ changed: [ENTRY], generated: [ENTRY], checks: BOARD_CHECKS }), tests: TESTS, bundles: [PAIR] }).tests).toEqual([]);
    expect(localChecks({ ...readings({ changed: [ENTRY], checks: BOARD_CHECKS }), bundles: [PAIR] }).tests).toEqual([]);
  });

  it('localChecks and ciSelection answer the same tests for one input', () => {
    const changed = [ENTRY, 'packages/board/src/server/entry/approve.ts'];
    expect(local(changed, [PAIR]).tests).toEqual(ci(changed, [PAIR]).tests);
    expect(local(changed).tests).toEqual(ci(changed).tests);
  });

  const WORKFLOW = 'packages/domain/src/workflows/approve.ts';
  const APPROVE: BundleInputs = {
    shipped: 'skills/plot/scripts/board/plot-approve.mjs',
    inputs: ['packages/board/src/server/entry/approve.ts', WORKFLOW],
  };
  const ASK: BundleInputs = { shipped: 'skills/plot/scripts/board/plot-ask.mjs', inputs: ['packages/board/src/server/entry/main.ts', WORKFLOW] };
  const APPROVE_TEST: TestFile = { path: 'test/reconcile/approve-batch.test.ts', text: "const bundle = 'plot-approve.mjs';\n" };

  it('a source the approve bundle imports adds plot-approve.mjs to the search terms', () => {
    expect(searchTerms(WORKFLOW, [APPROVE])).toEqual(['approve.ts', 'approve.js', 'plot-approve.mjs']);
  });

  it('a path two bundles hold adds both basenames', () => {
    expect(searchTerms(WORKFLOW, [APPROVE, ASK])).toEqual(['approve.ts', 'approve.js', 'plot-approve.mjs', 'plot-ask.mjs']);
  });

  it('a changed imported source selects the tests naming every bundle that holds it', () => {
    const tests = [APPROVE_TEST, OTHER];
    const selection = ciSelection({
      changed: [WORKFLOW],
      generated: [],
      checks: BOARD_CHECKS,
      tests,
      corpus: [],
      corpusFiles: [],
      sync: { planDir: 'docs/plans/', activeIndex: 'docs/plans/active/', deliveredIndex: 'docs/plans/delivered/', sprintDir: 'docs/sprints/', releaseDir: 'docs/releases/' },
      bundles: [APPROVE, ASK],
    });
    expect(selection.tests).toEqual([APPROVE_TEST.path, OTHER.path]);
    const local = localChecks({ ...readings({ changed: [WORKFLOW], checks: BOARD_CHECKS }), tests, bundles: [APPROVE, ASK] });
    expect(local.tests).toEqual([APPROVE_TEST.path, OTHER.path]);
  });

  it('the entry pairs as a map hold the entry and nothing it imports', () => {
    const fallback = entryInputs([{ entry: 'packages/board/src/server/entry/approve.ts', shipped: APPROVE.shipped }]);
    expect(searchTerms('packages/board/src/server/entry/approve.ts', fallback)).toContain('plot-approve.mjs');
    expect(searchTerms(WORKFLOW, fallback)).toEqual(['approve.ts', 'approve.js']);
  });
});

describe('parseBundleInputs', () => {
  it('reads the rows the build writes', () => {
    expect(parseBundleInputs(JSON.stringify([{ shipped: 'a.mjs', inputs: ['src/a.ts'] }]))).toEqual([{ shipped: 'a.mjs', inputs: ['src/a.ts'] }]);
  });

  it('answers null for a missing file, text that is not JSON, a wrong shape and an empty map', () => {
    expect(parseBundleInputs(null)).toBeNull();
    expect(parseBundleInputs('{not json')).toBeNull();
    expect(parseBundleInputs('{}')).toBeNull();
    expect(parseBundleInputs('[]')).toBeNull();
    expect(parseBundleInputs(JSON.stringify([{ shipped: 'a.mjs' }]))).toBeNull();
    expect(parseBundleInputs(JSON.stringify([{ shipped: 'a.mjs', inputs: [1] }]))).toBeNull();
    expect(parseBundleInputs(JSON.stringify([null]))).toBeNull();
  });
});

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

const shippedScripts = (dir = 'skills'): { path: string; text: string }[] =>
  readdirSync(path.join(REPO, dir), { withFileTypes: true }).flatMap((entry) => {
    const rel = `${dir}/${entry.name}`;
    if (entry.isDirectory()) return entry.name === 'board' ? [] : shippedScripts(rel);
    return entry.name.endsWith('.sh') ? [{ path: rel, text: readFileSync(path.join(REPO, rel), 'utf8') }] : [];
  });

describe('launcherBundles', () => {
  const GATE_LAUNCHERS = [
    'plot-bundle-commit-gate.sh',
    'plot-controller-gate.sh',
    'plot-gates.sh',
    'plot-phase-gate.sh',
    'plot-state-gate.sh',
  ];

  it('maps the approve launcher to plot-approve.mjs', () => {
    const map = launcherBundles(shippedScripts());
    expect(map.get('plot-approve.mjs')).toEqual(['plot-approve.sh']);
  });

  it('reads the $here form', () => {
    expect(launcherBundles(shippedScripts()).get('plot-plugin-artifact.mjs')).toEqual(['plot-board-probe.sh']);
  });

  it('maps a bundle to every launcher that assigns it', () => {
    expect(launcherBundles(shippedScripts()).get('plot-gate.mjs')).toEqual(GATE_LAUNCHERS);
  });

  it('reads a ${1:-<name>.mjs} default as the bundle it assigns', () => {
    const map = launcherBundles([{ path: 'skills/g.sh', text: 'bundle="$script_dir/board/${1:-plot-g.mjs}"\n' }]);
    expect(map.get('plot-g.mjs')).toEqual(['g.sh']);
  });

  it('a launcher with no bundle= line, a comment and a mid-script mention map to nothing', () => {
    const map = launcherBundles([
      { path: 'skills/a.sh', text: 'exec node "$script_dir/board/plot-a.mjs"\n' },
      { path: 'skills/b.sh', text: '# bundle="$script_dir/board/plot-b.mjs"\n' },
      { path: 'skills/c.sh', text: '  x=1; bundle="$script_dir/board/plot-c.mjs"\n' },
      { path: 'skills/d.sh', text: 'start_bundle="$script_dir/board/plot-d.mjs"\n' },
      { path: 'skills/e.sh', text: 'bundle="$repo_root/board/plot-e.mjs"\n' },
    ]);
    expect([...map]).toEqual([]);
  });

  it('none of the shipped mention-only scripts is a launcher', () => {
    const map = launcherBundles(shippedScripts());
    const launchers = new Set([...map.values()].flat());
    for (const name of ['plot-reconcile-scan.sh', 'plot-host.sh', 'plot-desk-root.sh']) {
      expect(launchers.has(name), name).toBe(false);
    }
    expect(launchers.size).toBe(17);
  });

  it('maps the plugin-artifact bundle to the board probe', () => {
    expect(launcherBundles(shippedScripts()).get('plot-plugin-artifact.mjs')).toEqual(['plot-board-probe.sh']);
  });

  it('an empty reading maps nothing', () => {
    expect([...launcherBundles([])]).toEqual([]);
  });
});

describe('launcher selection', () => {
  const WORKFLOW = 'packages/domain/src/workflows/approve.ts';
  const ENTRY = 'packages/board/src/server/entry/approve.ts';
  const APPROVE: BundleInputs = { shipped: 'skills/plot/scripts/board/plot-approve.mjs', inputs: [ENTRY, WORKFLOW] };
  const GATE: BundleInputs = { shipped: 'skills/plot/scripts/board/plot-gate.mjs', inputs: ['packages/domain/src/rules/gate.ts'] };
  const BATCH: TestFile = {
    path: 'test/reconcile/approve-batch.test.ts',
    text: readFileSync(path.join(REPO, 'test/reconcile/approve-batch.test.ts'), 'utf8'),
  };
  const BOARD_CHECKS = parseLocalChecks('test/reconcile/*.test.ts = node --test {tests}; packages/domain/** = vitest related --run {changed}');
  const sync = { planDir: 'docs/plans/', activeIndex: 'docs/plans/active/', deliveredIndex: 'docs/plans/delivered/', sprintDir: 'docs/sprints/', releaseDir: 'docs/releases/' };
  const launchers = launcherBundles(shippedScripts());

  it('the approve test names the launcher and not the bundle', () => {
    expect(BATCH.text).toContain('plot-approve.sh');
    expect(BATCH.text).not.toContain('plot-approve.mjs');
  });

  it('adds the launcher of each bundle holding the path to the search terms', () => {
    expect(searchTerms(WORKFLOW, [APPROVE], launchers)).toEqual(['approve.ts', 'approve.js', 'plot-approve.mjs', 'plot-approve.sh']);
  });

  it('adds all five launchers of a bundle with five', () => {
    const terms = searchTerms('packages/domain/src/rules/gate.ts', [GATE], launchers);
    expect(terms.filter((term) => term.endsWith('.sh'))).toHaveLength(5);
  });

  it('a workflow the approve bundle imports, with no entry change, selects the launcher test', () => {
    const selection = ciSelection({ changed: [WORKFLOW], generated: [], checks: BOARD_CHECKS, tests: [BATCH], corpus: [], corpusFiles: [], sync, bundles: [APPROVE], launchers });
    expect(selection.tests).toEqual([BATCH.path]);
    const local = localChecks({ ...readings({ changed: [WORKFLOW], checks: BOARD_CHECKS }), tests: [BATCH], bundles: [APPROVE], launchers });
    expect(local.tests).toEqual([BATCH.path]);
  });

  it('with no launcher map the launcher test is not selected', () => {
    const selection = ciSelection({ changed: [WORKFLOW], generated: [], checks: BOARD_CHECKS, tests: [BATCH], corpus: [], corpusFiles: [], sync, bundles: [APPROVE] });
    expect(selection.tests).toEqual([]);
  });
});

describe('planOnlyChecks', () => {
  it('keeps each check with no {tests} placeholder, in order', () => {
    const checks = parseLocalChecks('docs/** = echo plan {changed}; docs/** = node --test {tests}; ** = echo gates');
    expect(planOnlyChecks(checks).map((check) => check.command)).toEqual(['echo plan {changed}', 'echo gates']);
  });
});

describe('ciSelection.planOnly', () => {
  const BUNDLE = 'skills/plot/scripts/board/board-server.mjs';
  const sync = (planDir: string) => ({
    planDir,
    activeIndex: `${planDir}active/`,
    deliveredIndex: `${planDir}delivered/`,
    sprintDir: 'docs/sprints/',
    releaseDir: 'docs/releases/',
  });
  const planOnly = (changed: readonly string[], generated: readonly string[] = [], planDir = 'docs/plans/'): boolean =>
    ciSelection({
      changed,
      generated,
      checks: CHECKS,
      tests: [],
      corpus: corpusGlobs(planDir, 'docs/sprints/'),
      corpusFiles: [],
      sync: sync(planDir),
    } satisfies SelectionReadings).planOnly;

  it('answers true for a change under the plan, sprint, story and panel directories', () => {
    for (const changed of [
      ['docs/plans/x.md', '.plot/panels/y.md'],
      ['docs/plans/active/x.md'],
      ['docs/stories/s/DESIGN.md'],
      ['docs/sprints/s.md'],
    ]) {
      expect(planOnly(changed), changed.join(' ')).toBe(true);
    }
  });

  it('answers true for a plan file beside a generated path', () => {
    expect(planOnly(['docs/plans/x.md', BUNDLE], [BUNDLE])).toBe(true);
  });

  it('answers false for a plan file beside a script', () => {
    expect(planOnly(['docs/plans/x.md', 'skills/plot/scripts/a.sh'])).toBe(false);
  });

  it('answers false for generated paths only, and for no path', () => {
    expect(planOnly([BUNDLE], [BUNDLE])).toBe(false);
    expect(planOnly([])).toBe(false);
  });

  it('answers false for a path with a `..` segment', () => {
    expect(planOnly(['docs/plans/../x'])).toBe(false);
  });

  it('reads the plan directory from `Plan directory`', () => {
    expect(planOnly(['docs/plans/x.md'], [], 'plans/')).toBe(false);
    expect(planOnly(['plans/x.md'], [], 'plans/')).toBe(true);
  });
});

describe('ciSelection.planOnlyReaders', () => {
  const PARSER = 'test/reconcile/parser.test.ts';
  const tests: TestFile[] = [
    { path: PARSER, text: '// plot-reads: docs/plans\n' },
    { path: 'test/reconcile/other.test.ts', text: '// reads nothing\n' },
  ];
  const corpusFiles: TestFile[] = [
    ...ESTATE_CORPUS_READERS.map((file) => ({ path: file, text: '' })),
    { path: 'packages/domain/corpus/plan-walk-readings.corpus.test.ts', text: '' },
    { path: 'packages/domain/corpus/production.ts', text: '' },
  ];
  const readers = (changed: readonly string[]) => {
    const selection = ciSelection({
      changed,
      generated: [],
      checks: CHECKS,
      tests,
      corpus: corpusGlobs('docs/plans/', 'docs/sprints/'),
      corpusFiles,
      sync: {
        planDir: 'docs/plans/',
        activeIndex: 'docs/plans/active/',
        deliveredIndex: 'docs/plans/delivered/',
        sprintDir: 'docs/sprints/',
        releaseDir: 'docs/releases/',
      },
    } satisfies SelectionReadings);
    return { planOnly: selection.planOnly, ...selection.planOnlyReaders };
  };
  const EIGHT = [
    'branch-claims',
    'plan-shape-blind',
    'plan-store',
    'plan-phase',
    'sprint-item',
    'sprint-score',
    'slice-chain',
    'slice-pr-annotation',
  ].map((name) => `packages/domain/corpus/${name}.corpus.test.ts`);

  it('names the parser and the eight corpus readers for a plan file alone', () => {
    expect(readers(['docs/plans/x.md'])).toEqual({ planOnly: true, contracts: [PARSER], corpus: EIGHT });
  });

  it('names the eight corpus readers for a sprint file alone, and no contract test, since none marks the sprint directory', () => {
    expect(readers(['docs/sprints/s.md'])).toEqual({ planOnly: true, contracts: [], corpus: EIGHT });
  });

  it('names no reader for a story or panel file alone', () => {
    expect(readers(['docs/stories/s/DESIGN.md'])).toEqual({ planOnly: true, contracts: [], corpus: [] });
    expect(readers(['.plot/panels/y.md'])).toEqual({ planOnly: true, contracts: [], corpus: [] });
  });

  it('names the readers of the plan path beside a story file', () => {
    expect(readers(['docs/plans/x.md', 'docs/stories/s.md'])).toEqual({ planOnly: true, contracts: [PARSER], corpus: EIGHT });
  });

  it('names no reader for a change that is not plan-only', () => {
    expect(readers(['docs/plans/x.md', 'skills/plot/scripts/a.sh'])).toEqual({ planOnly: false, contracts: [], corpus: [] });
  });

  it('leaves out a corpus reader the corpus files do not hold', () => {
    const selection = ciSelection({
      changed: ['docs/plans/x.md'],
      generated: [],
      checks: CHECKS,
      tests,
      corpus: corpusGlobs('docs/plans/', 'docs/sprints/'),
      corpusFiles: [],
      sync: {
        planDir: 'docs/plans/',
        activeIndex: 'docs/plans/active/',
        deliveredIndex: 'docs/plans/delivered/',
        sprintDir: 'docs/sprints/',
        releaseDir: 'docs/releases/',
      },
    } satisfies SelectionReadings);
    expect(selection.planOnlyReaders).toEqual({ contracts: [PARSER], corpus: [] });
  });
});

describe('corpusReadersCommand', () => {
  it('runs the files relative to the domain package, as the corpus job does', () => {
    expect(
      corpusReadersCommand([
        'packages/domain/corpus/plan-store.corpus.test.ts',
        'packages/domain/corpus/slice-chain.corpus.test.ts',
      ]),
    ).toBe(
      'pnpm --filter @plot-pm/domain exec vitest run --config vitest.corpus.config.ts corpus/plan-store.corpus.test.ts corpus/slice-chain.corpus.test.ts',
    );
  });

  it('answers null for no file, so nothing runs the whole tier', () => {
    expect(corpusReadersCommand([])).toBeNull();
  });
});

describe('ESTATE_CORPUS_READERS', () => {
  const corpusDir = path.join(REPO, 'packages/domain/corpus');
  const corpusTests = readdirSync(corpusDir)
    .filter((name) => name.endsWith('.corpus.test.ts'))
    .map((name) => `packages/domain/corpus/${name}`);
  const ESTATE_READS = /\b(?:readEstatePlanMeta|listPlanFiles|listSprintSlugs|readSprintRelease)\b[^;]*from '\.\/production\.ts'/s;
  // The plan `a-plan-only-pr-keeps-the-estate-readers` leaves this one out
  // of the reader set, although it imports an estate reader.
  const LEFT_OUT = ['packages/domain/corpus/sprint-item-fixture.corpus.test.ts'];

  it('names a corpus test file in each entry', () => {
    for (const entry of ESTATE_CORPUS_READERS) expect(corpusTests, entry).toContain(entry);
  });

  it('holds every corpus test that imports an estate reader, except the one the plan leaves out', () => {
    for (const file of LEFT_OUT) expect(corpusTests, file).toContain(file);
    const readers = corpusTests.filter((file) => {
      const text = readFileSync(path.join(REPO, file), 'utf8');
      return [...text.matchAll(/^import[^;]*;/gms)].some((match) => ESTATE_READS.test(match[0]));
    });
    expect(readers).toEqual(expect.arrayContaining(LEFT_OUT));
    for (const file of readers.filter((name) => !LEFT_OUT.includes(name))) {
      expect(ESTATE_CORPUS_READERS, file).toContain(file);
    }
  });
});

describe('packageManager', () => {
  it('takes the manager the packageManager field names, before its version', () => {
    expect(packageManager('pnpm@10.27.0', ['yarn.lock'])).toBe('pnpm');
    expect(packageManager('yarn@4.1.0', [])).toBe('yarn');
    expect(packageManager('bun@1.1.0', [])).toBe('bun');
    expect(packageManager('npm@10.0.0', ['pnpm-lock.yaml'])).toBe('npm');
  });

  it('ignores a field naming another manager and reads the lock files', () => {
    expect(packageManager('deno@2.0.0', ['yarn.lock'])).toBe('yarn');
    expect(packageManager('deno@2.0.0', [])).toBe('npm');
  });

  it('reads each lock file', () => {
    expect(packageManager(null, ['pnpm-lock.yaml'])).toBe('pnpm');
    expect(packageManager(null, ['yarn.lock'])).toBe('yarn');
    expect(packageManager(null, ['bun.lock'])).toBe('bun');
    expect(packageManager(null, ['bun.lockb'])).toBe('bun');
  });

  it('decides two lock files by the fixed order, not by the order given', () => {
    expect(packageManager(null, ['yarn.lock', 'pnpm-lock.yaml'])).toBe('pnpm');
    expect(packageManager(null, ['bun.lock', 'yarn.lock'])).toBe('yarn');
  });

  it('answers npm with no field and no lock file', () => {
    expect(packageManager(null, [])).toBe('npm');
  });
});

describe('definitionOfDoneChecks', () => {
  it('prints one run command per defined entry and names each undefined entry', () => {
    expect(definitionOfDoneChecks('test, lint', ['test', 'build'], 'npm')).toEqual({
      commands: ['npm run test'],
      notRun: ['lint'],
    });
  });

  it('keeps the key order and uses the manager given', () => {
    expect(definitionOfDoneChecks('typecheck, test', ['test', 'typecheck'], 'pnpm')).toEqual({
      commands: ['pnpm run typecheck', 'pnpm run test'],
      notRun: [],
    });
  });

  it('runs no entry where package.json is missing, and names every entry', () => {
    expect(definitionOfDoneChecks('test, lint', null, 'npm')).toEqual({ commands: [], notRun: ['test', 'lint'] });
  });

  it('trims entries and drops empty ones', () => {
    expect(definitionOfDoneChecks('  test ,, lint  , ', ['test', 'lint'], 'yarn')).toEqual({
      commands: ['yarn run test', 'yarn run lint'],
      notRun: [],
    });
  });

  it('keeps the first of a duplicate entry', () => {
    expect(definitionOfDoneChecks('test, lint, test', ['test'], 'bun')).toEqual({
      commands: ['bun run test'],
      notRun: ['lint'],
    });
  });

  it('answers nothing for an empty value', () => {
    expect(definitionOfDoneChecks('', ['test'], 'npm')).toEqual({ commands: [], notRun: [] });
    expect(definitionOfDoneChecks(' , ', ['test'], 'npm')).toEqual({ commands: [], notRun: [] });
  });

  it('quotes a script name the shell does not take literally', () => {
    expect(definitionOfDoneChecks('test:unit, check all', ['test:unit', 'check all'], 'npm').commands).toEqual([
      'npm run test:unit',
      "npm run 'check all'",
    ]);
  });
});
