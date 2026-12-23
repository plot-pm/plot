// Contract test for skills/plot/scripts/plot-state-gate.sh — the lifecycle-field
// gate. Builds throwaway git repos to pin what it refuses and what it lets
// through: a hand-written transition blocks and names its command, a creation
// from a template passes, an unchanged State: line passes, and an owning
// script's receipt clears exactly one commit.
//
// THE RECEIPT IS EXERCISED THROUGH THE SAME FILE THE OWNERS SOURCE. A test that
// wrote a receipt by hand would pin the gate's reader against a fixture rather
// than against the writer, which is the drift `plot-pr-merged.sh` was extracted
// to prevent.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { mkdtempSync, writeFileSync, mkdirSync, readFileSync, readdirSync, existsSync, rmSync, symlinkSync, type PathLike } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

// EVERY TEMP PATH THIS FILE CREATES, REMOVED BY THE EXACT NAME `mkdtempSync`
// RETURNED. Measured 2026-09-30: this file left 21 directories behind. One
// `process.on('exit')` rather than a cleanup per case, so a new case is covered
// without remembering to add one. Never a glob over the shared temp directory.
// A FUNCTION DECLARATION HOLDING ITS OWN STATE, because `before()` hooks and
// helpers ABOVE this point call it. A function declaration is hoisted whole,
// but a `const` it closes over stays in the temporal dead zone until the
// module reaches it — measured here as `ReferenceError: Cannot access
// 'tempPaths' before initialization`. The list hangs off the function object,
// which exists from the first line of the module.
function trackTemp(dir: string) {
  (trackTemp.paths ??= []).push(dir);
  return dir;
}
/** The list of temporary directories this file made, hanging off `trackTemp`. */
declare namespace trackTemp {
  let paths: string[] | undefined;
}
process.on('exit', () => {
  for (const dir of trackTemp.paths ?? []) rmSync(dir, { recursive: true, force: true });
});

const here = path.dirname(fileURLToPath(import.meta.url));
const scripts = path.join(here, '..', '..', 'skills', 'plot', 'scripts');
const gate = path.join(scripts, 'plot-state-gate.sh');
const receipt = path.join(scripts, 'plot-state-receipt.sh');

const plan = (state: string) => `# P\n\n## Status\n\n- **State:** ${state}\n- **Type:** feature\n`;
const sprint = (state: string) => `# S\n\n## Status\n\n- **State:** ${state}\n- **Release:** 1.0.0\n`;

// A repo carrying one committed plan, plus whatever the case stages on top.
function repo({ files = {}, committed = {} }: { files?: Record<string, string>; committed?: Record<string, string> } = {}) {
  const tmp = trackTemp(mkdtempSync(path.join(tmpdir(), 'plot-state-gate-')));
  const dir = path.join(tmp, 'repo');
  mkdirSync(dir, { recursive: true });
  const sh = (c: string) => execSync(c, { cwd: dir, stdio: 'pipe' });
  sh('git init -q -b main && git config user.email t@t && git config user.name t && git config commit.gpgsign false');

  const write = (rel: string, body: string) => {
    const full = path.join(dir, rel);
    mkdirSync(path.dirname(full), { recursive: true });
    writeFileSync(full, body);
  };
  for (const [rel, body] of Object.entries(committed)) write(rel, body);
  sh('git add -A && git commit -qm init --allow-empty');
  for (const [rel, body] of Object.entries(files)) write(rel, body);
  sh('git add -A');
  return dir;
}

function run(dir: string, command = 'git commit -m x') {
  const env = { ...process.env };
  delete env.PLOT_UNATTENDED;
  return spawnSync('bash', [gate], {
    cwd: dir,
    env,
    input: JSON.stringify({ tool_input: { command } }),
    encoding: 'utf8',
  });
}

// The owner's half, through the file the owning scripts source.
function recordReceipt(dir: string, rel: string, value: string) {
  execSync(
    `. "${receipt}" && record_state_receipt "${path.join(dir, rel)}" "${value}"`,
    { cwd: dir, shell: '/bin/bash', stdio: 'pipe' },
  );
}

test('state gate: a hand-written plan transition is refused and names its command', () => {
  const dir = repo({
    committed: { 'docs/plans/2026-01-01-x.md': plan('Draft') },
    files: { 'docs/plans/2026-01-01-x.md': plan('Approved') },
  });
  const r = run(dir);
  assert.equal(r.status, 2, `must block (stderr: ${r.stderr})`);
  assert.match(r.stderr, /Draft -> Approved/);
  assert.match(r.stderr, /\/plot-approve x/, 'the refusal names the command that owns the write');
});

test('state gate: run from outside the fixture, git -C <dir> commit is still read', () => {
  const dir = repo({
    committed: { 'docs/plans/2026-01-01-x.md': plan('Draft') },
    files: { 'docs/plans/2026-01-01-x.md': plan('Approved') },
  });
  const outside = trackTemp(mkdtempSync(path.join(tmpdir(), 'plot-state-gate-outside-')));
  const env = { ...process.env };
  delete env.PLOT_UNATTENDED;
  const r = spawnSync('bash', [gate], {
    cwd: outside,
    env,
    input: JSON.stringify({ tool_input: { command: `git -C ${dir} commit -m x` } }),
    encoding: 'utf8',
  });
  assert.equal(r.status, 2, `must refuse from outside the fixture (stderr: ${r.stderr})`);
});

test('state gate: Approved -> Delivered names /plot-deliver, not /plot-approve', () => {
  const dir = repo({
    committed: { 'docs/plans/2026-01-01-x.md': plan('Approved') },
    files: { 'docs/plans/2026-01-01-x.md': plan('Delivered') },
  });
  const r = run(dir);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /\/plot-deliver x/);
});

test('state gate: a hand-written sprint transition names /plot-sprint and its verb', () => {
  const dir = repo({
    committed: { 'docs/sprints/2026-W01-s.md': sprint('Committed') },
    files: { 'docs/sprints/2026-W01-s.md': sprint('Active') },
  });
  const r = run(dir);
  assert.equal(r.status, 2, `must block (stderr: ${r.stderr})`);
  assert.match(r.stderr, /\/plot-sprint s start/, 'Active is reached by `start`');
});

// 2026-09-08's actual input: `State: Planned`, a word the lifecycle does not
// have, written by hand. The gate cannot judge the word — that is
// setSprintState's answer — but it can refuse the writer, which is the whole
// claim: routed to the command, the word would have been refused by name.
test('state gate: a state no lifecycle admits is still refused as a hand edit', () => {
  const dir = repo({
    committed: { 'docs/sprints/2026-W01-s.md': sprint('Planning') },
    files: { 'docs/sprints/2026-W01-s.md': sprint('Planned') },
  });
  const r = run(dir);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /Planning -> Planned/);
});

test('state gate: a plan created from a template passes — a creation is not an edit', () => {
  const dir = repo({ files: { 'docs/plans/2026-01-02-new.md': plan('Draft') } });
  const r = run(dir);
  assert.equal(r.status, 0, `a new plan must commit (stderr: ${r.stderr})`);
});

test('state gate: a sprint created from a template passes', () => {
  const dir = repo({ files: { 'docs/sprints/2026-W02-new.md': sprint('Planning') } });
  const r = run(dir);
  assert.equal(r.status, 0, `a new sprint must commit (stderr: ${r.stderr})`);
});

// The common case by a wide margin: a plan gains a Started: record, a branch
// annotation, a Notes paragraph. The State: line rides along in the hunk and is
// not what changed.
test('state gate: an unchanged State line passes while the rest of the plan changes', () => {
  const dir = repo({
    committed: { 'docs/plans/2026-01-01-x.md': plan('Approved') },
    files: { 'docs/plans/2026-01-01-x.md': plan('Approved') + '\n## Notes\n\nmore\n' },
  });
  const r = run(dir);
  assert.equal(r.status, 0, `stderr: ${r.stderr}`);
});

test('state gate: a file outside the plan and sprint directories is not its business', () => {
  const dir = repo({
    committed: { 'docs/notes.md': plan('Draft') },
    files: { 'docs/notes.md': plan('Approved') },
  });
  const r = run(dir);
  assert.equal(r.status, 0, `stderr: ${r.stderr}`);
});

// A plan that QUOTES a status block to document the format — several in this
// repo do. The reader is scoped to the `## Status` section, so an illustration
// below it is prose, not a transition.
test('state gate: a State line outside the Status section is prose', () => {
  const quoted = (s: string) => `# P\n\n## Status\n\n- **State:** Draft\n\n## Format\n\n- **State:** ${s}\n`;
  const dir = repo({
    committed: { 'docs/plans/2026-01-01-x.md': quoted('Approved') },
    files: { 'docs/plans/2026-01-01-x.md': quoted('Delivered') },
  });
  const r = run(dir);
  assert.equal(r.status, 0, `stderr: ${r.stderr}`);
});

test('state gate: an owning script’s receipt clears the transition', () => {
  const dir = repo({
    committed: { 'docs/plans/2026-01-01-x.md': plan('Draft') },
    files: { 'docs/plans/2026-01-01-x.md': plan('Approved') },
  });
  recordReceipt(dir, 'docs/plans/2026-01-01-x.md', 'Approved');
  const r = run(dir);
  assert.equal(r.status, 0, `the owner must pass (stderr: ${r.stderr})`);
});

// Draft -> Design is a person's move. `plot-needs-design.mjs` writes its receipt
// with the TypeScript `recordStateReceipt` in `entry/ladder.ts`, so this case
// calls that writer, not the shell `record_state_receipt` the owners above use.
test('state gate: Draft -> Design passes with the needs-design bundle’s receipt', async () => {
  const { recordStateReceipt } = await import(
    path.join(here, '..', '..', 'packages', 'board', 'src', 'server', 'entry', 'ladder.ts')
  );
  const dir = repo({
    committed: { 'docs/plans/2026-01-01-x.md': plan('Draft') },
    files: { 'docs/plans/2026-01-01-x.md': plan('Design') },
  });
  recordStateReceipt(dir, 'docs/plans/2026-01-01-x.md', 'Design');
  assert.ok(existsSync(path.join(dir, '.plot', 'state', 'state-receipts')), 'the bundle writer left a receipt');
  const r = run(dir);
  assert.equal(r.status, 0, `the bundle's receipt must pass (stderr: ${r.stderr})`);
});

test('state gate: Draft -> Design is refused without a receipt and names needs-design', () => {
  const dir = repo({
    committed: { 'docs/plans/2026-01-01-x.md': plan('Draft') },
    files: { 'docs/plans/2026-01-01-x.md': plan('Design') },
  });
  const r = run(dir);
  assert.equal(r.status, 2, `must block (stderr: ${r.stderr})`);
  assert.match(r.stderr, /Draft -> Design/);
  assert.match(r.stderr, /needs-design x/, 'the refusal names the command that owns the write');
});

// One approval licenses one commit. A receipt left behind would clear a `sed`
// over the same line a week later, which is the case this gate exists for.
test('state gate: a receipt is spent when it clears', () => {
  const dir = repo({
    committed: { 'docs/plans/2026-01-01-x.md': plan('Draft') },
    files: { 'docs/plans/2026-01-01-x.md': plan('Approved') },
  });
  recordReceipt(dir, 'docs/plans/2026-01-01-x.md', 'Approved');
  assert.equal(run(dir).status, 0);
  assert.equal(run(dir).status, 2, 'the second commit has no receipt left');
});

// A receipt names a value, not a file. An owner that wrote Approved cannot
// clear a commit staging Delivered — which is the hand edit made after the
// script ran, the one shape a receipt can still catch.
test('state gate: a receipt for another value does not clear', () => {
  const dir = repo({
    committed: { 'docs/plans/2026-01-01-x.md': plan('Draft') },
    files: { 'docs/plans/2026-01-01-x.md': plan('Delivered') },
  });
  recordReceipt(dir, 'docs/plans/2026-01-01-x.md', 'Approved');
  const r = run(dir);
  assert.equal(r.status, 2, `stderr: ${r.stderr}`);
});

test('state gate: a command that is not a commit is ignored', () => {
  const dir = repo({
    committed: { 'docs/plans/2026-01-01-x.md': plan('Draft') },
    files: { 'docs/plans/2026-01-01-x.md': plan('Approved') },
  });
  assert.equal(run(dir, 'ls docs/plans').status, 0);
});

// `git add -A && git commit` stages AFTER this hook runs, so the index alone is
// not what the commit will contain. plot-phase-gate.sh reads the command for
// the same reason, and a gate that read only the index would miss the shape an
// agent types most often.
test('state gate: a commit that stages for itself is still read', () => {
  const dir = repo({ committed: { 'docs/plans/2026-01-01-x.md': plan('Draft') } });
  writeFileSync(path.join(dir, 'docs', 'plans', '2026-01-01-x.md'), plan('Approved'));
  const r = run(dir, 'git add -A && git commit -m x');
  assert.equal(r.status, 2, `stderr: ${r.stderr}`);
});

// A wrapper hides the committing call from the walk, so only the `git commit`
// substring floor matches it. The gate then reads the hook's working directory
// with the whole line, as before the walk existed.
test('state gate: a wrapped commit that takes the working copy is read at the working directory', () => {
  for (const command of ['bash -c "git commit -am x"', 'bash -c "git add -A && git commit -m x"']) {
    const dir = repo({ committed: { 'docs/plans/2026-01-01-x.md': plan('Draft') } });
    writeFileSync(path.join(dir, 'docs', 'plans', '2026-01-01-x.md'), plan('Approved'));
    const r = run(dir, command);
    assert.equal(r.status, 2, `${command} must block (stderr: ${r.stderr})`);
  }
});

test('state gate: a wrapped commit of a staged transition is read at the working directory', () => {
  for (const command of ['timeout 60 git commit -m x', 'sudo git commit -m x']) {
    const dir = repo({
      committed: { 'docs/plans/2026-01-01-x.md': plan('Draft') },
      files: { 'docs/plans/2026-01-01-x.md': plan('Approved') },
    });
    const r = run(dir, command);
    assert.equal(r.status, 2, `${command} must block (stderr: ${r.stderr})`);
  }
});

// A quote against the flag is still `-am`: the shell hands git `-amsg`.
test('state gate: -am with the message quoted against it takes the working copy', () => {
  for (const command of ['git commit -am"msg"', "git commit -am'msg'"]) {
    const dir = repo({ committed: { 'docs/plans/2026-01-01-x.md': plan('Draft') } });
    writeFileSync(path.join(dir, 'docs', 'plans', '2026-01-01-x.md'), plan('Approved'));
    const r = run(dir, command);
    assert.equal(r.status, 2, `${command} must block (stderr: ${r.stderr})`);
  }
});

// The shell expands a glob before git sees it, and a directory pathspec adds
// what it holds; read literally, neither names a file and the edit went through.
test('state gate: a chained git add of a glob or a directory is read', () => {
  for (const command of ['git add docs/plans/*.md && git commit -m x', 'git add docs/plans && git commit -m x']) {
    const dir = repo({ committed: { 'docs/plans/2026-01-01-x.md': plan('Draft') } });
    writeFileSync(path.join(dir, 'docs', 'plans', '2026-01-01-x.md'), plan('Approved'));
    const r = run(dir, command);
    assert.equal(r.status, 2, `${command} must block (stderr: ${r.stderr})`);
  }
});

test('state gate: a git add from a subdirectory with a .. pathspec is read', () => {
  const dir = repo({ committed: { 'docs/plans/2026-01-01-x.md': plan('Draft'), 'sub/keep.txt': 'k\n' } });
  writeFileSync(path.join(dir, 'docs', 'plans', '2026-01-01-x.md'), plan('Approved'));
  const r = run(path.join(dir, 'sub'), 'git add ../docs/plans/2026-01-01-x.md && git commit -m x');
  assert.equal(r.status, 2, `stderr: ${r.stderr}`);
});

// A plain commit takes the index, not the working copy.
test('state gate: a staged transition is refused although the working copy is reverted', () => {
  const dir = repo({
    committed: { 'docs/plans/2026-01-01-x.md': plan('Draft') },
    files: { 'docs/plans/2026-01-01-x.md': plan('Approved') },
  });
  writeFileSync(path.join(dir, 'docs', 'plans', '2026-01-01-x.md'), plan('Draft'));
  const r = run(dir);
  assert.equal(r.status, 2, `stderr: ${r.stderr}`);
  assert.match(r.stderr, /Draft -> Approved/);
});

test('state gate: an unstaged State edit beside a staged Notes hunk passes a plain commit', () => {
  const dir = repo({
    committed: { 'docs/plans/2026-01-01-x.md': plan('Draft') },
    files: { 'docs/plans/2026-01-01-x.md': `${plan('Draft')}\n## Notes\n\nA note.\n` },
  });
  writeFileSync(path.join(dir, 'docs', 'plans', '2026-01-01-x.md'), `${plan('Approved')}\n## Notes\n\nA note.\n`);
  const r = run(dir);
  assert.equal(r.status, 0, `stderr: ${r.stderr}`);
});

const noState = '# P\n\n## Status\n\n- **Type:** feature\n';

// #1611: removing the line and adding it back with another value in a second
// commit wrote any state with no receipt, because each half had no value to
// compare against.
test('state gate: removing a State line is a transition to none and is refused', () => {
  const dir = repo({
    committed: { 'docs/plans/2026-01-01-x.md': plan('Draft') },
    files: { 'docs/plans/2026-01-01-x.md': noState },
  });
  const r = run(dir);
  assert.equal(r.status, 2, `must block (stderr: ${r.stderr})`);
  assert.match(r.stderr, /Draft -> \(line removed\)/);
});

test('state gate: adding a State line to a plan HEAD holds none for is refused', () => {
  const dir = repo({
    committed: { 'docs/plans/2026-01-01-x.md': noState },
    files: { 'docs/plans/2026-01-01-x.md': plan('Draft') },
  });
  const r = run(dir);
  assert.equal(r.status, 2, `must block (stderr: ${r.stderr})`);
  assert.match(r.stderr, /\(no State line\) -> Draft/);
});

test('state gate: the two-commit path of #1611 is refused at the second commit', () => {
  const dir = repo({
    committed: { 'docs/plans/2026-01-01-x.md': plan('Design') },
    files: { 'docs/plans/2026-01-01-x.md': noState },
  });
  assert.equal(run(dir).status, 2, 'the removal is refused on its own');
  // The first commit lands by a route the gate does not see, then the add follows.
  execSync('git commit -qm removed --no-verify', { cwd: dir });
  writeFileSync(path.join(dir, 'docs', 'plans', '2026-01-01-x.md'), plan('Draft'));
  execSync('git add -A', { cwd: dir });
  const r = run(dir);
  assert.equal(r.status, 2, `the re-add must block (stderr: ${r.stderr})`);
});

test('state gate: a rename to another date prefix with a changed State is refused', () => {
  const dir = repo({
    committed: { 'docs/plans/2026-01-01-x.md': plan('Design') },
    files: { 'docs/plans/2026-02-02-x.md': plan('Approved') },
  });
  execSync('git rm -q docs/plans/2026-01-01-x.md', { cwd: dir });
  const r = run(dir);
  assert.equal(r.status, 2, `must block (stderr: ${r.stderr})`);
  assert.match(r.stderr, /Design -> Approved/);
  assert.match(r.stderr, /renamed from docs\/plans\/2026-01-01-x\.md/);
});

// The plan's Acceptance names this rename exactly: Design to Draft.
test('state gate: a rename of a Design plan to another date prefix with State: Draft is refused', () => {
  const dir = repo({
    committed: { 'docs/plans/2026-01-01-x.md': plan('Design') },
    files: { 'docs/plans/2026-02-02-x.md': plan('Draft') },
  });
  execSync('git rm -q docs/plans/2026-01-01-x.md', { cwd: dir });
  const r = run(dir);
  assert.equal(r.status, 2, `must block (stderr: ${r.stderr})`);
  assert.match(r.stderr, /Design -> Draft, written by hand \(renamed from docs\/plans\/2026-01-01-x\.md\)/);
});

test('state gate: a rename that keeps the State passes', () => {
  const dir = repo({
    committed: { 'docs/plans/2026-01-01-x.md': plan('Design') },
    files: { 'docs/plans/2026-02-02-x.md': plan('Design') },
  });
  execSync('git rm -q docs/plans/2026-01-01-x.md', { cwd: dir });
  const r = run(dir);
  assert.equal(r.status, 0, `stderr: ${r.stderr}`);
});

test('state gate: a new plan beside an unrelated deletion still passes', () => {
  const dir = repo({
    committed: { 'docs/plans/2026-01-01-old.md': plan('Delivered') },
    files: { 'docs/plans/2026-02-02-new.md': plan('Draft') },
  });
  execSync('git rm -q docs/plans/2026-01-01-old.md', { cwd: dir });
  const r = run(dir);
  assert.equal(r.status, 0, `stderr: ${r.stderr}`);
});

test('state gate: a controller write carrying its receipt still passes after a rename', () => {
  const dir = repo({
    committed: { 'docs/plans/2026-01-01-x.md': plan('Design') },
    files: { 'docs/plans/2026-02-02-x.md': plan('Approved') },
  });
  execSync('git rm -q docs/plans/2026-01-01-x.md', { cwd: dir });
  recordReceipt(dir, 'docs/plans/2026-02-02-x.md', 'Approved');
  const r = run(dir);
  assert.equal(r.status, 0, `stderr: ${r.stderr}`);
});

// #1616 review H3: git pairs a delete and an add as a rename only above its
// similarity threshold. Below it the index holds `D` and `A`, and a gate that
// dropped the `D` read the new path as a creation.
test('state gate: a same-slug rename git does not pair is still refused', () => {
  const filler = (word: string) => Array.from({ length: 40 }, (_, i) => `${word} line ${i}`).join('\n');
  const dir = repo({
    committed: { 'docs/plans/2026-01-01-x.md': `${plan('Design')}\n## Notes\n\n${filler('old')}\n` },
    files: { 'docs/plans/2026-02-02-x.md': `${plan('Approved')}\n## Notes\n\n${filler('new')}\n` },
  });
  execSync('git rm -q docs/plans/2026-01-01-x.md', { cwd: dir });
  const status = execSync('git diff --cached --name-status -M', { cwd: dir, encoding: 'utf8' });
  assert.match(status, /^D\tdocs\/plans\/2026-01-01-x\.md$/m, `the fixture must not pair (got: ${status})`);
  assert.match(status, /^A\tdocs\/plans\/2026-02-02-x\.md$/m);
  const r = run(dir);
  assert.equal(r.status, 2, `must block (stderr: ${r.stderr})`);
  assert.match(r.stderr, /Design -> Approved/);
  assert.match(r.stderr, /renamed from docs\/plans\/2026-01-01-x\.md/);
});

// --- index symlinks ---------------------------------------------------------
//
// #1616 review H1: `docs/plans/active/<slug>.md` and `delivered/<slug>.md` are
// symlinks. Git stores a symlink as its target path and carries no `State:`
// line, but a working-copy read follows the link and returns the plan's text.

const link = (dir: string, rel: string, target: PathLike) => {
  mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
  symlinkSync(target, path.join(dir, rel));
};

test('state gate: a symlink added to the active index passes', () => {
  const dir = repo({ committed: { 'docs/plans/2026-01-01-x.md': plan('Approved') } });
  link(dir, 'docs/plans/active/x.md', '../2026-01-01-x.md');
  for (const command of ['git add -A && git commit -m x', 'git commit -am x']) {
    const r = run(dir, command);
    assert.equal(r.status, 0, `${command} (stderr: ${r.stderr})`);
  }
  execSync('git add -A', { cwd: dir });
  const r = run(dir);
  assert.equal(r.status, 0, `a staged symlink (stderr: ${r.stderr})`);
});

test('state gate: a symlink removed from the active index passes', () => {
  const dir = repo({ committed: { 'docs/plans/2026-01-01-x.md': plan('Approved') } });
  link(dir, 'docs/plans/active/x.md', '../2026-01-01-x.md');
  execSync('git add -A && git commit -qm link --no-verify', { cwd: dir });
  execSync('git rm -q docs/plans/active/x.md', { cwd: dir });
  for (const command of ['git commit -m x', 'git add -A && git commit -m x']) {
    const r = run(dir, command);
    assert.equal(r.status, 0, `${command} (stderr: ${r.stderr})`);
  }
});

// The unowned-action escape for a /plot-reject write done by hand: the State:
// flip under a hand-made receipt and the symlink moved back. SKILL.md runs
// plot-undeliver.sh for the whole write; this holds the gate's answer when a
// person makes the same write without it.
test('state gate: /plot-reject moving the symlink back with its receipted write passes', () => {
  const dir = repo({ committed: { 'docs/plans/2026-01-01-x.md': plan('Delivered') } });
  link(dir, 'docs/plans/delivered/x.md', '../2026-01-01-x.md');
  execSync('git add -A && git commit -qm delivered --no-verify', { cwd: dir });
  writeFileSync(path.join(dir, 'docs', 'plans', '2026-01-01-x.md'), plan('Approved'));
  const e = unowned(dir, 'docs/plans/2026-01-01-x.md', 'Approved', 'a /plot-reject write done by hand');
  assert.equal(e.status, 0, `escape must succeed (stderr: ${e.stderr})`);
  execSync('git rm -q docs/plans/delivered/x.md', { cwd: dir });
  link(dir, 'docs/plans/active/x.md', '../2026-01-01-x.md');
  execSync('git add docs/plans/active/x.md docs/plans/2026-01-01-x.md', { cwd: dir });
  const r = run(dir, 'git add docs/plans/ docs/sprints/ && git commit -m "plot: reject x"');
  assert.equal(r.status, 0, `stderr: ${r.stderr}`);
});

// The delivery's own write: the plan flips to Delivered under the owner's
// receipt and its symlink moves from active/ to delivered/.
test('state gate: a receipted delivery moving the symlink to delivered passes', () => {
  const dir = repo({ committed: { 'docs/plans/2026-01-01-x.md': plan('Approved') } });
  link(dir, 'docs/plans/active/x.md', '../2026-01-01-x.md');
  execSync('git add -A && git commit -qm approved --no-verify', { cwd: dir });
  writeFileSync(path.join(dir, 'docs', 'plans', '2026-01-01-x.md'), plan('Delivered'));
  recordReceipt(dir, 'docs/plans/2026-01-01-x.md', 'Delivered');
  execSync('git rm -q docs/plans/active/x.md', { cwd: dir });
  link(dir, 'docs/plans/delivered/x.md', '../2026-01-01-x.md');
  const r = run(dir, 'git add -A && git commit -m "plot: deliver x"');
  assert.equal(r.status, 0, `stderr: ${r.stderr}`);
});

test('state gate: a symlink move beside a hand-written plan transition still refuses the plan', () => {
  const dir = repo({ committed: { 'docs/plans/2026-01-01-x.md': plan('Delivered') } });
  link(dir, 'docs/plans/delivered/x.md', '../2026-01-01-x.md');
  execSync('git add -A && git commit -qm delivered --no-verify', { cwd: dir });
  writeFileSync(path.join(dir, 'docs', 'plans', '2026-01-01-x.md'), plan('Approved'));
  execSync('git rm -q docs/plans/delivered/x.md', { cwd: dir });
  link(dir, 'docs/plans/active/x.md', '../2026-01-01-x.md');
  const r = run(dir, 'git add -A && git commit -m x');
  assert.equal(r.status, 2, `must block (stderr: ${r.stderr})`);
  assert.match(r.stderr, /docs\/plans\/2026-01-01-x\.md\n {4}Delivered -> Approved/);
  assert.doesNotMatch(r.stderr, /active\/x\.md/, 'the symlink is not a transition');
});

// Fail-open on its own machinery: outside a git repository the gate can see no
// diff at all, so it allows rather than refusing every commit anywhere.
test('state gate: outside a git repository it allows', () => {
  const dir = trackTemp(mkdtempSync(path.join(tmpdir(), 'plot-state-gate-nogit-')));
  const r = run(dir);
  assert.equal(r.status, 0);
});

test('state gate: unparseable hook input allows', () => {
  const dir = repo({
    committed: { 'docs/plans/2026-01-01-x.md': plan('Draft') },
    files: { 'docs/plans/2026-01-01-x.md': plan('Approved') },
  });
  const r = spawnSync('bash', [gate], { cwd: dir, input: 'not json', encoding: 'utf8' });
  assert.equal(r.status, 0);
});

// --- the named escape ------------------------------------------------------
//
// Three writes have no owning script today: /plot-approve step 3b under
// `Review: in-session` or `ballot` (plot-approve.sh:190 refuses both by name),
// /plot-release writing `State: Released`, and /plot-reject running the
// lifecycle backwards. A gate refusing the only available method stops work
// rather than routing it — which is why this slice waited at all — so the
// escape is named, per-write, and RECORDED, in plot-dispatch.sh's
// `--allow-local` tradition.

function unowned(dir: string, rel: string, value: string, reason: string) {
  return spawnSync('bash', [receipt, '--unowned', rel, value, reason], {
    cwd: dir,
    encoding: 'utf8',
  });
}

test('state gate: the named escape clears a write no script owns', () => {
  const dir = repo({
    committed: { 'docs/plans/2026-01-01-x.md': plan('Delivered') },
    files: { 'docs/plans/2026-01-01-x.md': plan('Approved') },
  });
  assert.equal(run(dir).status, 2, 'refused before the escape');
  const e = unowned(dir, 'docs/plans/2026-01-01-x.md', 'Approved', '/plot-reject has no controller');
  assert.equal(e.status, 0, `escape must succeed (stderr: ${e.stderr})`);
  assert.equal(run(dir).status, 0, 'and cleared after it');
});

// The escape is countable, which is the whole difference between a visible gap
// and a gate that is turned off. Each use is one line naming a routing gap the
// later slices of the-master-agent-uses-the-controllers close.
test('state gate: the escape records the gap it names', () => {
  const dir = repo({
    committed: { 'docs/plans/2026-01-01-x.md': plan('Delivered') },
    files: { 'docs/plans/2026-01-01-x.md': plan('Approved') },
  });
  unowned(dir, 'docs/plans/2026-01-01-x.md', 'Approved', 'Review: in-session');
  const log = path.join(dir, '.plot', 'state', 'unowned-state-writes.tsv');
  assert.ok(existsSync(log), 'the escape writes a log');
  assert.match(readFileSync(log, 'utf8'), /Review: in-session/);
});

test('state gate: the escape refuses without a reason', () => {
  const dir = repo({ committed: { 'docs/plans/2026-01-01-x.md': plan('Delivered') } });
  const r = spawnSync('bash', [receipt, '--unowned', 'docs/plans/2026-01-01-x.md', 'Approved'], {
    cwd: dir,
    encoding: 'utf8',
  });
  assert.equal(r.status, 2, 'a gap nobody wrote down is one nobody closes');
  assert.match(r.stderr, /reason/);
});

test('state gate: the escape is spent like any other receipt', () => {
  const dir = repo({
    committed: { 'docs/plans/2026-01-01-x.md': plan('Delivered') },
    files: { 'docs/plans/2026-01-01-x.md': plan('Approved') },
  });
  unowned(dir, 'docs/plans/2026-01-01-x.md', 'Approved', 'r');
  assert.equal(run(dir).status, 0);
  assert.equal(run(dir).status, 2, 'one escape licenses one commit');
});

// Sourcing must never execute the escape: the three owning scripts source this
// file and pass no arguments, and a bare $1 under `set -u` would abort them at
// load — with plot-approve.sh's own `set -uo pipefail` in force.
test('state gate: the receipt file is safe to source under set -u', () => {
  const r = spawnSync('bash', ['-c', `set -euo pipefail; . "${receipt}"; echo ok`], {
    encoding: 'utf8',
  });
  assert.equal(r.status, 0, `stderr: ${r.stderr}`);
  assert.match(r.stdout, /ok/);
});

// --- the spike approval is a second transition with its own receipt key -----
const spikePlan = (state: string, spike = '') =>
  `# P\n\n## Status\n\n- **State:** ${state}\n${spike ? `- **Spike approved:** ${spike}\n` : ''}- **Type:** feature\n`;
const SPIKE_PATH = 'docs/plans/2026-01-01-x.md';
const SPIKE_RECORD = '2026-10-12, jwloka, in-session';

// A receipt under an arbitrary key, written the way `record_state_receipt` does:
// the file is named by the git blob oid of the whole key string.
const recordKeyedReceipt = (dir: string, key: string, value: string) => {
  const oid = execSync('git hash-object --stdin', { cwd: dir, input: key, encoding: 'utf8' }).trim();
  const receipts = path.join(dir, '.plot', 'state', 'state-receipts');
  mkdirSync(receipts, { recursive: true });
  writeFileSync(path.join(receipts, oid), `${key}\t${value}\n`);
};

test('state gate: a hand-written Spike approved record is refused and names the spike command', () => {
  const dir = repo({
    committed: { [SPIKE_PATH]: spikePlan('Design') },
    files: { [SPIKE_PATH]: spikePlan('Design', SPIKE_RECORD) },
  });
  const r = run(dir);
  assert.equal(r.status, 2, `must block (stderr: ${r.stderr})`);
  assert.match(r.stderr, /plot-approve\.mjs --spike x/);
});

test('state gate: the spike receipt clears the record, once', () => {
  const dir = repo({
    committed: { [SPIKE_PATH]: spikePlan('Design') },
    files: { [SPIKE_PATH]: spikePlan('Design', SPIKE_RECORD) },
  });
  recordKeyedReceipt(dir, `${SPIKE_PATH}#Spike approved`, SPIKE_RECORD);
  assert.equal(run(dir).status, 0, 'the owner must pass');
  assert.equal(run(dir).status, 2, 'the receipt is spent');
});

test('state gate: a State receipt does not clear the spike record', () => {
  const dir = repo({
    committed: { [SPIKE_PATH]: spikePlan('Design') },
    files: { [SPIKE_PATH]: spikePlan('Design', SPIKE_RECORD) },
  });
  recordReceipt(dir, SPIKE_PATH, SPIKE_RECORD);
  assert.equal(run(dir).status, 2);
});

test('state gate: a spike receipt does not clear a State transition', () => {
  const dir = repo({
    committed: { [SPIKE_PATH]: spikePlan('Draft') },
    files: { [SPIKE_PATH]: spikePlan('Approved') },
  });
  recordKeyedReceipt(dir, `${SPIKE_PATH}#Spike approved`, 'Approved');
  assert.equal(run(dir).status, 2);
});

test('state gate: removing a Spike approved record is refused and no command owns it', () => {
  const dir = repo({
    committed: { [SPIKE_PATH]: spikePlan('Design', SPIKE_RECORD) },
    files: { [SPIKE_PATH]: spikePlan('Design') },
  });
  const r = run(dir);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /No command removes/);
});

// A merge commit carries no receipt of its own — the receipt was spent on the
// branch that made the change. `MERGE_HEAD` is the gate's only way to tell a
// merge from a plain commit, so these build a real diverging-branch merge
// with `git merge --no-commit` and run the gate against the live `MERGE_HEAD`
// it leaves behind, rather than passing `otherParents` as a fixture value.
//
// `mergeFixture` returns the merge left staged, not yet committed — the same
// state the gate's PreToolUse hook always sees before `git commit` runs.
// `origin` names what `refs/remotes/origin/main` points at: `side` (the
// default) makes the other parent one `origin/main` contains, `base` makes it
// one it does not (`no`), and `none` leaves the ref absent (`unknown`).
function mergeFixture({ path: rel, base, ours, theirs, receiptForTheirs, origin = 'side' }: { path: string; base: string; ours?: string; theirs: string; receiptForTheirs?: string; origin?: string }) {
  const dir = repo({ committed: { [rel]: base } });
  const sh = (c: string) => execSync(c, { cwd: dir, stdio: 'pipe' });
  if (origin === 'base') sh('git update-ref refs/remotes/origin/main HEAD');
  sh('git checkout -qb side');
  writeFileSync(path.join(dir, rel), theirs);
  if (receiptForTheirs !== undefined) recordReceipt(dir, rel, receiptForTheirs);
  sh('git add -A && git commit -qm side --no-verify');
  if (origin === 'side') sh('git update-ref refs/remotes/origin/main side');
  sh('git checkout -q main');
  if (ours !== undefined && ours !== base) {
    writeFileSync(path.join(dir, rel), ours);
    sh('git add -A && git commit -qm ours --no-verify');
  }
  sh('git merge --no-commit --no-ff side || true');
  return dir;
}

test('state gate: a merge staging a receipted delivery from the other parent passes with no receipt on the merge itself', () => {
  const dir = mergeFixture({
    path: 'docs/plans/2026-01-01-x.md',
    base: plan('Approved'),
    theirs: plan('Delivered'),
    receiptForTheirs: 'Delivered',
  });
  const r = run(dir);
  assert.equal(r.status, 0, `a merge carrying an already-receipted change must pass (stderr: ${r.stderr})`);
});

test('state gate: a merge whose staged text matches the other parent passes even with no receipt ever recorded', () => {
  // The brief's rule is text equality with another parent, not "a receipt
  // exists somewhere" — the other branch's commit already passed the gate
  // (or was itself a merge that passed), so the state change already landed
  // once. This case never calls recordReceipt at all.
  const dir = mergeFixture({
    path: 'docs/plans/2026-01-01-x.md',
    base: plan('Approved'),
    theirs: plan('Delivered'),
  });
  const r = run(dir);
  assert.equal(r.status, 0, `text equality with the other parent is enough (stderr: ${r.stderr})`);
});

test('state gate: a merge that hand-edits the State line beyond the other parent is still refused', () => {
  const dir = mergeFixture({
    path: 'docs/plans/2026-01-01-x.md',
    base: plan('Approved'),
    theirs: plan('Delivered'),
  });
  // Hand-edit the merge result before committing — now the staged text
  // matches neither HEAD nor the other parent.
  writeFileSync(path.join(dir, 'docs/plans/2026-01-01-x.md'), plan('Released'));
  execSync('git add -A', { cwd: dir, stdio: 'pipe' });
  const r = run(dir);
  assert.equal(r.status, 2, `a hand edit on top of a merge must still be refused (stderr: ${r.stderr})`);
  assert.match(r.stderr, /Approved -> Released/);
});

test('state gate: a merge whose staged text differs from the other parent by prose, with State also changed, is refused', () => {
  const otherParent = plan('Delivered') + '\n## Notes\n\noriginal\n';
  const dir = mergeFixture({
    path: 'docs/plans/2026-01-01-x.md',
    base: plan('Approved') + '\n## Notes\n\noriginal\n',
    theirs: otherParent,
  });
  writeFileSync(path.join(dir, 'docs/plans/2026-01-01-x.md'), plan('Delivered') + '\n## Notes\n\nhand-edited\n');
  execSync('git add -A', { cwd: dir, stdio: 'pipe' });
  const r = run(dir);
  assert.equal(r.status, 2, `the State value alone matching is not enough — whole-file text must match (stderr: ${r.stderr})`);
  assert.match(r.stderr, /Approved -> Delivered/);
});

test('state gate: a merge can never clear a removed State line via the other-parent bypass', () => {
  const noState = '# P\n\n## Status\n\n- **Type:** feature\n';
  const dir = mergeFixture({
    path: 'docs/plans/2026-01-01-x.md',
    base: plan('Draft'),
    theirs: noState,
  });
  const r = run(dir);
  assert.equal(r.status, 2, `a removal must never clear with no receipt, even from a matching other parent (stderr: ${r.stderr})`);
});

test('state gate: a merge is refused the same as a plain commit when the other parent is the initial commit (no divergent State there)', () => {
  // `ours` never diverges from base, so the "other parent" is the branch
  // that changed State — matching the main-line case above. This case
  // instead pins that an unrelated, non-matching other-parent content keeps
  // the refusal, i.e. the bypass requires an actual text match.
  const dir = mergeFixture({
    path: 'docs/plans/2026-01-01-x.md',
    base: plan('Approved'),
    theirs: plan('Approved') + '\n## Notes\n\nunrelated\n',
  });
  writeFileSync(path.join(dir, 'docs/plans/2026-01-01-x.md'), plan('Delivered') + '\n## Notes\n\nunrelated\n');
  execSync('git add -A', { cwd: dir, stdio: 'pipe' });
  const r = run(dir);
  assert.equal(r.status, 2, `no parent carries the Delivered text, so a receipt is still required (stderr: ${r.stderr})`);
});

test('state gate: an octopus merge matching only the second other parent still passes', () => {
  const rel = 'docs/plans/2026-01-01-x.md';
  const dir = repo({ committed: { [rel]: plan('Approved') } });
  const sh = (c: string) => execSync(c, { cwd: dir, stdio: 'pipe' });

  // side-a touches an unrelated file only, so the three-way merge of `rel`
  // resolves to exactly side-b's text — the second other parent, not the
  // first — and `MERGE_HEAD` still carries both parents' shas.
  sh('git checkout -qb side-a');
  writeFileSync(path.join(dir, 'docs/plans/unrelated.md'), 'unrelated\n');
  sh('git add -A && git commit -qm side-a --no-verify');

  sh('git checkout -q main');
  sh('git checkout -qb side-b');
  writeFileSync(path.join(dir, rel), plan('Delivered'));
  sh('git add -A && git commit -qm side-b --no-verify');

  sh('git update-ref refs/remotes/origin/main side-b');
  sh('git checkout -q main');
  sh('git merge --no-commit --no-ff side-a side-b');
  const mergeHead = readFileSync(path.join(dir, '.git', 'MERGE_HEAD'), 'utf8').trim().split('\n');
  assert.equal(mergeHead.length, 2, 'both other parents must be present for this to be an octopus case');
  const r = run(dir);
  assert.equal(r.status, 0, `the second parent's matching text must still clear it (stderr: ${r.stderr})`);
});

// A plan `origin/main` added with its spike record after the desk branched off
// is missing at the merge base. A missing file holds no record, which equals
// `HEAD`'s side, so the merge carries main's record with no receipt.
const newPlanFromMain = ({ origin }: { origin: string }) => {
  const dir = repo({ committed: { 'README.md': 'base\n' } });
  const sh = (c: string) => execSync(c, { cwd: dir, stdio: 'pipe' });
  sh('git checkout -qb side');
  mkdirSync(path.join(dir, 'docs/plans'), { recursive: true });
  writeFileSync(path.join(dir, SPIKE_PATH), spikePlan('Design', SPIKE_RECORD));
  sh('git add -A && git commit -qm side --no-verify');
  sh(`git update-ref refs/remotes/origin/main ${origin === 'side' ? 'side' : 'main'}`);
  sh('git checkout -q main');
  writeFileSync(path.join(dir, 'README.md'), 'desk\n');
  sh('git add -A && git commit -qm ours --no-verify');
  sh('git merge --no-commit --no-ff side');
  return dir;
};

test('state gate: a merge bringing a new spike-approved plan from origin/main passes', () => {
  const r = run(newPlanFromMain({ origin: 'side' }));
  assert.equal(r.status, 0, `a file missing at the merge base holds no record (stderr: ${r.stderr})`);
});

test('state gate: a merge bringing a new spike-approved plan origin/main does not contain is refused', () => {
  const r = run(newPlanFromMain({ origin: 'base' }));
  assert.equal(r.status, 2, `an uncontained parent proves nothing (stderr: ${r.stderr})`);
});

// Issues #2582 and #2601: equality with a parent is not provenance. The merge
// base tells whose move a change is, and only a parent `origin/main` contains
// has passed the gate.
test('state gate: checkout --theirs of an Approved main onto a Delivered desk is refused', () => {
  const rel = 'docs/plans/2026-01-01-x.md';
  // Both sides edit the notes, so the path conflicts and `--theirs` takes
  // the other parent's whole text, State line included.
  const notes = (who: string) => `\n## Notes\n\n${who} wrote this\n`;
  const dir = mergeFixture({
    path: rel,
    base: plan('Approved') + notes('nobody'),
    ours: plan('Delivered') + notes('the desk'),
    theirs: plan('Approved') + notes('main'),
  });
  execSync(`git checkout --theirs -- ${rel} && git add -A`, { cwd: dir, stdio: 'pipe' });
  assert.equal(readFileSync(path.join(dir, rel), 'utf8'), plan('Approved') + notes('main'), 'the staged text equals the other parent');
  const r = run(dir);
  assert.equal(r.status, 2, `HEAD's own backward move needs a receipt (stderr: ${r.stderr})`);
  assert.match(r.stderr, /Delivered -> Approved/);
});

test('state gate: a merge whose matching parent origin/main does not contain is refused', () => {
  const dir = mergeFixture({
    path: 'docs/plans/2026-01-01-x.md',
    base: plan('Approved'),
    theirs: plan('Delivered'),
    origin: 'base',
  });
  const r = run(dir);
  assert.equal(r.status, 2, `a parent outside origin/main proves nothing (stderr: ${r.stderr})`);
  assert.match(r.stderr, /Approved -> Delivered/);
});

test('state gate: a merge whose parent containment cannot be read is refused', () => {
  const dir = mergeFixture({
    path: 'docs/plans/2026-01-01-x.md',
    base: plan('Approved'),
    theirs: plan('Delivered'),
    origin: 'none',
  });
  const r = run(dir);
  assert.equal(r.status, 2, `unknown containment counts the parent out (stderr: ${r.stderr})`);
});

test('state gate: a merge equal to HEAD only is no transition and spends no receipt', () => {
  const rel = 'docs/plans/2026-01-01-x.md';
  const notes = (who: string) => `\n## Notes\n\n${who} wrote this\n`;
  const dir = mergeFixture({
    path: rel,
    base: plan('Approved') + notes('nobody'),
    ours: plan('Delivered') + notes('the desk'),
    theirs: plan('Approved') + notes('main'),
  });
  execSync(`git checkout --ours -- ${rel} && git add -A`, { cwd: dir, stdio: 'pipe' });
  assert.equal(readFileSync(path.join(dir, rel), 'utf8'), plan('Delivered') + notes('the desk'), 'the staged text equals HEAD');
  recordReceipt(dir, rel, 'Delivered');
  const receipts = path.join(dir, '.plot', 'state', 'state-receipts');
  const held = readdirSync(receipts).length;
  assert.equal(run(dir).status, 0, 'no transition against HEAD');
  assert.equal(readdirSync(receipts).length, held, 'the receipt was not spent');
});

test('state gate: a plain non-merge commit reads no other parents and keeps requiring a receipt', () => {
  const dir = repo({
    committed: { 'docs/plans/2026-01-01-x.md': plan('Approved') },
    files: { 'docs/plans/2026-01-01-x.md': plan('Delivered') },
  });
  assert.ok(!existsSync(path.join(dir, '.git', 'MERGE_HEAD')), 'no merge is in progress for this case');
  const r = run(dir);
  assert.equal(r.status, 2, `no MERGE_HEAD means no other-parent bypass is available (stderr: ${r.stderr})`);
});

// --- an issue gained on the Issue: line owes its own receipt ----------------
const issuePlan = (state: string, issue: string) =>
  `# P\n\n## Status\n\n- **State:** ${state}\n- **Issue:** ${issue}\n- **Type:** feature\n`;

test('state gate: an issue added to a Released plan is refused and names --only-issue', () => {
  const dir = repo({
    committed: { [SPIKE_PATH]: issuePlan('Released', '#2757') },
    files: { [SPIKE_PATH]: issuePlan('Released', '#2757, #2697') },
  });
  const r = run(dir);
  assert.equal(r.status, 2, `must block (stderr: ${r.stderr})`);
  assert.match(r.stderr, /plot-plan-state\.sh .*--only-issue 2697/);
});

test('state gate: the issue receipt clears the added key, once', () => {
  const dir = repo({
    committed: { [SPIKE_PATH]: issuePlan('Released', '#2757') },
    files: { [SPIKE_PATH]: issuePlan('Released', '#2757, #2697') },
  });
  recordKeyedReceipt(dir, `${SPIKE_PATH}#Issue 2697`, '2697');
  assert.equal(run(dir).status, 0, 'the owner must pass');
  assert.equal(run(dir).status, 2, 'the receipt is spent');
});

test('state gate: an issue added to a Draft plan passes with no receipt', () => {
  const dir = repo({
    committed: { [SPIKE_PATH]: issuePlan('Draft', '#1') },
    files: { [SPIKE_PATH]: issuePlan('Draft', '#1, #2') },
  });
  assert.equal(run(dir).status, 0);
});

// A repo whose declared state ref holds an Approved plan, with the main
// checkout staging a squash of that tip (D14). `extra` stages more on top.
function squashRepo({ key = 'plot/state', trackRef = 'refs/remotes/origin/plot/state', extra = {} }: { key?: string; trackRef?: string; extra?: Record<string, string> } = {}) {
  const claude = `# R\n\n## Plot Config\n\n${key === '' ? '' : `- **State branch:** ${key}\n`}`;
  const planPath = 'docs/plans/2026-01-01-x.md';
  const dir = repo({ committed: { 'CLAUDE.md': claude, [planPath]: plan('Draft') } });
  const sh = (c: string) => execSync(c, { cwd: dir, stdio: 'pipe', shell: '/bin/bash' }).toString().trim();
  writeFileSync(path.join(dir, planPath), plan('Approved'));
  sh('git commit -qam state');
  const tip = sh('git rev-parse HEAD');
  sh(`git update-ref ${trackRef} ${tip}`);
  sh('git reset -q --hard HEAD~1');
  sh(`git checkout -q ${tip} -- .`);
  for (const [rel, body] of Object.entries(extra)) {
    writeFileSync(path.join(dir, rel), body);
    sh('git add -A');
  }
  return dir;
}

test('state gate: a squash of the state ref tip clears its State transition (D14)', () => {
  const r = run(squashRepo());
  assert.equal(r.status, 0, `a squash of the declared state tip must pass (stderr: ${r.stderr})`);
});

test('state gate: a squash of a non-branch state ref clears too (D16)', () => {
  const r = run(squashRepo({ key: 'refs/plot/state', trackRef: 'refs/plot/state-tip/plot/state' }));
  assert.equal(r.status, 0, `stderr: ${r.stderr}`);
});

test('state gate: a squash plus another hand-written State change stays refused', () => {
  const dir = squashRepo();
  writeFileSync(path.join(dir, 'docs/plans/2026-01-01-x.md'), plan('Delivered'));
  execSync('git add -A', { cwd: dir });
  const r = run(dir);
  assert.equal(r.status, 2, `a tree differing from the tip must refuse (stderr: ${r.stderr})`);
});

test('state gate: with no State branch key a matching tree is still a hand edit', () => {
  const r = run(squashRepo({ key: '' }));
  assert.equal(r.status, 2, `stderr: ${r.stderr}`);
});

// --- an admission line has one writer, `admit`, and its own receipt key ------
const ADMIT_SPRINT = 'docs/sprints/2026-W50-cycle.md';
const admitSprint = (change = '') =>
  `# Sprint: Cycle\n\n## Status\n\n- **State:** Active\n\n### Must Have\n\n- [ ] [item-plan] Item\n\n### Should Have\n\n${change ? '- [ ] [foo] Foo\n' : ''}\n### Scope changes\n\n${change ? `- ${change}\n` : ''}`;
const ADMISSION = '2026-12-09: Added [foo] to Should — admitted by the cycle: finding on #12 of [item-plan]';

test('state gate: a hand-written admission line citing a live member is refused and names admit', () => {
  const dir = repo({
    committed: { [ADMIT_SPRINT]: admitSprint(), 'docs/plans/2026-12-01-item-plan.md': plan('Approved') },
    files: { [ADMIT_SPRINT]: admitSprint(ADMISSION) },
  });
  const r = run(dir);
  assert.equal(r.status, 2, `must block (stderr: ${r.stderr})`);
  assert.match(r.stderr, /plot-sprint-member\.mjs admit cycle foo/);
});

test('state gate: the admission receipt clears the line once; a bare-path receipt does not', () => {
  const dir = repo({
    committed: { [ADMIT_SPRINT]: admitSprint() },
    files: { [ADMIT_SPRINT]: admitSprint(ADMISSION) },
  });
  recordKeyedReceipt(dir, ADMIT_SPRINT, 'admitted foo');
  assert.equal(run(dir).status, 2, 'a receipt under the sprint path does not clear an admission');
  recordKeyedReceipt(dir, `${ADMIT_SPRINT}#admitted foo`, 'admitted foo');
  assert.equal(run(dir).status, 0, 'the owner must pass');
  assert.equal(run(dir).status, 2, 'the receipt is spent');
});

test('state gate: a scope-change line approved by a person passes', () => {
  const dir = repo({
    committed: { [ADMIT_SPRINT]: admitSprint() },
    files: { [ADMIT_SPRINT]: admitSprint('2026-12-09: Added [foo] to Should — approved by jwloka') },
  });
  const r = run(dir);
  assert.equal(r.status, 0, `stderr: ${r.stderr}`);
});

const receiptsIn = (dir: string) => {
  const receipts = path.join(dir, '.plot', 'state', 'state-receipts');
  return existsSync(receipts) ? readdirSync(receipts) : [];
};

test('state gate: the escape refuses a field-key path and writes no receipt and no log line', () => {
  const dir = repo({ committed: { [ADMIT_SPRINT]: admitSprint() } });
  const e = unowned(dir, `${ADMIT_SPRINT}#admitted foo`, 'admitted', 'reason');
  assert.notEqual(e.status, 0, `must refuse (stdout: ${e.stdout})`);
  assert.match(e.stderr, /field key or an admission/);
  assert.deepEqual(receiptsIn(dir), []);
  assert.equal(existsSync(path.join(dir, '.plot', 'state', 'unowned-state-writes.tsv')), false);
});

test('state gate: the escape refuses an admission value on the sprint path and writes no receipt', () => {
  const dir = repo({ committed: { [ADMIT_SPRINT]: admitSprint() } });
  const e = unowned(dir, ADMIT_SPRINT, 'admitted foo', 'reason');
  assert.notEqual(e.status, 0, `must refuse (stdout: ${e.stdout})`);
  assert.match(e.stderr, /plot-sprint-member\.mjs admit/);
  assert.deepEqual(receiptsIn(dir), []);
  assert.equal(existsSync(path.join(dir, '.plot', 'state', 'unowned-state-writes.tsv')), false);
});
