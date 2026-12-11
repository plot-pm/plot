import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { refusedRetriesFile } from '../src/adapters/refused-retries/refused-retries-file.js';

let home = '';

beforeEach(() => {
  home = realpathSync(mkdtempSync(join(tmpdir(), 'plot-refused-retries-')));
});

afterEach(() => {
  rmSync(home, { recursive: true, force: true });
});

const marks = () => refusedRetriesFile({ home, env: {}, now: () => new Date('2026-12-10T10:00:00.000Z') });

describe('refusedRetriesFile', () => {
  it('reads 0 for a missing file, 1 once marked, and 0 after a clear', async () => {
    expect(await marks().retries('bug/x')).toEqual({ ok: true, value: 0 });
    expect(await marks().mark('bug/x')).toEqual({ ok: true, value: undefined });
    expect(await marks().mark('bug/x')).toEqual({ ok: true, value: undefined });
    expect(readFileSync(join(home, 'refused-retries.tsv'), 'utf8')).toBe('bug/x\t2026-12-10T10:00:00.000Z\n');
    expect(await marks().retries('bug/x')).toEqual({ ok: true, value: 1 });
    expect(await marks().retries('bug/y')).toEqual({ ok: true, value: 0 });
    expect(await marks().clear('bug/x')).toEqual({ ok: true, value: undefined });
    expect(await marks().retries('bug/x')).toEqual({ ok: true, value: 0 });
  });

  it('keeps the other lines on a clear', async () => {
    writeFileSync(join(home, 'refused-retries.tsv'), 'bug/a\t1\nbug/b\t2\n');
    await marks().clear('bug/a');
    expect(readFileSync(join(home, 'refused-retries.tsv'), 'utf8')).toBe('bug/b\t2\n');
  });

  it('answers failed for an unreadable file, never 0', async () => {
    mkdirSync(join(home, 'refused-retries.tsv'));
    expect((await marks().retries('bug/x')).ok).toBe(false);
  });
});
