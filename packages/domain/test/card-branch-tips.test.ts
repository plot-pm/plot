import { describe, expect, it } from 'vitest';

import type { Containment } from '../src/ports/refs.ts';
import { cardBranchTips, divergedTips } from '../src/rules/branch-plans.ts';

const R = 'a'.repeat(40);
const L = 'b'.repeat(40);
const none = new Map<string, Containment>();

describe('cardBranchTips', () => {
  it('reads a branch only a local head carries at that head, and marks it local', () => {
    expect(cardBranchTips([], [{ branch: 'idea/x', sha: L }], none)).toEqual([{ branch: 'idea/x', sha: L, local: true }]);
  });

  it('yields one entry, at the remote tip and not local, for a local head equal to its remote', () => {
    expect(cardBranchTips([{ branch: 'idea/x', sha: R }], [{ branch: 'idea/x', sha: R }], none)).toEqual([{ branch: 'idea/x', sha: R, local: false }]);
  });

  it('reads a local head ahead of its remote at the local tip, and marks it local', () => {
    const ahead = new Map<string, Containment>([['idea/x', 'yes']]);
    expect(cardBranchTips([{ branch: 'idea/x', sha: R }], [{ branch: 'idea/x', sha: L }], ahead)).toEqual([{ branch: 'idea/x', sha: L, local: true }]);
  });

  it.each(['no', 'unknown'] as const)('reads the remote tip where the local head is not ahead (%s)', (answer) => {
    const ahead = new Map<string, Containment>([['idea/x', answer]]);
    expect(cardBranchTips([{ branch: 'idea/x', sha: R }], [{ branch: 'idea/x', sha: L }], ahead)).toEqual([{ branch: 'idea/x', sha: R, local: false }]);
  });

  it('keeps the remote listing order and appends the local-only branches', () => {
    const tips = cardBranchTips(
      [{ branch: 'idea/b', sha: R }, { branch: 'idea/a', sha: R }],
      [{ branch: 'idea/c', sha: L }, { branch: 'idea/a', sha: R }],
      none,
    );
    expect(tips.map((tip) => tip.branch)).toEqual(['idea/b', 'idea/a', 'idea/c']);
  });
});

describe('divergedTips', () => {
  it('names only the branches listed on both sides at different commits', () => {
    expect(divergedTips(
      [{ branch: 'idea/same', sha: R }, { branch: 'idea/moved', sha: R }, { branch: 'idea/remote', sha: R }],
      [{ branch: 'idea/same', sha: R }, { branch: 'idea/moved', sha: L }, { branch: 'idea/local', sha: L }],
    )).toEqual([{ branch: 'idea/moved', ancestor: R, descendant: L }]);
  });
});
