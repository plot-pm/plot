import { describe, expect, it } from 'vitest';

import { releaseSectionShown } from '../src/rules/release-section-shown.ts';

describe('releaseSectionShown', () => {
  it('shows the section while the listing has not been read', () => {
    expect(releaseSectionShown(null)).toEqual({ show: 'section' });
  });

  it('shows the section for an empty listing', () => {
    expect(releaseSectionShown([])).toEqual({ show: 'section' });
  });

  it('shows the section where no entry replaces release', () => {
    expect(
      releaseSectionShown([
        { id: 'delivery', label: 'Delivery' },
        { id: 'other', label: 'Other', replaces: [] },
        { id: 'third', label: 'Third', replaces: ['Release', 'releases'] },
      ]),
    ).toEqual({ show: 'section' });
  });

  it('points to the one entry that replaces release', () => {
    expect(
      releaseSectionShown([
        { id: 'other', label: 'Other' },
        { id: 'delivery', label: 'Delivery', replaces: ['release'] },
      ]),
    ).toEqual({ show: 'pointer', id: 'delivery', label: 'Delivery' });
  });

  it('points to the first owner in listing order where two replace release', () => {
    expect(
      releaseSectionShown([
        { id: 'first', label: 'First', replaces: ['release'] },
        { id: 'second', label: 'Second', replaces: ['release'] },
      ]),
    ).toEqual({ show: 'pointer', id: 'first', label: 'First' });
  });
});
