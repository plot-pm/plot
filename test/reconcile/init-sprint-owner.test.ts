// Contract test for /plot-init's sprint-owner question: `plot-write-config.sh`
// writing `Sprint owner: plot` beside an external `Tracker` on a yes, and no key
// otherwise.
//
// THE GATE IS THE ORACLE, NOT A STRING MATCH. Each case writes the config
// through the shipped command, then runs `plot-sprint-release-gate.sh --stdin`
// in the adopted repository, which reads `Sprint owner` and `Tracker` through
// `plot-config.sh`. A key under the wrong heading or name reads as absent there.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.join(here, '..', '..');
const scripts = path.join(repo, 'skills', 'plot', 'scripts');
const skill = fs.readFileSync(path.join(repo, 'skills', 'plot-init', 'SKILL.md'), 'utf8');
const rule = fs.readFileSync(path.join(repo, 'packages', 'domain', 'src', 'rules', 'adoption.ts'), 'utf8');

const UNASKED =
  'PLOT-UNASKED: Who owns sprints, Plot or github-issues? — default — wrote no Sprint owner; /plot-sprint refuses until Sprint owner: plot is added';

const made: string[] = [];
after(() => {
  for (const dir of made) fs.rmSync(dir, { recursive: true, force: true });
});

const env = (over: Record<string, string> = {}): NodeJS.ProcessEnv => {
  const base: NodeJS.ProcessEnv = { ...process.env, PLOT_BUDGET_ACCOUNT: 'ada' };
  delete base.PLOT_UNATTENDED;
  delete base.PLOT_SCRIPTS_DIR;
  delete base.PLOT_REPO_ROOT;
  return { ...base, ...over };
};

const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { encoding: 'utf8', cwd });

/** A fresh repository with a hub doc and no `## Plot Config`. */
const sandbox = (label: string): string => {
  const parent = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), `plot-init-sprint-owner-${label}-`)));
  made.push(parent);
  const root = path.join(parent, 'repo');
  fs.mkdirSync(root);
  git(root, 'init', '-q', '-b', 'main');
  git(root, 'config', 'user.email', 'test@example.invalid');
  git(root, 'config', 'user.name', 'Ada Lovelace');
  fs.writeFileSync(path.join(root, 'CLAUDE.md'), '# t\n');
  return root;
};

/** Runs `plot-write-config.sh` with these answers and answers its last JSON line. */
const writeConfig = (
  root: string,
  answers: Record<string, unknown>,
  over: Record<string, string> = {},
  args: string[] = [],
): { unasked: string[]; sprintOwnerQuestion: string } => {
  const file = path.join(path.dirname(root), 'answers.json');
  fs.writeFileSync(file, JSON.stringify({ definitionOfDone: ['test'], ...answers }));
  const out = execFileSync(path.join(scripts, 'plot-write-config.sh'), ['--answers', file, '--repo', root, ...args], {
    encoding: 'utf8',
    env: env(over),
  });
  const json = out.trim().split('\n').filter((l) => l.startsWith('{')).at(-1);
  assert.ok(json, `plot-write-config.sh printed no JSON: ${out}`);
  return JSON.parse(json) as { unasked: string[]; sprintOwnerQuestion: string };
};

/** Runs the sprint-owner gate in the adopted repository and answers its exit code. */
const gate = (root: string): number =>
  spawnSync(path.join(scripts, 'plot-sprint-release-gate.sh'), ['--stdin'], {
    cwd: root,
    input: '{}',
    encoding: 'utf8',
    env: env(),
  }).status ?? -1;

const config = (root: string) => fs.readFileSync(path.join(root, 'CLAUDE.md'), 'utf8');

test('init sprint owner: an external tracker and a yes make the gate pass', () => {
  const root = sandbox('yes');
  writeConfig(root, { tracker: 'github-issues', sprintOwner: 'plot' });
  assert.equal(gate(root), 0, config(root));
});

test('init sprint owner: an external tracker and no answer leave the gate refusing', () => {
  const root = sandbox('none');
  writeConfig(root, { tracker: 'github-issues', sprintOwner: '' });
  assert.equal(gate(root), 3, config(root));
  assert.doesNotMatch(config(root), /Sprint owner/);
});

test('init sprint owner: the dry run names the question for an external tracker only', () => {
  const external = writeConfig(sandbox('dry-external'), { tracker: 'github-issues' }, {}, ['--dry-run']);
  assert.equal(external.sprintOwnerQuestion, 'Who owns sprints in this repository, Plot or github-issues?');
  const fallback = writeConfig(sandbox('dry-fallback'), { tracker: '' }, {}, ['--dry-run']);
  assert.equal(fallback.sprintOwnerQuestion, '');
});

test('init sprint owner: no external tracker writes no key, whatever the answers say', () => {
  const root = sandbox('fallback');
  writeConfig(root, { tracker: '', sprintOwner: 'plot' });
  assert.match(config(root), /\*\*Tracker:\*\* plot/);
  assert.doesNotMatch(config(root), /Sprint owner/);
  assert.equal(gate(root), 0);
});

test('init sprint owner: unattended writes no key and prints the PLOT-UNASKED line', () => {
  const root = sandbox('unattended');
  const answer = writeConfig(root, { tracker: 'github-issues' }, { PLOT_UNATTENDED: '1' });
  assert.ok(answer.unasked.includes(UNASKED), JSON.stringify(answer.unasked));
  assert.doesNotMatch(config(root), /Sprint owner/);
});

test('init sprint owner: the skill and the rule read the same condition', () => {
  // The rule asks only beside an external tracker, read through `sprintOwner`,
  // and writes only `plot`. A skill edit without the rule, or the reverse, fails.
  assert.match(rule, /const owner = sprintOwner\('', input\.answers\.tracker\);/);
  assert.match(rule, /if \(owner\.owns === 'plot'\) return \{ key: null, question: '', unasked: '' \};/);
  assert.match(rule, /input\.answers\.sprintOwner\.trim\(\)\.toLowerCase\(\) === 'plot'/);
  const proposal = skill.slice(0, skill.indexOf('### 3.'));
  assert.match(proposal, /#### Who owns sprints/);
  assert.match(proposal, /`sprintOwnerQuestion`/);
  assert.ok(proposal.includes(UNASKED.replace('github-issues', '<tracker>')), 'step 2 must print the rule\'s PLOT-UNASKED line');
  assert.match(skill, /`sprintOwner` writes a `Sprint owner: plot` key only beside an external tracker/);
  assert.doesNotMatch(skill, /`plot` comes only from the\s+branch-name proposal/);
});
