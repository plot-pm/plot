import { describe, expect, it } from 'vitest';
import { CHECKS_TAIL_LINES, failedCheck, printedCommands } from '../src/rules/local-checks-run.ts';

describe('printedCommands', () => {
  it('keeps the command lines and drops notes, the summary and blanks', () => {
    expect(printedCommands('node --test a.mjs\n# CI suites: x\n\npnpm run typecheck\nsummary: commands=2\n')).toEqual([
      'node --test a.mjs',
      'pnpm run typecheck',
    ]);
  });
});

describe('failedCheck', () => {
  it('carries the command and the last 80 lines of its output', () => {
    const output = `${Array.from({ length: 100 }, (_, i) => `line ${i + 1}`).join('\n')}\n`;
    const reading = failedCheck('pnpm test', output);
    expect(reading).toMatchObject({ passed: false, command: 'pnpm test' });
    if (reading.passed) return;
    expect(reading.tail.split('\n')).toHaveLength(CHECKS_TAIL_LINES);
    expect(reading.tail.split('\n')[0]).toBe('line 21');
    expect(reading.tail.endsWith('line 100')).toBe(true);
  });
});
