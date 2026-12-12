// Contract test for `plot-panel.mjs check` with a label list: a refusal names
// only the labels the juror's file failed.
//
// Needs `plot-panel.mjs` built under `skills/plot/scripts/board/`
// (`pnpm build:board`).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const bundle = path.resolve(here, '../../skills/plot/scripts/board/plot-panel.mjs');

const check = (input: string, ...argv: string[]) =>
  spawnSync(process.execPath, [bundle, 'check', ...argv], { input, encoding: 'utf8' });

test('a file that satisfies Position and not Claim-1 exits 3 and names only Claim-1', () => {
  const ran = check('Position: a\n', 'Position', 'a,b', 'lens', 'Claim-1', 'x,y');
  assert.equal(ran.status, 3);
  assert.match(ran.stderr, /Claim-1: <x\|y>/);
  assert.doesNotMatch(ran.stderr, /Position/);
  assert.match(ran.stdout, /^uncommitted\tlens\t/);
});

test('a file that satisfies every label exits 0 with the first label position', () => {
  const ran = check('Position: b\nClaim-1: y\n', 'Position', 'a,b', 'lens', 'Claim-1', 'x,y');
  assert.equal(ran.status, 0);
  assert.equal(ran.stdout, 'committed\tlens\tb\n');
  assert.equal(ran.stderr, '');
});

test('an empty file names every label', () => {
  const ran = check('\n', 'Position', 'a,b', 'lens', 'Claim-1', 'x,y');
  assert.equal(ran.status, 3);
  assert.match(ran.stderr, /'Position: <a\|b>' and 'Claim-1: <x\|y>'/);
});
