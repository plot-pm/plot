// A deferral reason travels with the deferral flag in plot-plan-meta.sh.
//
// The word `moved` and a colon in ordinary prose on a slice line is no marker:
// it neither defers the branch nor writes a reason. Both fixtures spell it as
// plain text, because the literal marker defers the branch.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';

const here = path.dirname(fileURLToPath(import.meta.url));
const parser = path.join(here, '..', '..', 'skills', 'plot', 'scripts', 'plot-plan-meta.sh');

const parseSlices = (slices: string) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'plot-deferred-reason-'));
  const f = path.join(dir, '2026-12-10-fixture.md');
  writeFileSync(f, `# Fixture\n\n## Status\n\n- **State:** Approved\n- **Type:** bug\n\n## Slices\n\n${slices}`);
  try {
    return JSON.parse(execFileSync('bash', [parser, f], { encoding: 'utf8' }));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

test('plan-meta: a list item with plain-text moved: keeps the reason its deferred heading wrote', () => {
  const meta = parseSlices(
    '### A (Branch: bug/x) <!-- deferred: heading reason -->\n\n- `bug/x` — the scope moved: into this slice → #12\n'
  );
  const branch = meta.waves[0].branches[0];
  assert.equal(branch.deferred, true);
  assert.equal(branch.deferred_reason, 'heading reason');
});

test('plan-meta: a non-deferred branch line with plain-text moved: carries no reason', () => {
  const meta = parseSlices('### A (Branch: bug/x) the scope moved: into this slice\n\nWork.\n');
  const branch = meta.waves[0].branches[0];
  assert.deepEqual(meta.branches, ['bug/x']);
  assert.equal(branch.deferred, false);
  assert.equal(branch.deferred_reason, '');
});
