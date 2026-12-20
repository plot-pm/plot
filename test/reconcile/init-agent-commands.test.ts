// Contract test for /plot-init's board-session question: `plot-write-config.sh`
// writing `Idea command`, `Implement command`, `Agent settings` and
// `.plot/agent-settings.json` on a yes, and none of them otherwise.
//
// THE BOARD'S ROUTES ARE THE ORACLE, NOT A STRING MATCH. Each case reads the
// written config back through `handleIdea` and `handleImplement`, which refuse
// `no-idea-command` and `no-implement-command` through
// `usableCommand(readConfig(...))`. A yes passes that refusal and stops at the
// next one, which a stub answers; nothing is spawned.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import type http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { handleIdea } from '../../packages/board/src/server/idea.ts';
import { handleImplement } from '../../packages/board/src/server/implement.ts';
import { readConfig } from '../../packages/board/src/server/board.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.join(here, '..', '..');
const scripts = path.join(repo, 'skills', 'plot', 'scripts');
const SETTINGS = '.plot/agent-settings.json';
const UNASKED =
  "PLOT-UNASKED: May the board start a Claude Code session? — refused — a session runs commands on the operator's machine; no Idea command or Implement command written, declare them in ## Plot Config";

const made: string[] = [];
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

/** Whether a Claude Code `Bash(<pattern>)` rule admits `command`; `*` matches any run of characters. */
const admits = (rule: string, command: string): boolean => {
  const m = /^Bash\((.*)\)$/.exec(rule);
  if (m === null) return false;
  const pattern = m[1]!.split('*').map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*');
  return new RegExp(`^${pattern}$`).test(command);
};

const allowList = (root: string): string[] =>
  (JSON.parse(fs.readFileSync(path.join(root, SETTINGS), 'utf8')) as { permissions: { allow: string[] } }).permissions.allow;

test('init agent: yes writes both commands with acceptEdits and no bypassPermissions', () => {
  const root = sandbox('yes-keys');
  writeConfig(root, { boardSession: true });
  const idea = readConfig(opts(root), 'Idea command', '');
  const implement = readConfig(opts(root), 'Implement command', '');
  assert.match(idea, /--permission-mode acceptEdits/);
  assert.equal(implement, idea);
  assert.doesNotMatch(config(root), /bypassPermissions/);
  const settings = readConfig(opts(root), 'Agent settings', '');
  assert.equal(settings, SETTINGS);
  const named = /--settings (\S+)/.exec(idea)?.[1];
  assert.ok(named !== undefined && fs.existsSync(path.resolve(root, named)), `--settings names ${named}, which does not resolve to a file`);
});

test('init agent: yes writes a settings file that admits git, gh and a Plot script', () => {
  const root = sandbox('yes-file');
  writeConfig(root, { boardSession: true });
  const allow = allowList(root);
  for (const command of ['git status', 'gh pr view 1', `${scripts}/plot-config.sh get "Plan directory"`, `node ${scripts}/board/plot-ask.mjs board`]) {
    assert.ok(allow.some((rule) => admits(rule, command)), `no rule in ${JSON.stringify(allow)} admits ${command}`);
  }
});

test('init agent: yes enables Create plan and Start work', async () => {
  const root = sandbox('yes-buttons');
  writeConfig(root, { boardSession: true });
  assert.equal((await createPlan(root)).reason, 'already-planned');
  assert.equal((await startWork(root)).reason, 'nothing-startable');
});

test('init agent: no writes neither key and no file, and both buttons name the missing key', async () => {
  const root = sandbox('no');
  writeConfig(root, { boardSession: false });
  assert.doesNotMatch(config(root), /Idea command|Implement command|Agent settings/);
  assert.equal(fs.existsSync(path.join(root, SETTINGS)), false);
  const plan = await createPlan(root);
  assert.equal(plan.reason, 'no-idea-command');
  assert.match(String(plan.detail), /Idea command/);
  const work = await startWork(root);
  assert.equal(work.reason, 'no-implement-command');
  assert.match(String(work.detail), /Implement command/);
});

test('init agent: unattended asks nothing, writes no key and no file, and prints the PLOT-UNASKED line', () => {
  const root = sandbox('unattended');
  const out = writeConfig(root, { boardSession: true }, { PLOT_UNATTENDED: '1' });
  assert.doesNotMatch(config(root), /Idea command|Implement command|Agent settings/);
  assert.equal(fs.existsSync(path.join(root, SETTINGS)), false);
  const answer = JSON.parse(out.trim().split('\n').at(-1)!) as { unasked: string[] };
  assert.ok(answer.unasked.includes(UNASKED), JSON.stringify(answer.unasked));
});

test('init agent: an existing settings file survives a yes', () => {
  const root = sandbox('kept');
  fs.mkdirSync(path.join(root, '.plot'));
  fs.writeFileSync(path.join(root, SETTINGS), '{"marker":"mine"}\n');
  const out = writeConfig(root, { boardSession: true });
  assert.equal(fs.readFileSync(path.join(root, SETTINGS), 'utf8'), '{"marker":"mine"}\n');
  assert.match(out, /exists and is kept/);
});

test('init agent: a dry run creates no settings file', () => {
  const root = sandbox('dry');
  const file = path.join(path.dirname(root), 'answers.json');
  fs.writeFileSync(file, JSON.stringify({ definitionOfDone: ['test'], boardSession: true }));
  const out = execFileSync(path.join(scripts, 'plot-write-config.sh'), ['--answers', file, '--repo', root, '--dry-run'], { encoding: 'utf8', env: env() });
  assert.match(out, /Idea command/);
  assert.equal(fs.existsSync(path.join(root, SETTINGS)), false);
});
