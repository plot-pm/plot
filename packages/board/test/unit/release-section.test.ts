// The Planning tab's Release section renders from its own reading, with no fleet payload at all.
import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { RELEASE_VIEW_UNREAD, releaseViewOf, type ReleaseViewReading } from '@plot-pm/domain/rules/release-view';
import { ReleaseSection } from '../../src/app/components/ReleaseSection.tsx';

const HEAD = 'abcdef0123456789';
const passkey = { registered: true, credentialId: 'cred', port: 7777 };

const reading: ReleaseViewReading = {
  pr: { number: 42, head: 'changeset-release/main', url: 'https://example.test/pr/42', headSha: HEAD, ciChecks: 'green', checksSha: HEAD },
  unbooked: { version: 'v1.2.3', plans: ['a-plan'], sprintOpen: null, sprintHeld: null },
  reviewApp: false,
  ciAsked: true,
};

const render = (initial: ReleaseViewReading | null, key = passkey) =>
  renderToStaticMarkup(createElement(ReleaseSection, { passkey: key, initial }));

/** The text a reader sees: the markup without its closed (`hidden`) tooltips, its tags and their attributes. */
const textOf = (html: string): string =>
  html.replace(/<span[^>]*role="tooltip"[^>]*hidden=""[^>]*>[^<]*<\/span>/g, '').replace(/<[^>]*>/g, '\n');

const count = (text: string, part: string): number => text.split(part).length - 1;

const line = (id: 'pr' | 'unbooked'): string => `data-testid="release-section-${id}"`;

describe('ReleaseSection', () => {
  it('renders the release PR, the unbooked release and two actions with no fleet payload', () => {
    const html = render(reading);
    const view = releaseViewOf(reading, passkey, undefined);
    expect(html).toContain('data-testid="release-section"');
    expect(html).toContain('#42');
    expect(html).toContain('no Review app configured');
    expect(html).toContain(view.unbooked.state === 'owed' ? view.unbooked.status : '');
    expect(html).toMatch(/<button[^>]*data-testid="release-section-approve"[^>]*>Approve release<\/button>/);
    expect(html).not.toMatch(/<button[^>]*data-testid="release-section-approve"[^>]*aria-disabled="true"/);
    expect(html).toMatch(/<button[^>]*data-testid="release-section-finish"[^>]*>Book as Released<\/button>/);
    expect(html).not.toContain('plot-ask.mjs');
    expect(html).not.toContain('Merge by hand');
  });

  it('shows every control disabled with its reason as title and caption while the reading is unread', () => {
    const html = render(null);
    expect(html).toMatch(/<button[^>]*data-testid="release-section-approve"[^>]*aria-disabled="true"[^>]*>Approve release/);
    expect(html).toMatch(/<button[^>]*data-testid="release-section-finish"[^>]*aria-disabled="true"[^>]*>Book as Released/);
    expect(html).toContain(`title="${RELEASE_VIEW_UNREAD}"`);
    expect(html).toContain(`data-testid="release-section-approve-reason" class="min-w-0 max-w-full break-words text-xs text-slate-500 dark:text-slate-400">${RELEASE_VIEW_UNREAD}`);
    expect(html).not.toContain('no release PR is open');
    expect(html).not.toContain('nothing is owed');
  });

  it('names an unaskable host and git, never no release', () => {
    const html = render({ pr: 'unaskable', unbooked: 'unaskable', reviewApp: 'unaskable', ciAsked: true });
    expect(html).toContain('the host did not answer for the release PR');
    expect(html).toContain('the board could not read the release tag, sprints, plans or changesets');
    expect(html).not.toContain('no release PR is open');
  });

  it('disables approve where no passkey is registered, and still offers Book as Released', () => {
    const html = render(reading, { registered: false, port: 7777 } as typeof passkey);
    expect(html).toMatch(/<button[^>]*data-testid="release-section-approve"[^>]*aria-disabled="true"/);
    expect(html).not.toMatch(/<button[^>]*data-testid="release-section-finish"[^>]*aria-disabled="true"/);
  });

  it('renders no PR line where no release PR is open, and says so once, in the approve caption', () => {
    const html = render({ ...reading, pr: 'none' });
    expect(html).not.toContain(line('pr'));
    expect(html).toContain(line('unbooked'));
    expect(count(textOf(html), 'no release PR is open')).toBe(1);
    expect(html).toMatch(/data-testid="release-section-approve-reason"[^>]*>no release PR is open</);
  });

  it('renders no unbooked line where nothing is owed, and says so once, in the Book as Released caption', () => {
    const html = render({ ...reading, unbooked: 'none' });
    expect(html).not.toContain(line('unbooked'));
    expect(html).toContain(line('pr'));
    expect(count(textOf(html), 'nothing is owed')).toBe(1);
    expect(html).toMatch(/data-testid="release-section-finish-reason"[^>]*>nothing is owed</);
  });

  it('keeps both lines where the release is open and owed, unread or unaskable', () => {
    const unaskable: ReleaseViewReading = { ...reading, pr: 'unaskable', unbooked: 'unaskable' };
    for (const initial of [reading, null, unaskable]) {
      const html = render(initial);
      const view = releaseViewOf(initial, passkey, undefined);
      const pr = view.pr.state === 'open' ? `#${view.pr.number}` : view.approve.reason;
      const unbooked = view.unbooked.state === 'owed' ? view.unbooked.status : view.finish.reason;
      expect(html.split(line('pr'))[1]?.split('</p>')[0]).toContain(pr);
      expect(html.split(line('unbooked'))[1]?.split('</p>')[0]).toContain(unbooked);
    }
  });
});
