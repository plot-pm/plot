// Contract test for a person's hold on the plan PR (#4421): the approve
// command refuses a held plan PR before its first write, and approves the same
// plan once the hold is lifted. The hold is written and lifted through
// `plot-ask.mjs`, so the record sits where every other merge reads it.
import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { restPullsAsPrList } from './rest-pulls-shim.ts';
import { makeApproveSandbox, pushPlanHead } from './approve-sandbox.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
const BOARD = path.join(here, '..', '..', 'skills', 'plot', 'scripts', 'board');
const PLAN_REL = 'docs/plans/2026-12-29-hold-me.md';

const made: string[] = [];
const track = (dir: string) => {
  made.push(dir);
  return dir;
};
after(() => {
  for (const dir of made) fs.rmSync(dir, { recursive: true, force: true });
});

let stubDir: string;
let statePath: string;
let callsPath: string;

const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { encoding: 'utf8', cwd });

const PLAN = `# Hold me

## Status

- **Phase:** Draft
- **Type:** bug
- **Story:**
- **Sprint:**
- **Review:** pr
- **Impl:** own branches
- **Approved:**
- **Started:**
- **Delivered:**

## Branches

### Wave one
- \`bug/alpha\` — the first
`;

before(() => {
  stubDir = track(fs.mkdtempSync(path.join(os.tmpdir(), 'plot-approve-hold-stub-')));
  statePath = path.join(stubDir, 'state.json');
  callsPath = path.join(stubDir, 'calls.log');
  fs.writeFileSync(path.join(stubDir, 'gh'), `#!/usr/bin/env bash
printf '%s\\n' "gh $*" >> "${callsPath}"
exec node "${stubDir}/gh.mjs" "$@"
`);
  fs.chmodSync(path.join(stubDir, 'gh'), 0o755);
  fs.writeFileSync(path.join(stubDir, 'gh.mjs'), `
import fs from 'node:fs';
const argv = process.argv.slice(2);
${restPullsAsPrList}
const file = ${JSON.stringify(statePath)};
const state = JSON.parse(fs.readFileSync(file, 'utf8'));
if (argv[0] === 'pr' && argv[1] === 'view') {
  process.stdout.write(JSON.stringify({
    number: state.number, state: state.state, isDraft: state.draft,
    url: 'https://example.invalid/pr/' + state.number, mergeCommit: null,
    headRefOid: state.headRefOid, headRefName: 'idea/hold-me', baseRefName: 'main',
  }));
} else if (argv[0] === 'pr' && argv[1] === 'ready') {
  state.draft = false;
  fs.writeFileSync(file, JSON.stringify(state));
} else if (argv[0] === 'api' && argv.some((a) => /pulls\\/\\d+\\/merge$/.test(a))) {
  state.state = 'MERGED';
  fs.writeFileSync(file, JSON.stringify(state));
  process.stdout.write('merged');
} else if (argv[0] === 'pr' && argv[1] === 'list' && argv.includes('--head')) {
  process.stdout.write('[]');
} else if (argv[0] === 'repo' && argv[1] === 'view') {
  process.stdout.write('main');
} else {
  process.stdout.write('{}');
}
`);
});

beforeEach(() => {
  fs.rmSync(callsPath, { force: true });
});

const hostCalls = () => (fs.existsSync(callsPath) ? fs.readFileSync(callsPath, 'utf8') : '');
const mutatingCalls = () => hostCalls().split('\n').filter((l) => /^gh (pr ready\b|api -X PUT .*pulls\/\d+\/merge)/.test(l));

const makeRepo = () => {
  const { tmp, repo, origin } = makeApproveSandbox({
    prefix: 'plot-approve-hold-',
    claudeMd: '## Plot Config\n\n- **Plan directory:** docs/plans/\n- **Active index:** docs/plans/active/\n- **Sprint directory:** docs/sprints/\n- **People:** jwloka = Jan Wloka\n',
    planRel: PLAN_REL,
    planBody: PLAN,
    activeLinkName: 'hold-me.md',
  });
  track(path.dirname(origin));
  const headRefOid = pushPlanHead({ tmp, repo, planRel: PLAN_REL, branch: 'idea/hold-me' });
  fs.writeFileSync(statePath, JSON.stringify({ number: 42, state: 'OPEN', draft: true, headRefOid }));
  return repo;
};

const childEnv = () => {
  const env: NodeJS.ProcessEnv = { ...process.env, PATH: `${stubDir}:${process.env.PATH}`, PLOT_HOST: 'github' };
  delete env.PLOT_UNATTENDED;
  delete env.PLOT_REPO_ROOT;
  return env;
};

const run = (repo: string, bundle: string, ...args: string[]) =>
  spawnSync('node', [path.join(BOARD, bundle), ...args], { cwd: repo, encoding: 'utf8', env: childEnv() });

const planOnMain = (repo: string) => {
  git(repo, 'fetch', '-q', 'origin', 'main');
  return git(repo, 'show', `origin/main:${PLAN_REL}`);
};

test('approve hold: a held plan PR refuses, naming the hold and the lift command, with no pr-ready or pr-merge, and approves once lifted', () => {
  const repo = makeRepo();
  const held = run(repo, 'plot-ask.mjs', 'pr-hold', '42', '--reason', 'waiting on the review', '--who', 'jwloka');
  assert.equal(held.status, 0, `${held.stdout}\n${held.stderr}`);

  fs.rmSync(callsPath, { force: true });
  const refused = run(repo, 'plot-approve-command.mjs', '--who', 'jwloka', 'hold-me');
  assert.equal(refused.status, 1, `${refused.stdout}\n${refused.stderr}`);
  const said = `${refused.stdout}${refused.stderr}`;
  assert.match(said, /is held by jwloka since \S+: waiting on the review\n/, said);
  assert.match(said, /plot-ask\.mjs pr-hold-lift 42/, said);
  assert.deepEqual(mutatingCalls(), [], `no pr-ready or pr-merge may precede the refusal:\n${hostCalls()}`);
  assert.match(planOnMain(repo), /\*\*Phase:\*\* Draft/);

  const lifted = run(repo, 'plot-ask.mjs', 'pr-hold-lift', '42', '--who', 'jwloka');
  assert.equal(lifted.status, 0, `${lifted.stdout}\n${lifted.stderr}`);

  fs.rmSync(callsPath, { force: true });
  const approved = run(repo, 'plot-approve-command.mjs', '--who', 'jwloka', 'hold-me');
  assert.equal(approved.status, 0, `${approved.stdout}\n${approved.stderr}`);
  const calls = mutatingCalls();
  assert.match(calls[0] ?? '', /^gh pr ready\b/, hostCalls());
  assert.match(calls[1] ?? '', /^gh api -X PUT .*pulls\/42\/merge/, hostCalls());
  assert.match(planOnMain(repo), /\*\*Phase:\*\* Approved/);
});
