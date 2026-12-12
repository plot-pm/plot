import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { buildActions } from '../src/adapters/build/build-actions.ts';
import { shellContext } from '../src/adapters/scripts.ts';
import type { BlockingRun } from '../src/entities/build.ts';
import type { PortResult } from '../src/port-result.ts';
import { activeRunsOf, type GhRun } from '../src/rules/runs-for-sha.ts';
import { readExchangeFixtures, type ExchangeFixture } from '../test/fixtures/github-exchange-replay.ts';
import { compareField, describingAs, type Disagreement } from './compare.ts';

/**
 * Do `activeRunsOf` and `plot-host.sh runs-active` pick the same runs from one
 * recorded `gh run list` answer?
 *
 * The `github-runs-for-sha` fixtures hold the `gh run list` stdout that
 * `corpus/record-github-issues-runs.mjs` recorded. `runs-active` sends the
 * same argv as `runs-for-sha`, so a stub `gh` on `PATH` replays that stdout to
 * the script, and `activeRunsOf` reads the same stdout parsed. The pick (runs
 * of another commit whose `status` is not `completed`) is a declared duplicate
 * of the jq program in the `runs-active` arm. Neither side is authoritative: a
 * disagreement stops the branch.
 */

const ROOT = new URL('../../..', import.meta.url).pathname.replace(/\/$/, '');
const report = describingAs({ left: 'rule', right: 'shell' });

interface Read {
  readonly fixture: ExchangeFixture;
  readonly rule: readonly BlockingRun[];
  readonly shell: PortResult<readonly BlockingRun[]>;
}

let sandbox = '';
let reads: Read[] = [];

/** A stub `gh` that replays the recorded output for the recorded argv, and fails on any other argv. */
const stubGh = (dir: string, fixture: ExchangeFixture): void => {
  fixture.calls.forEach((call, i) => {
    writeFileSync(join(dir, `call-${i}.argv`), `${call.argv.join('\n')}\n`);
    writeFileSync(join(dir, `call-${i}.out`), call.stdout);
    writeFileSync(join(dir, `call-${i}.code`), String(call.code));
  });
  writeFileSync(
    join(dir, 'gh'),
    [
      '#!/usr/bin/env bash',
      `dir=${JSON.stringify(dir)}`,
      'printf \'%s\\n\' "$@" > "$dir/asked"',
      'for f in "$dir"/call-*.argv; do',
      '  if cmp -s "$f" "$dir/asked"; then b="${f%.argv}"; cat "$b.out"; exit "$(cat "$b.code")"; fi',
      'done',
      'echo "stub gh: unrecorded argv: $*" >&2',
      'exit 1',
      '',
    ].join('\n'),
  );
  chmodSync(join(dir, 'gh'), 0o755);
};

/** `plot-host.sh runs-active` answering through the stub `gh`. */
const shellRead = async (dir: string, branch: string, sha: string): Promise<PortResult<readonly BlockingRun[]>> => {
  const saved = { PATH: process.env.PATH, PLOT_HOST: process.env.PLOT_HOST, PLOT_BUDGET_OFF: process.env.PLOT_BUDGET_OFF };
  process.env.PATH = `${dir}:${saved.PATH}`;
  process.env.PLOT_HOST = 'github';
  process.env.PLOT_BUDGET_OFF = '1';
  try {
    return await buildActions(shellContext(ROOT)).blockingRuns(branch, sha);
  } finally {
    for (const [name, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
};

/** The recorded `gh run list` stdout, parsed; `[]` where the fixture holds no listing. */
const listingOf = (fixture: ExchangeFixture): GhRun[] => {
  const call = fixture.calls.find((one) => one.argv[0] === 'run' && one.argv[1] === 'list');
  return call === undefined || call.stdout.trim() === '' ? [] : (JSON.parse(call.stdout) as GhRun[]);
};

beforeAll(async () => {
  sandbox = mkdtempSync(join(tmpdir(), 'plot-runs-active-corpus-'));
  reads = [];
  for (const fixture of readExchangeFixtures('github-runs-for-sha')) {
    const dir = join(sandbox, fixture.name);
    mkdirSync(dir);
    stubGh(dir, fixture);
    const branch = fixture.branch as string;
    const sha = fixture.sha as string;
    reads.push({ fixture, rule: activeRunsOf(listingOf(fixture), sha), shell: await shellRead(dir, branch, sha) });
  }
}, 120_000);

afterAll(() => {
  if (sandbox !== '') rmSync(sandbox, { recursive: true, force: true });
});

describe('activeRunsOf agrees with plot-host.sh runs-active', () => {
  it('answers the shell side, so the comparison reads runs and not refusals', () => {
    expect(reads.length).toBeGreaterThanOrEqual(5);
    for (const { fixture, shell } of reads) expect(shell.ok, fixture.name).toBe(true);
  });

  it('picks the same runs, in the same order, field by field', () => {
    const found: Disagreement[] = [];
    for (const { fixture, rule, shell } of reads) {
      if (!shell.ok) continue;
      compareField(found, fixture.name, 'count', rule.length, shell.value.length);
      shell.value.forEach((run, i) => {
        const other = (rule[i] ?? {}) as unknown as Record<string, unknown>;
        const mine = run as unknown as Record<string, unknown>;
        for (const key of new Set([...Object.keys(mine), ...Object.keys(other)])) {
          compareField(found, `${fixture.name} [${String(i)}]`, key, other[key], mine[key]);
        }
      });
    }
    expect(found.map(report)).toEqual([]);
  });

  it('holds a listing with unconcluded runs of other commits, so the comparison is not vacuous', () => {
    const runs = reads.flatMap((r) => (r.shell.ok ? r.shell.value : []));
    expect(new Set(runs.map((run) => run.status))).toEqual(new Set(['in_progress', 'queued']));
    expect(runs.every((run) => run.id !== '')).toBe(true);
  });
});
