import { describe, expect, it } from 'vitest';
import { boardControlShell } from '../src/adapters/board-control/board-control-shell.ts';

type Run = { stdout: string; stderr: string; code: number };

/** A runner that records each call and answers from `replies`, keyed by script and first argument. */
const runner = (replies: Record<string, Run>) => {
  const calls: { script: string; args: readonly string[]; timeoutMs?: number }[] = [];
  return {
    calls,
    scripts: {
      awaited: async (script: string, args: readonly string[], options?: { timeoutMs?: number }) => {
        calls.push({ script, args, timeoutMs: options?.timeoutMs });
        return replies[`${script} ${args[0] ?? ''}`.trim()] ?? { stdout: '', stderr: 'no reply', code: 1 };
      },
    },
  };
};

const context = { repoRoot: '/repo', scriptDir: '/scripts' };

describe('boardControlShell', () => {
  it('answers the probe report on exit 0', async () => {
    const { scripts, calls } = runner({ 'plot-board-probe.sh': { stdout: '{"artifact_source":"plugin"}', stderr: '', code: 0 } });
    expect(await boardControlShell(context, scripts).probe()).toEqual({ ok: true, value: '{"artifact_source":"plugin"}' });
    expect(calls).toEqual([{ script: 'plot-board-probe.sh', args: [], timeoutMs: undefined }]);
  });

  it('runs the start with a bound and answers its output', async () => {
    const { scripts, calls } = runner({ 'plot-boardctl.sh --start': { stdout: 'Plot board: http://localhost:7781\n', stderr: '', code: 0 } });
    expect(await boardControlShell(context, scripts).start()).toEqual({ ok: true, value: 'Plot board: http://localhost:7781\n' });
    expect(calls[0]).toEqual({ script: 'plot-boardctl.sh', args: ['--start'], timeoutMs: 120_000 });
  });

  it('carries both streams of a refused start as the reason', async () => {
    const { scripts } = runner({ 'plot-boardctl.sh --start': { stdout: 'a board already holds port 7781', stderr: 'Ask it directly', code: 1 } });
    expect(await boardControlShell(context, scripts).start()).toEqual({
      ok: false,
      why: 'failed',
      reason: 'a board already holds port 7781\nAsk it directly',
    });
  });

  it('answers the status report, and the report as the reason where the board is down', async () => {
    const { scripts } = runner({ 'plot-boardctl.sh --status': { stdout: 'port: 7781\nanswers: no\n', stderr: '', code: 1 } });
    expect(await boardControlShell(context, scripts).status()).toEqual({ ok: false, why: 'failed', reason: 'port: 7781\nanswers: no\n' });
  });

  it('builds over the shell runner where no runner is given', () => {
    expect(Object.keys(boardControlShell(context))).toEqual(['probe', 'start', 'status']);
  });
});
