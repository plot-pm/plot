import { describe, expect, it } from 'vitest';

import { unrecordedSlicePrs, type SliceHeadRow } from '../src/rules/unrecorded-slice-prs.js';

const row = (over: Partial<SliceHeadRow>): SliceHeadRow => ({
  number: 41,
  head: 'bug/a',
  state: 'OPEN',
  draft: false,
  url: 'https://host/pr/41',
  ...over,
});

describe('unrecordedSlicePrs', () => {
  it('answers the OPEN row on a slice\'s branch with recorded false where the plan names no PR', () => {
    expect(unrecordedSlicePrs([{ branch: 'bug/a', recorded: [] }], [row({})])).toEqual([
      { branch: 'bug/a', number: 41, url: 'https://host/pr/41', recorded: false },
    ]);
  });

  it('answers a draft OPEN row: a draft is still an open PR', () => {
    expect(unrecordedSlicePrs([{ branch: 'bug/a', recorded: [] }], [row({ draft: true })])).toEqual([
      { branch: 'bug/a', number: 41, url: 'https://host/pr/41', recorded: false },
    ]);
  });

  it('answers the recorded PR only, and no second OPEN row on the same head', () => {
    const rows = [row({ number: 12, url: 'https://host/pr/12', state: 'MERGED' }), row({ number: 41 })];
    expect(unrecordedSlicePrs([{ branch: 'bug/a', recorded: [12] }], rows)).toEqual([
      { branch: 'bug/a', number: 12, url: 'https://host/pr/12', recorded: true },
    ]);
  });

  it('answers a recorded PR no row names with an empty url', () => {
    expect(unrecordedSlicePrs([{ branch: 'bug/a', recorded: [9] }], [])).toEqual([
      { branch: 'bug/a', number: 9, url: '', recorded: true },
    ]);
  });

  it('answers nothing for a MERGED row on the slice\'s head', () => {
    expect(unrecordedSlicePrs([{ branch: 'bug/a', recorded: [] }], [row({ state: 'MERGED' })])).toEqual([]);
  });

  it('answers nothing for a CLOSED row on the slice\'s head', () => {
    expect(unrecordedSlicePrs([{ branch: 'bug/a', recorded: [] }], [row({ state: 'CLOSED' })])).toEqual([]);
  });

  it('answers nothing where no row exists', () => {
    expect(unrecordedSlicePrs([{ branch: 'bug/a', recorded: [] }], [])).toEqual([]);
  });

  it('answers nothing for an OPEN row on another head', () => {
    expect(unrecordedSlicePrs([{ branch: 'bug/a', recorded: [] }], [row({ head: 'bug/b' })])).toEqual([]);
  });

  it('answers one PR per slice: the highest-numbered OPEN row where several share the head', () => {
    const rows = [row({ number: 41 }), row({ number: 44, url: 'https://host/pr/44' }), row({ number: 42 })];
    expect(unrecordedSlicePrs([{ branch: 'bug/a', recorded: [] }], rows)).toEqual([
      { branch: 'bug/a', number: 44, url: 'https://host/pr/44', recorded: false },
    ]);
  });

  it('answers each slice on its own, in slice order', () => {
    const rows = [row({ number: 50, head: 'bug/b', url: 'u50' }), row({ number: 41, head: 'bug/a', url: 'u41' })];
    expect(unrecordedSlicePrs([
      { branch: 'bug/a', recorded: [] },
      { branch: 'bug/b', recorded: [] },
      { branch: 'bug/c', recorded: [] },
    ], rows)).toEqual([
      { branch: 'bug/a', number: 41, url: 'u41', recorded: false },
      { branch: 'bug/b', number: 50, url: 'u50', recorded: false },
    ]);
  });

  it('answers nothing for a slice with an empty branch name, whatever rows carry an empty head', () => {
    expect(unrecordedSlicePrs([{ branch: '', recorded: [] }], [row({ head: '' })])).toEqual([]);
  });
});
