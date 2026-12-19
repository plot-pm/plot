// Contract test for scripts/check-planning-core.sh: public Plot keeps the
// removed parts out, and the move set may only shrink. Each case runs the
// script in a real throwaway git repository with a bare remote, so the merge
// base, the manifest read from HEAD and the path resolution are the things
// under test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { mkdtempSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const script = path.join(here, '..', '..', 'scripts', 'check-planning-core.sh');

const git = (cwd: string, ...args: string[]) => {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8' });
  assert.equal(r.status, 0, `git ${args.join(' ')}: ${r.stderr}`);
  return r.stdout.trim();
};

const PLAN = 'docs/plans/p.md';
const MANIFEST = 'scripts/planning-core-removals.txt';

const table = (counts: { scripts: number; skills: number; server: number; rules: number }) => `# P

### Move set

| Group | Directory | Removed | Of | Globs |
|---|---|---|---|---|
| runtime | \`skills/plot/scripts/*.sh\` | ${counts.scripts} | 2 | \`plot-dispatch\` |
| runtime | \`skills/\` | ${counts.skills} | — | \`plot-dispatch\` |
| board | \`packages/board/src/server/\` | ${counts.server} | 2 | \`dispatch\` |
| domain | \`packages/domain/src/rules/\` | ${counts.rules} | 5 | \`queue\`, \`merge-*\` |
| tests | \`test/reconcile/\` | per group | — | the tests |

**Kept although a glob above matches it**: \`rules/merge-subject.ts\`.

### Seam files

Nothing here.
`;

const manifest = (o: { runtime?: string; domain?: string; scriptsCount?: number; adds?: string[]; keeps?: string[] } = {}) => `# fixture
plan ${PLAN}

group runtime ${o.runtime ?? 'present'}
row ${o.scriptsCount ?? 1} \`skills/plot/scripts/*.sh\`
glob skills/plot/scripts/plot-dispatch.sh
row 2 \`skills/\`
glob skills/plot-dispatch/**
glob packages/fleet/**
${(o.adds ?? []).map((a) => `add ${a}`).join('\n')}

group board present
row 1 \`packages/board/src/server/\`
glob packages/board/src/server/dispatch

group domain ${o.domain ?? 'present'}
row 2 \`packages/domain/src/rules/\`
glob packages/domain/src/rules/queue
glob packages/domain/src/rules/merge-*
glob packages/domain/src/workflows/dispatch*
glob packages/domain/src/ports/fleet-*
glob packages/domain/src/entities/fleet-*
glob packages/domain/src/transitions/claim*
glob packages/domain/src/adapters/fleet/**

group tests present
row - \`test/reconcile/\`

keep packages/domain/src/rules/merge-subject.ts
${(o.keeps ?? []).map((k) => `keep ${k}`).join('\n')}
`;

const BASE: Record<string, string> = {
  [PLAN]: table({ scripts: 1, skills: 2, server: 1, rules: 2 }),
  [MANIFEST]: manifest(),
  'skills/plot/scripts/plot-dispatch.sh': '#!/usr/bin/env bash\necho dispatch\n',
  'skills/plot/scripts/plot-config.sh': '#!/usr/bin/env bash\necho config\n',
  'skills/plot/scripts/plot-ask.sh': '#!/usr/bin/env bash\nhere=$(dirname "$0")\nsource "$here/plot-config.sh"\n',
  'skills/plot-dispatch/SKILL.md': '# plot-dispatch\n',
  'skills/plot-dispatch/README.md': '# dev docs\n',
  'skills/plot/SKILL.md': '# plot\n\nThe hub.\n',
  'packages/board/src/server/dispatch.ts': 'export const dispatch = 1;\n',
  'packages/board/src/server/board.ts': "import { plan } from '../../../domain/src/rules/plan.ts';\nexport const board = plan;\n",
  'packages/domain/src/rules/queue.ts': 'export const queue = 1;\n',
  'packages/domain/src/rules/merge-queue.ts': "import { queue } from './queue.ts';\nexport const mq = queue;\n",
  'packages/domain/src/rules/merge-subject.ts': 'export const subject = 1;\n',
  'packages/domain/src/rules/queue-order.ts': 'export const order = 1;\n',
  'packages/domain/src/rules/plan.ts': "// the queue is not imported here\nexport const plan = 'queue';\n",
};

const write = (work: string, files: Record<string, string>) => {
  for (const [file, body] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(work, file)), { recursive: true });
    writeFileSync(path.join(work, file), body);
  }
};

const commit = (work: string, msg: string) => {
  git(work, 'add', '-A');
  git(work, 'commit', '-q', '--allow-empty', '-m', msg);
  return git(work, 'rev-parse', 'HEAD');
};

/** A clone of a bare remote whose `main` holds BASE, checked out on a branch. */
const fixture = () => {
  const root = mkdtempSync(path.join(tmpdir(), 'plot-planning-core-'));
  const remote = path.join(root, 'remote.git');
  const work = path.join(root, 'work');
  git(root, 'init', '-q', '--bare', '-b', 'main', remote);
  git(root, 'clone', '-q', remote, work);
  git(work, 'config', 'user.name', 'Fixture');
  git(work, 'config', 'user.email', 'fixture@example.com');
  write(work, BASE);
  commit(work, 'initial');
  git(work, 'push', '-q', 'origin', 'HEAD:refs/heads/main');
  git(work, 'fetch', '-q', '--no-tags', 'origin', 'main:refs/remotes/origin/main');
  git(work, 'checkout', '-q', '-b', 'feature');
  return { root, work };
};

const run = (work: string, args: string[] = ['pr', 'origin/main']) => {
  const r = spawnSync('bash', [script, ...args], { cwd: work, encoding: 'utf8' });
  return { status: r.status, out: r.stdout + r.stderr };
};

const withFixture = (fn: (fx: { root: string; work: string }) => void) => () => {
  const f = fixture();
  try {
    fn(f);
  } finally {
    rmSync(f.root, { recursive: true, force: true });
  }
};

/** The `rule 1` count line of one directory, as [now, before]. */
const counts = (out: string, dir: string): [number, number] => {
  const m = new RegExp(`rule 1: ${dir.replace(/[./]/g, '\\$&')}: (\\d+) reference\\(s\\) into the set now, (\\d+) at`).exec(out);
  assert.ok(m, `no count line for ${dir} in:\n${out}`);
  return [Number(m[1]), Number(m[2])];
};

test('an unchanged tree passes and prints every count', withFixture(({ work }) => {
  commit(work, 'nothing');
  const r = run(work);
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /manifest: every row matches/);
  for (const dir of ['packages/domain/src', 'packages/domain/src/adapters', 'packages/board/src', 'skills/plot/scripts', '.github/workflows']) {
    assert.deepEqual(counts(r.out, dir), [0, 0], dir);
  }
  assert.match(r.out, /rule 2: 6 tracked file\(s\) in the set now, 6 at/);
}));

test('a kept file that gains an import of a set path is refused naming both, per directory', withFixture(({ work }) => {
  write(work, {
    'packages/domain/src/rules/plan.ts': "import { queue } from './queue.js';\nexport const plan = queue;\n",
  });
  commit(work, 'import the queue');
  const r = run(work);
  assert.notEqual(r.status, 0, r.out);
  assert.match(r.out, /packages\/domain\/src\/rules\/plan\.ts -> packages\/domain\/src\/rules\/queue\.ts/);
  assert.deepEqual(counts(r.out, 'packages/domain/src'), [1, 0]);
  assert.deepEqual(counts(r.out, 'packages/board/src'), [0, 0]);
  assert.deepEqual(counts(r.out, 'skills/plot/scripts'), [0, 0]);
}));

test('a board import of @plot-pm/fleet and a shell source of a set script are each counted in their own directory', withFixture(({ work }) => {
  write(work, {
    'packages/board/src/server/board.ts': "import { x } from '@plot-pm/fleet/shared/x';\nexport const board = x;\n",
    'skills/plot/scripts/plot-ask.sh': '#!/usr/bin/env bash\nhere=$(dirname "$0")\nsource "$here/plot-dispatch.sh"\n',
  });
  commit(work, 'reach the runtime');
  const r = run(work);
  assert.notEqual(r.status, 0, r.out);
  assert.deepEqual(counts(r.out, 'packages/board/src'), [1, 0]);
  assert.deepEqual(counts(r.out, 'skills/plot/scripts'), [1, 0]);
  assert.deepEqual(counts(r.out, 'packages/domain/src'), [0, 0]);
  assert.match(r.out, /skills\/plot\/scripts\/plot-ask\.sh -> skills\/plot\/scripts\/plot-dispatch\.sh/);
  assert.match(r.out, /packages\/board\/src\/server\/board\.ts -> packages\/fleet\//);
}));

test('a kept file whose import merely contains a set stem is not refused', withFixture(({ work }) => {
  write(work, {
    'packages/domain/src/rules/plan.ts': "import { order } from './queue-order.js';\nexport const plan = order;\n",
  });
  commit(work, 'import the queue order');
  const r = run(work);
  assert.equal(r.status, 0, r.out);
  assert.deepEqual(counts(r.out, 'packages/domain/src'), [0, 0]);
}));

test('an import of a kept-list file is not counted, though a glob matches it', withFixture(({ work }) => {
  write(work, {
    'packages/domain/src/rules/plan.ts': "import { subject } from './merge-subject.js';\nexport const plan = subject;\n",
  });
  commit(work, 'import the merge subject');
  const r = run(work);
  assert.equal(r.status, 0, r.out);
  assert.deepEqual(counts(r.out, 'packages/domain/src'), [0, 0]);
}));

test('a kept-list file is an importer: its import of a set path is counted', withFixture(({ work }) => {
  write(work, {
    'packages/domain/src/rules/merge-subject.ts': "import { queue } from './queue.ts';\nexport const subject = queue;\n",
  });
  commit(work, 'the kept file imports the queue');
  const r = run(work);
  assert.notEqual(r.status, 0, r.out);
  assert.deepEqual(counts(r.out, 'packages/domain/src'), [1, 0]);
}));

test('a new file inside a set glob is refused as growth, even with no importer', withFixture(({ work }) => {
  write(work, { 'packages/domain/src/rules/merge-train.ts': 'export const train = 1;\n' });
  commit(work, 'grow the set');
  const r = run(work);
  assert.notEqual(r.status, 0, r.out);
  assert.match(r.out, /rule 2: the set grew by 1 file/);
  assert.match(r.out, /packages\/domain\/src\/rules\/merge-train\.ts/);
}));

test('a new file on the kept list is not counted into the set', withFixture(({ work }) => {
  write(work, {
    [MANIFEST]: manifest() + 'keep packages/domain/src/rules/merge-train.ts\n',
    'packages/domain/src/rules/merge-train.ts': 'export const train = 1;\n',
  });
  commit(work, 'a kept file');
  const r = run(work);
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /rule 2: 6 tracked file\(s\) in the set now, 6 at/);
}));

test('a file named on an add line joins the set without counting as growth', withFixture(({ work }) => {
  write(work, {
    [MANIFEST]: manifest({ adds: ['skills/plot/scripts/plot-work-gates.sh'] }),
    'skills/plot/scripts/plot-work-gates.sh': '#!/usr/bin/env bash\necho gates\n',
  });
  commit(work, 'add a work gate');
  const r = run(work);
  assert.equal(r.status, 0, r.out);
  write(work, { 'skills/plot/scripts/plot-ask.sh': '#!/usr/bin/env bash\n"$(dirname "$0")/plot-work-gates.sh"\n' });
  commit(work, 'spawn it');
  const s = run(work);
  assert.notEqual(s.status, 0, s.out);
  assert.deepEqual(counts(s.out, 'skills/plot/scripts'), [1, 0]);
}));

test('a SKILL.md naming plot-dispatch passes while its group reads present and is refused once it reads removed', withFixture(({ work }) => {
  write(work, { 'skills/plot/SKILL.md': '# plot\n\nRun `/plot-dispatch` to fan out.\n' });
  commit(work, 'name the dispatcher');
  const present = run(work);
  assert.equal(present.status, 0, present.out);
  assert.match(present.out, /rule 3: no group reads removed/);
  write(work, { [MANIFEST]: manifest({ runtime: 'removed' }) });
  commit(work, 'remove the runtime');
  const removed = run(work);
  assert.notEqual(removed.status, 0, removed.out);
  assert.match(removed.out, /rule 3: skills\/plot\/SKILL\.md:3 names plot-dispatch, which the removed group runtime took out/);
  assert.doesNotMatch(removed.out, /skills\/plot-dispatch\/SKILL\.md:/);
}));

test('a bundle-inputs.json listing a removed source is refused; a missing one prints the skip line and passes rule 4', withFixture(({ work }) => {
  write(work, { [MANIFEST]: manifest({ runtime: 'removed' }) });
  git(work, 'rm', '-q', '-r', 'skills/plot/scripts/plot-dispatch.sh', 'skills/plot-dispatch');
  commit(work, 'remove the runtime');
  const missing = run(work);
  assert.equal(missing.status, 0, missing.out);
  assert.match(missing.out, /rule 4: not asked: packages\/board\/dist\/bundle-inputs\.json is missing/);
  assert.doesNotMatch(missing.out, /rule 4: no shipped bundle/);
  write(work, {
    'packages/board/dist/bundle-inputs.json': JSON.stringify([
      { shipped: 'skills/plot/scripts/board/plot-ask.mjs', inputs: ['packages/fleet/src/shared/x.ts', 'packages/board/src/server/board.ts'] },
    ]),
  });
  const listed = run(work);
  assert.notEqual(listed.status, 0, listed.out);
  assert.match(listed.out, /rule 4: skills\/plot\/scripts\/board\/plot-ask\.mjs is built from packages\/fleet\/src\/shared\/x\.ts/);
  write(work, {
    'packages/board/dist/bundle-inputs.json': JSON.stringify([
      { shipped: 'skills/plot/scripts/board/plot-ask.mjs', inputs: ['packages/board/src/server/board.ts'] },
    ]),
  });
  const clean = run(work);
  assert.equal(clean.status, 0, clean.out);
  assert.match(clean.out, /rule 4: no shipped bundle is built from a removed group's source/);
}));

test('with the board group removed, a kept file that imports AgentList again is refused', withFixture(({ work }) => {
  const boardRemoved = (m: string) => m
    .replace('group board present', 'group board removed')
    .replace('glob packages/board/src/server/dispatch\n', 'glob packages/board/src/server/dispatch\nglob packages/board/src/app/components/AgentList\n');
  write(work, { [MANIFEST]: boardRemoved(manifest()) });
  git(work, 'rm', '-q', 'packages/board/src/server/dispatch.ts');
  commit(work, 'remove the board group');
  git(work, 'push', '-q', 'origin', 'HEAD:refs/heads/main');
  git(work, 'fetch', '-q', '--no-tags', 'origin', 'main:refs/remotes/origin/main');
  const clean = run(work);
  assert.equal(clean.status, 0, clean.out);
  write(work, {
    'packages/board/src/app/components/AgentList.tsx': 'export const AgentList = 1;\n',
    'packages/board/src/app/App.tsx': "import { AgentList } from './components/AgentList.tsx';\nexport const app = AgentList;\n",
  });
  commit(work, 'add the agent list back');
  const back = run(work);
  assert.notEqual(back.status, 0, back.out);
  assert.match(back.out, /packages\/board\/src\/app\/App\.tsx/);
}));

test('with the runtime group removed, a fleet file, a SKILL.md naming plot-dispatch and a fleet import are each refused', withFixture(({ work }) => {
  write(work, { [MANIFEST]: manifest({ runtime: 'removed' }) });
  git(work, 'rm', '-q', '-r', 'skills/plot/scripts/plot-dispatch.sh', 'skills/plot-dispatch');
  commit(work, 'remove the runtime group');
  git(work, 'push', '-q', 'origin', 'HEAD:refs/heads/main');
  git(work, 'fetch', '-q', '--no-tags', 'origin', 'main:refs/remotes/origin/main');
  const clean = run(work);
  assert.equal(clean.status, 0, clean.out);
  const base = git(work, 'rev-parse', 'HEAD');
  const refused = (files: Record<string, string>, pattern: RegExp) => {
    git(work, 'reset', '-q', '--hard', base);
    write(work, files);
    commit(work, 're-add');
    const r = run(work);
    assert.notEqual(r.status, 0, r.out);
    assert.match(r.out, pattern);
  };
  refused({ 'packages/fleet/src/shared/x.ts': 'export const x = 1;\n' },
    /rule 2: 1 tracked file\(s\) of a removed group:[\s\S]*packages\/fleet\/src\/shared\/x\.ts \(runtime\)/);
  refused({ 'skills/plot/SKILL.md': '# plot\n\nRun `/plot-dispatch` to fan out.\n' },
    /rule 3: skills\/plot\/SKILL\.md:3 names plot-dispatch, which the removed group runtime took out/);
  refused({ 'packages/board/src/server/board.ts': "import { x } from '@plot-pm/fleet/shared/x';\nexport const board = x;\n" },
    /packages\/board\/src\/server\/board\.ts -> packages\/fleet/);
}));

/** Flips the domain group to removed and deletes its files, on main and on the branch. */
const removeDomain = (work: string, o: { keeps?: string[] } = {}) => {
  write(work, { [MANIFEST]: manifest({ domain: 'removed', ...o }) });
  git(work, 'rm', '-q', 'packages/domain/src/rules/queue.ts', 'packages/domain/src/rules/merge-queue.ts');
  const sha = commit(work, 'remove the domain group');
  git(work, 'push', '-q', 'origin', 'HEAD:refs/heads/main');
  git(work, 'fetch', '-q', '--no-tags', 'origin', 'main:refs/remotes/origin/main');
  return sha;
};

test('with the domain group removed, the set holds at zero and the kept merge subject passes', withFixture(({ work }) => {
  removeDomain(work);
  const r = run(work);
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /rule 2: 4 tracked file\(s\) in the set now, 4 at/);
  assert.doesNotMatch(r.out, /of a removed group/);
  assert.match(r.out, /rule 5: every keep line names a tracked file \(1\)/);
}));

for (const file of [
  'packages/domain/src/rules/merge-train.ts',
  'packages/domain/src/workflows/dispatch-wave.ts',
  'packages/domain/src/ports/fleet-clock.ts',
  'packages/domain/src/entities/fleet-reading.ts',
  'packages/domain/src/transitions/claim-slice.ts',
  'packages/domain/src/adapters/fleet/fleet-shell.ts',
]) {
  test(`with the domain group removed, a new file ${file} is refused outright`, withFixture(({ work }) => {
    removeDomain(work);
    write(work, { [file]: 'export const back = 1;\n' });
    commit(work, 'add a removed path back');
    const r = run(work);
    assert.notEqual(r.status, 0, r.out);
    assert.match(r.out, new RegExp(`rule 2: 1 tracked file\\(s\\) of a removed group:[\\s\\S]*${file.replace(/[./]/g, '\\$&')} \\(domain\\)`));
  }));
}

test('with the domain group removed, a set file the base already holds is refused, not only growth', withFixture(({ work }) => {
  write(work, { [MANIFEST]: manifest({ domain: 'removed' }) });
  commit(work, 'flip the domain group and keep its files');
  const r = run(work);
  assert.notEqual(r.status, 0, r.out);
  assert.doesNotMatch(r.out, /the set grew/);
  assert.match(r.out, /packages\/domain\/src\/rules\/queue\.ts \(domain\)/);
  assert.match(r.out, /packages\/domain\/src\/rules\/merge-queue\.ts \(domain\)/);
}));

test('with the domain group removed, a kept import of a set path is refused naming both, though the base held it', withFixture(({ work }) => {
  write(work, { 'packages/domain/src/rules/plan.ts': "import { queue } from './queue.js';\nexport const plan = queue;\n" });
  removeDomain(work);
  const r = run(work);
  assert.notEqual(r.status, 0, r.out);
  assert.match(r.out, /rule 1: packages\/domain\/src holds 1 import\(s\) of a removed group/);
  assert.match(r.out, /packages\/domain\/src\/rules\/plan\.ts -> packages\/domain\/src\/rules\/queue\.ts \(domain\)/);
  assert.doesNotMatch(r.out, /gained/);
}));

test('with the domain group removed, a new file on a keep line is not counted', withFixture(({ work }) => {
  removeDomain(work, { keeps: ['packages/domain/src/rules/merge-train.ts'] });
  write(work, { 'packages/domain/src/rules/merge-train.ts': 'export const train = 1;\n' });
  commit(work, 'a kept file inside a glob');
  const r = run(work);
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /rule 2: 4 tracked file\(s\) in the set now, 4 at/);
  assert.doesNotMatch(r.out, /of a removed group/);
}));

test('with the runtime group removed, a script named in a string keeps the ratchet: held, it passes; added, it is refused', withFixture(({ work }) => {
  write(work, {
    [MANIFEST]: manifest({ runtime: 'removed' }),
    'packages/board/src/server/board.ts': "export const hint = 'run plot-dispatch.sh from the plugin';\n",
  });
  git(work, 'rm', '-q', '-r', 'skills/plot/scripts/plot-dispatch.sh', 'skills/plot-dispatch');
  commit(work, 'remove the runtime group; a kept file names its script');
  git(work, 'push', '-q', 'origin', 'HEAD:refs/heads/main');
  git(work, 'fetch', '-q', '--no-tags', 'origin', 'main:refs/remotes/origin/main');
  const held = run(work);
  assert.equal(held.status, 0, held.out);
  assert.deepEqual(counts(held.out, 'packages/board/src'), [1, 1]);
  write(work, { 'packages/board/src/app/hint.ts': "export const again = 'plot-dispatch.sh';\n" });
  commit(work, 'a second name');
  const added = run(work);
  assert.notEqual(added.status, 0, added.out);
  assert.match(added.out, /rule 1: packages\/board\/src gained 1 reference/);
}));

test('a keep line that names no tracked file is refused', withFixture(({ work }) => {
  git(work, 'rm', '-q', 'packages/domain/src/rules/merge-subject.ts');
  commit(work, 'delete a kept file');
  const r = run(work);
  assert.notEqual(r.status, 0, r.out);
  assert.match(r.out, /rule 5: 1 keep line\(s\) of scripts\/planning-core-removals\.txt name no tracked file:[\s\S]*keep packages\/domain\/src\/rules\/merge-subject\.ts/);
}));

test('every keep line of the real manifest names a tracked file', () => {
  const out = spawnSync('node', [path.join(repoRoot, 'scripts', 'planning-core.ts'), 'check', 'HEAD', 'HEAD'], { cwd: repoRoot, encoding: 'utf8' });
  assert.match(out.stdout, /rule 5: every keep line names a tracked file/, out.stdout + out.stderr);
});

test('a manifest whose count differs from the table is refused', withFixture(({ work }) => {
  write(work, { [MANIFEST]: manifest({ scriptsCount: 3 }) });
  commit(work, 'miscount');
  const r = run(work);
  assert.notEqual(r.status, 0, r.out);
  assert.match(r.out, /runtime `skills\/plot\/scripts\/\*\.sh`: the manifest counts 3, the table 1/);
}));

test('a table row the manifest does not carry is refused', withFixture(({ work }) => {
  write(work, { [PLAN]: table({ scripts: 1, skills: 2, server: 1, rules: 2 }).replace('| tests |', '| domain | `packages/domain/src/ports/` | 4 | 9 | `x` |\n| tests |') });
  commit(work, 'a new table row');
  const r = run(work);
  assert.notEqual(r.status, 0, r.out);
  assert.match(r.out, /the table row domain `packages\/domain\/src\/ports\/` has no manifest row/);
}));

test('a missing manifest fails the gate rather than passing', withFixture(({ work }) => {
  git(work, 'rm', '-q', MANIFEST);
  commit(work, 'drop the manifest');
  const r = run(work);
  assert.notEqual(r.status, 0, r.out);
  assert.match(r.out, /planning-core-removals\.txt is missing at HEAD/);
}));

test('a count that falls against the merge base passes', withFixture(({ work }) => {
  git(work, 'rm', '-q', 'packages/domain/src/rules/merge-queue.ts');
  write(work, { 'packages/board/src/server/board.ts': "import { dispatch } from './dispatch.ts';\nexport const board = dispatch;\n" });
  commit(work, 'base gains one import');
  git(work, 'push', '-q', 'origin', 'HEAD:refs/heads/main');
  git(work, 'fetch', '-q', '--no-tags', 'origin', 'main:refs/remotes/origin/main');
  write(work, { 'packages/board/src/server/board.ts': 'export const board = 1;\n' });
  git(work, 'rm', '-q', 'packages/board/src/server/dispatch.ts');
  commit(work, 'cut the import and shrink the set');
  const r = run(work);
  assert.equal(r.status, 0, r.out);
  assert.deepEqual(counts(r.out, 'packages/board/src'), [0, 1]);
  assert.match(r.out, /rule 2: 4 tracked file\(s\) in the set now, 5 at/);
}));

test('an import that moves from one counted directory to another is refused', withFixture(({ work }) => {
  write(work, { 'packages/board/src/server/board.ts': "import { dispatch } from './dispatch.ts';\nexport const board = dispatch;\n" });
  commit(work, 'base imports from the board');
  git(work, 'push', '-q', 'origin', 'HEAD:refs/heads/main');
  git(work, 'fetch', '-q', '--no-tags', 'origin', 'main:refs/remotes/origin/main');
  write(work, {
    'packages/board/src/server/board.ts': 'export const board = 1;\n',
    'packages/domain/src/rules/plan.ts': "import { queue } from './queue.ts';\nexport const plan = queue;\n",
  });
  commit(work, 'move the import');
  const r = run(work);
  assert.notEqual(r.status, 0, r.out);
  assert.deepEqual(counts(r.out, 'packages/board/src'), [0, 1]);
  assert.deepEqual(counts(r.out, 'packages/domain/src'), [1, 0]);
}));

test('push: growth against the before SHA fails the run and names the reference', withFixture(({ work }) => {
  const before = git(work, 'rev-parse', 'HEAD');
  write(work, { 'packages/domain/src/rules/plan.ts': "export { queue } from './queue.ts';\n" });
  commit(work, 'export the queue');
  const r = run(work, ['push', before]);
  assert.notEqual(r.status, 0, r.out);
  assert.match(r.out, /merge base|push start/);
  assert.match(r.out, /packages\/domain\/src\/rules\/plan\.ts -> packages\/domain\/src\/rules\/queue\.ts/);
}));

test('an absent base ref fails rather than passing', withFixture(({ work }) => {
  const r = run(work, ['pr', 'origin/nope']);
  assert.notEqual(r.status, 0, r.out);
  assert.match(r.out, /origin\/nope is absent/);
}));

const core = path.join(here, '..', '..', 'scripts', 'planning-core.ts');
const repoRoot = path.join(here, '..', '..');

const measure = (cwd: string, ...args: string[]) => {
  const r = spawnSync(process.execPath, [core, 'measure', 'HEAD', ...args], { cwd, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  return r.stdout;
};

/** The `importers` lines of one group, as `<directory> <n>`. */
const importersOf = (out: string, group: string): string[] =>
  out.split('\n').filter((l) => l.startsWith(`importers\t${group}\t`)).map((l) => l.split('\t').slice(2).join(' '));

test('measure prints no importers line for a group no kept file imports', withFixture(({ work }) => {
  assert.deepEqual(importersOf(measure(work), 'board'), []);
}));

test('measure reports a kept component that imports a board-group component again, naming both', withFixture(({ work }) => {
  write(work, {
    [MANIFEST]: manifest().replace(
      'glob packages/board/src/server/dispatch\n',
      'glob packages/board/src/server/dispatch\nglob packages/board/src/app/components/TupleRow\n',
    ),
    'packages/board/src/app/components/TupleRow.tsx': 'export const LinkTupleView = 1;\n',
    'packages/board/src/app/components/ReleaseGroup.tsx': "import { LinkTupleView } from './TupleRow.tsx';\nexport const g = LinkTupleView;\n",
  });
  commit(work, 'import the tuple row at its old path');
  const out = measure(work, '--files');
  assert.deepEqual(importersOf(out, 'board'), ['packages/board/src 1']);
  assert.match(out, /packages\/board\/src\/app\/components\/ReleaseGroup\.tsx -> packages\/board\/src\/app\/components\/TupleRow\.tsx/);
}));

test('measure counts a CSS @import of a group stylesheet, and not a bundle named in a string', withFixture(({ work }) => {
  write(work, {
    [MANIFEST]: manifest().replace(
      'glob packages/board/src/server/dispatch\n',
      'glob packages/board/src/server/dispatch\nglob packages/board/src/app/styles/delivery.css\n',
    ),
    'packages/board/src/app/styles/delivery.css': '.a {}\n',
    'packages/board/src/app/index.css': "@import './styles/delivery.css';\n",
    'packages/board/src/contract/bundles.ts': "export const names = ['plot-dispatch.sh'];\n",
  });
  commit(work, 'import the delivery stylesheet');
  const out = measure(work, '--files');
  assert.deepEqual(importersOf(out, 'board'), ['packages/board/src 1']);
  assert.match(out, /packages\/board\/src\/app\/index\.css -> packages\/board\/src\/app\/styles\/delivery\.css/);
  assert.deepEqual(importersOf(out, 'runtime'), []);
}));

test('no kept file under packages/board/src imports a file of the board group', () => {
  const out = measure(repoRoot, '--files');
  const lines = out.split('\n');
  const at = lines.findIndex((l) => l.startsWith('importers\tboard\tpackages/board/src\t'));
  const rest = at < 0 ? [] : lines.slice(at + 1);
  const end = rest.findIndex((l) => !l.startsWith('\t\t'));
  const named = rest.slice(0, end < 0 ? undefined : end).map((l) => l.trim());
  assert.equal(at, -1, `kept board files still import the board group:\n${named.join('\n')}`);
});
