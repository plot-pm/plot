import { describe, it, expect } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { parallelAgentsCapText } from '@plot-pm/domain';
import { ParallelAgentsStepper } from '../../src/app/components/FleetControls.tsx';

const render = (value: number): string => renderToStaticMarkup(createElement(ParallelAgentsStepper, { value }));

describe('the parallel-agents control', () => {
  it('labels the value as a cap, with the words the domain names', () => {
    // Beside `1 free`, a bare `parallel agents 3` read as three running agents.
    const words = parallelAgentsCapText(3);
    expect(words).toEqual({ label: 'parallel agents cap', valueText: '3 agents cap' });
    const html = render(3);
    const label = /data-fleet-parallel-label[^>]*>([^<]*)</.exec(html)?.[1];
    expect(label).toBe(words.label);
    expect(html).toContain(`aria-label="${words.label}"`);
    expect(html).toContain(`aria-valuetext="${words.valueText}"`);
  });
});
