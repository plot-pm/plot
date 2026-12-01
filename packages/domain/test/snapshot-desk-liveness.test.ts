import { describe, expect, it } from 'vitest';
import { snapshotDeskStates, snapshotUnreadDesks } from '../src/rules/snapshot-desk-liveness.js';

describe('snapshotUnreadDesks', () => {
  it('names only the desks the snapshot holds no answer for, in order', () => {
    expect(snapshotUnreadDesks(['/a', '/free1', '/b', '/free2'], ['running', undefined, 'idle', undefined])).toEqual(['/free1', '/free2']);
  });

  it('answers empty where the snapshot answers every desk', () => {
    expect(snapshotUnreadDesks(['/a', '/b'], ['running', 'finished'])).toEqual([]);
    expect(snapshotUnreadDesks([], [])).toEqual([]);
  });
});

describe('snapshotDeskStates', () => {
  it('keeps the snapshot answer and fills each unread desk from the live read', () => {
    expect(snapshotDeskStates(['running', undefined, 'finished', undefined], ['none', 'running'])).toEqual(['running', 'none', 'finished', 'running']);
  });

  it('reads every unread desk unknown where the live batch answers nothing', () => {
    expect(snapshotDeskStates(['running', undefined], [])).toEqual(['running', 'unknown']);
  });

  it('reads every unread desk unknown where the live batch length mismatches', () => {
    expect(snapshotDeskStates([undefined, 'running', undefined], ['none'])).toEqual(['unknown', 'running', 'unknown']);
  });

  it('answers the snapshot unchanged where no desk is unread', () => {
    expect(snapshotDeskStates(['running', 'idle'], [])).toEqual(['running', 'idle']);
  });
});
