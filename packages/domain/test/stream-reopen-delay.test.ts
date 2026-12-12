import { describe, it, expect } from 'vitest';
import { streamReopenDelay, STREAM_REOPEN_CAP_MS, STREAM_REOPEN_FIRST_MS } from '../src/rules/stream-reopen-delay.js';

describe('streamReopenDelay', () => {
  it('answers null for CONNECTING and OPEN at any attempt count', () => {
    for (const attempts of [0, 1, 7]) {
      expect(streamReopenDelay(0, attempts)).toBeNull();
      expect(streamReopenDelay(1, attempts)).toBeNull();
    }
  });

  it('answers a delay for CLOSED that grows and stops at the cap', () => {
    const delays = [0, 1, 2, 3, 4, 5, 6, 50].map((n) => streamReopenDelay(2, n));
    expect(delays).toEqual([2_000, 4_000, 8_000, 16_000, 30_000, 30_000, 30_000, 30_000]);
    expect(delays[0]).toBe(STREAM_REOPEN_FIRST_MS);
    expect(Math.max(...(delays as number[]))).toBe(STREAM_REOPEN_CAP_MS);
  });

  it('restarts at the first delay after a message resets the attempt count', () => {
    expect(streamReopenDelay(2, 4)).toBe(STREAM_REOPEN_CAP_MS);
    expect(streamReopenDelay(2, 0)).toBe(STREAM_REOPEN_FIRST_MS);
  });
});
