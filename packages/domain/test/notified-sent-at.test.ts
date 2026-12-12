import { describe, expect, it } from 'vitest';

import type { RunLogLine } from '../src/ports/run-log.ts';
import { encodeNotifiedOutcome, notifiedSentAt } from '../src/rules/notified-sent-at.ts';

const SENT = '2026-12-08T10:15:00.000Z';

const line = (outcome: string, step: RunLogLine['step'] = 'notified'): RunLogLine => ({
  plan: 'p',
  branch: 'feature/x',
  pr: '',
  head: '',
  step,
  outcome,
  at: '2026-12-08T09:00:00.000Z',
});

describe('notifiedSentAt', () => {
  it('reads the send time of a line the encoder wrote', () => {
    expect(encodeNotifiedOutcome('sent', SENT)).toBe(`sent: ${SENT}`);
    expect(notifiedSentAt(line(encodeNotifiedOutcome('sent', SENT)))).toBe(SENT);
  });

  it('reads the send time behind an unaskable or failed status', () => {
    expect(notifiedSentAt(line(encodeNotifiedOutcome('unaskable', SENT)))).toBe(SENT);
    expect(notifiedSentAt(line(encodeNotifiedOutcome('failed 2', SENT)))).toBe(SENT);
  });

  it('answers null for an old line whose outcome holds no time', () => {
    expect(notifiedSentAt(line('sent'))).toBeNull();
    expect(notifiedSentAt(line('unaskable'))).toBeNull();
    expect(notifiedSentAt(line('failed 2'))).toBeNull();
  });

  it('answers null for a payload that is not an ISO time', () => {
    expect(notifiedSentAt(line('sent: soon'))).toBeNull();
    expect(notifiedSentAt(line('sent: 2026-13-45T99:00:00.000Z'))).toBeNull();
    expect(notifiedSentAt(line('sent: '))).toBeNull();
  });

  it('answers null for a line of another step', () => {
    expect(notifiedSentAt(line(`sent: ${SENT}`, 'merge'))).toBeNull();
  });
});
