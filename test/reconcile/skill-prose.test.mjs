// Contract tests for skill prose that a bundle answer depends on: a skill step
// that names a `plot-ask.mjs` question must name how it branches on the answer.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.join(here, '..', '..');

const read = (p) => readFileSync(path.join(repoRoot, p), 'utf8');

/** The text of a `### ` section, from its heading to the next `### ` or `## ` heading. */
const step = (text, title) => {
  const lines = text.split('\n');
  const start = lines.findIndex((l) => l.startsWith('### ') && l.slice(4).trim() === title);
  if (start < 0) return '';
  const end = lines.findIndex((l, i) => i > start && /^#{2,3} /.test(l));
  return lines.slice(start, end < 0 ? undefined : end).join('\n');
};

const preflight = step(read('skills/plot-implement/SKILL.md'), '2. Staleness Preflight');

/** The bullet of the step whose first line names shape drift, with its sub-bullets. */
const shapeBullet = (() => {
  const lines = preflight.split('\n');
  const start = lines.findIndex((l) => l.startsWith('- **Shape drift:**'));
  if (start < 0) return '';
  const end = lines.findIndex((l, i) => i > start && /^\S/.test(l));
  return lines.slice(start, end < 0 ? undefined : end).join('\n');
})();

test('plot-implement step 2 has a shape-drift bullet that names plot-ask.mjs shape-drift', () => {
  assert.notEqual(preflight, '', 'step 2 "Staleness Preflight" not found');
  assert.notEqual(shapeBullet, '', 'step 2 holds no "- **Shape drift:**" bullet');
  assert.match(shapeBullet, /plot-ask\.mjs shape-drift <slug>/);
});

test('plot-implement step 2 stops on shape drift under PLOT_UNATTENDED=1 with the PLOT-UNASKED line', () => {
  const drift = shapeBullet.split('\n').find((l) => /`drift <changes>`/.test(l)) ?? '';
  assert.match(drift, /PLOT_UNATTENDED=1/);
  assert.match(drift, /stop/i);
  assert.match(drift, /PLOT-UNASKED/);
  assert.match(preflight, /PLOT-UNASKED: How should this plan's drift be handled\?/);
});

test('plot-implement step 2 says no-reading and clean do not stop the preflight', () => {
  const noReading = shapeBullet.split('\n').find((l) => /`no-reading`/.test(l)) ?? '';
  assert.match(noReading, /does not stop/);
  const clean = shapeBullet.split('\n').find((l) => /`clean`:/.test(l)) ?? '';
  assert.match(clean, /does not stop/);
});

test('plot-implement step 2 branches on the exit code and reads unaskable as no answer, never clean', () => {
  assert.match(shapeBullet, /exit code/);
  const unaskable = shapeBullet.split('\n').find((l) => /`unaskable <why>`/.test(l)) ?? '';
  assert.match(unaskable, /Exit 2/);
  assert.match(unaskable, /never read it as `clean`/);
});
