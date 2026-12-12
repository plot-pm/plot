import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { fixerAttemptsFile, fixerAttemptsPath } from '../src/adapters/fixer-attempts/fixer-attempts-file.ts';
import { FIXER_ATTEMPTS_VERSION, type FixerAttempt } from '../src/entities/fixer-attempts.ts';

const attempt: FixerAttempt = {
  headSha: 'a'.repeat(40),
  finding: { kind: 'high', hash: 'h1' },
};

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'fixer-attempts-file-'));
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('fixerAttemptsFile', () => {
  it('reads a missing file as none, i.e. zero attempts', async () => {
    expect(await fixerAttemptsFile(root).read(42)).toEqual({ ok: true, value: 'none' });
  });

  it('reads a corrupt file as unreadable, not as none', async () => {
    mkdirSync(dirname(fixerAttemptsPath(root, 42)), { recursive: true });
    writeFileSync(fixerAttemptsPath(root, 42), '{ not json');
    expect(await fixerAttemptsFile(root).read(42)).toEqual({ ok: true, value: 'unreadable' });
  });

  it('reads a wrong-version file as unreadable', async () => {
    mkdirSync(dirname(fixerAttemptsPath(root, 42)), { recursive: true });
    writeFileSync(
      fixerAttemptsPath(root, 42),
      JSON.stringify({ v: FIXER_ATTEMPTS_VERSION + 1, pr: 42, attempts: [] }),
    );
    expect(await fixerAttemptsFile(root).read(42)).toEqual({ ok: true, value: 'unreadable' });
  });

  it('round-trips an appended attempt', async () => {
    const store = fixerAttemptsFile(root);
    expect((await store.append(42, attempt)).ok).toBe(true);
    expect(fixerAttemptsPath(root, 42)).toBe(join(root, '.plot', 'state', 'fixer-attempts', '42.json'));
    expect(await store.read(42)).toEqual({
      ok: true,
      value: { v: FIXER_ATTEMPTS_VERSION, pr: 42, attempts: [attempt] },
    });
  });

  it('counts two attempts on different heads of one PR as two entries in the same file', async () => {
    const store = fixerAttemptsFile(root);
    const second: FixerAttempt = { headSha: 'b'.repeat(40), finding: { kind: 'high', hash: 'h1' } };
    await store.append(42, attempt);
    await store.append(42, second);
    const result = await store.read(42);
    expect(result.ok).toBe(true);
    if (result.ok && result.value !== 'none' && result.value !== 'unreadable') {
      expect(result.value.attempts).toEqual([attempt, second]);
    } else {
      throw new Error('expected a record');
    }
  });

  it('keeps separate PRs in separate files', async () => {
    const store = fixerAttemptsFile(root);
    await store.append(1, attempt);
    expect(await store.read(2)).toEqual({ ok: true, value: 'none' });
  });

  it('refuses to append to an unreadable record rather than overwriting it', async () => {
    mkdirSync(dirname(fixerAttemptsPath(root, 42)), { recursive: true });
    writeFileSync(fixerAttemptsPath(root, 42), '{ not json');
    const result = await fixerAttemptsFile(root).append(42, attempt);
    expect(result).toEqual({ ok: false, why: 'failed' });
    expect(await fixerAttemptsFile(root).read(42)).toEqual({ ok: true, value: 'unreadable' });
  });

  it('leaves no temporary file after a write', async () => {
    await fixerAttemptsFile(root).append(42, attempt);
    expect(readdirSync(dirname(fixerAttemptsPath(root, 42)))).toEqual(['42.json']);
    expect(existsSync(fixerAttemptsPath(root, 42))).toBe(true);
  });

  it('surfaces a write failure the caller can refuse the fixer start on', async () => {
    const path = fixerAttemptsPath(root, 42);
    mkdirSync(dirname(path), { recursive: true });
    chmodSync(dirname(path), 0o500);
    try {
      const result = await fixerAttemptsFile(root).append(42, attempt);
      expect(result).toEqual({ ok: false, why: 'failed' });
    } finally {
      chmodSync(dirname(path), 0o700);
    }
  });

  it('surfaces a read failure distinct from a missing file', async () => {
    const path = fixerAttemptsPath(root, 42);
    mkdirSync(path, { recursive: true });
    const result = await fixerAttemptsFile(root).read(42);
    expect(result.ok).toBe(false);
  });
});

describe('fixerAttemptsFile.markInFlight', () => {
  const mark = { pid: 4242, startedAt: '2026-10-31T10:00:00.000Z' };

  it('sets the mark on the named attempt and leaves the others as written', async () => {
    const store = fixerAttemptsFile(root);
    const second: FixerAttempt = { headSha: 'b'.repeat(40), finding: { kind: 'ci', runId: 'r1' } };
    await store.append(42, attempt);
    await store.append(42, second);
    expect(await store.markInFlight(42, 1, mark)).toEqual({ ok: true, value: undefined });
    expect(await store.read(42)).toEqual({
      ok: true,
      value: { v: FIXER_ATTEMPTS_VERSION, pr: 42, attempts: [attempt, { ...second, inFlight: mark }] },
    });
  });

  it('replaces an existing mark, and removes it on null', async () => {
    const store = fixerAttemptsFile(root);
    await store.append(42, { ...attempt, inFlight: { pid: 1, startedAt: 'x' } });
    await store.markInFlight(42, 0, mark);
    expect(await store.read(42)).toEqual({
      ok: true,
      value: { v: FIXER_ATTEMPTS_VERSION, pr: 42, attempts: [{ ...attempt, inFlight: mark }] },
    });
    await store.markInFlight(42, 0, null);
    expect(await store.read(42)).toEqual({ ok: true, value: { v: FIXER_ATTEMPTS_VERSION, pr: 42, attempts: [attempt] } });
  });

  it('fails for a missing record, an unreadable one, and an index that names no attempt', async () => {
    const store = fixerAttemptsFile(root);
    expect(await store.markInFlight(42, 0, mark)).toEqual({ ok: false, why: 'failed' });
    await store.append(42, attempt);
    expect(await store.markInFlight(42, 1, mark)).toEqual({ ok: false, why: 'failed' });
    writeFileSync(fixerAttemptsPath(root, 43), '{ not json');
    expect(await store.markInFlight(43, 0, mark)).toEqual({ ok: false, why: 'failed' });
    expect(await store.read(43)).toEqual({ ok: true, value: 'unreadable' });
  });

  it('markStart sets start on one attempt, keeps the others, and survives markInFlight', async () => {
    const store = fixerAttemptsFile(root);
    await store.append(42, { ...attempt, inFlight: { pid: 1, startedAt: 't' } });
    await store.append(42, attempt);
    expect((await store.markStart(42, 0)).ok).toBe(true);
    expect((await store.markStart(42, 0)).ok).toBe(true);
    expect((await store.markInFlight(42, 0, null)).ok).toBe(true);
    const read = await store.read(42);
    expect(read.ok && read.value !== 'none' && read.value !== 'unreadable' ? read.value.attempts : null).toEqual([{ ...attempt, start: 'failed' }, attempt]);
  });

  it('markStart fails for a missing record, an unreadable one and an index with no attempt', async () => {
    const store = fixerAttemptsFile(root);
    expect((await store.markStart(42, 0)).ok).toBe(false);
    await store.append(42, attempt);
    expect((await store.markStart(42, 3)).ok).toBe(false);
    writeFileSync(fixerAttemptsPath(root, 42), '{ not json');
    expect((await store.markStart(42, 0)).ok).toBe(false);
  });

  it('markPushed sets pushedSha on one attempt and survives markInFlight', async () => {
    const store = fixerAttemptsFile(root);
    await store.append(42, { ...attempt, inFlight: { pid: 1, startedAt: 't' } });
    expect((await store.markPushed(42, 0, 'c'.repeat(40))).ok).toBe(true);
    expect((await store.markInFlight(42, 0, null)).ok).toBe(true);
    const read = await store.read(42);
    expect(read.ok && read.value !== 'none' && read.value !== 'unreadable' ? read.value.attempts : null).toEqual([
      { ...attempt, pushedSha: 'c'.repeat(40) },
    ]);
    expect((await store.markPushed(42, 3, 'c'.repeat(40))).ok).toBe(false);
  });
});

describe('fixerAttemptsFile re-runs', () => {
  const HEAD = 'a'.repeat(40);
  const AT = '2026-11-23T12:00:00.000Z';

  it('markRerun on a PR with no record writes a version-1 record with no attempts', async () => {
    const store = fixerAttemptsFile(root);
    expect((await store.markRerun(42, { headSha: HEAD, at: AT, answer: 'asked' })).ok).toBe(true);
    expect(await store.read(42)).toEqual({
      ok: true,
      value: { v: 1, pr: 42, attempts: [], reruns: [{ headSha: HEAD, at: AT, answer: 'asked' }] },
    });
  });

  it('markRerun replaces the entry of the same head and time and keeps the attempts', async () => {
    const store = fixerAttemptsFile(root);
    await store.append(42, attempt);
    await store.markRerun(42, { headSha: HEAD, at: AT, answer: 'asked' });
    await store.markRerun(42, { headSha: HEAD, at: AT, answer: 'unaskable' });
    await store.markRerun(42, { headSha: 'b'.repeat(40), at: AT, answer: 'asked' });
    const read = await store.read(42);
    expect(read).toEqual({
      ok: true,
      value: {
        v: 1,
        pr: 42,
        attempts: [attempt],
        reruns: [
          { headSha: HEAD, at: AT, answer: 'unaskable' },
          { headSha: 'b'.repeat(40), at: AT, answer: 'asked' },
        ],
      },
    });
  });

  it('append keeps the reruns of an existing record', async () => {
    const store = fixerAttemptsFile(root);
    await store.markRerun(42, { headSha: HEAD, at: AT, answer: 'asked' });
    await store.append(42, attempt);
    expect(await store.read(42)).toMatchObject({ ok: true, value: { attempts: [attempt], reruns: [{ headSha: HEAD }] } });
  });

  it('markRerunCleared sets cleared once, and fails for no record or no entry on the head', async () => {
    const store = fixerAttemptsFile(root);
    expect((await store.markRerunCleared(42, HEAD, AT)).ok).toBe(false);
    await store.markRerun(42, { headSha: HEAD, at: AT, answer: 'asked' });
    expect((await store.markRerunCleared(42, 'b'.repeat(40), AT)).ok).toBe(false);
    expect((await store.markRerunCleared(42, HEAD, '2026-11-23T12:05:00.000Z')).ok).toBe(true);
    expect((await store.markRerunCleared(42, HEAD, '2026-11-23T12:09:00.000Z')).ok).toBe(true);
    expect(await store.read(42)).toMatchObject({ ok: true, value: { reruns: [{ headSha: HEAD, cleared: '2026-11-23T12:05:00.000Z' }] } });
  });

  it('markRerun appends a second entry on the same head at a later time, and markRerunCleared clears only the last', async () => {
    const store = fixerAttemptsFile(root);
    const later = '2026-11-23T13:10:00.000Z';
    await store.markRerun(42, { headSha: HEAD, at: AT, answer: 'asked', cause: 'runner' });
    await store.markRerunCleared(42, HEAD, '2026-11-23T12:05:00.000Z');
    await store.markRerun(42, { headSha: HEAD, at: later, answer: 'asked', cause: 'runner' });
    await store.markRerunCleared(42, HEAD, '2026-11-23T13:15:00.000Z');
    expect(await store.read(42)).toEqual({
      ok: true,
      value: {
        v: 1,
        pr: 42,
        attempts: [],
        reruns: [
          { headSha: HEAD, at: AT, answer: 'asked', cause: 'runner', cleared: '2026-11-23T12:05:00.000Z' },
          { headSha: HEAD, at: later, answer: 'asked', cause: 'runner', cleared: '2026-11-23T13:15:00.000Z' },
        ],
      },
    });
  });

  it('markRerun refuses an unreadable record rather than overwriting it', async () => {
    mkdirSync(dirname(fixerAttemptsPath(root, 42)), { recursive: true });
    writeFileSync(fixerAttemptsPath(root, 42), '{ not json');
    expect((await fixerAttemptsFile(root).markRerun(42, { headSha: HEAD, at: AT, answer: 'asked' })).ok).toBe(false);
  });
});
