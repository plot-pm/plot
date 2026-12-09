import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { run } from '../../src/server/entry/plan-for-branch.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const scriptDir = path.resolve(here, '../../../../skills/plot/scripts');

const PLAN = '# A plan\n\n## Status\n\n- **State:** Approved\n\n## Branches\n\n### The slice\n- `feature/alpha` — the first\n';

const made: string[] = [];
afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** A git repository whose `CLAUDE.md` declares `planDir`, with `files` written into it. */
const repoWith = (planDir: string, files: Record<string, string>): string => {
  const dir = mkdtempSync(path.join(tmpdir(), 'plot-plan-for-branch-entry-'));
  made.push(dir);
  execFileSync('git', ['init', '-q', '-b', 'main', dir]);
  writeFileSync(path.join(dir, 'CLAUDE.md'), `## Plot Config\n\n- **Plan directory:** ${planDir}\n`);
  for (const [rel, body] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    writeFileSync(path.join(dir, rel), body);
  }
  return dir;
};

/** Runs the entry in `cwd`, collecting stdout and stderr. */
const runIn = async (cwd: string, branch: string) => {
  let out = '';
  let err = '';
  const code = await run(branch, cwd, scriptDir, (s) => { out += s; }, (s) => { err += s; });
  return { code, out, err };
};

describe('plot-plan-for-branch run', () => {
  it('exits 0 and prints the plan line for a branch a plan names', async () => {
    const repo = repoWith('docs/plans/', { 'docs/plans/2026-12-01-a-plan.md': PLAN });
    const { code, out, err } = await runIn(repo, 'feature/alpha');
    expect(code).toBe(0);
    expect(out.split('\t')[1]).toBe('The slice');
    expect(err).toBe('');
  });

  it('exits 1 with nothing on stderr when no plan names the branch', async () => {
    const repo = repoWith('docs/plans/', { 'docs/plans/2026-12-01-a-plan.md': PLAN });
    const { code, out, err } = await runIn(repo, 'feature/other');
    expect(code).toBe(1);
    expect(out).toBe('');
    expect(err).toBe('');
  });

  it('exits 2 with one stderr line when the plan directory does not list', async () => {
    const repo = repoWith('docs/plans/', { 'docs/plans': 'a file where a directory belongs\n' });
    const { code, out, err } = await runIn(repo, 'feature/alpha');
    expect(code).toBe(2);
    expect(out).toBe('');
    expect(err).toMatch(/^plot-plan-for-branch: cannot list docs\/plans\/[^\n]*\n$/);
  });

  it('exits 2 with one stderr line outside a git repository', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'plot-plan-for-branch-norepo-'));
    made.push(dir);
    const { code, out, err } = await runIn(dir, 'feature/alpha');
    expect(code).toBe(2);
    expect(out).toBe('');
    expect(err).toMatch(/^plot-plan-for-branch: [^\n]+\n$/);
  });
});
