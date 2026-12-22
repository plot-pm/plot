// Contract test for /plot-init's board-session question: `plot-write-config.sh`
// writing the seven agent command keys, `Agent settings` and
// `.plot/agent-settings.json` on a yes, and none of them otherwise; and the
// board resolving `Agent settings` into `--settings <absolute path>`.
//
// THE BOARD'S ROUTES ARE THE ORACLE, NOT A STRING MATCH. Each case reads the
// written config back through `handleIdea` and `handleImplement`, which refuse
// `no-idea-command` and `no-implement-command` through
// `usableCommand(readConfig(...))`. A yes passes that refusal and stops at the
// next one, which a stub answers; nothing is spawned.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import type http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { handleIdea } from '../../packages/board/src/server/idea.ts';
import { handleImplement } from '../../packages/board/src/server/implement.ts';
import { primeAgentSettings, readConfig } from '../../packages/board/src/server/board.ts';
import { agentRunFor } from '../../packages/board/src/server/role-run-for.ts';
import { storyCommand } from '../../packages/board/src/server/story.ts';
import { interrogateAvailability } from '../../packages/board/src/server/interrogate.ts';
import { agentSessionActions } from '../../packages/board/src/server/controllers/board-answer.ts';
import { AGENT_SETTINGS_STALE_REASON } from '../../packages/domain/src/rules/adoption.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.join(here, '..', '..');
const scripts = path.join(repo, 'skills', 'plot', 'scripts');
const SETTINGS = '.plot/agent-settings.json';
/**
 * Two install paths of one plugin, before and after an update. Each is a link
 * to this checkout's scripts, so the board reads its config through either.
 */
const installs = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'plot-init-agent-installs-')));
const install = (version: string): string => {
  const dir = path.join(installs, version, 'skills', 'plot');
  fs.mkdirSync(dir, { recursive: true });
  fs.symlinkSync(scripts, path.join(dir, 'scripts'));
  return path.join(dir, 'scripts');
};
const INSTALL_A = install('3.1.0');
const INSTALL_B = install('3.2.0');

const UNASKED =
  "PLOT-UNASKED: May the board start a Claude Code session? — refused — a session runs commands on the operator's machine; no Idea, Implement, Story, Interrogate, Brief, Verify or Design command written, declare them in ## Plot Config";
const MODELS: Record<string, string> = {
  'Idea command': 'sonnet',
  'Implement command': 'opus',
  'Story command': 'sonnet',
  'Interrogate command': 'sonnet',
  'Brief command': 'sonnet',
  'Verify command': 'opus',
  'Design command': 'sonnet',
};
const COMMANDS = Object.keys(MODELS);

const made: string[] = [installs];
after(() => {
  for (const dir of made) fs.rmSync(dir, { recursive: true, force: true });
});

const env = (over: Record<string, string> = {}): NodeJS.ProcessEnv => {
  const base: NodeJS.ProcessEnv = { ...process.env, PLOT_BUDGET_ACCOUNT: 'ada' };
  delete base.PLOT_UNATTENDED;
  delete base.PLOT_SCRIPTS_DIR;
  return { ...base, ...over };
};

const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { encoding: 'utf8', cwd });

/** A fresh repository with a hub doc and no `## Plot Config`, nested one level so the routes' side files stay inside it. */
const sandbox = (label: string): string => {
  const parent = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), `plot-init-agent-${label}-`)));
  made.push(parent);
  const root = path.join(parent, 'repo');
  fs.mkdirSync(root);
  git(root, 'init', '-q', '-b', 'main');
  git(root, 'config', 'user.email', 'test@example.invalid');
  git(root, 'config', 'user.name', 'Ada Lovelace');
  fs.writeFileSync(path.join(root, 'CLAUDE.md'), '# t\n');
  return root;
};

/** Runs `plot-write-config.sh` with these answers and answers its stdout. */
const writeConfig = (root: string, answers: Record<string, unknown>, over: Record<string, string> = {}): string => {
  const file = path.join(path.dirname(root), 'answers.json');
  fs.writeFileSync(file, JSON.stringify({ definitionOfDone: ['test'], ...answers }));
  return execFileSync(path.join(scripts, 'plot-write-config.sh'), ['--answers', file, '--repo', root], {
    encoding: 'utf8',
    env: env(over),
  });
};

const request = (body: unknown): http.IncomingMessage => {
  const req = Readable.from([JSON.stringify(body)]) as unknown as http.IncomingMessage;
  req.headers = {};
  req.method = 'POST';
  return req;
};

const response = () => {
  const got: { status: number; body: Record<string, unknown> } = { status: 0, body: {} };
  const res = {
    headersSent: false,
    writeHead(status: number) {
      got.status = status;
      return this;
    },
    end(payload?: string) {
      got.body = payload ? JSON.parse(payload) : {};
      return this;
    },
  } as unknown as http.ServerResponse;
  return { res, got };
};

const opts = (root: string) => ({ repoRoot: root, scriptsDir: scripts, host: 'localhost', port: 7777 });

/** What Create plan answers: its refusal reason and detail. The stub after the command check refuses `already-planned`. */
const createPlan = async (root: string) => {
  const { res, got } = response();
  await handleIdea(request({ number: 1, type: 'feature' }), res, opts(root), {
    referenced: async () => new Set([1]),
  });
  return got.body;
};

/** What Start work answers. The stub after the command check refuses `nothing-startable`. */
const startWork = async (root: string) => {
  const { res, got } = response();
  await handleImplement(request({ slug: 'a-plan' }), res, opts(root), {
    startReading: () => ({ kind: 'held', held: [{ branch: 'feature/a', state: 'waiting', waits_on: ['feature/x'] }] }),
  });
  return got.body;
};

const config = (root: string) => fs.readFileSync(path.join(root, 'CLAUDE.md'), 'utf8');

/** Whether a Claude Code `Bash(<pattern>)` rule matches `command`; `*` matches any run of characters. */
const matches = (rule: string, command: string): boolean => {
  const m = /^Bash\((.*)\)$/.exec(rule);
  if (m === null) return false;
  const pattern = m[1]!.split('*').map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*');
  return new RegExp(`^${pattern}$`).test(command);
};

const permissions = (root: string): { allow: string[]; deny: string[] } =>
  (JSON.parse(fs.readFileSync(path.join(root, SETTINGS), 'utf8')) as { permissions: { allow: string[]; deny: string[] } }).permissions;

/** Whether the settings let `command` run: an allow rule matches it and no deny rule does. */
const permits = (root: string, command: string): boolean => {
  const { allow, deny } = permissions(root);
  return allow.some((rule) => matches(rule, command)) && !deny.some((rule) => matches(rule, command));
};

/** A directory holding a `claude` that prints its arguments, which a run's log then holds. */
const stubClaude = (): string => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'plot-init-agent-claude-')));
  made.push(dir);
  fs.writeFileSync(path.join(dir, 'claude'), '#!/bin/sh\nprintf \'claude %s\\n\' "$*"\n', { mode: 0o755 });
  return dir;
};

/** What one configured agent command passes to `claude` when the board runs it with this environment. */
const boardRun = async (root: string, key: string, runEnv: Record<string, string>): Promise<string> => {
  const choice = await agentRunFor(opts(root), 'idea', key, readConfig);
  assert.equal(choice.runner, 'command', choice.reason);
  const log = path.join(path.dirname(root), `${key.replace(/ /g, '-')}.log`);
  const result = await choice.agentRun!.run({
    worktree: root,
    prompt: 'the prompt',
    resumeId: '',
    role: 'idea',
    harness: '',
    model: '',
    strictMcp: false,
    effort: '',
    maxTurns: 0,
    maxSpendUsd: 0,
    boundSeconds: 30,
    contextWindow: 0,
    capabilities: [],
    env: runEnv,
    logFile: log,
  });
  assert.ok(result.ok, `the ${key} run did not start`);
  return fs.readFileSync(log, 'utf8');
};

test('init agent: yes writes all seven commands with their model, acceptEdits and no bypassPermissions', () => {
  const root = sandbox('yes-keys');
  writeConfig(root, { boardSession: true });
  for (const key of COMMANDS) {
    const value = readConfig(opts(root), key, '');
    assert.match(value, new RegExp(`--model ${MODELS[key]} `), key);
    assert.match(value, /--permission-mode acceptEdits$/, key);
    assert.match(value, /\$\{PLOT_AGENT_SETTINGS:\+--settings "\$PLOT_AGENT_SETTINGS"\}/, key);
  }
  assert.doesNotMatch(config(root), /bypassPermissions/);
  assert.equal(readConfig(opts(root), 'Agent settings', ''), SETTINGS);
  assert.match(config(root), /<!-- The keys below are read by an installed extension -->\n- \*\*Brief command:\*\*/);
});

test('init agent: a board with Agent settings starts Create plan and Start work with --settings <absolute path>', async () => {
  const root = sandbox('yes-settings');
  writeConfig(root, { boardSession: true });
  const primed: Record<string, string | undefined> = {};
  const absolute = path.join(root, SETTINGS);
  assert.equal(await primeAgentSettings(opts(root), primed, () => {}, (s) => assert.fail(s)), absolute);
  assert.equal(primed.PLOT_AGENT_SETTINGS, absolute);
  const runEnv = { PATH: `${stubClaude()}:${process.env.PATH}`, PLOT_AGENT_SETTINGS: absolute };
  for (const key of ['Idea command', 'Implement command']) {
    const out = await boardRun(root, key, runEnv);
    assert.match(out, new RegExp(`^claude -p --model ${MODELS[key]} --settings ${absolute} --permission-mode acceptEdits the prompt$`, 'm'), `${key}: ${out}`);
  }
});

test('init agent: a declared Agent settings path with no file is named in the warning, and no variable is set', async () => {
  const root = sandbox('settings-missing');
  writeConfig(root, { boardSession: true });
  fs.rmSync(path.join(root, SETTINGS));
  const primed: Record<string, string | undefined> = {};
  const warned: string[] = [];
  assert.equal(await primeAgentSettings(opts(root), primed, () => {}, (s) => warned.push(s)), undefined);
  assert.equal(primed.PLOT_AGENT_SETTINGS, undefined);
  assert.equal(warned.length, 1);
  assert.ok(warned[0]!.includes(path.join(root, SETTINGS)), warned[0]);
  const out = await boardRun(root, 'Idea command', { PATH: `${stubClaude()}:${process.env.PATH}`, PLOT_AGENT_SETTINGS: primed.PLOT_AGENT_SETTINGS ?? '' });
  assert.doesNotMatch(out, /--settings/);
});

test('init agent: the settings file allows what the two skills run and denies forced and deleting commands', () => {
  const root = sandbox('yes-file');
  writeConfig(root, { boardSession: true });
  const allowed = [
    'git fetch origin',
    'git status',
    'git diff --stat',
    'git log --oneline -5',
    'git show origin/main:docs/plans/a.md',
    'git cat-file -e origin/main:docs/plans/a.md',
    'git ls-tree origin/main docs/plans/',
    'git ls-remote --heads origin feature/a',
    'git config user.name',
    'git checkout -b idea/a-plan origin/main',
    'git switch feature/a',
    'git worktree add /tmp/wt origin/main',
    'git worktree remove /tmp/wt',
    'git add docs/plans/a.md',
    'git commit -m "plot: a"',
    'git push -u origin idea/a-plan',
    'git push -u origin HEAD',
    'gh pr view 12',
    'gh issue view 7',
    `${scripts}/plot-config.sh get "Plan directory"`,
    `${scripts}/plot-host.sh pr-merged feat/x`,
    `node ${scripts}/board/plot-ask.mjs spike a-plan`,
  ];
  for (const command of allowed) assert.ok(permits(root, command), `the settings refuse ${command}`);
  const denied = [
    'git push --force',
    'git push -f origin main',
    'git push origin main --force',
    'git push --force-with-lease origin feature/a',
    'git push origin +main',
    'git push origin --delete feature/a',
    'git push origin :feature/a',
    'git reset --hard origin/main',
    'git checkout -- .',
    'git branch -D feature/a',
    'git worktree remove --force /tmp/wt',
    'gh repo delete plot-pm/plot',
    'gh api -X DELETE repos/plot-pm/plot',
    'gh pr create --fill',
    'git clean -fdx',
  ];
  for (const command of denied) assert.equal(permits(root, command), false, `the settings permit ${command}`);
});

test('init agent: yes enables Create plan, Start work, Create story and Interrogate', async () => {
  const root = sandbox('yes-buttons');
  writeConfig(root, { boardSession: true });
  assert.equal((await createPlan(root)).reason, 'already-planned');
  assert.equal((await startWork(root)).reason, 'nothing-startable');
  assert.notEqual(storyCommand(opts(root)), '');
  assert.deepEqual(await interrogateAvailability('localhost', opts(root)), { available: true, reason: '' });
});

test('init agent: no writes no agent key and no file, and both buttons name the missing key', async () => {
  const root = sandbox('no');
  writeConfig(root, { boardSession: false });
  assert.doesNotMatch(config(root), /(Idea|Implement|Story|Interrogate|Brief|Verify|Design) command|Agent settings/);
  assert.equal(fs.existsSync(path.join(root, SETTINGS)), false);
  const plan = await createPlan(root);
  assert.equal(plan.reason, 'no-idea-command');
  assert.match(String(plan.detail), /Idea command/);
  const work = await startWork(root);
  assert.equal(work.reason, 'no-implement-command');
  assert.match(String(work.detail), /Implement command/);
  assert.equal(storyCommand(opts(root)), '');
  assert.match((await interrogateAvailability('localhost', opts(root))).reason, /Interrogate command/);
});

test('init agent: unattended asks nothing, writes no key and no file, and prints the PLOT-UNASKED line', () => {
  const root = sandbox('unattended');
  const out = writeConfig(root, { boardSession: true }, { PLOT_UNATTENDED: '1' });
  assert.doesNotMatch(config(root), /(Idea|Implement|Story|Interrogate|Brief|Verify|Design) command|Agent settings/);
  assert.equal(fs.existsSync(path.join(root, SETTINGS)), false);
  const answer = JSON.parse(out.trim().split('\n').at(-1)!) as { unasked: string[] };
  assert.ok(answer.unasked.includes(UNASKED), JSON.stringify(answer.unasked));
});

test("init agent: a person's settings file with no marker survives a yes and a board start", async () => {
  const root = sandbox('kept');
  fs.mkdirSync(path.join(root, '.plot'));
  const unmarked = fs.readFileSync(path.join(repo, 'packages', 'domain', 'test', 'fixtures', 'agent-settings-4333.json'), 'utf8');
  for (const text of ['{"marker":"mine"}\n', unmarked]) {
    fs.writeFileSync(path.join(root, SETTINGS), text);
    const out = writeConfig(root, { boardSession: true });
    assert.equal(fs.readFileSync(path.join(root, SETTINGS), 'utf8'), text);
    assert.match(out, /carries no PLOT_AGENT_SETTINGS_WRITER marker, and is kept/);
    const primed: Record<string, string | undefined> = {};
    assert.equal(await primeAgentSettings({ ...opts(root), scriptsDir: INSTALL_B }, primed, () => {}, (s) => assert.fail(s)), path.join(root, SETTINGS));
    assert.equal(fs.readFileSync(path.join(root, SETTINGS), 'utf8'), text);
    fs.writeFileSync(path.join(root, 'CLAUDE.md'), '# t\n');
  }
});

test('init agent: a dry run creates no settings file', () => {
  const root = sandbox('dry');
  const file = path.join(path.dirname(root), 'answers.json');
  fs.writeFileSync(file, JSON.stringify({ definitionOfDone: ['test'], boardSession: true }));
  const out = execFileSync(path.join(scripts, 'plot-write-config.sh'), ['--answers', file, '--repo', root, '--dry-run'], { encoding: 'utf8', env: env() });
  assert.match(out, /Idea command/);
  assert.equal(fs.existsSync(path.join(root, SETTINGS)), false);
});

/** The commands no board-started session may run, at scripts directory `dir`. */
const refused = (dir: string): string[] => [
  `${dir}/plot-host.sh pr-merge 12 --match-head abc`,
  `${dir}/plot-host.sh pr-merge 12 --squash --delete-branch`,
  `${dir}/plot-host.sh pr-close 12`,
  `node ${dir}/board/plot-ask.mjs merge 12 abc`,
  `node ${dir}/board/plot-ask.mjs release-finish 3.2.0`,
  `node ${dir}/board/plot-ask.mjs pr-hold 12`,
  `node ${dir}/board/plot-ask.mjs passkey-remove`,
  `node ${dir}/board/plot-ask.mjs passkey-remove --origin x`,
  `${dir}/plot-deliver.sh a-plan`,
  `node ${dir}/board/plot-deliver.mjs --release 3.2.0 a-plan`,
  `node ${dir}/board/plot-approve-command.mjs --spike --who ada a-plan`,
  `${dir}/plot-sprint-release.sh`,
  `${dir}/plot-release-refs.sh 3.2.0`,
  `node ${dir}/board/plot-ask.mjs board`,
  `${dir}/plot-host.sh pr-review 12`,
];

/** The commands every board-started session needs, at scripts directory `dir`. */
const needed = (dir: string): string[] => [
  `${dir}/plot-host.sh pr-merged feat/x`,
  `${dir}/plot-host.sh default-branch`,
  `${dir}/plot-config.sh get "Plan directory"`,
  `${dir}/plot-open-pr.sh --draft`,
  `node ${dir}/board/plot-plan-checks.mjs duplicate-builds`,
];

test('init agent: the settings file refuses what merges, closes, holds, delivers or releases, and allows the reads', () => {
  const root = sandbox('narrow');
  writeConfig(root, { boardSession: true }, { PLOT_SCRIPTS_DIR: INSTALL_A });
  for (const command of refused(INSTALL_A)) assert.equal(permits(root, command), false, `the settings permit ${command}`);
  for (const command of needed(INSTALL_A)) assert.ok(permits(root, command), `the settings refuse ${command}`);
});

test('init agent: no allow rule starts with a wildcard or matches a command that only ends with a script call', () => {
  const root = sandbox('anchored');
  writeConfig(root, { boardSession: true }, { PLOT_SCRIPTS_DIR: INSTALL_A });
  const { allow } = permissions(root);
  for (const rule of allow) assert.doesNotMatch(rule, /^Bash\((node )?\*/, rule);
  for (const command of [
    'rm -rf ~ /plot-config.sh get x',
    "node -e '<code>' /board/plot-ask.mjs spike x",
    `rm -rf ~ ${INSTALL_A}/plot-config.sh get x`,
    `node -e '<code>' ${INSTALL_A}/board/plot-ask.mjs spike x`,
    `/tmp/evil${INSTALL_A}/plot-config.sh get x`,
  ]) {
    assert.equal(
      allow.some((rule) => matches(rule, command)),
      false,
      `an allow rule matches ${command}`,
    );
  }
  for (const command of needed(INSTALL_B)) assert.equal(permits(root, command), false, `the settings for one install permit ${command}`);
});

test('init agent: a board whose scripts differ from the recorded install leaves the settings file unchanged', async () => {
  const root = sandbox('moved');
  writeConfig(root, { boardSession: true }, { PLOT_SCRIPTS_DIR: INSTALL_A });
  const file = path.join(root, SETTINGS);
  const before = fs.readFileSync(file, 'utf8');
  assert.ok(before.includes(INSTALL_A), 'init wrote no rule for install A');
  const primed: Record<string, string | undefined> = {};
  assert.equal(await primeAgentSettings({ ...opts(root), scriptsDir: INSTALL_B }, primed, () => {}, (s) => assert.fail(s)), file);
  assert.equal(primed.PLOT_AGENT_SETTINGS, file);
  assert.equal(fs.readFileSync(file, 'utf8'), before);
  const actions = await agentSessionActions({ ...opts(root), scriptsDir: INSTALL_B }, 'localhost');
  for (const [name, action] of Object.entries(actions)) assert.deepEqual(action, { available: true, reason: '' }, name);
});

test('init agent: a recorded install that no longer exists disables the four session actions with the reason', async () => {
  const root = sandbox('gone');
  const gone = install('3.0.0');
  writeConfig(root, { boardSession: true }, { PLOT_SCRIPTS_DIR: gone });
  const file = path.join(root, SETTINGS);
  const before = fs.readFileSync(file, 'utf8');
  fs.unlinkSync(gone);
  const actions = await agentSessionActions(opts(root), 'localhost');
  assert.deepEqual(Object.keys(actions).sort(), ['idea', 'implement', 'interrogate', 'story']);
  for (const [name, action] of Object.entries(actions)) assert.deepEqual(action, { available: false, reason: AGENT_SETTINGS_STALE_REASON }, name);
  assert.equal(fs.readFileSync(file, 'utf8'), before);
});

test('init agent: plot-ask.mjs leaves the settings file unchanged', () => {
  const root = sandbox('ask');
  writeConfig(root, { boardSession: true }, { PLOT_SCRIPTS_DIR: INSTALL_A });
  const file = path.join(root, SETTINGS);
  const before = fs.readFileSync(file, 'utf8');
  const result = spawnSync('node', [path.join(scripts, 'board', 'plot-ask.mjs'), 'board'], { cwd: root, encoding: 'utf8', env: env() });
  assert.match(result.stderr, /agents start with settings: /, result.stderr);
  assert.equal(fs.readFileSync(file, 'utf8'), before);
});

/** The four skills a board-started session runs: Create plan, Start work, Create story and Interrogate. */
const SESSION_SKILLS = ['plot-idea', 'plot-implement', 'story-tracking', 'challenge-the-plan'];

/**
 * Linked skills a session does not run: each is a lifecycle step for a
 * person, linked as a reference, and its scripts are on the deny list.
 */
const REFERENCE_ONLY = ['plot-approve', 'plot-deliver'];

/** The session skills and every skill they link, transitively, apart from {@link REFERENCE_ONLY}. */
const sessionSkills = (): string[] => {
  const seen = new Set<string>();
  const queue = [...SESSION_SKILLS];
  while (queue.length > 0) {
    const skill = queue.shift()!;
    if (seen.has(skill) || REFERENCE_ONLY.includes(skill)) continue;
    seen.add(skill);
    const text = fs.readFileSync(path.join(repo, 'skills', skill, 'SKILL.md'), 'utf8');
    for (const m of text.matchAll(/\]\(\.\.\/([\w-]+)\/SKILL\.md[#)]/g)) queue.push(m[1]!);
  }
  return [...seen];
};

/**
 * Every script call the session skills write, at `dir`.
 *
 * A call is `../plot/scripts/<path>` and the word after it, with `node` before
 * a bundle. A path whose inline code closes right after it names the script
 * and is no call. `plot-approve-command.mjs` is excluded: `/plot-implement`
 * names it as advice to the person, and the session never runs it.
 */
const skillCalls = (dir: string): string[] => {
  const calls = new Set<string>();
  for (const skill of sessionSkills()) {
    const text = fs.readFileSync(path.join(repo, 'skills', skill, 'SKILL.md'), 'utf8');
    for (const m of text.matchAll(/\.\.\/plot\/scripts\/([\w./-]+)[ \t]*(\S*)/g)) {
      const script = m[1]!;
      if (script.endsWith('plot-approve-command.mjs')) continue;
      if (m[2]!.startsWith('`') && !/[ \t]/.test(m[0]!)) continue;
      const word = m[2]!.replace(/[`):;.,]+$/, '');
      const argument = word === '' || /^[|#\\&;"$]/.test(word) ? '' : ` ${word} x`;
      calls.add(`${script.endsWith('.mjs') ? 'node ' : ''}${dir}/${script}${argument}`);
    }
  }
  return [...calls];
};

test('init agent: the session skills include plot-panel and the skills the four sessions link', () => {
  const skills = sessionSkills();
  for (const skill of [...SESSION_SKILLS, 'plot-panel', 'feature-shapes']) assert.ok(skills.includes(skill), `${skill} is not read: ${skills.join(', ')}`);
});

test("init agent: the settings file allows every script call the sessions' skills write", () => {
  const root = sandbox('skills');
  writeConfig(root, { boardSession: true }, { PLOT_SCRIPTS_DIR: INSTALL_B });
  const calls = skillCalls(INSTALL_B);
  assert.ok(calls.length >= 15, `read only ${calls.length} calls from the skills`);
  assert.ok(calls.includes(`node ${INSTALL_B}/board/plot-panel.mjs check x`), calls.join('\n'));
  assert.ok(calls.includes(`node ${INSTALL_B}/board/plot-panel.mjs reconcile x`), calls.join('\n'));
  for (const command of calls) assert.ok(permits(root, command), `the settings refuse ${command}`);
});
