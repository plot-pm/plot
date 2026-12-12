import { describe, it, expect } from 'vitest';
import { hostFixture } from '@plot-pm/domain/adapters/host/host-fixture';
import type { Pr } from '@plot-pm/domain/entities/pr';
import type { Host, HostRefusal } from '@plot-pm/domain/ports/host';
import { approveHostOf } from '../../src/server/entry/approve.ts';

const row = (number: number): Pr => ({
  number, repo: '', head: `idea/p${number}`, base: 'main', state: 'MERGED', mergedAt: '2026-11-17T10:00:00Z', mergeCommit: 'm',
  draft: false, mergeable: 'unknown', review: '', checks: 'unknown', failingChecks: [], url: '', author: '', headSha: 'h',
});

/**
 * The approve entry asks the in-process host one question, `prsOfCommit`, and
 * keeps every other call on the shell host. The merge itself runs through
 * `ctx.scripts.host(['pr-merge', …])` and never reaches either host.
 */
describe('approveHostOf', () => {
  const shell = hostFixture({ prs: [row(1)], commitPrs: { s: [row(1)] } });
  const composed = hostFixture({ prs: [row(2)], commitPrs: { s: [row(2)] } });
  const host = approveHostOf(shell, composed);

  it('answers prsOfCommit from the composed host', async () => {
    expect(await host.prsOfCommit('s')).toEqual({ ok: true, value: [row(2)] });
  });

  it('answers prList and commitStatus from the shell host', async () => {
    expect(await host.prList('merged', 100)).toEqual(await shell.prList('merged', 100));
    expect(host.prList).toBe(shell.prList);
    expect(host.commitStatus).toBe(shell.commitStatus);
  });
});

/**
 * `lastRefusal` names the reason of the call that failed: the composed host's
 * after `prsOfCommit`, the shell host's after any other call.
 */
describe('approveHostOf — lastRefusal', () => {
  const SHELL: HostRefusal = { kind: 'failed', said: 'shell: HTTP 502' };
  const COMPOSED: HostRefusal = { kind: 'throttled', said: 'composed: HTTP 429: rate limit exceeded' };
  const shell = (): Host => ({ ...hostFixture({ prs: [row(1)] }), lastRefusal: () => SHELL });
  const composed = (): Host => ({ ...hostFixture({}), lastRefusal: () => COMPOSED });

  it('gives the composed host reason after a failed prsOfCommit', async () => {
    const host = approveHostOf(shell(), composed());
    expect(await host.prsOfCommit('s')).toEqual({ ok: false, why: 'failed' });
    expect(host.lastRefusal()).toEqual(COMPOSED);
  });

  it('gives the shell reason after a later prList', async () => {
    const host = approveHostOf(shell(), composed());
    await host.prsOfCommit('s');
    await host.prList('merged', 100);
    expect(host.lastRefusal()).toEqual(SHELL);
  });

  it('gives the shell reason after a later commitStatus', async () => {
    const host = approveHostOf(shell(), composed());
    await host.prsOfCommit('s');
    await host.commitStatus({ sha: 'h', state: 'success', context: 'c', description: 'd', targetUrl: '' });
    expect(host.lastRefusal()).toEqual(SHELL);
  });

  it('gives the shell reason before any call, and no reason where the host gave none', () => {
    expect(approveHostOf(shell(), composed()).lastRefusal()).toEqual(SHELL);
    expect(approveHostOf(hostFixture({}), composed()).lastRefusal()).toBeNull();
  });
});
