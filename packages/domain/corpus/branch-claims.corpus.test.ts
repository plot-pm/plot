import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { beforeAll, describe, expect, it } from 'vitest';

import { branchClaims, DEFAULT_BRANCH_PREFIXES, parseBranchPrefixes } from '../src/rules/cross-repo-reference.js';
import { compareField, describingAs, type Disagreement, type Sides } from './compare.js';
import { listPlanFiles, readPlanMeta, type Estate } from './production.js';

/**
 * `branchClaims` against `plot-plan-meta.sh`: do they name the same branches
 * for every plan under `docs/plans/`?
 *
 * Both read the branches a plan's slice sections claim, and the PR numbers
 * their arrows name outside comments and code spans (`unquoted`). `plot-plan-meta.sh`
 * claims a list line only when its token starts with a `Branch prefixes` entry;
 * `branchClaims` takes the same entries as a parameter. The subject is the plan's
 * slug and the compared readings are the sorted sets of branch names and of PR
 * numbers.
 *
 * ON A DISAGREEMENT THE BRANCH STOPS. Adjusting either side to make this pass is
 * the one move forbidden (`docs/shell-and-domain.md`).
 */

const ROOT = new URL('../../..', import.meta.url).pathname.replace(/\/$/, '');
const estate: Estate = { root: ROOT };

const SIDES: Sides = { left: 'rule', right: 'shell' };
const report = describingAs(SIDES);

/** Plans a file-list line under `## Slices` made `plot-deliver --release` refuse, 2026-11-07. */
const REFUSED_SLUGS: readonly string[] = [
  'continue-and-the-agent-panel-refuse',
  'controller-gate-refuses-read-only-commands',
  'open-plot-review-findings-from-the',
  'partial-board-pulse-reported-as-unknown',
  'plot-fleetctl-stop-unloads-another-checkout',
  'restart-refuses-unknown-branch-when-it',
];

/**
 * Plans whose heading names its branch in backticks, `(Branch: \`infra/x\`)`.
 * `plot-plan-meta.sh` reads that spelling and `HEADING_CLAIM` does not, so the
 * rule reads no branch where the shell reads three. The divergence predates the
 * prefix filter and the brief leaves `HEADING_CLAIM` unchanged; it is declared
 * here, with both readings, so that a change to either side fails this file.
 */
const KNOWN_DIVERGENCES: ReadonlyMap<string, { rule: string[]; shell: string[] }> = new Map([
  [
    'a-parsed-plan-joins-the-index',
    {
      rule: [],
      shell: [
        'infra/a-parsed-plan-joins-the-index',
        'infra/the-parse-is-a-pure-function',
        'infra/the-scan-reads-the-plan-index',
      ],
    },
  ],
  [
    'the-board-updates-an-index',
    {
      rule: [],
      shell: [
        'bug/every-tool-call-updates-the-index',
        'bug/the-board-updates-an-index',
        'bug/the-index-serves-its-consumers',
      ],
    },
  ],
]);

/**
 * Plans whose PR readings differ for a reason other than quoting, with both
 * readings. `plot-plan-meta.sh` reads an arrow on a wrapped continuation line of
 * a list item and on any list line of the old shape; `branchClaims` reads claim
 * lines only. `branchClaims` reads `→ #N` after a `(Branch: …)` heading, and
 * `plot-plan-meta.sh` reads only the heading's `PR: #N`. Declared so that a
 * change to either side fails this file.
 */
const KNOWN_PR_DIVERGENCES: ReadonlyMap<string, { rule: string[]; shell: string[] }> = new Map([
  ['fleet-knows-what-collides', { rule: [], shell: ['144', '154', '156'] }],
  ['board-survives-its-agents', { rule: [], shell: ['166', '170', '172'] }],
  ['dispatch-hands-over-work', { rule: [], shell: ['158', '159', '167'] }],
  ['waves-name-themselves', { rule: [], shell: ['330', '367'] }],
  ['the-registry-supervises-its-agents', { rule: ['609'], shell: ['609', '629'] }],
  ['the-board-says-slice', { rule: [], shell: ['678', '680', '682'] }],
  ['the-domain-owns-the-agent-lifecycle', { rule: ['695', '699'], shell: ['679', '685', '686', '689', '692', '695', '699'] }],
  ['the-workflow-owns-the-word-phase', { rule: ['711', '739'], shell: ['711', '721', '739', '757', '776'] }],
  ['the-ci-key-carries-its-instance', { rule: [], shell: ['853', '855'] }],
  ['a-slice-waits-on-every-branch-it-names', { rule: ['1253', '1265'], shell: ['1265'] }],
]);

const slugOf = (file: string): string => file.replace(/^.*\//, '').replace(/\.md$/, '').replace(/^\d{4}-\d{2}-\d{2}-/, '');

const sorted = (names: Iterable<string>): string[] => [...new Set(names)].sort();

/** The branch names `plot-plan-meta.sh` read, in its two dialects. */
const shellBranches = (record: Record<string, unknown>): string[] => {
  const waves = (record.waves ?? []) as { branches?: { branch: string }[] }[];
  return sorted([
    ...((record.branches ?? []) as string[]),
    ...waves.flatMap((wave) => (wave.branches ?? []).map((b) => b.branch)),
  ]);
};

/** The PR numbers `branchClaims` reads, as sorted strings; the shell keeps no repository. */
const rulePrs = (text: string): string[] =>
  sorted(branchClaims(text, prefixes).flatMap((c) => (c.reference === null ? [] : [String(c.reference.number)])));

/** The PR numbers `plot-plan-meta.sh` read, as sorted strings. */
const shellPrs = (record: Record<string, unknown>): string[] => sorted(((record.prs ?? []) as unknown[]).map(String));

const prefixes = parseBranchPrefixes(
  execFileSync('bash', [`${ROOT}/skills/plot/scripts/plot-config.sh`, 'get', 'Branch prefixes', ''], {
    cwd: ROOT,
    encoding: 'utf8',
  }).trim() || DEFAULT_BRANCH_PREFIXES.join(', '),
);

describe('branchClaims against plot-plan-meta.sh', () => {
  let files: string[] = [];
  let records: Record<string, unknown>[] = [];

  beforeAll(() => {
    files = listPlanFiles(estate);
    records = readPlanMeta(estate, files);
  });

  it('names the same branches for every plan', () => {
    expect(records.length).toBe(files.length);
    const found: Disagreement[] = [];
    files.forEach((file, i) => {
      const rule = sorted(branchClaims(readFileSync(`${ROOT}/${file}`, 'utf8'), prefixes).map((c) => c.branch));
      const slug = slugOf(file);
      const shell = shellBranches(records[i]!);
      const known = KNOWN_DIVERGENCES.get(slug);
      if (known !== undefined) {
        expect({ rule, shell }, `${slug} diverges as declared`).toEqual(known);
        return;
      }
      compareField(found, `branchclaims-vs-plan-meta :: ${slug}`, 'branches', rule, shell);
    });
    expect(found.map(report)).toEqual([]);
  });

  it('names the same PRs for every plan', () => {
    expect(records.length).toBe(files.length);
    const found: Disagreement[] = [];
    files.forEach((file, i) => {
      const rule = rulePrs(readFileSync(`${ROOT}/${file}`, 'utf8'));
      const slug = slugOf(file);
      const shell = shellPrs(records[i]!);
      const known = KNOWN_PR_DIVERGENCES.get(slug);
      if (known !== undefined) {
        expect({ rule, shell }, `${slug} diverges as declared`).toEqual(known);
        return;
      }
      compareField(found, `branchclaims-vs-plan-meta :: ${slug}`, 'prs', rule, shell);
    });
    expect(found.map(report)).toEqual([]);
  });

  it('reads no PR from an arrow quoted in a comment or a code span, on either side', () => {
    const dir = mkdtempSync(join(tmpdir(), 'plot-branch-claims-'));
    try {
      const file = join(dir, '2026-12-11-quoting.md');
      const text = [
        '# Q', '', '## Status', '', '- **State:** Approved', '- **Type:** bug', '',
        '## Slices', '', '### One', '',
        '- `bug/a` — reads `→ #7` and `→ owner/other#8` <!-- tests: quotes → owner/other#1 --> → #4145',
        '- `bug/b` — a stray ` tick → #12',
        '- `bug/c` — <!-- a ` b --> → #13',
        '',
      ].join('\n');
      writeFileSync(file, text);
      const [record] = readPlanMeta(estate, [file]);
      const found: Disagreement[] = [];
      compareField(found, 'branchclaims-vs-plan-meta :: quoting', 'prs', rulePrs(text), shellPrs(record!));
      expect(found.map(report)).toEqual([]);
      expect(rulePrs(text)).toEqual(['12', '13', '4145']);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it.each(REFUSED_SLUGS)('reads %s, which a file-list line made refuse', (slug) => {
    const file = files.find((f) => slugOf(f) === slug);
    expect(file, `${slug} is under docs/plans/`).toBeDefined();
    const names = branchClaims(readFileSync(`${ROOT}/${file}`, 'utf8'), prefixes).map((c) => c.branch);
    expect(names.length).toBeGreaterThan(0);
    for (const name of names) expect(prefixes.some((p) => name.startsWith(`${p}/`))).toBe(true);
  });

  it('answers alike on a path and an idea plan, and parts on a glob as declared', () => {
    const dir = mkdtempSync(join(tmpdir(), 'plot-branch-claims-'));
    try {
      const file = join(dir, '2026-11-07-tokens.md');
      const text = [
        '# T', '', '## Status', '', '- **State:** Approved', '- **Type:** bug', '',
        '## Slices', '', '### One', '',
        '- `bug/real` — work',
        '- `docs/plans/a.md` — a path',
        '- `bug/*` — a glob',
        '- `idea/some-plan` — a plan',
        '- `skills/plot-fleet/SKILL.md` — a path',
        '',
      ].join('\n');
      writeFileSync(file, text);
      const [record] = readPlanMeta(estate, [file]);
      // `plot-plan-meta.sh` claims every backticked token after a prefix, `bug/*`
      // included; `branchClaims` reads `[A-Za-z0-9_./-]` and so reads no glob.
      // Both claim a path under a prefix (`docs/plans/a.md`) and `idea/some-plan`.
      // The glob is the one declared difference; the rest must agree.
      const rule = sorted(branchClaims(text, prefixes).map((c) => c.branch));
      const shell = shellBranches(record!).filter((name) => name !== 'bug/*');
      expect(shellBranches(record!)).toContain('bug/*');
      const found: Disagreement[] = [];
      compareField(found, 'branchclaims-vs-plan-meta :: tokens', 'branches', rule, shell);
      expect(found.map(report)).toEqual([]);
      expect(rule).toEqual(['bug/real', 'docs/plans/a.md', 'idea/some-plan']);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
