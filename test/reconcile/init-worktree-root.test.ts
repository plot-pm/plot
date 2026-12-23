// Contract test for skills/plot-init/SKILL.md — the `Worktree root` proposal
// and the `.gitignore` line that comes with it.
//
// THE SUBJECT WAS AN INSTRUCTION AND IS NOW THREE THINGS, and that split is
// itself the property. Until 2026-09-09 step 3 stated the whole config block as
// prose and this file could only assert what the skill SAID. `composeAdoption`
// now decides the keys and `plot-write-config.sh` performs the write, so each
// assertion below sits where its property actually lives: the DEFAULT in the
// rule, the APPEND in the performer, and what a person is TOLD in the skill.
//
// Turning signals into a proposal is still the skill's job (Manifesto Principle
// 3). What moved is the write it proposed — which was never a judgement.
//
// WHAT IS BEING PROTECTED IS A PAIR. `Worktree root: .worktrees` with no
// ignore rule turns every dispatched desk into untracked files in
// `git status`, and the operator's next `git add -A` stages a whole checkout.
// The key and the line are one decision, confirmed together and written
// together — so the tests below are mostly about the two never coming apart.
//
// Measured 2026-09-06, which is why the slice exists: this skill named
// `Worktree root` zero times and `.gitignore` zero times.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { deskRoot } from '../../packages/domain/src/rules/desk-root.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.join(here, '..', '..');
const skillPath = path.join(repoRoot, 'skills', 'plot-init', 'SKILL.md');
const readmePath = path.join(repoRoot, 'skills', 'plot-init', 'README.md');
const rulePath = path.join(repoRoot, 'packages', 'domain', 'src', 'rules', 'adoption.ts');
const performerPath = path.join(repoRoot, 'skills', 'plot', 'scripts', 'plot-write-config.sh');
const skill = fs.readFileSync(skillPath, 'utf8');
const rule = fs.readFileSync(rulePath, 'utf8');
const performer = fs.readFileSync(performerPath, 'utf8');

// ── Case 1: the key and the line are proposed only on a signal ───────────────

test('init: proposes Worktree root only on a signal for several agents', () => {
  assert.match(skill, /Worktree root/,
    'adoption must name the key it is proposing');
  // THE RULE WRITES NOTHING FOR AN EMPTY ANSWER, and the skill says so. A
  // changed sentence without the rule change, or the reverse, fails here.
  assert.match(rule, /if \(root !== ''\) keys\.push\(\{ key: 'Worktree root'/,
    'the rule must write the key only for an answered root');
  assert.match(rule, /\.\.\.\(root === '' \|\| ignoreLineFor\(root\) === '' \? \[\] :/,
    'the rule must return no root line for an unanswered root');
  assert.doesNotMatch(rule, /DEFAULT_WORKTREE_ROOT/,
    'the rule must hold no default it writes in place of an empty answer');
  assert.match(skill, /An empty `worktreeRoot` writes no key and no worktree-root ignore line/,
    'the skill must say what an unanswered root writes');
  const proposal = skill.slice(0, skill.indexOf('### 3.'));
  assert.match(proposal, /only where the repository shows a signal for several agents/,
    'step 2 must propose the root only on a signal');
  assert.doesNotMatch(proposal, /worktree root `\.worktrees` \(with the/,
    'the sample proposal must not offer a root to every repository');
  for (const signal of [/a `Worktree root` key already in the config/, /`git worktree list` naming a worktree besides the main checkout/, /a `\.plot\/agents\/` directory/]) {
    assert.match(proposal, signal, `step 2 must read the signal ${signal}`);
  }
  assert.match(proposal, /Read its exit code, not whether its output is empty/,
    'an unreadable worktree list must read as no signal');
});

test('init: the commit-record offer keys on the signals, not on the key adoption wrote', () => {
  const row = skill.split('\n').find((line) => line.includes('The `post-commit` commit record |'));
  assert.ok(row, 'step 4 must keep the commit-record row');
  assert.match(row, /a worktree besides the main checkout in `git worktree list`/,
    'the row must fire on a second worktree');
  assert.match(row, /`\.plot\/agents\/`/, 'the row must fire on the agents directory');
  assert.match(row, /not a key this adoption just wrote/,
    'the row must not fire on the key adoption itself wrote');
});

test('init: the key and the .gitignore line are ONE decision', () => {
  // The failure this pair prevents: a configured root with no ignore rule.
  // Either half alone is worse than neither, because the key MOVES desks
  // inside the repository and the line is what keeps them out of `git status`.
  assert.match(skill, /Never write the `Worktree root` key without the matching ignore line/,
    'the guardrail must forbid writing one without the other');
  const proposal = skill.slice(0, skill.indexOf('### 3.'));
  assert.match(proposal, /Confirm both together/,
    'step 2 must confirm the key and the line as one decision');
});

test('init: writes the .gitignore line rather than printing it to paste', () => {
  // PRINTING IT IS THE DEFECT, not the fix. A line left to a human is a line
  // that does not get added, and then every desk is untracked work.
  assert.match(skill, /Do not print it for the user to paste/,
    'the skill must forbid handing the line to the user');
  // THE LINE AND ITS COMMENT MOVED INTO THE DOMAIN. `composeAdoption` decides
  // them, the entry renders the append, and `plot-write-config.sh` appends it.
  assert.match(performer, /printf '%s\\n' "\$ignore_append" >> \.gitignore/,
    'the performer must append the text it was given');
  // The wording is this repo's own, copied deliberately.
  assert.match(rule, /gathered here by the `Worktree root` key rather than/,
    "the comment above the line must explain what it is");
});

test('init: .gitignore is appended, never rewritten', () => {
  assert.match(skill, /It appends and never\nrewrites/,
    'the write must be an append');
  assert.match(skill, /Never write `\.gitignore` without the confirmation from step 2/,
    'the guardrail must tie the write to the confirmation');
  // AN APPEND TO AN ABSENT FILE IS A CREATE, and `>>` is what makes that true
  // without a branch — the property is the shell's redirection rather than a
  // sentence an agent has to follow.
  assert.match(performer, />> \.gitignore/,
    'an absent file is a create, not a failure');
  assert.match(rule, /const missing = entries\.filter\(\(e\) => !present\.has\(e\.line\)\)/,
    'a line already there is not written twice');
});

test('init: says plainly that .gitignore is a new write surface', () => {
  // It is the one file adoption touches that Plot does not own, and the round
  // asked for that to be explicit rather than folded into the step.
  assert.match(skill, /THIS IS A FILE ADOPTION HAS NEVER TOUCHED/,
    'the skill must flag the new surface');
});

// ── Case 1, performed: a fresh repository and one with a second worktree ─────

const scripts = path.join(repoRoot, 'skills', 'plot', 'scripts');
const made: string[] = [];
after(() => {
  for (const dir of made) fs.rmSync(dir, { recursive: true, force: true });
});

const git = (cwd: string, ...args: string[]): string => execFileSync('git', args, { encoding: 'utf8', cwd });

const env = (): NodeJS.ProcessEnv => {
  const base: NodeJS.ProcessEnv = { ...process.env, PLOT_BUDGET_ACCOUNT: 'ada' };
  delete base.PLOT_UNATTENDED;
  delete base.PLOT_SCRIPTS_DIR;
  return base;
};

/** A repository with one commit, a hub doc with no `## Plot Config`, and a `.gitignore`. */
const sandbox = (label: string): string => {
  const parent = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), `plot-init-wt-${label}-`)));
  made.push(parent);
  const root = path.join(parent, 'repo');
  fs.mkdirSync(root);
  git(root, 'init', '-q', '-b', 'main');
  git(root, 'config', 'user.email', 'test@example.invalid');
  git(root, 'config', 'user.name', 'Ada Lovelace');
  fs.writeFileSync(path.join(root, 'CLAUDE.md'), '# t\n');
  fs.writeFileSync(path.join(root, '.gitignore'), 'node_modules/\n');
  git(root, 'add', '.');
  git(root, 'commit', '-q', '-m', 'init');
  return root;
};

/**
 * The signals step 2 reads, as the skill names them: a configured key, a
 * worktree besides the main checkout, and `.plot/agents/`. A failed
 * `git worktree list` is no signal.
 */
const signals = (root: string): { worktrees: string[]; agents: boolean } => {
  let listed = '';
  try {
    listed = git(root, 'worktree', 'list', '--porcelain');
  } catch {
    listed = '';
  }
  const worktrees = listed.split('\n').filter((l) => l.startsWith('worktree ')).map((l) => l.slice('worktree '.length)).slice(1);
  return { worktrees, agents: fs.existsSync(path.join(root, '.plot', 'agents')) };
};

/** The `worktreeRoot` answer step 2 gives: the existing worktrees' parent, `.worktrees` on the agents signal alone, else empty. */
const answerFor = (root: string): string => {
  const read = signals(root);
  if (read.worktrees.length > 0) return path.relative(root, path.dirname(read.worktrees[0]));
  return read.agents ? '.worktrees' : '';
};

/** Runs `plot-write-config.sh` with the answer step 2 derives. */
const adopt = (root: string): void => {
  const file = path.join(path.dirname(root), 'answers.json');
  fs.writeFileSync(file, JSON.stringify({ definitionOfDone: ['test'], worktreeRoot: answerFor(root) }));
  execFileSync(path.join(scripts, 'plot-write-config.sh'), ['--answers', file, '--repo', root], { encoding: 'utf8', env: env() });
};

const configured = (root: string): string =>
  execFileSync(path.join(scripts, 'plot-config.sh'), ['get', 'Worktree root', ''], { encoding: 'utf8', cwd: root, env: env() }).trim();

test('init: a fresh single-person repository gets no key, no worktree-root ignore line and no commit-record offer', () => {
  const root = sandbox('fresh');
  adopt(root);
  const config = fs.readFileSync(path.join(root, 'CLAUDE.md'), 'utf8');
  assert.match(config, /## Plot Config/, 'adoption must have written the section');
  assert.doesNotMatch(config, /Worktree root/, 'a fresh repository gets no Worktree root key');
  // THE ROOT'S COMMENT IS ABSENT TOO, so a comment written with no line fails.
  const ignore = fs.readFileSync(path.join(root, '.gitignore'), 'utf8');
  assert.doesNotMatch(ignore, /Worktree root|^\.worktrees\/$/m, '.gitignore must gain nothing about a worktree root');
  // The commit-record row fires on these signals, and none is present.
  const read = signals(root);
  assert.deepEqual(read, { worktrees: [], agents: false }, 'the repository shows no signal for several agents');
  // THE DEFAULT STILL RESOLVES with no key.
  assert.equal(deskRoot({ configured: configured(root), repoRoot: root }), path.join(root, '.worktrees'));
});

test('init: a repository with a second worktree gets the key at its location, its ignore line and the offer', () => {
  const root = sandbox('second');
  git(root, 'worktree', 'add', '-q', '-b', 'feature/one', path.join(root, 'desks', 'one'));
  adopt(root);
  const config = fs.readFileSync(path.join(root, 'CLAUDE.md'), 'utf8');
  assert.match(config, /^- \*\*Worktree root:\*\* desks$/m, 'the key follows the existing worktree');
  const ignore = fs.readFileSync(path.join(root, '.gitignore'), 'utf8');
  assert.ok(ignore.startsWith('node_modules/\n'), 'the existing lines stay');
  assert.match(ignore, /^desks\/$/m, 'the ignore line comes with the key');
  assert.equal(signals(root).worktrees.length, 1, 'the commit-record row reads the second worktree');
  assert.equal(deskRoot({ configured: configured(root), repoRoot: root }), path.join(root, 'desks'));
});

test('init: a repository with .plot/agents/ gets `.worktrees` and its ignore line', () => {
  const root = sandbox('agents');
  fs.mkdirSync(path.join(root, '.plot', 'agents'), { recursive: true });
  adopt(root);
  assert.match(fs.readFileSync(path.join(root, 'CLAUDE.md'), 'utf8'), /^- \*\*Worktree root:\*\* \.worktrees$/m);
  assert.match(fs.readFileSync(path.join(root, '.gitignore'), 'utf8'), /^\.worktrees\/$/m);
});

// ── Case 2: a repository that declines, or already has a convention ──────────

test('init: reads the existing convention before proposing one', () => {
  // "Propose, don't interrogate" needs a signal to propose FROM, and a repo
  // with worktrees already somewhere has made the decision already.
  assert.match(skill, /git worktree list/,
    'the skill must read what is already there');
  assert.match(skill, /A repository with its own convention keeps it/,
    'an existing arrangement must be kept, not overridden');
  assert.match(skill, /propose \*\*that\*\* location rather than `\.worktrees`/,
    'the proposal must follow what the repo already does');
});

test('init: never moves existing worktrees — a person does', () => {
  assert.match(skill, /Never move existing worktrees/,
    'adoption is additive; relocating is not its job');
  assert.match(skill, /Moving existing worktrees is\s+a person's job/,
    'the skill must name who relocates');
});

test('init: a decline writes neither half', () => {
  // There is no new mechanism for declining: step 2's confirmation already
  // gates every write in step 3, and unattended adoption stops before it.
  assert.ok(skill.includes('> **Unattended (`PLOT_UNATTENDED=1`):** stop, and create nothing.'),
    'step 2 must still stop and create nothing unattended');
  assert.match(skill, /This question declares no unattended shape of its own/,
    'the worktree key must inherit that stop rather than declare a second one');
});

test('init: the worktree question adds no second unattended disclosure', () => {
  // `unattended.test.ts` counts `**Unattended (` declarations against
  // `PLOT-UNASKED:` lines, and a shape that discloses nothing is a skill
  // silently taking a default. Step 2's stop already covers this key, so a
  // declaration here would be a second disclosure for one stop — which is why
  // the skill states the inheritance in prose instead.
  const declarations = skill.match(/\*\*Unattended \(`PLOT_UNATTENDED=1`\)/g) || [];
  const disclosures = skill.match(/PLOT-UNASKED:/g) || [];
  assert.ok(disclosures.length >= declarations.length,
    `every declared shape needs a disclosure: ${declarations.length} shapes, ${disclosures.length} lines`);
});

// ── The desk's own exclusion belongs to dispatch, and is not touched ─────────

test('init: leaves .git/info/exclude to plot-dispatch', () => {
  // Two rules that look alike and protect different things. The desk's is
  // per-clone BECAUSE a rule in branch content is invisible to a worktree cut
  // from an older branch — so adoption cannot write it even if it wanted to.
  assert.match(skill, /Never touch a desk's `\.git\/info\/exclude`/,
    'the guardrail must keep the desk rule with dispatch');
  assert.match(skill, /invisible to a worktree cut from an\nolder branch/,
    'the skill must say why that rule is per-clone');
});

// ── The default this proposal changes ───────────────────────────────────────

test('init: says the absent-key default is .worktrees, the desk root rule', () => {
  // With no key the desk root is `<repo>/.worktrees` (`deskRoot`), so the
  // proposal states the location rather than changing it — and the skill must
  // not tell a person that desks go to the parent.
  assert.match(skill, /The absent-key default is `\.worktrees` too/,
    'the skill must state the default the rule answers');
  assert.match(skill, /`deskRoot`'s answer/,
    'it must name the rule that holds the default');
  assert.doesNotMatch(skill, /repository's PARENT with a `plot-wt-` prefix/,
    'the parent default is gone and must not be described');
});

test('init: the skill and plot-config.sh agree about the default', () => {
  // A documented default that drifts from the code is worse than none. This
  // reads the contract file rather than restating it.
  const config = fs.readFileSync(
    path.join(repoRoot, 'skills', 'plot', 'scripts', 'plot-config.sh'), 'utf8');
  assert.match(config, /Absent or empty =\n#\s+`<repo>\/\.worktrees`/,
    'plot-config.sh must document the .worktrees default the skill describes');
  assert.match(skill, /\*\*The absent-key default is `\.worktrees` too\.\*\*/,
    'the skill must describe the same default');
});

test('init: an absolute worktree root needs no ignore line', () => {
  // It resolves outside the repository, so a line would match nothing. Writing
  // one anyway is a rule nobody can explain later.
  // THE RULE ANSWERS IT, and the skill states the answer. `ignoreLineFor`
  // returns `''` for an absolute root, and the performer writes nothing on `''`
  // — so the dead rule cannot be written even by a caller that wanted one.
  assert.match(rule, /root\.startsWith\('\/'\) \? '' :/,
    'the rule must answer no line for an absolute root');
  assert.match(skill, /writes no root line at all for an absolute\nroot/,
    'the skill must state the absolute case rather than writing a dead rule');
});

// ── The dev notes carry the reasoning ───────────────────────────────────────

test('init README: records why adoption writes a file Plot does not own', () => {
  const readme = fs.readFileSync(readmePath, 'utf8');
  assert.match(readme, /## Why adoption writes `\.gitignore`/,
    'the dev notes must explain the new write surface');
  assert.match(readme, /## The desk's own exclusion is a different rule/,
    'and must keep the two ignore rules apart');
});

// ── The skill still parses as a skill ───────────────────────────────────────

test('init: SKILL.md still carries its frontmatter name', () => {
  // `pnpm test` validates every skill, but a broken frontmatter here would
  // surface as a confusing failure in an unrelated place.
  assert.match(skill, /^---\nname: plot-init\n/,
    'frontmatter must survive the edit');
});
