import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { beforeAll, describe, expect, it } from 'vitest';

import { planPhaseOf } from '../src/rules/phase-gate.js';
import { compareField, describingAs, type Disagreement, type Sides } from './compare.js';
import { listPlanFiles, readPlanMeta, type Estate } from './production.js';

/**
 * `planPhaseOf` against `plot-plan-meta.sh`'s `phase`: do they read the same
 * phase for every plan under `docs/plans/` and for the edge cases of #1563?
 *
 * Both answer a phase word, `UNKNOWN` for a value with no known word, and
 * `NONE` for no value. The subject is the plan's path, or the fixture's name.
 *
 * ON A DISAGREEMENT THE BRANCH STOPS. Adjusting either side to make this pass is
 * the one move forbidden (`docs/shell-and-domain.md`).
 */

const ROOT = new URL('../../..', import.meta.url).pathname.replace(/\/$/, '');
const estate: Estate = { root: ROOT };

const SIDES: Sides = { left: 'rule', right: 'shell' };
const report = describingAs(SIDES);

/** The `plan-phase :: <subject> :: rule="…" shell="…"` line of one disagreement. */
const line = (one: Disagreement): string => `plan-phase :: ${one.subject} :: rule="${one.adapter}" shell="${one.production}"`;

/** The edge cases of #1563, each a whole plan file, named by its subject. */
const EDGES: ReadonlyMap<string, string> = new Map([
  [
    '<fenced Status example under front matter>',
    ['---', 'status: approved', '---', '# P', '', '```markdown', '## Status', '', '- **State:** Draft', '```', ''].join('\n'),
  ],
  [
    '<status draft with State TBD>',
    ['---', 'status: draft', '---', '# P', '', '## Status', '', '- **State:** TBD', ''].join('\n'),
  ],
  ['<Phase before State>', ['# P', '', '## Status', '', '- **Phase:** Draft', '- **State:** Approved', ''].join('\n')],
  [
    '<commented State line>',
    ['# P', '', '## Status', '', '<!-- - **State:** Draft -->', '- **State:** Approved', ''].join('\n'),
  ],
  ['<no phase>', ['# P', '', 'No status.', ''].join('\n')],
]);

/**
 * A CRLF plan: `plot-plan-meta.sh` exits 0 and writes `phase_raw` with its
 * carriage return unescaped, so its line is not JSON and a reader of it fails
 * open; the line's `phase` text reads `approved`. The rule reads `approved`.
 * Declared with both answers until `[question-crlf]` is answered, so a change
 * to either side fails this file.
 */
const CRLF = ['# P', '', '## Status', '', '- **State:** Approved', '- **Type:** bug', ''].join('\r\n');

/** Writes each fixture into a temporary plan directory and reads both sides. */
const readFixtures = (fixtures: ReadonlyMap<string, string>): { subject: string; rule: string; shell: string }[] => {
  const dir = mkdtempSync(join(tmpdir(), 'plot-plan-phase-'));
  try {
    const entries = [...fixtures];
    const files = entries.map(([, text], i) => {
      const file = join(dir, `2026-12-11-edge-${i}.md`);
      writeFileSync(file, text);
      return file;
    });
    const records = readPlanMeta(estate, files);
    expect(records.length).toBe(files.length);
    return entries.map(([subject, text], i) => ({
      subject,
      rule: planPhaseOf(text),
      shell: String(records[i]!.phase),
    }));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

describe('planPhaseOf against plot-plan-meta.sh', () => {
  let files: string[] = [];
  let records: Record<string, unknown>[] = [];

  beforeAll(() => {
    files = listPlanFiles(estate);
    records = readPlanMeta(estate, files);
  });

  it('reads the same phase for every plan', () => {
    expect(records.length).toBe(files.length);
    const found: Disagreement[] = [];
    files.forEach((file, i) => {
      const rule = planPhaseOf(readFileSync(`${ROOT}/${file}`, 'utf8'));
      compareField(found, file, 'phase', rule, String(records[i]!.phase));
    });
    expect(found.map(report)).toEqual([]);
  });

  it('reads the same phase for the edge cases of #1563', () => {
    const found: Disagreement[] = [];
    for (const { subject, rule, shell } of readFixtures(EDGES)) {
      found.push(...(rule === shell ? [] : [{ subject, field: 'phase', adapter: rule, production: shell }]));
    }
    expect(found.map(line)).toEqual([]);
  });

  it('parts on a CRLF plan as declared', () => {
    const dir = mkdtempSync(join(tmpdir(), 'plot-plan-phase-'));
    try {
      const file = join(dir, '2026-12-11-crlf.md');
      writeFileSync(file, CRLF);
      const run = spawnSync('bash', [`${ROOT}/skills/plot/scripts/plot-plan-meta.sh`, file], { cwd: ROOT, encoding: 'utf8' });
      const out = run.stdout.trim();
      const parses = ((): boolean => {
        try {
          JSON.parse(out);
          return true;
        } catch {
          return false;
        }
      })();
      expect({
        rule: planPhaseOf(CRLF),
        shell: { status: run.status, parses, phase: /"phase":"([^"]*)"/.exec(out)?.[1] },
      }).toEqual({ rule: 'approved', shell: { status: 0, parses: false, phase: 'approved' } });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
