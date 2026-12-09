import { describe, it, expect, vi } from 'vitest';
import { run, EXIT } from '../../src/server/entry/plan-checks.js';

/** Runs the entry, capturing stdout and stderr rather than emitting them. */
const call = (argv: string[], text: string) => {
  const out: string[] = [];
  const errors: string[] = [];
  const stderr = vi.spyOn(process.stderr, 'write').mockImplementation((s) => {
    errors.push(String(s));
    return true;
  });
  try {
    const code = run(argv, text, (s) => out.push(s));
    return { code, stdout: out.join(''), stderr: errors.join('') };
  } finally {
    stderr.mockRestore();
  }
};

const PLAN = [
  '# A plan',
  '',
  '## Status',
  '',
  '- **Shape:** A — data model; a technology expert',
  '',
  '## Slices',
  '',
  '- `feature/x-one` <!-- shape: a -->',
  '- `feature/x-two`',
  '',
].join('\n');

describe('plot-plan-checks shape', () => {
  it('prints the shape as JSON and exits 0', () => {
    const { code, stdout } = call(['shape'], PLAN);
    expect(code).toBe(EXIT.ok);
    expect(JSON.parse(stdout)).toEqual({
      shape: 'A',
      shape_raw: 'A — data model; a technology expert',
      slices: [{ branch: 'feature/x-one', shape: 'A' }, { branch: 'feature/x-two' }],
    });
  });

  it('exits 0 for a plan with no shape', () => {
    const { code, stdout } = call(['shape'], '# A plan\n');
    expect(code).toBe(EXIT.ok);
    expect(JSON.parse(stdout)).toEqual({ shape: 'NONE', shape_raw: '', slices: [] });
  });

  it('exits 2 for an unknown verb or none', () => {
    expect(call(['nope'], PLAN).code).toBe(EXIT.usage);
    const none = call([], PLAN);
    expect(none.code).toBe(EXIT.usage);
    expect(none.stderr).toContain('shape');
  });
});
