import { describe, expect, it } from 'vitest';

import { warnOncePerPass } from '../../src/shared/warn-once.ts';

const collect = (): { lines: string[]; memo: ReturnType<typeof warnOncePerPass> } => {
  const lines: string[] = [];
  return { lines, memo: warnOncePerPass((line) => lines.push(line)) };
};

describe('warnOncePerPass', () => {
  it('prints a line again after a pass without it: fail, recover, fail prints twice', () => {
    const { lines, memo } = collect();
    memo.warn('tip unreadable');
    memo.endPass();
    memo.endPass();
    memo.warn('tip unreadable');
    memo.endPass();
    expect(lines).toEqual(['tip unreadable', 'tip unreadable']);
  });

  it('prints the same line in two passes in a row once', () => {
    const { lines, memo } = collect();
    memo.warn('tip unreadable');
    memo.endPass();
    memo.warn('tip unreadable');
    memo.endPass();
    expect(lines).toEqual(['tip unreadable']);
  });

  it('prints a default line and a base line in each of three passes as two lines', () => {
    const { lines, memo } = collect();
    for (let pass = 0; pass < 3; pass += 1) {
      memo.warn('tip unreadable');
      memo.warn('tip unreadable [base sprint/x]');
      memo.endPass();
    }
    expect(lines).toEqual(['tip unreadable', 'tip unreadable [base sprint/x]']);
  });

  it('prints a line repeated within one pass once', () => {
    const { lines, memo } = collect();
    memo.warn('a');
    memo.warn('a');
    expect(lines).toEqual(['a']);
  });
});
