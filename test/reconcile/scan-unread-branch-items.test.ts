// Section 24c of plot-reconcile-scan.sh: a list item in a Slices/Branches/
// Waves section that is NOT a branch claim (branch_claim_re) and yet names a
// branch-prefixed token no claim reads — a foreign-repository branch cited
// in prose instead of claimed. Read from the parser's own
// `unread_branch_items[]` field out of the one parse the sweep already
// makes. UNLIKE its siblings 24/24a/24b, this section sits ABOVE the
// blocking marker and gates delivery: those annotate a claim that still
// reads, so the slice is accounted for even while a detail is lost; here
// there is no claim at all, so the branch would otherwise never be verified
// (ewz-kus-portal #3853, #3819).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AssertMessageFunction } from 'node:assert';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.join(here, '..', '..');
const scan = path.join(repoRoot, 'skills', 'plot', 'scripts', 'plot-reconcile-scan.sh');

const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { encoding: 'utf8', cwd });

let tmp: fs.PathLike, report: string|Error|AssertMessageFunction|undefined;

before(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-scan-unread-branch-items-'));
  const origin = path.join(tmp, 'origin.git');
  const repo = path.join(tmp, 'repo');
  git(tmp, 'init', '--bare', '-q', '-b', 'main', origin);
  git(tmp, 'clone', '-q', origin, repo);
  git(repo, 'config', 'user.email', 'test@example.invalid');
  git(repo, 'config', 'user.name', 'Plot Test');
  git(repo, 'config', 'commit.gpgsign', 'false');

  const w = (rel: string, content: string|NodeJS.ArrayBufferView<ArrayBufferLike>) => {
    const p = path.join(repo, rel);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, content);
  };
  w('CLAUDE.md', `# Fixture project

## Plot Config

- **Branch prefixes:** idea/, feature/, bug/, docs/, infra/
- **Plan directory:** plans/
- **Active index:** plans/active/
- **Delivered index:** plans/delivered/
`);
  // A plan naming a branch in prose (no claim reads it) beside a plan whose
  // only such mention carries a `<!-- deferred: ... -->` marker — the
  // "reported" and "excluded by the marker" halves of the contract together.
  w('plans/2026-10-03-unclaimed-branch.md', `# Unclaimed branch

## Status

- **State:** Approved
- **Type:** bug

## Slices

- \`bug/claimed-one\` — the real claim → #12
- Dependency work lands in \`bug/foreign-unclaimed\` first.
`);
  w('plans/2026-10-03-deferred-branch.md', `# Deferred branch

## Status

- **State:** Approved
- **Type:** bug

## Slices

- \`bug/claimed-two\` — the real claim → #34
- Dependency work lands in \`bug/foreign-deferred\` first. <!-- deferred: tracked separately -->
`);
  fs.mkdirSync(path.join(repo, 'plans', 'active'), { recursive: true });
  fs.mkdirSync(path.join(repo, 'plans', 'delivered'), { recursive: true });
  git(repo, 'add', '-A');
  git(repo, 'commit', '-q', '-m', 'plans');
  git(repo, 'push', '-q', 'origin', 'main');

  report = execFileSync('bash', [scan, '--offline'], { encoding: 'utf8', cwd: repo });
});
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

test('scan: section 24c names the plan and the branch no claim reads', () => {
  assert.match(
    report,
    /2026-10-03-unclaimed-branch\.md — branch 'bug\/foreign-unclaimed' is named by a list item no claim reads/,
    report,
  );
});

test('scan: section 24c prints a rewrite suggestion and the blocking sentence', () => {
  assert.match(
    report,
    /rewrite: either a claim line \(- `bug\/foreign-unclaimed` — <repo>: \.\.\. -> owner\/repo#N\) or <!-- deferred: <reason> -->/,
    report,
  );
  assert.match(report, /delivery refuses until this line changes/, report);
});

test('scan: section 24c is silent for an item carrying a deferred marker', () => {
  assert.doesNotMatch(report, /bug\/foreign-deferred/, report);
});

test('scan: section 24c sits ABOVE the blocking marker and gates delivery', () => {
  assert.ok(
    report.indexOf('== 24c. ') < report.indexOf('== blocking sections end =='),
    'above the marker',
  );
  const footer = report.trim().split('\n').at(-1);
  assert.match(footer, /\bunread_branch_items=1\b/, footer);
});

// A fixture repository per scan: CLAUDE.md, the index directories and the
// given plans, scanned offline. Returns the report.
const PREFIXES_CONFIG = `# Fixture project

## Plot Config

- **Branch prefixes:** idea/, feature/, bug/, docs/, infra/
- **Plan directory:** plans/
- **Active index:** plans/active/
- **Delivered index:** plans/delivered/
`;
const scanOver = (plans: { [s: string]: unknown; }|ArrayLike<unknown>) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-scan-unread-branch-items-'));
  try {
    const repo = path.join(root, 'repo');
    git(root, 'init', '--bare', '-q', '-b', 'main', path.join(root, 'origin.git'));
    git(root, 'clone', '-q', path.join(root, 'origin.git'), repo);
    git(repo, 'config', 'user.email', 'test@example.invalid');
    git(repo, 'config', 'user.name', 'Plot Test');
    git(repo, 'config', 'commit.gpgsign', 'false');
    fs.writeFileSync(path.join(repo, 'CLAUDE.md'), PREFIXES_CONFIG);
    for (const dir of ['plans/active', 'plans/delivered']) {
      fs.mkdirSync(path.join(repo, dir), { recursive: true });
      fs.writeFileSync(path.join(repo, dir, '.keep'), '');
    }
    for (const [name, content] of Object.entries(plans)) fs.writeFileSync(path.join(repo, 'plans', name), content);
    git(repo, 'add', '-A');
    git(repo, 'commit', '-q', '-m', 'plans');
    git(repo, 'push', '-q', 'origin', 'main');
    return execFileSync('bash', [scan, '--offline'], { encoding: 'utf8', cwd: repo });
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
};
const planWith = (slices: string) => `# A plan\n\n## Status\n\n- **State:** Approved\n- **Type:** bug\n\n## Slices\n\n${slices}\n`;
const footerOf = (report: string) => report.trim().split('\n').at(-1);

test('scan: section 24c reports a bold branch token and counts it', () => {
  const report = scanOver({ '2026-12-10-bold.md': planWith('- `bug/claimed` — the claim → #1\n- **bug/foo** in repo') });
  assert.match(report, /2026-12-10-bold\.md — branch 'bug\/foo' is named by a list item no claim reads/, report);
  assert.match(footerOf(report), /\bunread_branch_items=1\b/);
});

test('scan: section 24c is silent for a prose item naming a claimed branch', () => {
  const report = scanOver({ '2026-12-10-claimed.md': planWith('- `bug/foo` — the claim → #1\n- the reader moves to bug/foo first') });
  assert.match(report,
    /\(none — every list item naming a branch is a claim, a deferral, a move, or names only branches a claim in its repository reads\)/,
    report);
  assert.match(footerOf(report), /\bunread_branch_items=0\b/);
});

test('scan: section 24c reports the five repositories one claim line leaves unread', () => {
  const branch = 'infra/EWZKUS-3853-monotonie-waechter';
  const repos = ['ewz-kus-contracts', 'ewz-kus-billing', 'ewz-kus-crm', 'ewz-kus-notify', 'ewz-kus-reports', 'ewz-kus-auth'];
  const lines = repos.map((r) => `- **${r}** (dort eigener Branch ${branch}) — slice`).join('\n');
  const report = scanOver({
    '2026-12-10-six-repos.md': planWith(`${lines}\n- \`${branch}\` — ewz-kus-contracts: the slice → owner/ewz-kus-contracts#1`),
  });
  for (const r of repos.slice(1)) assert.match(report, new RegExp(`no claim reads: - \\*\\*${r}\\*\\*`), r);
  assert.doesNotMatch(report, /no claim reads: - \*\*ewz-kus-contracts\*\*/);
  assert.match(footerOf(report), /\bunread_branch_items=5\b/);
});

// The fallback line of every section that prints through print_or and runs
// offline, over a repository with no plan. One assertion per section.
const EMPTY_FALLBACKS = {
  '1': '(none — all plot-managed plans consistent)',
  '2': '(none)',
  '3': '(none)',
  '4': '(no active plans with resolvable impl branches)',
  '5': '(none)',
  '7': '(none — every slice holds a single branch)',
  '8': '(none — every slice name is a label)',
  '9': '(none — every sprint member names a plan)',
  '10': '(none — every listed plan names its sprint)',
  '11': '(none — every listed plan agrees with its sprint)',
  '12': '(none — the convenience indexes match the plans)',
  '13': "(none — every unchecked item's plan is still open)",
  '14': '(none — every branch is claimed by exactly one plan)',
  '15': '(none — no Draft or Design plan has been amended since the round it records)',
  '16': "(none — every sprint's phase matches the index)",
  '17': "(none — no open sprint's release has shipped)",
  '18': '(none — every live slice claiming a wait carries the annotation)',
  '19': '(none — every branch with changes is named by a plan or carried by a PR)',
  '24': '(none — every heading that names a branch was read)',
};
let emptyReport;
const sectionBody = (number: string) => {
  emptyReport ??= scanOver({});
  const at = emptyReport.indexOf(`\n== ${number}. `);
  assert.ok(at >= 0, `section ${number} is printed`);
  return emptyReport.slice(at + 1).split('\n')[1].trim();
};
for (const [number, fallback] of Object.entries(EMPTY_FALLBACKS)) {
  test(`scan: an empty section ${number} prints its fallback line`, () => {
    assert.equal(sectionBody(number), fallback);
  });
}

test('scan: print_or prints the fallback and one newline for empty text', () => {
  const def = fs.readFileSync(scan, 'utf8').split('\n').find((l) => l.startsWith('print_or()'));
  const run = (args: string[]) => execFileSync('bash', ['-c', `${def}\nprint_or "$@"`, 'print_or', ...args], { encoding: 'utf8' });
  assert.equal(run(['', '  (none)']), '  (none)\n');
  assert.equal(run(['a\\tb\\n', '  (none)']), 'a\tb\n');
  assert.equal(run(['a', '  (none)']), 'a');
});
