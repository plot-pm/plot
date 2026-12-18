// Contract test: CI runs its checks in tiers, and a job in a later tier waits
// on the tier before it.
//
// `ci.yml` has `select` (tier 0), `gates` (tier 1: the static steps), the
// tier-2 jobs (`checks`, `corpus`, `helper-contracts-1`, `helper-contracts-2`,
// `board-integration`, `macos-shell-contract`, `node-floor`). A failed `gates`
// skips every job still waiting only when each of them says
// `needs: [..., gates]` and tests `needs.gates.result == 'success'`; a job
// that drops either runs on after a red static gate.
//
// `tierRefusals` reads a copy of the workflow as text and returns one line per
// defect. The test runs it over the real file (no defect) and over copies
// carrying one defect each (refused).
//
// Part of docs/plans/2026-11-09-quality-gates-fail-fast.md.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const CI = fs.readFileSync(path.join(here, '..', '..', '.github', 'workflows', 'ci.yml'), 'utf8');

const TIER_2 = ['checks', 'corpus', 'helper-contracts-1', 'helper-contracts-2', 'board-integration', 'macos-shell-contract', 'node-floor'];
const GATES_CAP_MINUTES = 4;

/** The top-level job names of a workflow text, in file order. */
const jobNames = (ci: string) => {
  const lines = ci.split('\n');
  const from = lines.indexOf('jobs:');
  return lines
    .slice(from + 1)
    .map((l: string) => /^ {2}([A-Za-z_][A-Za-z0-9_-]*):$/.exec(l))
    .filter((m): m is RegExpExecArray => m !== null)
    .map((m) => m[1]);
};

/** The lines of one top-level job, from its `  <name>:` line to the next job. */
const jobLines = (ci: string, name: string) => {
  const lines = ci.split('\n');
  const start = lines.indexOf(`  ${name}:`);
  if (start === -1) return null;
  const rest = lines.slice(start + 1).findIndex((l: string) => /^ {2}[A-Za-z_][A-Za-z0-9_-]*:/.test(l));
  return lines.slice(start, rest === -1 ? lines.length : start + 1 + rest);
};

/** The job's header lines, those before its `steps:`. */
const headerOf = (lines: string[]) => lines.slice(0, lines.indexOf('    steps:'));

/** The job names in the job's `needs:` line, or [] when it has none. */
const needsOf = (header: string[]) => {
  const line = header.find((l: string) => /^ {4}needs:/.test(l));
  if (!line) return [];
  return line
    .replace(/^ {4}needs:/, '')
    .replace(/[[\]]/g, '')
    .split(',')
    .map((s: string) => s.trim())
    .filter(Boolean);
};

const BASE_GATES = ['check-shell-lines.sh pr', 'check-decision-count.sh pr', 'check-sprint-members.sh'];

// The bundle gate reads `origin/main` on every pull request: a branch carries
// `main`'s build, and the commit hook compares with the same base.
const BUNDLE_GATE = 'check-no-bundle-diff.sh';

/** One line per merge-base gate call in `ci` that names `origin/main`, or lacks the pull request's base. */
const gateBaseRefusals = (ci: string) => {
  const out = [];
  const calls = ci.split('\n').filter((l: string) => !/^\s*#/.test(l) && l.includes('./scripts/check-'));
  for (const gate of BASE_GATES) {
    const mine = calls.filter((l: string) => l.includes(`./scripts/${gate}`));
    if (mine.length === 0) out.push(`${gate}: no call in ci.yml`);
    if (mine.some((l: string) => l.includes('origin/main'))) out.push(`${gate}: a call passes origin/main instead of the pull request's base`);
    if (!mine.some((l: string) => l.includes('origin/$GITHUB_BASE_REF'))) out.push(`${gate}: no call passes origin/$GITHUB_BASE_REF`);
  }
  const bundle = calls.filter((l: string) => l.includes(`./scripts/${BUNDLE_GATE}`));
  if (bundle.length === 0) out.push(`${BUNDLE_GATE}: no call in ci.yml`);
  if (bundle.some((l: string) => l.includes('$GITHUB_BASE_REF'))) out.push(`${BUNDLE_GATE}: a call passes the pull request's base instead of origin/main`);
  return out;
};

/** One line per way `ci` breaks the tier contract. */
export const tierRefusals = (ci: string) => {
  const out = [];
  const names = jobNames(ci);
  if (!names.includes('gates')) out.push('gates: the tier-1 job is missing');
  for (const name of TIER_2) {
    const lines = jobLines(ci, name);
    if (!lines) {
      out.push(`${name}: the job is missing`);
      continue;
    }
    const header = headerOf(lines);
    const needs = needsOf(header);
    if (!needs.includes('gates')) out.push(`${name}: needs: lacks gates`);
    if (!header.some((l: string) => /^ {4}if:/.test(l) && l.includes("needs.gates.result == 'success'"))) {
      out.push(`${name}: if: does not test needs.gates.result == 'success'`);
    }
  }
  for (const line of ci.split('\n')) {
    const m = /uses:\s*actions\/(upload|download)-artifact@(\S+)/.exec(line);
    if (m && !/^[0-9a-f]{40}$/.test(m[2])) out.push(`actions/${m[1]}-artifact is not pinned by a full commit SHA: ${m[2]}`);
  }
  const validate = jobLines(ci, 'validate');
  if (validate && !needsOf(headerOf(validate)).includes('gates')) out.push('validate: needs: lacks gates');
  if (validate && !validate.some((l: string) => /^\s+require gates "\$GATES" true$/.test(l))) {
    out.push('validate: does not require gates');
  }
  if (validate && !validate.some((l: string) => /^\s+require checks "\$CHECKS" "\$CHECKS_SELECTED"$/.test(l))) {
    out.push('validate: does not require checks against the select output');
  }
  if (validate && !validate.some((l: string) => /^\s+CHECKS_SELECTED: \$\{\{ needs\.select\.outputs\.checks \}\}$/.test(l))) {
    out.push('validate: CHECKS_SELECTED does not read needs.select.outputs.checks');
  }
  for (const name of names) {
    const lines = jobLines(ci, name)!;
    const at = lines.findIndex((l: string) => /^ {4}timeout-minutes: \d+$/.test(l));
    if (at === -1 || at > lines.indexOf('    steps:')) {
      out.push(`${name}: no job-level timeout-minutes`);
      continue;
    }
    if (!lines.slice(Math.max(0, at - 5), at).some((l: string) => /^ {4}#/.test(l))) {
      out.push(`${name}: the timeout-minutes cap has no comment in the five lines above it`);
    }
  }
  out.push(...gateBaseRefusals(ci));
  const gates = jobLines(ci, 'gates');
  const cap = gates?.find((l: string) => /^ {4}timeout-minutes: \d+$/.test(l));
  if (cap && Number(cap.split(':')[1]) > GATES_CAP_MINUTES) {
    out.push(`gates: the cap is above ${GATES_CAP_MINUTES} minutes`);
  }
  return out;
};

/** Replaces the first match of `from` (text or pattern) inside the job named `name`. */
const mutate = (name: string, from: string | RegExp, to: string) => {
  const block = jobLines(CI, name)!.join('\n');
  const changed = block.replace(from, to);
  assert.notEqual(changed, block, `${name}: fixture text moved: ${from}`);
  return CI.replace(block, changed);
};

for (const [gate, from] of [
  ['check-shell-lines.sh pr', './scripts/check-shell-lines.sh pr "origin/$GITHUB_BASE_REF"'],
  ['check-decision-count.sh pr', './scripts/check-decision-count.sh pr "origin/$GITHUB_BASE_REF"'],
  ['check-sprint-members.sh', './scripts/check-sprint-members.sh "origin/$GITHUB_BASE_REF"'],
]) {
  test(`${gate}: a copy that passes origin/main is refused`, () => {
    const copy = CI.replace(from, from.replace('origin/$GITHUB_BASE_REF', 'origin/main'));
    assert.notEqual(copy, CI, `fixture text moved: ${from}`);
    const bad = tierRefusals(copy);
    assert.ok(bad.some((l) => l.startsWith(`${gate}: a call passes origin/main`)), bad.join('\n'));
  });
}

test('check-no-bundle-diff.sh: a copy that passes origin/$GITHUB_BASE_REF is refused', () => {
  const from = './scripts/check-no-bundle-diff.sh\n';
  const copy = CI.replace(from, './scripts/check-no-bundle-diff.sh . HEAD "origin/$GITHUB_BASE_REF"\n');
  assert.notEqual(copy, CI, `fixture text moved: ${from}`);
  const bad = tierRefusals(copy);
  assert.ok(bad.some((l) => l.startsWith('check-no-bundle-diff.sh: a call passes the pull request\'s base')), bad.join('\n'));
});

test('ci.yml holds the tier contract', () => {
  assert.deepEqual(tierRefusals(CI), []);
});

for (const name of TIER_2) {
  test(`${name}: a copy without gates in needs: is refused`, () => {
    const copy = mutate(name, /\n {4}needs: \[select, gates/, '\n    needs: [select');
    const bad = tierRefusals(copy);
    assert.ok(bad.includes(`${name}: needs: lacks gates`), bad.join('\n'));
  });

  test(`${name}: a copy whose if: ignores the gates result is refused`, () => {
    const copy = mutate(name, "needs.gates.result == 'success'", 'true');
    const bad = tierRefusals(copy);
    assert.ok(bad.some((l) => l.startsWith(`${name}: if: does not test needs.gates.result`)), bad.join('\n'));
  });
}

test('an artifact action pinned by tag instead of SHA is refused', () => {
  const copy = CI.replace(/actions\/upload-artifact@[0-9a-f]{40} # v\d+\.\d+\.\d+/, 'actions/upload-artifact@v7');
  assert.notEqual(copy, CI);
  assert.ok(tierRefusals(copy).includes('actions/upload-artifact is not pinned by a full commit SHA: v7'));
});

test('validate: a copy that does not require gates is refused', () => {
  const copy = mutate('validate', 'require gates "$GATES" true', 'true');
  assert.ok(tierRefusals(copy).includes('validate: does not require gates'));
});

test('validate: a copy that requires checks unconditionally is refused', () => {
  const copy = mutate('validate', 'require checks "$CHECKS" "$CHECKS_SELECTED"', 'require checks "$CHECKS" true');
  assert.ok(tierRefusals(copy).includes('validate: does not require checks against the select output'));
});

test('validate: a copy whose CHECKS_SELECTED reads another output is refused', () => {
  const copy = mutate('validate', 'needs.select.outputs.checks }}', 'needs.select.outputs.board }}');
  assert.ok(tierRefusals(copy).includes('validate: CHECKS_SELECTED does not read needs.select.outputs.checks'));
});

/** Runs validate's require step with the given job results and answers its exit code. */
const requireRun = (env: NodeJS.ProcessEnv|undefined) => {
  const lines = jobLines(CI, 'validate')!;
  const at = lines.findIndex((l: string) => l === '      - name: Require the selected jobs');
  const run = lines.findIndex((l: string, i: number) => i > at && l === '        run: |');
  const body = [];
  for (const l of lines.slice(run + 1)) {
    if (l !== '' && !l.startsWith('          ')) break;
    body.push(l.slice(10));
  }
  return spawnSync('bash', ['-c', body.join('\n')], { env: { PATH: process.env.PATH, ...env }, encoding: 'utf8' }).status;
};

test('validate passes a skipped checks job only where the selection named it false', () => {
  const plan = {
    GATES: 'success',
    CHECKS: 'skipped',
    CHECKS_SELECTED: 'false',
    HELPER_CONTRACTS_1: 'skipped',
    HELPER_CONTRACTS_2: 'skipped',
    HELPER_CONTRACTS_SELECTED: 'false',
    BOARD_INTEGRATION: 'skipped',
    BOARD_INTEGRATION_SELECTED: 'false',
    NODE_FLOOR: 'skipped',
    NODE_FLOOR_SELECTED: 'false',
  };
  assert.equal(requireRun(plan), 0, 'a plan-only selection');
  assert.equal(requireRun({ ...plan, CHECKS_SELECTED: 'true' }), 1, 'checks skipped while selected');
  assert.equal(requireRun({ ...plan, CHECKS_SELECTED: '' }), 1, 'checks skipped with no selection');
  assert.equal(requireRun({ ...plan, CHECKS: 'success', CHECKS_SELECTED: 'true' }), 0, 'checks ran');
});

test('validate passes a plan-only selection whose contract readers ran, and fails one whose reader failed', () => {
  // `ci-job-map.jq` selects `contracts` for a plan-only change with estate
  // readers and keeps `checks` false. The `corpus` job is not in validate's
  // needs, for a plan-only change as for any other.
  const readers = {
    GATES: 'success',
    CHECKS: 'skipped',
    CHECKS_SELECTED: 'false',
    HELPER_CONTRACTS_1: 'success',
    HELPER_CONTRACTS_2: 'success',
    HELPER_CONTRACTS_SELECTED: 'true',
    BOARD_INTEGRATION: 'skipped',
    BOARD_INTEGRATION_SELECTED: 'false',
    NODE_FLOOR: 'skipped',
    NODE_FLOOR_SELECTED: 'false',
  };
  assert.equal(requireRun(readers), 0, 'the readers ran and checks was skipped');
  assert.equal(requireRun({ ...readers, HELPER_CONTRACTS_1: 'failure' }), 1, 'a reader half failed');
  assert.equal(requireRun({ ...readers, HELPER_CONTRACTS_2: 'skipped' }), 1, 'a selected reader half was skipped');
});

test('validate: a copy whose needs: lacks gates is refused', () => {
  const copy = mutate('validate', 'needs: [select, gates, checks,', 'needs: [select, checks,');
  assert.ok(tierRefusals(copy).includes('validate: needs: lacks gates'));
});

test('a job with no job-level timeout-minutes is refused', () => {
  const copy = mutate('corpus', '    timeout-minutes: 15\n', '');
  assert.ok(tierRefusals(copy).includes('corpus: no job-level timeout-minutes'));
});

test('a cap with no comment in the five lines above it is refused', () => {
  const lines = jobLines(CI, 'validate')!;
  const at = lines.findIndex((l: string) => /^ {4}timeout-minutes: /.test(l));
  const bare = lines.filter((l: string, i: number) => i >= at || i < at - 5 || !/^ {4}#/.test(l)).join('\n');
  assert.notEqual(bare, lines.join('\n'), 'fixture: a comment sits above the cap');
  const copy = CI.replace(lines.join('\n'), bare);
  assert.ok(
    tierRefusals(copy).includes('validate: the timeout-minutes cap has no comment in the five lines above it'),
    tierRefusals(copy).join('\n'),
  );
});

test('a gates cap above four minutes is refused', () => {
  const copy = mutate('gates', 'timeout-minutes: 4', 'timeout-minutes: 12');
  assert.ok(tierRefusals(copy).includes('gates: the cap is above 4 minutes'));
});

test('a copy without the gates job is refused', () => {
  const copy = CI.replace('\n  gates:\n', '\n  gatez:\n');
  assert.ok(tierRefusals(copy).includes('gates: the tier-1 job is missing'));
});

test('gates holds the static steps and no test suite', () => {
  const block = jobLines(CI, 'gates')!.join('\n');
  for (const step of ['Validate skills parse', 'Plan headings say Slices', 'Domain typecheck', 'Board typecheck', 'Changesets name real workspace packages']) {
    assert.ok(block.includes(`- name: ${step}`), `gates must hold ${step}`);
  }
  const checks = jobLines(CI, 'checks')!.join('\n');
  for (const step of ['Gate tests', 'E2E choreography tests', 'Domain tests + coverage gate', 'Board tests']) {
    assert.ok(checks.includes(`- name: ${step}`), `checks must keep ${step}`);
    assert.ok(!block.includes(`- name: ${step}`), `gates must not hold ${step}`);
  }
});
