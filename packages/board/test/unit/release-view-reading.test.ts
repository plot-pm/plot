import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import type { Host, PrReviewReading } from '@plot-pm/domain/ports/host';
import type { Refs } from '@plot-pm/domain/ports/refs';
import type { ReleaseViewReading } from '@plot-pm/domain/rules/release-view';
import { afterEach, describe, expect, it } from 'vitest';

import {
  forgetReleaseView,
  readReleaseView,
  RELEASE_VIEW_READ_MS,
  releaseViewReadingFor,
  type ReleaseViewEstate,
} from '../../src/server/release-view-reading.ts';
import { rmTree } from '../helpers.ts';

const made: string[] = [];
afterEach(() => {
  forgetReleaseView();
  for (const dir of made.splice(0)) rmTree(dir);
});

const opts = () => {
  const repoRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-release-view-'));
  made.push(repoRoot);
  return { repoRoot, scriptsDir: path.join(repoRoot, 'no-scripts') };
};

const HEAD = 'abcdef0123456789';

const releasePr = {
  number: 42,
  head: 'changeset-release/main',
  url: 'https://example.test/pr/42',
  state: 'OPEN',
  headSha: HEAD,
  ciChecks: 'green',
  checksSha: HEAD,
};

const review = (state: string): PrReviewReading => ({
  sha: HEAD,
  state,
  description: '',
  time: '2026-12-16T00:00:00Z',
  bypass: false,
  statuses: [{ state, description: '', time: '2026-12-16T00:00:00Z', writer: 'plot-review[bot]' }],
});

/** A host that answers the release questions from the given values. */
const hostOf = (over: { backend?: string; writer?: string | null; pr?: unknown; review?: PrReviewReading }): Host =>
  ({
    backend: async () => ({ ok: true, value: over.backend ?? 'github' }),
    reviewWriter: async () => (over.writer === null ? { ok: false, error: 'unread' } : { ok: true, value: over.writer ?? '' }),
    prState: async () => (over.pr === 'fail' ? { ok: false, error: 'host down' } : { ok: true, value: over.pr ?? null }),
    prReview: async () => (over.review === undefined ? { ok: false, error: 'unread' } : { ok: true, value: over.review }),
  }) as unknown as Host;

/** Refs that name `main` and answer nothing else, so the unbooked read fails. */
const refsOf = (branch: 'main' | 'fail'): Refs =>
  ({
    defaultBranch: async () => (branch === 'fail' ? { ok: false, error: 'unread' } : { ok: true, value: 'main' }),
  }) as unknown as Refs;

const estateOf = (host: Host, refs: Refs = refsOf('main')): ReleaseViewEstate => ({ host, refs });

describe('readReleaseView', () => {
  it('reads the open release PR with no Review app and the host CI', async () => {
    const reading = await readReleaseView(opts(), estateOf(hostOf({ pr: releasePr })));
    expect(reading.pr).toEqual({
      number: 42,
      head: 'changeset-release/main',
      url: 'https://example.test/pr/42',
      headSha: HEAD,
      ciChecks: 'green',
      checksSha: HEAD,
    });
    expect(reading.reviewApp).toBe(false);
    expect(reading.ciAsked).toBe(true);
  });

  it('answers that Bitbucket reports no CI rollup', async () => {
    const reading = await readReleaseView(opts(), estateOf(hostOf({ backend: 'bitbucket', pr: releasePr })));
    expect(reading.ciAsked).toBe(false);
  });

  it('judges plot/review against the Review app login', async () => {
    const reading = await readReleaseView(
      opts(),
      estateOf(hostOf({ writer: 'plot-review[bot]', pr: releasePr, review: review('success') })),
    );
    expect(reading.reviewApp).toBe(true);
    expect(reading.pr).toMatchObject({ plotReview: 'success', plotReviewSha: HEAD, plotReviewJudged: 'success', plotReviewCheckedSha: HEAD });
  });

  it('answers none for no PR, a closed PR and a PR on another branch', async () => {
    for (const pr of [null, { ...releasePr, state: 'MERGED' }, { ...releasePr, head: 'feature/x' }]) {
      const reading = await readReleaseView(opts(), estateOf(hostOf({ pr })));
      expect(reading.pr).toBe('none');
    }
  });

  it('answers unaskable where the host or the refs do not answer, never none', async () => {
    expect((await readReleaseView(opts(), estateOf(hostOf({ pr: 'fail' })))).pr).toBe('unaskable');
    expect((await readReleaseView(opts(), estateOf(hostOf({ writer: null, pr: releasePr })))).reviewApp).toBe('unaskable');
    const unread = await readReleaseView(opts(), estateOf(hostOf({ pr: releasePr }), refsOf('fail')));
    expect(unread).toEqual({ pr: 'unaskable', unbooked: 'unaskable', reviewApp: 'unaskable', ciAsked: true });
  });

  it('answers the unbooked release unaskable where git does not answer', async () => {
    const reading = await readReleaseView(opts(), estateOf(hostOf({ pr: releasePr })));
    expect(reading.unbooked).toBe('unaskable');
  });
});

describe('releaseViewReadingFor', () => {
  const reading: ReleaseViewReading = { pr: 'none', unbooked: 'none', reviewApp: false, ciAsked: true };

  it('reads once per bound per repository, and again after the bound or a forget', async () => {
    const o = opts();
    const estate = estateOf(hostOf({}));
    let reads = 0;
    const read = async () => {
      reads += 1;
      return reading;
    };
    await releaseViewReadingFor(o, estate, 1_000, read);
    await releaseViewReadingFor(o, estate, 1_000 + RELEASE_VIEW_READ_MS - 1, read);
    expect(reads).toBe(1);
    await releaseViewReadingFor(o, estate, 1_000 + RELEASE_VIEW_READ_MS, read);
    expect(reads).toBe(2);
    forgetReleaseView();
    await releaseViewReadingFor(o, estate, 1_000 + RELEASE_VIEW_READ_MS, read);
    expect(reads).toBe(3);
  });
});
