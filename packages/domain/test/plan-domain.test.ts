import { describe, expect, it } from 'vitest';

import { planDomain } from '../src/rules/plan-domain.ts';

/** A plan with the given `## Status` lines and `## Design` lines. */
const plan = (status: string[], design: string[]) =>
  ['# A plan', '', '## Status', '', '- **State:** Draft', ...status, '', '## Design', '', ...design, '', '## Slices', ''].join('\n');

describe('planDomain — the domain expert', () => {
  it('reads the named expert', () => {
    expect(planDomain(plan(['- **Domain expert:** Max Albrecht'], [])).expert).toBe('Max Albrecht');
  });

  it.each([
    ['an absent line', []],
    ['an empty value', ['- **Domain expert:**']],
    ['a template comment', ['- **Domain expert:** <!-- optional, the person who knows the domain -->']],
    ['a placeholder', ['- **Domain expert:** <name>']],
    ['a key quoted in inline code', ['- `Domain expert:` Max']],
  ])('reads unnamed for %s', (_, status) => {
    expect(planDomain(plan(status, [])).expert).toBe('');
  });

  it('does not read the line outside ## Status', () => {
    expect(planDomain(plan([], ['- **Domain expert:** Max'])).expert).toBe('');
  });
});

describe('planDomain — the domain examples', () => {
  it('reads a section holding one Scenario: line', () => {
    expect(planDomain(plan([], ['### Domain examples', '', 'Scenario: a refund past 30 days'])).examples).toBe(true);
  });

  it('reads a Scenario: line inside a fenced block of the section', () => {
    expect(planDomain(plan([], ['### Domain examples', '', '```gherkin', 'Scenario: a refund', '```'])).examples).toBe(true);
  });

  it('reads a section holding one table row', () => {
    expect(planDomain(plan([], ['### Domain examples', '', '| order | refund |'])).examples).toBe(true);
  });

  it('does not read a table separator row alone', () => {
    expect(planDomain(plan([], ['### Domain examples', '', '|---|---|'])).examples).toBe(false);
  });

  it('does not read a section holding prose alone', () => {
    expect(planDomain(plan([], ['### Domain examples', '', 'Refunds are hard.'])).examples).toBe(false);
  });

  it('does not read a Scenario: line in a fenced block elsewhere in ## Design', () => {
    const design = ['### Approach', '', '```gherkin', 'Scenario: a refund', '```', '', '### Domain examples', '', 'To follow.'];
    expect(planDomain(plan([], design)).examples).toBe(false);
  });

  it('does not read a heading inside a fenced block as the section', () => {
    const design = ['```markdown', '### Domain examples', '```', 'Scenario: a refund'];
    expect(planDomain(plan([], design)).examples).toBe(false);
  });

  it('does not read the section outside ## Design', () => {
    const text = `${plan([], [])}\n## Notes\n\n### Domain examples\n\nScenario: a refund\n`;
    expect(planDomain(text).examples).toBe(false);
  });

  it('ends the section at the next ### heading', () => {
    expect(planDomain(plan([], ['### Domain examples', '', '### Risks', '', 'Scenario: a refund'])).examples).toBe(false);
  });
});
