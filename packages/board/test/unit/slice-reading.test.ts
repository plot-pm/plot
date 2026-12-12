import { describe, it, expect } from 'vitest';
import { planCardFacts, cardControls } from '@plot-pm/domain';
import { sliceRowReading, unrecordedPrWords } from '../../src/app/lib/agent-rows/slice-reading.ts';
import type { AgentRow } from '../../src/contract/schema.ts';

type R = Pick<AgentRow, 'branch' | 'state' | 'startability' | 'note'>;

const waiting = (branch: string, note = `waits for feature/first`): R =>
  ({ branch, state: 'waiting', startability: null, note });
const blocked = (branch: string): R =>
  ({ branch, state: 'blocked', startability: null, note: 'waits for bug/typo, which has no pull request' });
const open = (branch: string): R =>
  ({ branch, state: 'open', startability: 'start-work', note: '' });

describe('sliceRowReading', () => {
  it('reads a held waiting slice as waiting, with the branch note, tone time, no dispatch', () => {
    expect(sliceRowReading('eligible', [waiting('feature/a')])).toEqual({
      held: true, word: 'waiting', note: 'waits for feature/first', tone: 'time', dispatch: false,
    });
  });

  it('reads a held blocked slice as waiting, tone you, with the no-pull-request note', () => {
    const r = sliceRowReading('eligible', [blocked('feature/a')]);
    expect(r.word).toBe('waiting');
    expect(r.note.endsWith('which has no pull request')).toBe(true);
    expect(r.tone).toBe('you');
    expect(r.dispatch).toBe(false);
  });

  it('holds a multi-branch slice and joins the notes with "; "', () => {
    const r = sliceRowReading('eligible', [waiting('feature/a', 'waits for x'), waiting('feature/b', 'waits for y')]);
    expect(r.held).toBe(true);
    expect(r.note).toBe('waits for x; waits for y');
  });

  it('lets a blocked branch outrank a waiting one for tone only', () => {
    const r = sliceRowReading('eligible', [waiting('feature/a'), blocked('feature/b')]);
    expect(r.word).toBe('waiting');
    expect(r.tone).toBe('you');
  });

  it('does not hold an open + waiting slice: it stays eligible with a dispatch', () => {
    expect(sliceRowReading('eligible', [open('feature/a'), waiting('feature/b')])).toEqual({
      held: false, word: null, note: 'approved — nobody has taken it', tone: 'you', dispatch: true,
    });
  });

  it('leaves the blocked verdict unchanged', () => {
    expect(sliceRowReading('blocked', [waiting('feature/a')])).toEqual({
      held: false, word: null, note: 'an earlier slice has to land first', tone: 'time', dispatch: false,
    });
  });

  it('leaves the unapproved verdict unchanged', () => {
    expect(sliceRowReading('unapproved', [waiting('feature/a')])).toEqual({
      held: false, word: null, note: 'the plan needs approving first', tone: 'you', dispatch: false,
    });
  });
});

describe('unrecordedPrWords', () => {
  const factsWith = (slicePrs: { branch: string; number: number; url: string; recorded: boolean }[] | null) => planCardFacts({
    slug: 'x', title: 'X', path: 'docs/plans/2026-12-02-x.md', type: 'bug', assignee: '', state: 'approved', issues: [],
    records: { designRaw: '', approvedRaw: '', startedRaw: '', deliveredRaw: '', releasedRaw: '', supersededRaw: '' },
    status: 'approved', controls: cardControls({ state: 'approved', status: 'approved', started: true }),
    deliverable: false, rounds: null, slices: null, spike: null, prs: { value: [] }, verification: null,
    cost: null, story: null, sprint: null, notPushed: false, slicePrs,
  });

  it('renders the not-recorded words from the facts\' recorded false on the slice\'s branch', () => {
    const facts = factsWith([{ branch: 'bug/a', number: 41, url: 'u', recorded: false }]);
    expect(unrecordedPrWords(facts, ['bug/a'])).toBe('#41 not recorded in the plan');
  });

  it('says nothing for a recorded PR, a PR on another slice\'s branch, or facts that read no PR rows', () => {
    expect(unrecordedPrWords(factsWith([{ branch: 'bug/a', number: 12, url: '', recorded: true }]), ['bug/a'])).toBe('');
    expect(unrecordedPrWords(factsWith([{ branch: 'bug/b', number: 41, url: '', recorded: false }]), ['bug/a'])).toBe('');
    expect(unrecordedPrWords(factsWith(null), ['bug/a'])).toBe('');
    expect(unrecordedPrWords(null, ['bug/a'])).toBe('');
  });
});

describe('sliceRowReading — a slice of another repository', () => {
  const foreign = (branch: string): R & Pick<AgentRow, 'foreignReason'> =>
    ({ branch, state: 'foreign', startability: null, note: '', foreignReason: 'not startable here: it lives in acme/tools' });

  it('reads a slice whose every branch is foreign as foreign, with the reason as its note, and no dispatch', () => {
    expect(sliceRowReading('eligible', [foreign('feature/a')])).toEqual({
      held: false, word: 'foreign', note: 'not startable here: it lives in acme/tools', tone: null, dispatch: false,
      foreignReason: 'not startable here: it lives in acme/tools',
    });
  });

  it('reads a slice of this repository by its verdict, with no foreign reason', () => {
    const r = sliceRowReading('eligible', [open('feature/a')]);
    expect(r.dispatch).toBe(true);
    expect(r.foreignReason).toBeUndefined();
  });
});
