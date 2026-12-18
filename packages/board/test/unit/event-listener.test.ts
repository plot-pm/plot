import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { pageShown, pollWhileShown, type PageLike } from '../../src/app/lib/event-listener.ts';

const fakePage = (state: DocumentVisibilityState = 'visible') => {
  const listeners = new Set<() => void>();
  const page: PageLike & { set: (next: DocumentVisibilityState) => void; listeners: Set<() => void> } = {
    visibilityState: state,
    addEventListener: (_type, listener) => listeners.add(listener),
    removeEventListener: (_type, listener) => listeners.delete(listener),
    set: (next) => {
      page.visibilityState = next;
      for (const listener of [...listeners]) listener();
    },
    listeners,
  };
  return page;
};

describe('pageShown', () => {
  it('answers true for a visible page and false for a hidden one', () => {
    expect(pageShown('visible')).toBe(true);
    expect(pageShown('hidden')).toBe(false);
  });

  it('answers true where no visibility is known', () => {
    expect(pageShown(undefined)).toBe(true);
  });
});

describe('pollWhileShown', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('polls on its interval while the page is visible', () => {
    const page = fakePage();
    let polls = 0;
    pollWhileShown(page, () => (polls += 1), 30_000);
    vi.advanceTimersByTime(90_000);
    expect(polls).toBe(3);
  });

  it('clears the interval while the page is hidden and restores it when the page shows', () => {
    const page = fakePage();
    let polls = 0;
    pollWhileShown(page, () => (polls += 1), 4_000);
    vi.advanceTimersByTime(4_000);
    page.set('hidden');
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(60_000);
    expect(polls).toBe(1);
    page.set('visible');
    expect(vi.getTimerCount()).toBe(1);
    expect(polls).toBe(2);
    vi.advanceTimersByTime(4_000);
    expect(polls).toBe(3);
  });

  it('polls once on show, because the page read nothing while hidden', () => {
    const page = fakePage('hidden');
    let polls = 0;
    pollWhileShown(page, () => (polls += 1), 4_000);
    page.set('visible');
    expect(polls).toBe(1);
  });

  it('clears the interval and its listener when stopped', () => {
    const page = fakePage();
    const stop = pollWhileShown(page, () => undefined, 4_000);
    stop();
    expect(vi.getTimerCount()).toBe(0);
    expect(page.listeners.size).toBe(0);
  });

  it('runs two polls side by side and clears both on hide', () => {
    const page = fakePage();
    pollWhileShown(page, () => undefined, 30_000);
    pollWhileShown(page, () => undefined, 4_000);
    expect(vi.getTimerCount()).toBe(2);
    page.set('hidden');
    expect(vi.getTimerCount()).toBe(0);
    page.set('visible');
    expect(vi.getTimerCount()).toBe(2);
  });
});
