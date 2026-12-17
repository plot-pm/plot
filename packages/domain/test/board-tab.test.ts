import { describe, expect, it } from 'vitest';

import { boardTabOf, boardTabPending, boardTabWaits } from '../src/rules/board-tab.ts';

const WITH_DELIVERY = ['delivery'] as const;

describe('boardTabOf', () => {
  it.each([
    ['stories', 'discovery'],
    ['plans', 'planning'],
    ['board', 'planning'],
  ])('redirects the legacy value %s to %s', (param, tab) => {
    expect(boardTabOf(param, [])).toEqual({ tab, redirect: tab });
  });

  it('redirects the legacy value agents to delivery where the delivery extension is installed', () => {
    expect(boardTabOf('agents', WITH_DELIVERY)).toEqual({ tab: 'delivery', redirect: 'delivery' });
  });

  it.each(['agents', 'delivery'])('redirects %s to planning where no extension answers it', (param) => {
    expect(boardTabOf(param, [])).toEqual({ tab: 'planning', redirect: 'planning' });
    expect(boardTabOf(param, ['release'])).toEqual({ tab: 'planning', redirect: 'planning' });
  });

  it.each(['discovery', 'planning'])('opens the built-in value %s without a redirect', (param) => {
    expect(boardTabOf(param, [])).toEqual({ tab: param, redirect: null });
  });

  it('opens an installed extension id without a redirect', () => {
    expect(boardTabOf('delivery', WITH_DELIVERY)).toEqual({ tab: 'delivery', redirect: null });
    expect(boardTabOf('release', ['release', 'delivery'])).toEqual({ tab: 'release', redirect: null });
  });

  it('answers planning with no redirect for an uninstalled extension id', () => {
    expect(boardTabOf('release', [])).toEqual({ tab: 'planning', redirect: null });
    expect(boardTabOf('release', WITH_DELIVERY)).toEqual({ tab: 'planning', redirect: null });
  });

  it('answers planning with no redirect for an absent value', () => {
    expect(boardTabOf(null, WITH_DELIVERY)).toEqual({ tab: 'planning', redirect: null });
  });

  it('answers planning with no redirect for an unknown value', () => {
    expect(boardTabOf('nonsense', WITH_DELIVERY)).toEqual({ tab: 'planning', redirect: null });
    expect(boardTabOf('constructor', WITH_DELIVERY)).toEqual({ tab: 'planning', redirect: null });
    expect(boardTabOf('constructor', [])).toEqual({ tab: 'planning', redirect: null });
  });
});

describe('boardTabWaits', () => {
  it('does not wait for an absent value, a built-in tab, or a legacy name of one', () => {
    for (const param of [null, 'planning', 'discovery', 'stories', 'plans', 'board']) {
      expect(boardTabWaits(param)).toBe(false);
    }
  });

  it('waits for an extension id, a legacy name of one, and an unknown value', () => {
    for (const param of ['delivery', 'agents', 'release', 'constructor']) {
      expect(boardTabWaits(param)).toBe(true);
    }
  });
});

describe('boardTabPending', () => {
  it('waits for a tab that needs the extension list while the list is unread', () => {
    expect(boardTabPending('delivery', null)).toBe(true);
    expect(boardTabPending('agents', null)).toBe(true);
    expect(boardTabPending('release', null)).toBe(true);
  });

  it('waits for a tab the read list does not hold, for the render before its redirect lands', () => {
    expect(boardTabPending('delivery', [])).toBe(true);
    expect(boardTabPending('agents', ['delivery'])).toBe(true);
  });

  it('draws a tab the read list holds', () => {
    expect(boardTabPending('delivery', ['delivery'])).toBe(false);
  });

  it('draws a built-in tab and a legacy name of one with the list unread', () => {
    for (const tab of ['planning', 'discovery', 'plans', 'stories', 'board']) expect(boardTabPending(tab, null), tab).toBe(false);
  });
});
