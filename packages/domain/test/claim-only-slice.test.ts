import { describe, expect, it } from 'vitest';
import { carriedWorkOf, carriedWorkOrCommits, holdFromClaimOnly } from '../src/package-entry.ts';
import type { Host, Refs } from '../src/package-entry.ts';

const ports = (sha: { ok: boolean; value?: string }, files: { ok: boolean; value?: string[] }) =>
  ({
    host: { prMergeCommit: async () => sha } as unknown as Host,
    refs: { commitFiles: async () => files } as unknown as Refs,
  });

describe('carriedWorkOf', () => {
  it('is false when the merge commit lists no file', async () => {
    expect(await carriedWorkOf(ports({ ok: true, value: 'abc' }, { ok: true, value: [] }), 'b')).toBe(false);
  });
  it('is false when only a PLOT-BLOCKED marker changed', async () => {
    expect(await carriedWorkOf(ports({ ok: true, value: 'abc' }, { ok: true, value: ['PLOT-BLOCKED.md'] }), 'b')).toBe(false);
  });
  it('is true for a source file and for docs alone', async () => {
    expect(await carriedWorkOf(ports({ ok: true, value: 'abc' }, { ok: true, value: ['src/a.ts'] }), 'b')).toBe(true);
    expect(await carriedWorkOf(ports({ ok: true, value: 'abc' }, { ok: true, value: ['docs/notes.md'] }), 'b')).toBe(true);
  });
  it('is unknown for a failed host, an empty sha and a failed file read', async () => {
    expect(await carriedWorkOf(ports({ ok: false }, { ok: true, value: ['a'] }), 'b')).toBe('unknown');
    expect(await carriedWorkOf(ports({ ok: true, value: '' }, { ok: true, value: ['a'] }), 'b')).toBe('unknown');
    expect(await carriedWorkOf(ports({ ok: true, value: 'abc' }, { ok: false }), 'b')).toBe('unknown');
  });
});

describe('carriedWorkOrCommits', () => {
  const counted = (files: string[]) => {
    const calls = { prMergeCommit: 0 };
    const host = {
      prMergeCommit: async () => {
        calls.prMergeCommit += 1;
        return { ok: true, value: 'abc' };
      },
    } as unknown as Host;
    const refs = { commitFiles: async () => ({ ok: true, value: files }) } as unknown as Refs;
    return { ports: { host, refs }, calls };
  };
  it('is true with no host call for a branch that names a commit', async () => {
    const { ports: p, calls } = counted([]);
    expect(await carriedWorkOrCommits(p, 'b', ['abc1234'])).toBe(true);
    expect(calls.prMergeCommit).toBe(0);
  });
  it('is true with no host call for a commit in another repository', async () => {
    const { ports: p, calls } = counted([]);
    expect(await carriedWorkOrCommits(p, 'b', ['owner/repo@abc1234'])).toBe(true);
    expect(calls.prMergeCommit).toBe(0);
  });
  it('asks the host for a branch that names no commit', async () => {
    const { ports: p, calls } = counted([]);
    expect(await carriedWorkOrCommits(p, 'b', [])).toBe(false);
    expect(calls.prMergeCommit).toBe(1);
  });
  it('is unknown for a branch with no commits the host cannot answer', async () => {
    expect(await carriedWorkOrCommits(ports({ ok: true, value: '' }, { ok: true, value: ['a'] }), 'b', [])).toBe('unknown');
  });
});

describe('holdFromClaimOnly', () => {
  it('names the first claim-only branch, then unknown, else null', () => {
    expect(holdFromClaimOnly([['a', true], ['b', false], ['c', 'unknown']])).toBe('claim-only b');
    expect(holdFromClaimOnly([['a', true], ['c', 'unknown']])).toBe('unknown');
    expect(holdFromClaimOnly([['a', true]])).toBeNull();
  });
});
