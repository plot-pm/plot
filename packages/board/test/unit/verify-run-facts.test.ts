import { afterEach, describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { readFacts } from '../../src/server/entry/verify.js';

const OLD_RUN = {
  slug: 'p',
  plan: 'docs/plans/p.md',
  delivery: 'a'.repeat(40),
  judged: 'a'.repeat(40),
  tools: 'c'.repeat(40),
  deliveredOn: '2026-10-01',
  files: ['src/a.js'],
};

describe('readFacts', () => {
  const roots: string[] = [];
  afterEach(() => {
    for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
  });

  const runJson = (facts: object): string => {
    const root = mkdtempSync(path.join(tmpdir(), 'verify-run-facts-'));
    roots.push(root);
    const dir = path.join(root, '.plot', 'state', 'verify', 'p');
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, 'run.json'), JSON.stringify(facts));
    return root;
  };

  it('reads a run.json without toolsSource as vendored', () => {
    const facts = readFacts(runJson(OLD_RUN), 'p');
    expect(facts.toolsSource).toBe('vendored');
    expect(facts.toolsRoot).toBe('');
    expect(facts.tools).toBe('c'.repeat(40));
  });

  it('reads an installed run as installed, with its root and version', () => {
    const facts = readFacts(runJson({ ...OLD_RUN, tools: '2.46.0', toolsSource: 'installed', toolsRoot: '/opt/plot' }), 'p');
    expect(facts.toolsSource).toBe('installed');
    expect(facts.toolsRoot).toBe('/opt/plot');
    expect(facts.tools).toBe('2.46.0');
  });
});
