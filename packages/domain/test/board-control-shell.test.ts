import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { boardControlShell, listeningPorts, treeOf } from '../src/adapters/board-control/board-control-shell.ts';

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
    expect(Object.keys(boardControlShell(context))).toEqual(['probe', 'start', 'secondPort', 'status']);
  });

  it('passes the chosen port to the start', async () => {
    const { scripts, calls } = runner({ 'plot-boardctl.sh --start': { stdout: 'Plot board: http://localhost:7790\n', stderr: '', code: 0 } });
    await boardControlShell(context, scripts).start(7790);
    expect(calls[0]).toEqual({ script: 'plot-boardctl.sh', args: ['--start', '--port', '7790'], timeoutMs: 120_000 });
  });

  it("answers the port this repository's recorded board listens on", async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-second-port-'));
    try {
      fs.mkdirSync(path.join(root, '.plot', 'state'), { recursive: true });
      fs.writeFileSync(path.join(root, '.plot', 'state', 'board.pid'), '500\n');
      const asked: string[] = [];
      const run = async (command: string, args: readonly string[]) => {
        asked.push(`${command} ${args.join(' ')}`);
        if (command === 'git') return { stdout: `${root}\n`, stderr: '', code: 0 };
        if (command === 'ps') return { stdout: '  500     1\n  501   500\n  900     1\n', stderr: '', code: 0 };
        return { stdout: 'p501\nf20\nn127.0.0.1:7790\n', stderr: '', code: 0 };
      };
      const port = await boardControlShell({ repoRoot: root, scriptDir: '/scripts' }, runner({}).scripts, run).secondPort();
      expect(port).toEqual({ ok: true, value: 7790 });
      expect(asked[2]).toBe('lsof -nP -a -p 500,501 -iTCP -sTCP:LISTEN -Fn');
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it('answers a free port where no board is recorded', async () => {
    const run = async () => ({ stdout: '', stderr: 'not a repository', code: 1 });
    const port = await boardControlShell({ repoRoot: '/nonexistent-repo', scriptDir: '/scripts' }, runner({}).scripts, run).secondPort();
    expect(port.ok && port.value > 0).toBe(true);
  });
});

describe('treeOf', () => {
  it('lists the root and every descendant, and no other process', () => {
    expect(treeOf('10 1\n11 10\n12 11\n13 1\n', 10).sort()).toEqual([10, 11, 12]);
  });

  it('answers the root alone where the table names it nowhere', () => {
    expect(treeOf('', 10)).toEqual([10]);
  });
});

describe('listeningPorts', () => {
  it('reads each port once, for IPv4 and IPv6 names', () => {
    expect(listeningPorts('p501\nf20\nn127.0.0.1:7790\nf21\nn[::1]:7790\nf22\nn*:7791\n')).toEqual([7790, 7791]);
  });

  it('answers none for empty output', () => {
    expect(listeningPorts('')).toEqual([]);
  });
});
