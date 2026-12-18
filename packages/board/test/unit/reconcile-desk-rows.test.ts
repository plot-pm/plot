import { describe, expect, it, vi } from 'vitest';
import { run } from '../../src/server/entry/reconcile.ts';

/** `plot-reconcile.mjs --desk-rows` is refused: no desk rule is read, so no desk row is judged. */

/** Runs the entry with the given arguments, capturing stdout and stderr. */
const ask = (stdin: string, args: readonly string[]) => {
  const out: string[] = [];
  const err = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
  const code = run(stdin, (s) => out.push(s), args);
  const stderr = err.mock.calls.map((c) => String(c[0])).join('');
  err.mockRestore();
  return { code, out, stderr };
};

describe('reconcile --desk-rows', () => {
  it('exits 2 with a reason and writes no answer', () => {
    const { code, out, stderr } = ask('/repo/.worktrees/one\tfeature/one\ttrue\n', ['--desk-rows', 'main']);
    expect(code).toBe(2);
    expect(out).toEqual([]);
    expect(stderr).toContain('--desk-rows is not answered');
  });

  it('reads stdin as one JSON request without the flag, and exits 2 on text that is not one', () => {
    const { code, out } = ask('/repo/.worktrees/one\tfeature/one\ttrue\n', []);
    expect(code).toBe(2);
    expect(out).toEqual([]);
  });
});
