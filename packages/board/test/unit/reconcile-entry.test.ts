import { describe, expect, it, vi } from 'vitest';
import { run } from '../../src/server/entry/reconcile.ts';

/** Runs the entry with the given arguments, capturing stdout, stderr and the exit code. */
const ask = (stdin: string, args: readonly string[]) => {
  const out: string[] = [];
  const err = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
  const code = run(stdin, (s) => out.push(s), args);
  const stderr = err.mock.calls.map((c) => String(c[0])).join('');
  err.mockRestore();
  return { code, out, stderr };
};

const request = JSON.stringify({ readings: { plans: [], sprints: [] }, scope: { kind: 'workspace' } });

describe('plot-reconcile.mjs', () => {
  it('answers the same request the same way whatever argument follows it', () => {
    const plain = ask(request, []);
    expect(plain.code).toBe(0);
    for (const args of [['--desk-rows', 'main'], ['--anything']]) {
      expect(ask(request, args)).toEqual(plain);
    }
  });

  it('exits 2 on stdin that is not one JSON request, with or without an argument', () => {
    for (const args of [[], ['--desk-rows', 'main']]) {
      const { code, out, stderr } = ask('/repo/.worktrees/one\tfeature/one\ttrue\n', args);
      expect(code).toBe(2);
      expect(out).toEqual([]);
      expect(stderr).not.toContain('not answered');
    }
  });
});
