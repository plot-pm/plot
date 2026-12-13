// The prune build.ts runs before its copy loop (#1344): a stray
// `plot-*.sh` copy at the package root survives a name leaving
// `vendoredScripts` because the copy loop only ever adds. These assert the
// ways a naive "delete every plot-*.sh" prune goes wrong, and that build.ts
// prunes before it copies.
import { describe, it, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pruneStaleVendoredHelpers } from '../vendored-helpers.ts';
import { rmTree } from './helpers.ts';

describe('pruneStaleVendoredHelpers', () => {
  const dirs: string[] = [];
  after(() => {
    for (const dir of dirs) rmTree(dir);
  });

  const makeDir = () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-board-vendored-'));
    dirs.push(dir);
    return dir;
  };

  it('removes a stray not in the keep-set and leaves a kept name', () => {
    const dir = makeDir();
    fs.writeFileSync(path.join(dir, 'plot-gone.sh'), '#!/bin/sh\n');
    fs.writeFileSync(path.join(dir, 'plot-config.sh'), '#!/bin/sh\n');

    const removed = pruneStaleVendoredHelpers(dir, ['plot-config.sh']);

    assert.deepEqual(removed, ['plot-gone.sh']);
    assert.equal(fs.existsSync(path.join(dir, 'plot-gone.sh')), false);
    assert.equal(fs.existsSync(path.join(dir, 'plot-config.sh')), true);
  });

  it('leaves a non-matching file untouched', () => {
    const dir = makeDir();
    fs.writeFileSync(path.join(dir, 'README.md'), '# notes\n');
    fs.writeFileSync(path.join(dir, 'plot-notes.txt'), 'notes\n');

    const removed = pruneStaleVendoredHelpers(dir, []);

    assert.deepEqual(removed, []);
    assert.equal(fs.existsSync(path.join(dir, 'README.md')), true);
    assert.equal(fs.existsSync(path.join(dir, 'plot-notes.txt')), true);
  });

  it('leaves a directory named plot-x.sh untouched', () => {
    const dir = makeDir();
    fs.mkdirSync(path.join(dir, 'plot-x.sh'));

    const removed = pruneStaleVendoredHelpers(dir, []);

    assert.deepEqual(removed, []);
    assert.equal(fs.existsSync(path.join(dir, 'plot-x.sh')), true);
  });

  it('keeps plot-gone.sh.bak, because the name must end in .sh', () => {
    const dir = makeDir();
    fs.writeFileSync(path.join(dir, 'plot-gone.sh.bak'), '#!/bin/sh\n');

    const removed = pruneStaleVendoredHelpers(dir, []);

    assert.deepEqual(removed, []);
    assert.equal(fs.existsSync(path.join(dir, 'plot-gone.sh.bak')), true);
  });

  it('removes a symlinked stray and keeps the file it points to', () => {
    const dir = makeDir();
    const target = path.join(makeDir(), 'plot-target.sh');
    fs.writeFileSync(target, '#!/bin/sh\n');
    fs.symlinkSync(target, path.join(dir, 'plot-linked.sh'));

    const removed = pruneStaleVendoredHelpers(dir, []);

    assert.deepEqual(removed, ['plot-linked.sh']);
    assert.equal(fs.existsSync(path.join(dir, 'plot-linked.sh')), false);
    assert.equal(fs.lstatSync(path.join(dir, 'plot-linked.sh'), { throwIfNoEntry: false }), undefined);
    assert.equal(fs.existsSync(target), true);
  });

  it('returns the removed name for each stray', () => {
    const dir = makeDir();
    fs.writeFileSync(path.join(dir, 'plot-one.sh'), '#!/bin/sh\n');
    fs.writeFileSync(path.join(dir, 'plot-two.sh'), '#!/bin/sh\n');

    const removed = pruneStaleVendoredHelpers(dir, []);

    assert.deepEqual(removed.sort(), ['plot-one.sh', 'plot-two.sh']);
  });
});

describe('build.ts', () => {
  it('calls the prune before the loop that copies the vendored helpers', () => {
    const build = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'build.ts'), 'utf8');
    const prune = build.indexOf('pruneStaleVendoredHelpers(here, vendoredScripts)');
    const copy = build.indexOf('for (const name of vendoredScripts)');
    assert.ok(prune >= 0, 'build.ts does not call pruneStaleVendoredHelpers(here, vendoredScripts)');
    assert.ok(copy >= 0, 'build.ts holds no copy loop over vendoredScripts');
    assert.ok(prune < copy, 'build.ts prunes after the copy loop');
  });
});
