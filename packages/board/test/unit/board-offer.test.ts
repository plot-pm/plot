import { describe, it, expect } from 'vitest';
import { BOARD_OFFER_UNASKED } from '@plot-pm/domain/rules/board-offer';
import { answered, failed, type PortResult } from '@plot-pm/domain';
import type { BoardControl } from '@plot-pm/domain/ports/board-control';
import { prerequisite, run, startedUrl } from '../../src/server/entry/board-offer.ts';

const PROBE = JSON.stringify({
  artifact: '/x/board-server.mjs',
  artifact_source: 'checkout',
  git_host: 'github',
  gh: { installed: true, auth: 'ok' },
  bb: { installed: false, auth: 'unknown' },
});
const STARTED = answered('Plot board: http://localhost:7781\n');
const TIMED_OUT = failed<string>('plot-boardctl: the board did not answer /api/board\n');
const ANOTHER = failed<string>('a board already holds port 7781 (pid 9)\n  it serves ANOTHER checkout (/elsewhere), not /here\n');
const STATUS = failed<string>('port: 7781\npidfile: none\nanswers: no\n');

/** A board that answers the probe and status as given, every start from `starts` and every port choice from `ports`, in order. */
const fake = (starts: PortResult<string>[], probe: PortResult<string> = answered(PROBE), ports: PortResult<number>[] = []) => {
  const calls: string[] = [];
  const scripts: BoardControl = {
    probe: async () => (calls.push('probe'), probe),
    start: async (port) => (calls.push(port === undefined ? 'start' : `start ${port}`), starts.shift() ?? TIMED_OUT),
    secondPort: async () => (calls.push('secondPort'), ports.shift() ?? failed<number>('no port')),
    status: async () => (calls.push('status'), STATUS),
  };
  return { scripts, calls };
};

const drive = async (argv: string[], unattended: boolean, scripts: BoardControl) => {
  const lines: string[] = [];
  const code = await run(argv, unattended, scripts, (line) => lines.push(line));
  return { code, lines };
};

describe('startedUrl', () => {
  it('reads the URL a proved start prints', () => {
    expect(startedUrl(STARTED)).toBe('http://localhost:7781');
  });

  it('reads nothing from a failed start, even one that prints a URL', () => {
    expect(startedUrl(failed('http://localhost:7781'))).toBe('');
  });

  it('reads nothing where the board on the port serves another repository', () => {
    expect(startedUrl(answered('Plot board: http://localhost:7781\n  WARNING: that is not this repository\n'))).toBe('');
  });
});

describe('prerequisite', () => {
  it('names the build where no artifact resolves', () => {
    expect(prerequisite('none')).toMatch(/pnpm build:board/);
    expect(prerequisite('')).toMatch(/pnpm build:board/);
  });

  it('names the source of a resolved artifact', () => {
    expect(prerequisite('plugin')).toBe('ready, from the plugin artifact');
  });
});

describe('run', () => {
  it('unattended: prints the PLOT-UNASKED line and runs no script, whatever the answer', async () => {
    const { scripts, calls } = fake([STARTED]);
    const got = await drive(['--answer', 'yes'], true, scripts);
    expect(got).toEqual({ code: 0, lines: [BOARD_OFFER_UNASKED] });
    expect(calls).toEqual([]);
  });

  it('no: prints the two commands and starts nothing', async () => {
    const { scripts, calls } = fake([STARTED]);
    const got = await drive(['--answer', 'no'], false, scripts);
    expect(got.code).toBe(0);
    expect(got.lines).toEqual([
      'Next, when you have work in flight:',
      '  /plot-board --start   — the local board; ready, from the checkout artifact',
      '/plot-board-setup adopts the board properly — it verifies that it serves.',
    ]);
    expect(calls).toEqual(['probe']);
  });

  it('yes: prints the URL of the first proved start', async () => {
    const { scripts, calls } = fake([STARTED]);
    const got = await drive(['--answer', 'yes'], false, scripts);
    expect(got).toEqual({ code: 0, lines: ['Artifact: checkout', 'Board: http://localhost:7781 (run 1 of 2)'] });
    expect(calls).toEqual(['probe', 'start']);
  });

  it('no answer is yes', async () => {
    const { scripts } = fake([STARTED]);
    expect((await drive([], false, scripts)).lines.at(-1)).toBe('Board: http://localhost:7781 (run 1 of 2)');
  });

  it('retries a failed start once and names the run that answered', async () => {
    const { scripts, calls } = fake([TIMED_OUT, STARTED]);
    const got = await drive(['--answer', 'yes'], false, scripts);
    expect(got.code).toBe(0);
    expect(got.lines.at(-1)).toBe('Board: http://localhost:7781 (run 2 of 2)');
    expect(calls.filter((c) => c === 'start')).toHaveLength(2);
  });

  it('broken: prints the reason, the status and the retry line after two failed starts', async () => {
    const foreign = failed<string>('a board already holds port 7781 (pid 9)\n  it did not answer /api/board, so whose it is cannot be told\n');
    const { scripts, calls } = fake([foreign, foreign]);
    const got = await drive(['--answer', 'yes'], false, scripts);
    expect(got.code).toBe(1);
    expect(got.lines).toContain('The board did not answer /api/board (run 2 of 2):');
    expect(got.lines).toContain('    it did not answer /api/board, so whose it is cannot be told');
    expect(got.lines).toContain('/plot-board --status says:');
    expect(got.lines).toContain('  answers: no');
    expect(got.lines.at(-1)).toBe('Retry: /plot-board --start');
    expect(calls).toEqual(['probe', 'start', 'start', 'status']);
  });

  it("another checkout's board: starts on the chosen port in the same attempt and names it", async () => {
    const { scripts, calls } = fake([ANOTHER, answered('Plot board: http://localhost:7790\n')], answered(PROBE), [answered(7790)]);
    const got = await drive(['--answer', 'yes'], false, scripts);
    expect(got.code).toBe(0);
    expect(got.lines.slice(1)).toEqual([
      'Board: http://localhost:7790 (run 1 of 2)',
      "Another checkout's board holds the configured port, so this board runs on port 7790.",
      'Pass --port 7790 to /plot-board --status and --stop.',
    ]);
    expect(calls).toEqual(['probe', 'start', 'secondPort', 'start 7790']);
  });

  it('a move that fails is retried as the second attempt, choosing the port again', async () => {
    const { scripts, calls } = fake(
      [ANOTHER, TIMED_OUT, ANOTHER, answered('Plot board: http://localhost:7792\n')],
      answered(PROBE),
      [answered(7791), answered(7792)],
    );
    const got = await drive(['--answer', 'yes'], false, scripts);
    expect(got.code).toBe(0);
    expect(got.lines).toContain('Board: http://localhost:7792 (run 2 of 2)');
    expect(calls).toEqual(['probe', 'start', 'secondPort', 'start 7791', 'start', 'secondPort', 'start 7792']);
  });

  it('no port to move to keeps the refusal', async () => {
    const { scripts, calls } = fake([ANOTHER, ANOTHER]);
    const got = await drive(['--answer', 'yes'], false, scripts);
    expect(got.code).toBe(1);
    expect(got.lines).toContain('    it serves ANOTHER checkout (/elsewhere), not /here');
    expect(calls).toEqual(['probe', 'start', 'secondPort', 'start', 'secondPort', 'status']);
  });

  it('names a failed sign-in with the login command, and runs none', async () => {
    const probe = JSON.stringify({ artifact_source: 'plugin', git_host: 'github', gh: { auth: 'failed' } });
    const { scripts } = fake([STARTED], answered(probe));
    const got = await drive(['--answer', 'yes'], false, scripts);
    expect(got.lines).toContain('`gh` is not signed in. Run `gh auth login` before the first host call.');
    expect(got.code).toBe(0);
  });

  it("asks about bb, not gh, on Bitbucket, and reads unknown as cannot tell", async () => {
    const probe = JSON.stringify({ artifact_source: 'npm', git_host: 'bitbucket', gh: { auth: 'failed' }, bb: { auth: 'unknown' } });
    const { scripts } = fake([STARTED], answered(probe));
    const got = await drive(['--answer', 'yes'], false, scripts);
    expect(got.lines).toContain("`bb`'s sign-in could not be read.");
    expect(got.lines.some((l) => l.includes('`gh`'))).toBe(false);
  });

  it('a probe that does not answer still starts the board', async () => {
    const { scripts } = fake([STARTED], failed('boom'));
    const got = await drive(['--answer', 'yes'], false, scripts);
    expect(got.lines[0]).toBe('The board probe did not answer; the start resolves the artifact itself.');
    expect(got.code).toBe(0);
  });

  it('refuses an unknown argument with exit 2 and runs nothing', async () => {
    const { scripts, calls } = fake([STARTED]);
    expect((await drive(['--answer', 'maybe'], false, scripts)).code).toBe(2);
    expect(calls).toEqual([]);
  });
});
