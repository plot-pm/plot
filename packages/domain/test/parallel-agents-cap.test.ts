import { describe, expect, it } from 'vitest';

import { parallelAgentsCapText } from '../src/rules/parallel-agents-cap.ts';

describe('parallelAgentsCapText', () => {
  it('names the value as a cap in the label and in the value text', () => {
    expect(parallelAgentsCapText(3)).toEqual({ label: 'parallel agents cap', valueText: '3 agents cap' });
  });
});
