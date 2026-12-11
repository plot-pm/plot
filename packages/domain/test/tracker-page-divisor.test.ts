import fs from 'node:fs';
import { describe, expect, it } from 'vitest';

const source = (path: string): string => fs.readFileSync(new URL(`../src/adapters/tracker/${path}`, import.meta.url), 'utf8');

describe('the divisor of an issue read names the connector that pages', () => {
  it('tracker-github.ts divides by GH_PAGE_ROWS and imports no ISSUE_PAGE_ROWS', () => {
    const github = source('tracker-github.ts');
    expect(github).not.toMatch(/ISSUE_PAGE_ROWS/);
    expect(github).toMatch(/GH_PAGE_ROWS/);
  });

  it('tracker-fixture.ts takes GH_PAGE_ROWS for a fixture that names github', () => {
    expect(source('tracker-fixture.ts')).toMatch(/GH_PAGE_ROWS/);
  });

  it('tracker-shell.ts takes GH_PAGE_ROWS for the github connector', () => {
    expect(source('tracker-shell.ts')).toMatch(/GH_PAGE_ROWS/);
  });
});
