import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { PlanningRepoRefusal } from '../../src/app/components/PlanningRepoRefusal.tsx';

/** An unknown Plan source shows its sentence; an older server's payload, which carries none, shows nothing. */
describe('PlanningRepoRefusal', () => {
  it('shows the clone sentence and that no plan is listed', () => {
    const html = renderToStaticMarkup(createElement(PlanningRepoRefusal, { sentence: 'Plan source ../plans is not a git clone' }));
    expect(html).toContain('data-planning-repo-refusal');
    expect(html).toContain('Plan source ../plans is not a git clone. The board lists no plan until the Plan source reads.');
  });

  it('renders nothing for a payload with no refusal', () => {
    expect(renderToStaticMarkup(createElement(PlanningRepoRefusal, {}))).toBe('');
  });
});
