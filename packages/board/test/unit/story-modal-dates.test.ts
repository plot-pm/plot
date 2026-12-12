import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { StoryDates } from '../../src/app/components/StoryModal.tsx';
import type { StoryCard } from '../../src/contract/schema.ts';

const now = new Date('2026-10-22T12:00:00Z');

const render = (created: string, updated = ''): string =>
  renderToStaticMarkup(createElement(StoryDates, { story: { slug: 's', created, updated, author: 'jwloka' } as unknown as StoryCard, now }));

describe("StoryModal's dates read through storyDateText", () => {
  it('renders a parseable date as its age, with the stated value in the title', () => {
    const html = render('2026-10-22', '2026-10-01');
    expect(html).toContain('<span title="2026-10-22">Created: today</span>');
    expect(html).toContain('<span title="2026-10-01">Updated: 3 weeks ago</span>');
  });

  it('renders nothing for an unparseable date: no Invalid Date and no raw string', () => {
    const html = render('2026-13-45', '2026-10-22');
    expect(html).not.toContain('Invalid Date');
    expect(html).not.toContain('2026-13-45');
    expect(html).not.toContain('Created:');
    expect(html).toContain('Updated: today');
  });

  it('renders no block where neither date reads', () => {
    expect(render('2026-13-45')).toBe('');
  });
});
