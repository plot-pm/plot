// `removeTree` ends the agents a fixture's desks still run, and only those.
//
// A fixture's `.plot-worker.wrapper.pid` can outlive its wrapper and name a pid
// a live fleet agent's wrapper now holds. Both command lines carry
// `PLOT_WRAPPER_PID_FILE`, so the pid file's mtime against the process start
// time is what separates them. The board and the fleet each hold a copy of
// `rm-tree.ts`; both copies are exercised here, and their `endDesks` must agree.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { removeTree as boardRemoveTree } from '../../packages/board/test/rm-tree.ts';
import { removeTree as fleetRemoveTree } from '../../packages/fleet/test/rm-tree.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const COPIES = { board: boardRemoveTree, fleet: fleetRemoveTree };

const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

const sleepMs = (ms: number|undefined) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/**
 * A process leading its own group, whose command line carries what a wrapper's
 * does. It is a grandchild, so its parent exits and launchd or init reaps it:
 * a child of this test would stay a zombie that `kill(pid, 0)` still finds.
 */
const startWrapperLike = () => Number(execFileSync(process.execPath, ['-e', `
  const c = require('node:child_process').spawn('sh', ['-c', 'PLOT_WRAPPER_PID_FILE=fixture; sleep 120; :'],
    { detached: true, stdio: 'ignore' });
  c.unref();
  process.stdout.write(String(c.pid));
`], { encoding: 'utf8' }).trim());

/** A fixture box holding one desk, as `endDesks` searches for it: box, repo, `.worktrees`, desk. */
const makeDesk = () => {
  const box = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-end-desks-'));
  const desk = path.join(box, 'repo', '.worktrees', 'desk');
  fs.mkdirSync(desk, { recursive: true });
  return { box, pidFile: path.join(desk, '.plot-worker.wrapper.pid') };
};

const endGroup = (pid: number) => {
  try { process.kill(-pid, 'SIGKILL'); } catch { /* gone */ }
};

for (const [name, removeTree] of Object.entries(COPIES)) {
  test(`${name}: removeTree leaves alone a wrapper that started after its desk's pid file was written`, () => {
    const { box, pidFile } = makeDesk();
    let pid;
    try {
      pid = startWrapperLike();
      fs.writeFileSync(pidFile, `${pid}\n`);
      // The file outlived its wrapper: it was written well before this process started.
      const past = new Date(Date.now() - 60_000);
      fs.utimesSync(pidFile, past, past);
      removeTree(box);
      sleepMs(200);
      assert.ok(alive(pid), `removeTree signalled pid ${pid}, a live wrapper its desk never recorded`);
    } finally {
      if (pid !== undefined) endGroup(pid);
      fs.rmSync(box, { recursive: true, force: true });
    }
  });

  test(`${name}: removeTree still ends a wrapper its desk recorded`, () => {
    const { box, pidFile } = makeDesk();
    let pid;
    try {
      pid = startWrapperLike();
      sleepMs(50);
      fs.writeFileSync(pidFile, `${pid}\n`);
      removeTree(box);
      const deadline = Date.now() + 5_000;
      while (Date.now() < deadline && alive(pid)) sleepMs(50);
      assert.equal(alive(pid), false, `removeTree left the recorded wrapper ${pid} running`);
      assert.equal(fs.existsSync(box), false, 'removeTree left the fixture box');
    } finally {
      if (pid !== undefined) endGroup(pid);
      fs.rmSync(box, { recursive: true, force: true });
    }
  });
}

test('the board and fleet copies of rm-tree.ts hold the same endDesks', () => {
  const endDesksOf = (pkg: string) => {
    const text = fs.readFileSync(path.join(ROOT, 'packages', pkg, 'test', 'rm-tree.ts'), 'utf8');
    // From the first import to the end of the file: everything but the header comment.
    return text.slice(text.indexOf('\nimport '));
  };
  const board = endDesksOf('board');
  assert.match(board, /^const endDesks = /m, 'the board copy holds no endDesks');
  assert.equal(endDesksOf('fleet'), board, 'packages/fleet/test/rm-tree.ts differs from the board copy below its header');
});
