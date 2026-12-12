import { describe, it, expect } from 'vitest';
import { bookingLeftovers, staleBookingTree, type BookingTreeReading } from '../src/rules/stale-booking.ts';

const DESK = '/repo/.worktrees';
const OWN = `${DESK}/.plot-brief-book-s.500`;
const BR = 'plot/brief-book-s';
const MAIN: BookingTreeReading = { path: '/repo', branch: 'main', isMain: true };

const tree = (path: string, branch = BR, isMain = false): BookingTreeReading => ({ path, branch, isMain });
const dead = (): boolean | null => false;

const decide = (trees: readonly BookingTreeReading[], alive: (pid: number) => boolean | null = dead, ownPath = OWN, bookbr = BR) =>
  staleBookingTree({ ownPath, bookbr, trees: [MAIN, ...trees], alive });

describe('staleBookingTree', () => {
  it('names a worktree at the caller prefix whose pid is gone', () => {
    expect(decide([tree(`${DESK}/.plot-brief-book-s.4242`)])).toBe(`${DESK}/.plot-brief-book-s.4242`);
  });

  it('keeps a worktree whose pid is alive', () => {
    expect(decide([tree(`${DESK}/.plot-brief-book-s.4242`)], () => true)).toBeNull();
  });

  it('keeps a worktree whose liveness answer failed', () => {
    expect(decide([tree(`${DESK}/.plot-brief-book-s.4242`)], () => null)).toBeNull();
  });

  it('keeps a worktree with no pid suffix', () => {
    expect(decide([tree(`${DESK}/.plot-brief-book-s`)])).toBeNull();
  });

  it('keeps a worktree with pid 0', () => {
    expect(decide([tree(`${DESK}/.plot-brief-book-s.0`)])).toBeNull();
  });

  it('keeps a worktree with a leading-zero pid', () => {
    expect(decide([tree(`${DESK}/.plot-brief-book-s.04242`)])).toBeNull();
  });

  it('keeps a worktree on another branch', () => {
    expect(decide([tree(`${DESK}/.plot-brief-book-s.4242`, 'plot/brief-book-other')])).toBeNull();
  });

  it('keeps a worktree with another prefix', () => {
    expect(decide([tree(`${DESK}/.plot-record-pr-s.4242`)])).toBeNull();
    expect(decide([tree(`${DESK}/.plot-brief-book-s-two.4242`)])).toBeNull();
  });

  it('keeps a worktree outside the desk root', () => {
    expect(decide([tree(`/elsewhere/.plot-brief-book-s.4242`)])).toBeNull();
  });

  it('keeps the main checkout', () => {
    expect(staleBookingTree({ ownPath: OWN, bookbr: BR, trees: [tree(`${DESK}/.plot-brief-book-s.4242`, BR, true)], alive: dead })).toBeNull();
  });

  it('names the release-finish shape with a tag holding dots', () => {
    const own = `${DESK}/.plot-release-finish-v1.2.3.500`;
    const left = `${DESK}/.plot-release-finish-v1.2.3.4242`;
    expect(decide([tree(left, 'plot/release-v1.2.3')], dead, own, 'plot/release-v1.2.3')).toBe(left);
    expect(bookingLeftovers(own, 'plot/release-v1.2.3', [tree(left, 'plot/release-v1.2.3')])).toEqual([{ path: left, pid: 4242 }]);
  });

  it('names nothing where the caller path carries no pid', () => {
    expect(decide([tree(`${DESK}/.plot-brief-book-s.4242`)], dead, `${DESK}/.plot-brief-book-s`)).toBeNull();
  });

  it('asks liveness only for the pid the path names', () => {
    const asked: number[] = [];
    decide([tree(`${DESK}/.plot-brief-book-s.4242`), tree(`${DESK}/.plot-other.7`)], (pid) => {
      asked.push(pid);
      return true;
    });
    expect(asked).toEqual([4242]);
  });
});
