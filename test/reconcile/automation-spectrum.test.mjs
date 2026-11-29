// Contract test for docs/automation-spectrum.md, the page that maps each
// station from an approved plan to a release onto the key that decides whether
// a person or the fleet acts.
//
// The page is kept by hand, so this test holds it to the code in both
// directions: a key the page names must exist in the code, and a key the code
// reads must be on the page or named in EXCLUDED_KEYS with a reason. It also
// compares each documented default with the constant it comes from, counts the
// station rows and cells, greps the fixed phrases of the plan's Acceptance, and
// resolves the relative links of the six files that link the page.
//
// It reads the repository and writes nothing, so it creates no temp entry.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.join(here, '..', '..');
const read = (rel) => readFileSync(path.join(repoRoot, rel), 'utf8');
const PAGE = 'docs/automation-spectrum.md';
const page = read(PAGE);

const walk = (dir, out = []) => {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === 'dist') continue;
    const p = path.join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
};

// The generated bundles under skills/plot/scripts/board/ repeat the sources, so
// they are left out: a key found only in a bundle is not a key of the code.
const sourceFiles = (rel, pattern) =>
  walk(path.join(repoRoot, rel))
    .filter((p) => pattern.test(p) && !/\.test\.tsx?$/.test(p))
    .filter((p) => !p.includes(`${path.sep}scripts${path.sep}board${path.sep}`));

const tsSources = readdirSync(path.join(repoRoot, 'packages'))
  .filter((pkg) => existsSync(path.join(repoRoot, 'packages', pkg, 'src')))
  .flatMap((pkg) => sourceFiles(`packages/${pkg}/src`, /\.tsx?$/))
  .map((file) => ({ file, text: readFileSync(file, 'utf8') }));
const shellSources = sourceFiles('skills/plot/scripts', /\.sh$/).map((file) => ({ file, text: readFileSync(file, 'utf8') }));

// ---------------------------------------------------------------------------
// Page sections and the station table
// ---------------------------------------------------------------------------

const h2 = [...page.matchAll(/^## (.+)$/gm)].map((m) => m[1].trim());

const section = (title) => {
  const start = page.indexOf(`\n## ${title}\n`);
  assert.notEqual(start, -1, `${PAGE} has no section "## ${title}"`);
  const rest = page.slice(start + title.length + 5);
  const end = rest.search(/^## /m);
  return end === -1 ? rest : rest.slice(0, end);
};

const splitRow = (line) => line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());

const tableLines = section('The fleet').split('\n').filter((l) => l.startsWith('|'));
const header = splitRow(tableLines[0]);
const stationRows = tableLines.slice(2).map(splitRow);
const column = (name) => {
  const i = header.indexOf(name);
  assert.notEqual(i, -1, `the station table has no column "${name}"`);
  return i;
};
const row = (n) => {
  const r = stationRows.find((cells) => cells[0] === String(n));
  assert.ok(r, `the station table has no row ${n}`);
  return r;
};
const cell = (n, name) => row(n)[column(name)];

const leverText = (name) => {
  const m = section('The fleet').match(new RegExp(`^- \\*\\*${name}\\.\\*\\*.*$`, 'm'));
  assert.ok(m, `the lever "${name}" is missing`);
  return m[0];
};

test('the first two sections are the two tiers, and the hand-back section exists', () => {
  assert.deepEqual(h2.slice(0, 2), ['Plot without a fleet', 'The fleet']);
  assert.ok(h2.includes('Where the fleet hands back to you'), `sections: ${h2.join(', ')}`);
});

test('each tier states what it needs, in its own section', () => {
  assert.ok(
    section('Plot without a fleet').includes(
      'needs the plugin and a `## Plot Config` section, and no supervisor, role agent or `Worker command`',
    ),
  );
  assert.ok(section('The fleet').includes('needs a supervisor, role agents and an operator who runs them'));
});

test('the page states the bundle and the Bitbucket reading', () => {
  assert.ok(page.includes('no switch of their own while the supervisor runs'));
  assert.ok(page.includes('on Bitbucket no key holds the merge arm'));
});

test('the station table has 14 rows, numbered 0 to 13, with no empty cell where a cell is owed', () => {
  assert.deepEqual(stationRows.map((r) => r[0]), Array.from({ length: 14 }, (_, i) => String(i)));
  for (const r of stationRows) assert.equal(r.length, header.length, `row ${r[0]} has ${r.length} cells, the header ${header.length}`);
  for (const name of ['Switch', 'Default', "Plot's own", 'Agent run and spend cap']) {
    for (const r of stationRows) {
      const value = r[column(name)];
      assert.ok(value !== '' && !/^[-–—]$/.test(value), `row ${r[0]} has an empty "${name}" cell`);
    }
  }
});

test('the spend-cap column names every cap key that exists on main', () => {
  const capCells = stationRows.map((r) => r[column('Agent run and spend cap')]).join('\n');
  for (const key of ['Worker bound', 'Correction budget', 'Agent runner', 'Agent max spend', 'Slice max spend', 'Slice max runs', 'Slice max tokens']) {
    assert.ok(capCells.includes(`\`${key}\``), `the column "Agent run and spend cap" does not name \`${key}\``);
  }
});

test('the rows and levers carry their fixed phrases', () => {
  const wanted = {
    7: ['HIGH', 'red head', 'conflict'],
    8: ['plot/main', 'ruleset', 'release-waiting'],
    12: ['waiting-scope', 'Release hold: auto'],
    13: ['PLOT_BOARD_ORIGINS', 'Book as Released'],
    6: ['fleetScopeRow'],
  };
  for (const [n, phrases] of Object.entries(wanted)) {
    const text = row(n).join(' | ');
    for (const phrase of phrases) assert.ok(text.includes(phrase), `row ${n} does not hold "${phrase}"`);
  }
  for (const n of [7, 8]) {
    const own = cell(n, "Plot's own");
    for (const phrase of ['fleet scope', '`Merger app`', '`Merge checks: validate`']) {
      assert.ok(own.includes(phrase), `the "Plot's own" cell of row ${n} does not name ${phrase}`);
    }
  }
  const scope = leverText('Scope');
  assert.ok(scope.includes('`fleetScopeRow`'), 'the Scope lever does not name `fleetScopeRow`');
  assert.ok(scope.includes('`sprintScopeRef`'), 'the Scope lever does not name `sprintScopeRef`');
  leverText('Back to a person');
});

test('the page names no renamed file and cites no changelog line', () => {
  assert.ok(!page.includes('fixer-scope.ts'));
  assert.ok(!/CHANGELOG\.md:[0-9]/.test(page));
});

// ---------------------------------------------------------------------------
// Keys: page to code
// ---------------------------------------------------------------------------

// A backticked key of the Switch and spend-cap columns: a capitalised word
// with lowercase words after it (`Worker bound`, `Auto-dispatch`, `CI`), with
// any `: value` dropped, or a `--flag`. Code names, paths and constants are
// not keys.
const KEY_SHAPE = /^(?:[A-Z][A-Za-z]*(?:-[a-z]+)?(?: [a-z]+)*|CI|--[a-z][a-z-]+)$/;

const keysInCells = (names) =>
  [...new Set(
    stationRows
      .flatMap((r) => names.map((name) => r[column(name)]))
      .flatMap((text) => [...text.matchAll(/`([^`]+)`/g)].map((m) => m[1].replace(/:.*$/, '').trim()))
      .filter((token) => KEY_SHAPE.test(token)),
  )];

const occursInCode = (key) =>
  tsSources.some(({ text }) => text.includes(key)) || shellSources.some(({ text }) => text.includes(key));

test('every key in the Switch and spend-cap columns occurs in the code', () => {
  const keys = keysInCells(['Switch', 'Agent run and spend cap']);
  assert.ok(keys.length >= 20, `only ${keys.length} keys read from the table: ${keys.join(', ')}`);
  const missing = keys.filter((key) => !occursInCode(key));
  assert.deepEqual(missing, [], `keys on the page that no source in packages/*/src or skills/plot/scripts names`);
});

// ---------------------------------------------------------------------------
// Keys: code to page and to the plot-config.sh header
// ---------------------------------------------------------------------------

const resolveConstants = () => {
  const strings = new Map();
  const arrays = new Map();
  const maps = new Map();
  for (const { text } of tsSources) {
    for (const m of text.matchAll(/const ([A-Z][A-Z0-9_]*)\s*(?::[^=]+)?=\s*\{([^{}]*)\}/g)) {
      maps.set(m[1], [...m[2].matchAll(/:\s*([A-Z][A-Z0-9_]*)\b/g)].map((x) => x[1]));
    }
    for (const m of text.matchAll(/const ([A-Z][A-Z0-9_]*)\s*(?::\s*\w+)?\s*=\s*'([^']+)'/g)) strings.set(m[1], m[2]);
    for (const m of text.matchAll(/const ([A-Z][A-Z0-9_]*)\s*(?::[^=]+)?=\s*\[([^\]]*)\]/g)) {
      arrays.set(m[1], [...m[2].matchAll(/'([^']+)'/g)].map((x) => x[1]));
    }
  }
  for (const [name, members] of maps) maps.set(name, members.map((c) => strings.get(c)).filter(Boolean));
  return { strings, arrays, maps };
};

// Every key a reader of `## Plot Config` names: `readConfig`, `readConfigAsync`,
// `configKey` and `boundSecondsOfKey` in packages/*/src, with a key passed as a
// string, as a named constant, or as the loop variable of a list
// (`LOOP_CONFIG_KEYS`); and `plot-config.sh get` in skills/plot/scripts, called
// directly or through a one-line wrapper such as `cfg()`.
const keysReadByCode = () => {
  const { strings, arrays, maps } = resolveConstants();
  const keys = new Set();
  const unresolved = [];
  for (const { file, text } of tsSources) {
    const calls = /\b(?:readConfig|readConfigAsync|configKey|boundSecondsOfKey)\(\s*(?:\{[^{}]*\}|[\w.]+)\s*,\s*('[^']+'|[A-Z][A-Z0-9_]*(?:\[\w+\])?|\w+)/g;
    for (const m of text.matchAll(calls)) {
      const arg = m[1];
      if (arg.startsWith("'")) keys.add(arg.slice(1, -1));
      else if (strings.has(arg)) keys.add(strings.get(arg));
      else if (maps.get(arg.replace(/\[\w+\]$/, ''))?.length) for (const key of maps.get(arg.replace(/\[\w+\]$/, ''))) keys.add(key);
      else if (arg !== 'key') unresolved.push(`${path.relative(repoRoot, file)}: ${arg}`);
    }
    const loops = /for \(const key of (\[[^\]]*\]|[A-Z][A-Z0-9_]*)(?: as const)?\)[^]{0,200}?\b(?:readConfig|readConfigAsync|configKey)\([^)]*\bkey\b/g;
    for (const m of text.matchAll(loops)) {
      const list = m[1].startsWith('[') ? [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1]) : arrays.get(m[1]) ?? [];
      for (const key of list) keys.add(key);
    }
  }
  for (const { text } of shellSources) {
    for (const m of text.matchAll(/plot-config\.sh"?\s+get\s+(?:"([A-Z][^"$]*)"|'([A-Z][^']*)'|([A-Z][\w-]*)\b)/g)) keys.add(m[1] ?? m[2] ?? m[3]);
    for (const wrapper of text.matchAll(/^(\w+)\(\)\s*\{[^}]*plot-config\.sh"?\s+get\s+"\$(?:1|@)"/gm)) {
      for (const m of text.matchAll(new RegExp(`(?:^|[\\s(\`])${wrapper[1]} +"([A-Z][^"$]*)"`, 'gm'))) keys.add(m[1]);
    }
  }
  return { keys: [...keys].sort(), unresolved };
};

const PAGE_REASON_LAYOUT = 'a layout key of the repository; it moves no station between a person and the fleet';
const PAGE_REASON_BOARD = 'a setting of the board or its hosting; it moves no station between a person and the fleet';
const HEADER_REASON = 'documented by `docs/plot-config-lists-every-key`, a later slice of this plan';

// A key the code reads that the page or the plot-config.sh header does not
// name. `page` and `header` each carry the one-line reason for that half.
const EXCLUDED_KEYS = {
  'Active index': { page: PAGE_REASON_LAYOUT },
  'Board artifact': { page: PAGE_REASON_BOARD },
  'Board command': { page: PAGE_REASON_BOARD },
  'Board port': { page: PAGE_REASON_BOARD, header: HEADER_REASON },
  'Branch prefixes': { page: PAGE_REASON_LAYOUT },
  'Default branch job': { page: 'names the Jenkins job of the default branch; `CI` and `Default branch checks` are its station-level keys' },
  'Delivered index': { page: PAGE_REASON_LAYOUT },
  'Host rate limit': { page: 'a budget of host requests; it moves no station between a person and the fleet' },
  'Jenkins instance': { page: 'names the Jenkins instance that `CI: jenkins` reads; it moves no station' },
  'Launched pid bound': {
    page: 'how long fleetd trusts a launched pid as alive; it moves no station between a person and the fleet',
    header: 'not named by the plan; reported to `docs/plot-config-lists-every-key` on 2026-11-29',
  },
  'Main branch': { page: PAGE_REASON_LAYOUT },
  People: { page: 'maps handles to names for the board; it moves no station', header: HEADER_REASON },
  'Plan directory': { page: PAGE_REASON_LAYOUT },
  'Release directory': { page: PAGE_REASON_LAYOUT, header: HEADER_REASON },
  'Sprint directory': { page: PAGE_REASON_LAYOUT },
  'State branch': { page: PAGE_REASON_LAYOUT, header: HEADER_REASON },
  'Story directory': { page: PAGE_REASON_LAYOUT },
  'Story index': { page: PAGE_REASON_LAYOUT },
  'Ticket prefixes': { page: 'names the tracker project keys; `Tracker` is its station-level key' },
  'Tracker released status': { page: 'a status word that the release writes to the tracker; it moves no station' },
  'Worker prompt template': { page: 'the prompt file of `Worker command`, which row 4 names; it moves no station' },
  'Workflow phases': { page: 'maps plan states to board lanes; it moves no station', header: HEADER_REASON },
  'Worktree root': { page: PAGE_REASON_LAYOUT },
  // The keys below are on the page; only the header half waits on the later slice.
  'Auto-design': { header: HEADER_REASON },
  'Auto-dispatch': { header: HEADER_REASON },
  'Auto-review': { header: HEADER_REASON },
  'Auto-verify': { header: HEADER_REASON },
  'Checks wait': { header: HEADER_REASON },
  'Claim stale after': { header: HEADER_REASON },
  'Correction budget': { header: HEADER_REASON },
  'Deliver command': { header: HEADER_REASON },
  'Design command': { header: HEADER_REASON },
  'Implement command': { header: HEADER_REASON },
  'Machine override': { header: HEADER_REASON },
  'Main repair bound': { header: HEADER_REASON },
  'Notify command': { header: HEADER_REASON },
  'Parallel agents': { header: HEADER_REASON },
  'Question escalation': { header: HEADER_REASON },
  'Release hold': { header: HEADER_REASON },
  'Review required since': { header: HEADER_REASON },
  'Slice idle after': { header: HEADER_REASON },
  'Story command': { header: HEADER_REASON },
  'Verify command': { header: HEADER_REASON },
};

const configHeader = () => {
  const lines = read('skills/plot/scripts/plot-config.sh').split('\n');
  const end = lines.findIndex((l, i) => i > 0 && !l.startsWith('#'));
  return lines.slice(0, end).join('\n');
};

test('the key reader finds the keys the plan names as read through constants and lists', () => {
  const { keys } = keysReadByCode();
  for (const key of ['Release hold', 'Auto-dispatch', 'Notify command', 'Worker bound', 'Slice max tokens', 'Agent runner', 'Agent max spend', 'Plan directory', 'Review required since']) {
    assert.ok(keys.includes(key), `the key reader misses "${key}"; it found ${keys.length} keys`);
  }
});

test('every argument of a config reader resolves to a key, or is a variable named key', () => {
  assert.deepEqual(keysReadByCode().unresolved, []);
});

test('every key the code reads is on the page, or EXCLUDED_KEYS names it with a reason', () => {
  const missing = keysReadByCode().keys.filter((key) => !page.includes(`\`${key}\``) && !EXCLUDED_KEYS[key]?.page);
  assert.deepEqual(missing, [], 'keys the code reads that the page does not name');
});

test('every key the code reads is in the plot-config.sh header, or EXCLUDED_KEYS names it with a reason', () => {
  const head = configHeader();
  const missing = keysReadByCode().keys.filter((key) => !head.includes(key) && !EXCLUDED_KEYS[key]?.header);
  assert.deepEqual(missing, [], 'keys the code reads that the plot-config.sh header does not name');
});

test('every entry of EXCLUDED_KEYS is a key the code reads, with a reason for a half', () => {
  const { keys } = keysReadByCode();
  for (const [key, reasons] of Object.entries(EXCLUDED_KEYS)) {
    assert.ok(keys.includes(key), `EXCLUDED_KEYS names "${key}", which no reader reads`);
    assert.ok(reasons.page || reasons.header, `EXCLUDED_KEYS gives "${key}" no reason`);
  }
});

// ---------------------------------------------------------------------------
// Defaults against their source constants
// ---------------------------------------------------------------------------

const source = (rel) => read(rel);
const sourceValue = (rel, pattern) => {
  const m = source(rel).match(pattern);
  assert.ok(m, `${rel} no longer matches ${pattern}`);
  return m[1];
};

const SETTINGS = 'packages/fleet/src/shared/fleet-settings-store.ts';
const LOOP = 'packages/fleet/src/server/entry/worker-loop.ts';
const MERGE = 'packages/fleet/src/shared/auto-merge.ts';
const FLEETD = 'packages/fleet/src/server/entry/registryd-main.ts';
const offOf = (value) => (value === 'false' || value === '' ? 'off' : value);

// Each default: the source value, the value the page documents, and the cell
// that documents it.
const DEFAULTS = [
  { what: 'Auto-dispatch', value: () => offOf(sourceValue(SETTINGS, /const AUTO_DISPATCH_DEFAULT = (\w+);/)), doc: 'off', row: 3, text: '`Auto-dispatch` off' },
  { what: 'Parallel agents', value: () => sourceValue(SETTINGS, /const PARALLEL_AGENTS_DEFAULT = (\d+);/), doc: '3', row: 3, text: '`Parallel agents` 3' },
  { what: 'Machine override', value: () => offOf(sourceValue(SETTINGS, /const MACHINE_OVERRIDE_DEFAULT = (\w+);/)), doc: 'off', row: 3, text: '`Machine override` off' },
  { what: 'Auto-review', value: () => offOf(sourceValue(SETTINGS, /readConfigAsync\(opts, AUTO_REVIEW_SWITCH_KEY, '([^']*)'\)/)), doc: 'off', row: 6, text: '`Auto-review` off' },
  { what: 'Auto-verify', value: () => offOf(sourceValue(SETTINGS, /readConfigAsync\(opts, AUTO_VERIFY_SWITCH_KEY, '([^']*)'\)/)), doc: 'off', row: 11, text: '`Auto-verify` off' },
  { what: 'Auto-design', value: () => offOf(sourceValue(SETTINGS, /readConfigAsync\(opts, AUTO_DESIGN_SWITCH_KEY, '([^']*)'\)/)), doc: 'off', row: 0, text: '`Auto-design` off' },
  { what: 'Worker bound in the worker loop', value: () => sourceValue(LOOP, /configKey\(worktree, 'Worker bound'\), (\d+)\)/), doc: '28800', row: 4, text: '`Worker bound` 28800' },
  { what: 'Correction budget in the worker loop', value: () => sourceValue(LOOP, /configKey\(worktree, 'Correction budget'\), (\d+)\)/), doc: '2', row: 4, text: '`Correction budget` 2' },
  { what: 'Checks wait in the worker loop', value: () => sourceValue(LOOP, /configKey\(worktree, 'Checks wait'\), (\d+)\)/), doc: '1800', section: 'Defaults on which readers disagree', text: '1800 seconds in the worker loop' },
  { what: 'Checks wait in fleetd', value: () => sourceValue(MERGE, /readConfig\(opts, 'Checks wait', '(\d+)'\)/), doc: '3600', section: 'Defaults on which readers disagree', text: '3600 seconds in fleetd' },
  { what: 'Release hold', value: () => sourceValue(MERGE, /readConfig\(opts, RELEASE_HOLD_KEY, '(\w+)'\)/), doc: 'off', row: 12, text: '`Release hold` absent reads as `off`' },
  { what: 'Main repair bound', value: () => sourceValue(FLEETD, /'Main repair bound', '(\d+)'\)/), doc: '3600', row: 9, text: '`Main repair bound` 3600' },
  { what: 'Slice max runs', value: () => sourceValue('packages/domain/src/rules/run-limit.ts', /DEFAULT_SLICE_MAX_RUNS = (\d+);/), doc: '12', row: 4, text: '`Slice max runs` (12 runs per slice' },
  { what: 'FIXER_ATTEMPTS_BUDGET', value: () => sourceValue('packages/domain/src/rules/fixer-attempts.ts', /FIXER_ATTEMPTS_BUDGET = (\d+);/), doc: '2', row: 7, text: '`FIXER_ATTEMPTS_BUDGET` = 2' },
];

for (const d of DEFAULTS) {
  test(`the documented default of ${d.what} is the source's`, () => {
    assert.equal(d.value(), d.doc, `the source default of ${d.what} moved; update the page and this test`);
    const where = d.row === undefined ? section(d.section) : row(d.row).join(' | ');
    assert.ok(where.includes(d.text), `the page does not say "${d.text}" ${d.row === undefined ? `in "${d.section}"` : `in row ${d.row}`}`);
  });
}

// ---------------------------------------------------------------------------
// Links
// ---------------------------------------------------------------------------

const LINKED_FILES = ['README.md', PAGE, 'docs/fleet-user-test.md', 'skills/plot/README.md', 'skills/plot/docs/quickstart.md', 'skills/plot/MANIFESTO.md'];

test('every relative link of the six files resolves to a file in the repository', () => {
  const broken = [];
  for (const rel of LINKED_FILES) {
    const dir = path.dirname(path.join(repoRoot, rel));
    for (const m of read(rel).matchAll(/\]\(<?([^)\s>]+)>?(?:\s+"[^"]*")?\)/g)) {
      const target = m[1].replace(/#.*$/, '');
      if (target === '' || /^[a-z][a-z0-9+.-]*:/i.test(target)) continue;
      if (!existsSync(path.resolve(dir, decodeURI(target)))) broken.push(`${rel} -> ${m[1]}`);
    }
  }
  assert.deepEqual(broken, []);
});
