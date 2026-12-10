import { mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { SCAN_LISTING_FILENAME, SCAN_LISTING_HOME_ENV, scanListingFile } from '../src/adapters/scan-listing-index/scan-listing-file.js';
import { SCAN_LISTING_INDEX_VERSION, encodeScanListingIndex, type ScanListingIndex } from '../src/entities/scan-listing-index.js';

const roots: string[] = [];

const scratch = (): string => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'plot-scan-listing-file-')));
  roots.push(dir);
  return dir;
};

afterAll(() => {
  for (const dir of roots) rmSync(dir, { recursive: true, force: true });
});

const index: ScanListingIndex = {
  v: SCAN_LISTING_INDEX_VERSION,
  backend: 'github',
  at: 1_800_000_000_000,
  fullReadAt: 1_799_999_000_000,
  complete: true,
  tracked: null,
  rows: [{ head: 'feature/a', state: 'OPEN', updatedAt: '2026-12-10T10:00:00Z' }],
};

describe('scanListingFile', () => {
  it('answers null before a write, then reads back what was written and leaves no temp file', async () => {
    const home = scratch();
    const store = scanListingFile({ home });
    expect(await store.read()).toEqual({ ok: true, value: null });
    expect(await store.write(index)).toEqual({ ok: true, value: undefined });
    expect(await store.read()).toEqual({ ok: true, value: index });
    expect(readdirSync(home)).toEqual([SCAN_LISTING_FILENAME]);
  });

  it('decodes a torn file as unreadable', async () => {
    const home = scratch();
    writeFileSync(join(home, SCAN_LISTING_FILENAME), encodeScanListingIndex(index).slice(0, 30));
    expect(await scanListingFile({ home }).read()).toEqual({ ok: true, value: null });
  });

  it('answers failed for a path that is a directory, and leaves no temp file', async () => {
    const home = scratch();
    mkdirSync(join(home, SCAN_LISTING_FILENAME));
    const store = scanListingFile({ home });
    expect((await store.read()).ok).toBe(false);
    expect((await store.write(index)).ok).toBe(false);
    expect(readdirSync(home)).toEqual([SCAN_LISTING_FILENAME]);
  });

  it('reads its directory from the index home variable', async () => {
    const home = scratch();
    expect(SCAN_LISTING_HOME_ENV).toBe('PLOT_ISSUE_INDEX_HOME');
    await scanListingFile({ env: { [SCAN_LISTING_HOME_ENV]: home } }).write(index);
    expect(readdirSync(home)).toEqual([SCAN_LISTING_FILENAME]);
  });
});
