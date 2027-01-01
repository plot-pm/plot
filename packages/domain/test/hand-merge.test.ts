import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import type { Pr } from '../src/entities/pr.ts';
import type { PrHoldReading } from '../src/entities/pr-hold-person.ts';
import type { PrReviewReading } from '../src/ports/host.ts';
import type { HostAnswer } from '../src/ports/scripts.ts';
import { ciDeclarationOf, handMerge, handMergeAt, hostProtectionLine, type HandMergePorts, type HandMergeReadings } from '../src/workflows/hand-merge.ts';

const HEAD = 'a'.repeat(40);
const MOVED = 'b'.repeat(40);
const MAIN = 'c'.repeat(40);
const WRITER = 'plot-review[bot]';

/** The two fixtures the hand merge runs over: the backend word and the branch a PR comes from. */
const HOSTS = [
  { backend: 'github', head: 'feature/x' },
  { backend: 'bitbucket', head: 'feature/x' },
] as const;

const openPr = (over: Partial<Pr> = {}): Pr => ({
  number: 7, repo: '', head: 'feature/x', base: 'main', state: 'OPEN', mergedAt: null, mergeCommit: '',
  draft: false, mergeable: 'mergeable', review: '', checks: 'green', failingChecks: [],
  url: '', author: '', headSha: HEAD, checksSha: HEAD, ciChecks: 'green',
  ...over,
});

const appReview = (over: Partial<PrReviewReading> = {}, writer = WRITER): PrReviewReading => {
  const base: PrReviewReading = { sha: HEAD, state: 'success', description: '', time: '2026-12-16T10:00:00Z', bypass: false, ...over };
  return { ...base, statuses: [{ state: base.state, description: '', time: base.time, writer }] };
};

const answered = (stdout: string): HostAnswer => ({ answer: 'answered', stdout, stderr: '' });

/** What a fixture host answers; each field may be replaced per test. */
interface Fixture {
  backend: string;
  prs: Array<{ ok: true; value: Pr | null } | { ok: false; why: 'unaskable' }>;
  writer: { ok: true; value: string } | { ok: false; why: 'unaskable' };
  review: { ok: true; value: PrReviewReading } | { ok: false; why: 'unaskable' };
  hold: { ok: true; value: PrHoldReading } | { ok: false; why: 'unaskable' };
  defaultBranch: HostAnswer;
  branchChecks: HostAnswer;
  merge: HostAnswer;
  caller: 'person' | 'unattended' | 'fleetd';
  ciKey: { ok: true; value: string } | { ok: false; why: 'failed' };
  workflows: { ok: true; value: readonly string[] } | { ok: false; why: 'failed' | 'unaskable' };
}

const fixture = (backend: string, over: Partial<Fixture> = {}): Fixture => ({
  backend,
  prs: [{ ok: true, value: openPr() }],
  writer: { ok: true, value: '' },
  review: { ok: true, value: appReview() },
  hold: { ok: true, value: { kind: 'absent' } },
  defaultBranch: answered('main\n'),
  branchChecks: answered(JSON.stringify({ sha: MAIN, checks: 'green' })),
  merge: answered(''),
  caller: 'person',
  ciKey: { ok: true, value: 'github-actions' },
  workflows: { ok: true, value: ['.github/workflows/ci.yml'] },
  ...over,
});

/** The readings of a repository that declares no CI: the `CI` key empty and no workflow on the default branch. */
const NO_CI: Partial<Fixture> = { ciKey: { ok: true, value: '' }, workflows: { ok: true, value: [] } };

/** Ports over a fixture; `prs` answers in turn and its last answer repeats. */
const portsOf = (f: Fixture) => {
  const calls: string[][] = [];
  const reads: string[] = [];
  let n = 0;
  const ports = {
    host: {
      backend: async () => ({ ok: true, value: f.backend }),
      prState: async () => { reads.push('prState'); return f.prs[Math.min(n++, f.prs.length - 1)]; },
      prReview: async () => { reads.push('prReview'); return f.review; },
      reviewWriter: async () => f.writer,
      ciWorkflows: async (branch: string) => { reads.push(`ciWorkflows ${branch}`); return f.workflows; },
    },
    scripts: {
      config: async (key: string) => { reads.push(`config ${key}`); return f.ciKey; },
      hostSaid: async (args: readonly string[]) => {
        calls.push([...args]);
        if (args[0] === 'default-branch') return f.defaultBranch;
        if (args[0] === 'branch-checks') return f.branchChecks;
        return f.merge;
      },
    },
    prHold: { read: async () => f.hold },
    caller: f.caller,
  } as unknown as HandMergePorts;
  const merges = (): string[][] => calls.filter((c) => c[0] === 'pr-merge');
  return { ports, calls, reads, merges };
};

const held: PrHoldReading = { kind: 'record', record: { v: 1, pr: 7, act: 'hold', at: '2026-12-06T21:53:00Z', by: 'jwloka', reason: 'demo' } };

const made: string[] = [];
afterEach(() => {
  for (const dir of made.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

for (const { backend, head } of HOSTS) {
  describe(`handMergeAt on ${backend}`, () => {
    it('merges pinned to the sha the person read', async () => {
      const { ports, merges } = portsOf(fixture(backend));
      expect(await handMergeAt(ports, 7, HEAD)).toEqual({ merged: true, pr: 7, sha: HEAD, branch: head, gate: 'checks' });
      expect(merges()).toEqual([['pr-merge', '7', '--match-head', HEAD]]);
    });

    it('asks the host for the default branch and the checks on its head', async () => {
      const { ports, calls } = portsOf(fixture(backend));
      await handMergeAt(ports, 7, HEAD);
      expect(calls.slice(0, 2)).toEqual([['default-branch'], ['branch-checks', 'main']]);
    });

    const refusals: Array<[string, Partial<Fixture>, string]> = [
      ['an unattended caller', { caller: 'unattended' }, 'unattended'],
      ['a moved head', { prs: [{ ok: true, value: openPr({ headSha: MOVED, checksSha: MOVED }) }] }, 'head-moved'],
      ['a release PR', { prs: [{ ok: true, value: openPr({ head: 'changeset-release/main' }) }] }, 'release-pr'],
      ['a held PR', { hold: { ok: true, value: held } }, 'person-hold'],
      ['failing PR checks', { prs: [{ ok: true, value: openPr({ ciChecks: 'failing', checks: 'failing' }) }] }, 'checks-failing'],
      ['pending PR checks', { prs: [{ ok: true, value: openPr({ ciChecks: 'pending', checks: 'pending' }) }] }, 'checks-pending'],
      ['checks the host reported on another commit', { prs: [{ ok: true, value: openPr({ checksSha: MOVED }) }] }, 'unaskable'],
      ['a red default branch', { branchChecks: answered(JSON.stringify({ sha: MAIN, checks: 'failing' })) }, 'default-branch-red'],
      ['a pending default branch', { branchChecks: answered(JSON.stringify({ sha: MAIN, checks: 'pending' })) }, 'default-branch-pending'],
      ['a PR the host did not answer', { prs: [{ ok: false, why: 'unaskable' }] }, 'unaskable'],
      ['a PR the host named none', { prs: [{ ok: true, value: null }] }, 'unaskable'],
      ['a hold record that did not read', { hold: { ok: false, why: 'unaskable' } }, 'unaskable'],
    ];
    for (const [name, over, reason] of refusals) {
      it(`refuses ${name} as ${reason} and merges nothing`, async () => {
        const { ports, merges } = portsOf(fixture(backend, over));
        expect(await handMergeAt(ports, 7, HEAD)).toMatchObject({ merged: false, reason });
        expect(merges()).toEqual([]);
      });
    }

    it('refuses an unattended caller before any host read', async () => {
      const { ports, calls, reads } = portsOf(fixture(backend, { caller: 'unattended' }));
      await handMergeAt(ports, 7, HEAD);
      expect([...calls, ...reads]).toEqual([]);
    });

    it('admits a release PR where the release approval merges it', async () => {
      const { ports, merges } = portsOf(fixture(backend, { prs: [{ ok: true, value: openPr({ head: 'changeset-release/main' }) }] }));
      expect(await handMergeAt(ports, 7, HEAD, { release: true })).toMatchObject({ merged: true });
      expect(merges()).toHaveLength(1);
    });

    it('refuses unaskable where the PR carries no checks, and an empty checks list is not green', async () => {
      for (const ciChecks of ['none', 'unknown', ''] as const) {
        const pr = { ...openPr(), ciChecks, checks: ciChecks } as unknown as Pr;
        const { ports, merges } = portsOf(fixture(backend, { prs: [{ ok: true, value: pr }] }));
        expect(await handMergeAt(ports, 7, HEAD)).toMatchObject({ merged: false, reason: 'unaskable' });
        expect(merges()).toEqual([]);
      }
    });

    it('refuses unaskable where the default branch carries no checks', async () => {
      const { ports, merges } = portsOf(fixture(backend, { branchChecks: answered(JSON.stringify({ sha: MAIN, checks: 'none' })) }));
      expect(await handMergeAt(ports, 7, HEAD)).toMatchObject({ merged: false, reason: 'unaskable' });
      expect(merges()).toEqual([]);
    });

    describe('in a repository that declares no CI', () => {
      const noChecks = { ok: true as const, value: openPr({ ciChecks: 'none', checks: 'none' }) };
      const mainNone = answered(JSON.stringify({ sha: MAIN, checks: 'none' }));

      it('asks for the CI key and the workflow files on the default branch', async () => {
        const { ports, reads } = portsOf(fixture(backend, NO_CI));
        await handMergeAt(ports, 7, HEAD);
        expect(reads).toEqual(expect.arrayContaining(['config CI', 'ciWorkflows main']));
      });

      it('merges a PR with no checks over a default branch with no checks, resting on the host protection', async () => {
        const { ports, merges } = portsOf(fixture(backend, { ...NO_CI, prs: [noChecks], branchChecks: mainNone }));
        expect(await handMergeAt(ports, 7, HEAD)).toEqual({ merged: true, pr: 7, sha: HEAD, branch: head, gate: 'host-protection' });
        expect(merges()).toEqual([['pr-merge', '7', '--match-head', HEAD]]);
      });

      it('merges the PR that adds the first workflow: green on the PR, no checks on the default branch', async () => {
        const { ports, merges } = portsOf(fixture(backend, { ...NO_CI, branchChecks: mainNone }));
        expect(await handMergeAt(ports, 7, HEAD)).toMatchObject({ merged: true, gate: 'host-protection' });
        expect(merges()).toHaveLength(1);
      });

      it('merges with gate checks where both heads read green', async () => {
        const { ports } = portsOf(fixture(backend, NO_CI));
        expect(await handMergeAt(ports, 7, HEAD)).toMatchObject({ merged: true, gate: 'checks' });
      });

      const bad: Array<[string, Partial<Fixture>, string]> = [
        ['failing PR checks', { prs: [{ ok: true, value: openPr({ ciChecks: 'failing', checks: 'failing' }) }], branchChecks: mainNone }, 'checks-failing'],
        ['pending PR checks', { prs: [{ ok: true, value: openPr({ ciChecks: 'pending', checks: 'pending' }) }], branchChecks: mainNone }, 'checks-pending'],
        ['a red default branch under green PR checks', { branchChecks: answered(JSON.stringify({ sha: MAIN, checks: 'failing' })) }, 'default-branch-red'],
        ['a pending default branch under no PR checks', { prs: [noChecks], branchChecks: answered(JSON.stringify({ sha: MAIN, checks: 'pending' })) }, 'default-branch-pending'],
        ['a default branch the host did not read', { prs: [noChecks], branchChecks: { answer: 'failed', said: 'HTTP 502' } }, 'unaskable'],
      ];
      for (const [name, over, reason] of bad) {
        it(`still refuses ${name} as ${reason}`, async () => {
          const { ports, merges } = portsOf(fixture(backend, { ...NO_CI, ...over }));
          expect(await handMergeAt(ports, 7, HEAD)).toMatchObject({ merged: false, reason });
          expect(merges()).toEqual([]);
        });
      }

      it('keeps the refusal for the release approval', async () => {
        const release = { ok: true as const, value: openPr({ head: 'changeset-release/main', ciChecks: 'none', checks: 'none' }) };
        const { ports, merges, reads } = portsOf(fixture(backend, { ...NO_CI, prs: [release], branchChecks: mainNone }));
        expect(await handMergeAt(ports, 7, HEAD, { release: true })).toMatchObject({ merged: false, reason: 'unaskable' });
        expect(merges()).toEqual([]);
        expect(reads).not.toContain('config CI');
      });
    });

    describe('in a repository that declares CI or cannot tell', () => {
      const noChecks = { ok: true as const, value: openPr({ ciChecks: 'none', checks: 'none' }) };
      const mainNone = answered(JSON.stringify({ sha: MAIN, checks: 'none' }));
      const readings: Array<[string, Partial<Fixture>]> = [
        ['the CI key set and no workflow', { ciKey: { ok: true, value: 'github-actions' }, workflows: { ok: true, value: [] } }],
        ['a workflow on the default branch and no CI key', { ciKey: { ok: true, value: '' }, workflows: { ok: true, value: ['.github/workflows/ci.yml'] } }],
        ['the CI key empty and a workflow read that failed', { ciKey: { ok: true, value: '' }, workflows: { ok: false, why: 'failed' } }],
        ['the CI key empty and a host that cannot read workflows', { ciKey: { ok: true, value: '' }, workflows: { ok: false, why: 'unaskable' } }],
        ['a config read that failed and no workflow', { ciKey: { ok: false, why: 'failed' }, workflows: { ok: true, value: [] } }],
      ];
      for (const [name, over] of readings) {
        it(`refuses no checks on the PR as unaskable with ${name}`, async () => {
          const { ports, merges } = portsOf(fixture(backend, { ...over, prs: [noChecks], branchChecks: mainNone }));
          const out = await handMergeAt(ports, 7, HEAD);
          expect(out).toMatchObject({ merged: false, reason: 'unaskable' });
          expect(out.merged === false && out.detail).toContain('no checks for PR #7');
          expect(merges()).toEqual([]);
        });

        it(`refuses no checks on the default branch head as unaskable with ${name}`, async () => {
          const { ports, merges } = portsOf(fixture(backend, { ...over, branchChecks: mainNone }));
          const out = await handMergeAt(ports, 7, HEAD);
          expect(out).toMatchObject({ merged: false, reason: 'unaskable' });
          expect(out.merged === false && out.detail).toContain('no checks on the default branch head');
          expect(merges()).toEqual([]);
        });
      }
    });

    const shapes: Array<[string, Partial<Fixture>]> = [
      ['a failed default-branch read', { defaultBranch: { answer: 'failed', said: 'HTTP 502' } }],
      ['an empty default-branch answer', { defaultBranch: answered('') }],
      ['an unaskable default-branch read', { defaultBranch: { answer: 'unaskable', said: 'no host' } }],
      ['a failed checks read', { branchChecks: { answer: 'failed', said: 'HTTP 502' } }],
      ['a partial checks read', { branchChecks: { answer: 'partial', stdout: '{}', said: 'page 2 missing' } }],
      ['an empty checks answer', { branchChecks: answered('') }],
      ['a checks answer that does not parse', { branchChecks: answered('not json') }],
      ['a checks answer with no sha', { branchChecks: answered(JSON.stringify({ checks: 'green' })) }],
      ['a checks answer with an unknown word', { branchChecks: answered(JSON.stringify({ sha: MAIN, checks: 'success' })) }],
    ];
    for (const [name, over] of shapes) {
      it(`refuses ${name} as unaskable and merges nothing`, async () => {
        const { ports, merges } = portsOf(fixture(backend, over));
        expect(await handMergeAt(ports, 7, HEAD)).toMatchObject({ merged: false, reason: 'unaskable' });
        expect(merges()).toEqual([]);
      });
    }

    it('merges with no review where no Review app is configured, and asks for none', async () => {
      const { ports, reads } = portsOf(fixture(backend, { writer: { ok: true, value: '' }, review: { ok: false, why: 'unaskable' } }));
      expect(await handMergeAt(ports, 7, HEAD)).toMatchObject({ merged: true });
      expect(reads).not.toContain('prReview');
    });

    it('refuses review-not-passed where a Review app is configured and its review is absent', async () => {
      const { ports, merges } = portsOf(fixture(backend, { writer: { ok: true, value: WRITER }, review: { ok: true, value: appReview({ state: 'absent' }) } }));
      expect(await handMergeAt(ports, 7, HEAD)).toMatchObject({ merged: false, reason: 'review-not-passed' });
      expect(merges()).toEqual([]);
    });

    it('merges where the configured Review app passed the head', async () => {
      const { ports } = portsOf(fixture(backend, { writer: { ok: true, value: WRITER } }));
      expect(await handMergeAt(ports, 7, HEAD)).toMatchObject({ merged: true });
    });

    it('refuses a plot/review status from a foreign writer', async () => {
      const foreign = appReview();
      const reading = { ...foreign, statuses: [{ state: 'success', description: '', time: '2026-12-16T11:00:00Z', writer: 'someone' }, ...(foreign.statuses ?? [])] };
      const { ports, merges } = portsOf(fixture(backend, { writer: { ok: true, value: WRITER }, review: { ok: true, value: reading } }));
      expect(await handMergeAt(ports, 7, HEAD)).toMatchObject({ merged: false, reason: 'review-foreign-writer' });
      expect(merges()).toEqual([]);
    });

    it('refuses review-writer-unread where the Review app login did not resolve', async () => {
      const { ports, merges } = portsOf(fixture(backend, { writer: { ok: false, why: 'unaskable' } }));
      expect(await handMergeAt(ports, 7, HEAD)).toMatchObject({ merged: false, reason: 'review-writer-unread' });
      expect(merges()).toEqual([]);
    });

    it('refuses head-moved where the head moves between the read and the merge', async () => {
      const { ports, merges } = portsOf(fixture(backend, { prs: [{ ok: true, value: openPr() }, { ok: true, value: openPr({ headSha: MOVED }) }] }));
      expect(await handMergeAt(ports, 7, HEAD)).toMatchObject({ merged: false, reason: 'head-moved' });
      expect(merges()).toEqual([]);
    });

    it('reads a host head-moved refusal of the merge itself as head-moved', async () => {
      const { ports } = portsOf(fixture(backend, { merge: { answer: 'failed', said: 'plot-host: pr-merge: head-moved' } }));
      expect(await handMergeAt(ports, 7, HEAD)).toMatchObject({ merged: false, reason: 'head-moved' });
    });

    it('reads any other refusal of the merge as host-refused', async () => {
      const { ports } = portsOf(fixture(backend, { merge: { answer: 'failed', said: 'HTTP 405 not mergeable' } }));
      expect(await handMergeAt(ports, 7, HEAD)).toMatchObject({ merged: false, reason: 'host-refused' });
    });

    it('reads no default-branch.json: a red 3.x reading on disk changes no answer', async () => {
      const home = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-hand-merge-'));
      made.push(home);
      const state = path.join(home, '.plot', 'state');
      fs.mkdirSync(state, { recursive: true });
      const red = { v: 1, branch: 'main', headSha: MAIN, head: 'red', settled: { sha: MAIN, state: 'red' }, failingRuns: [], headSince: '2026-12-16T00:00:00Z', askedAt: '2026-12-16T00:00:00Z', at: '2026-12-16T00:00:00Z' };
      fs.writeFileSync(path.join(state, 'default-branch.json'), JSON.stringify(red));
      const cwd = process.cwd();
      process.chdir(home);
      try {
        const { ports } = portsOf(fixture(backend));
        expect(await handMergeAt(ports, 7, HEAD)).toMatchObject({ merged: true });
      } finally {
        process.chdir(cwd);
      }
    });
  });
}

describe('handMergeAt on bitbucket — the short head', () => {
  it('pins a 12-character Bitbucket head to the full sha the person read', async () => {
    const short = HEAD.slice(0, 12);
    const { ports, merges } = portsOf(fixture('bitbucket', { prs: [{ ok: true, value: openPr({ headSha: short, checksSha: short }) }] }));
    expect(await handMergeAt(ports, 7, HEAD)).toMatchObject({ merged: true });
    expect(merges()).toEqual([['pr-merge', '7', '--match-head', HEAD]]);
  });
});

/** A PR answer with the named optional fields absent, as a host that omits them answers. */
const without = (...keys: Array<'headSha' | 'checksSha' | 'ciChecks'>): Pr => {
  const pr: Record<string, unknown> = { ...openPr() };
  for (const key of keys) delete pr[key];
  return pr as unknown as Pr;
};

describe('handMergeAt — the answers a host may leave out', () => {
  it('refuses pr-not-open for a PR the host reads as merged', async () => {
    const { ports, merges } = portsOf(fixture('github', { prs: [{ ok: true, value: openPr({ state: 'MERGED' }) }] }));
    expect(await handMergeAt(ports, 7, HEAD)).toMatchObject({ merged: false, reason: 'pr-not-open' });
    expect(merges()).toEqual([]);
  });

  it('refuses unaskable where the host named no head sha', async () => {
    const { ports } = portsOf(fixture('github', { prs: [{ ok: true, value: without('headSha') }] }));
    expect(await handMergeAt(ports, 7, HEAD)).toMatchObject({ merged: false, reason: 'unaskable' });
  });

  it('names an empty read sha as none in a head-moved refusal', async () => {
    const { ports } = portsOf(fixture('github'));
    const out = await handMergeAt(ports, 7, '');
    expect(out).toMatchObject({ merged: false, reason: 'head-moved' });
    expect(out.merged === false && out.detail).toContain('the caller read none');
  });

  it('reads the PR checks where the host carries no CI-only checks and no checks sha', async () => {
    const { ports } = portsOf(fixture('github', { prs: [{ ok: true, value: without('ciChecks', 'checksSha') }] }));
    expect(await handMergeAt(ports, 7, HEAD)).toMatchObject({ merged: true });
  });

  it('merges where the backend did not answer, at the default sha floor', async () => {
    const { ports } = portsOf(fixture('github'));
    const failing = { ...ports, host: { ...ports.host, backend: async () => ({ ok: false as const, why: 'unaskable' as const }) } } as unknown as HandMergePorts;
    expect(await handMergeAt(failing, 7, HEAD)).toMatchObject({ merged: true });
  });

  it.each([
    ['gives no answer', { ok: false, why: 'unaskable' }],
    ['names no PR', { ok: true, value: null }],
    ['names no head sha', { ok: true, value: without('headSha') }],
  ] as const)('refuses unaskable where the re-read before the merge %s', async (_name, again) => {
    const { ports, merges } = portsOf(fixture('github', { prs: [{ ok: true, value: openPr() }, again] }));
    expect(await handMergeAt(ports, 7, HEAD)).toMatchObject({ merged: false, reason: 'unaskable' });
    expect(merges()).toEqual([]);
  });
});

describe('handMerge — the rule on its readings', () => {
  const readings = (over: Partial<HandMergeReadings> = {}): HandMergeReadings => ({
    caller: 'person',
    pr: openPr(),
    prHold: { kind: 'absent' },
    defaultBranch: { sha: MAIN, checks: 'green' },
    reviewWriter: '',
    ...over,
  });
  const input = { pr: 7, sha: HEAD, minHexLen: 7 };

  it('refuses an unattended caller', () => {
    expect(handMerge(readings({ caller: 'unattended' }), input)).toMatchObject({ merge: false, reason: 'unattended' });
  });

  it('reads an absent CI declaration as unaskable, never as no CI', () => {
    const none = openPr({ ciChecks: 'none', checks: 'none' });
    expect(handMerge(readings({ pr: none }), input)).toMatchObject({ merge: false, reason: 'unaskable' });
    expect(handMerge(readings({ pr: none, ci: 'undeclared' }), input)).toMatchObject({ merge: true, gate: 'host-protection' });
    expect(handMerge(readings({ pr: none, ci: 'undeclared' }), { ...input, release: true })).toMatchObject({ merge: false, reason: 'unaskable' });
  });

  it('reads a configured Review app with no review reading as unaskable, never as passed', () => {
    expect(handMerge(readings({ reviewWriter: WRITER }), input)).toMatchObject({ merge: false });
    expect(handMerge(readings({ reviewWriter: WRITER, review: 'unaskable' }), input)).toMatchObject({ merge: false });
  });
});

describe('ciDeclarationOf — the CI key and the workflow files on the default branch', () => {
  it.each([
    ['', [], 'undeclared'],
    ['  ', [], 'undeclared'],
    ['github-actions', [], 'declared'],
    ['', ['.github/workflows/ci.yml'], 'declared'],
    ['github-actions', 'unaskable', 'declared'],
    ['unaskable', ['bitbucket-pipelines.yml'], 'declared'],
    ['', 'unaskable', 'unaskable'],
    ['unaskable', [], 'unaskable'],
    ['unaskable', 'unaskable', 'unaskable'],
  ] as const)('reads key %j and workflows %j as %s', (key, workflows, expected) => {
    expect(ciDeclarationOf(key, workflows)).toBe(expected);
  });
});

describe('hostProtectionLine', () => {
  it('names the PR, the missing CI and the host protection as the gate', () => {
    const line = hostProtectionLine(4);
    expect(line).toContain('PR #4');
    expect(line).toContain('no CI declared');
    expect(line).toContain("the host's protection was the gate");
  });
});

describe('handMerge names a failed CI workflow read', () => {
  const SENTENCE = 'The CI workflow read failed: git fetch origin main did not complete.';
  const readings = (over: Partial<HandMergeReadings>): HandMergeReadings => ({
    caller: 'person',
    pr: openPr(),
    prHold: { kind: 'absent' },
    defaultBranch: { sha: MAIN, checks: 'green' },
    reviewWriter: '',
    ci: 'unaskable',
    ciUnread: 'git fetch origin main did not complete',
    ...over,
  });
  const input = { pr: 7, sha: HEAD, minHexLen: 7 };
  const detailOf = (over: Partial<HandMergeReadings>): string => {
    const verdict = handMerge(readings(over), input);
    expect(verdict).toMatchObject({ merge: false, reason: 'unaskable' });
    return verdict.merge ? '' : verdict.detail;
  };

  it('appends the reason to the refusal of a PR with no checks', () => {
    const detail = detailOf({ pr: openPr({ ciChecks: 'none', checks: 'none' }) });
    expect(detail).toContain('the host reported no checks for PR #7');
    expect(detail).toContain(SENTENCE);
  });

  it('adds no sentence where the CI declaration reads declared', () => {
    const detail = detailOf({ pr: openPr({ ciChecks: 'none', checks: 'none' }), ci: 'declared' });
    expect(detail).toBe("the host reported no checks for PR #7 ('none'). No checks are not green; nothing was merged.");
  });

  it('appends the reason where the default branch read answered with no checks', () => {
    const detail = detailOf({ defaultBranch: { sha: MAIN, checks: 'none' } });
    expect(detail).toContain('the host reported no checks on the default branch head');
    expect(detail).toContain(SENTENCE);
  });

  it('adds no sentence where the default branch read itself did not answer', () => {
    const detail = detailOf({ defaultBranch: 'unaskable' });
    expect(detail).toBe('the host reported no checks on the default branch head; nothing was merged.');
  });
});
