import { describe, expect, it } from 'vitest';
import { boardTabOf } from '@plot-pm/domain/rules/board-tab';
import { shownExtensions } from '../../src/app/lib/tab-renderers.ts';
import type { BoardExtensionListing } from '../../src/contract/extension.ts';

const listing: BoardExtensionListing[] = [
  { id: 'delivery', label: 'Delivery', client: false, replaces: [] },
  { id: 'time', label: 'Time', client: true, replaces: [] },
];

describe('the Delivery tab shows only where a renderer is registered', () => {
  it('keeps every listed extension where a Delivery renderer is registered', () => {
    expect(shownExtensions(listing, true)?.map((e) => e.id)).toEqual(['delivery', 'time']);
  });

  it('drops the delivery entry where none is registered, so `?tab=delivery` opens Planning', () => {
    const shown = shownExtensions(listing, false) ?? [];
    expect(shown.map((e) => e.id)).toEqual(['time']);
    expect(boardTabOf('delivery', shown.map((e) => e.id))).toEqual({ tab: 'planning', redirect: 'planning' });
  });

  it('keeps a delivery entry with a client where no Delivery renderer is registered', () => {
    const outside: BoardExtensionListing[] = [{ id: 'delivery', label: 'Delivery', client: true, replaces: [] }];
    expect(shownExtensions(outside, false)).toEqual(outside);
  });

  it('drops a delivery entry with no client where no Delivery renderer is registered', () => {
    expect(shownExtensions([{ id: 'delivery', label: 'Delivery', client: false, replaces: [] }], false)).toEqual([]);
  });

  it('answers null before the listing answers', () => {
    expect(shownExtensions(null, false)).toBeNull();
  });
});
