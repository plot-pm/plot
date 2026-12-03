import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { answered, failed, unaskable, type PortResult } from '../src/port-result.js';
import {
  type WriteProbeReading,
  flagMissingFromPrint,
  probeRunReading,
  promptPrintsInvocation,
  stalePrintReason,
  writeProbeAnswer,
  writeProbeNeeded,
  writeProbeOutcome,
  writeProbeRefusal,
  type WriteProbeHeld,
  WRITE_PROBE_BACKOFF_MAX_MS,
  WRITE_PROBE_BACKOFF_START_MS,
  writeProbeBackoff,
  writeProbeCombined,
  writeProbeNextAt,
  writeProbeResultReading,
  writeProbeRetryNote,
  writeProbeReusable,
} from '../src/rules/write-probe.js';

const here = dirname(fileURLToPath(import.meta.url));
/** The template as shipped before #2778: its print omits `--permission-mode`. */
const oldTemplate = readFileSync(join(here, 'fixtures', 'worker-prompt-before-2778.sh'), 'utf8');
/** The template as shipped now. */
const newTemplate = readFileSync(join(here, '..', '..', '..', 'skills', 'plot', 'templates', 'worker-prompt.sh'), 'utf8');

describe('writeProbeAnswer — absent is not false', () => {
  it('refuses only on an observed no', () => {
    expect(writeProbeAnswer('no')).toBe('refuse');
  });

  it('proceeds on an observed yes', () => {
    expect(writeProbeAnswer('yes')).toBe('proceed');
  });

  it('proceeds on unanswerable, the same as yes', () => {
    // THE WHOLE POINT. A probe that could not run observed nothing, and
    // refusing on it would turn an absent harness or a timed-out run into a
    // false permission fault.
    expect(writeProbeAnswer('unanswerable')).toBe('proceed');
  });
});

describe('writeProbeRefusal — one fault, one wording', () => {
  it('names the detail it was given', () => {
    expect(writeProbeRefusal('no marker file appeared')).toContain('no marker file appeared');
  });

  it('says so when no detail was recorded, rather than printing nothing', () => {
    expect(writeProbeRefusal('')).toContain('no detail was recorded');
  });
});

describe('writeProbeNeeded — a command that starts nothing is not probed (#2778)', () => {
  it('skips an empty, blank or none Worker command', () => {
    expect(writeProbeNeeded('')).toBe(false);
    expect(writeProbeNeeded('   ')).toBe(false);
    expect(writeProbeNeeded('none')).toBe(false);
    expect(writeProbeNeeded(' none ')).toBe(false);
  });

  it('probes any other command', () => {
    expect(writeProbeNeeded('claude -p')).toBe(true);
    expect(writeProbeNeeded('skills/plot/scripts/plot-worker-loop.sh')).toBe(true);
  });
});

describe('promptPrintsInvocation — a file without a print block is never sourced', () => {
  it('finds the block in the old and the new template', () => {
    expect(promptPrintsInvocation(oldTemplate)).toBe(true);
    expect(promptPrintsInvocation(newTemplate)).toBe(true);
  });

  it('answers false for a file without the block, and for one that names it only in a comment', () => {
    expect(promptPrintsInvocation('#!/usr/bin/env bash\nclaude -p "work" --permission-mode bypassPermissions\n')).toBe(false);
    expect(promptPrintsInvocation('# PLOT_PRINT_INVOCATION is not handled here\nclaude -p "work"\n')).toBe(false);
  });
});

describe('flagMissingFromPrint — an old print is detected, a current one is not (#2778)', () => {
  /** What each template prints after the harness name when no charter is set. */
  const oldPrinted: string[] = [];
  const newPrinted = ['--permission-mode', 'bypassPermissions'];

  it('names --permission-mode for the template shipped before #2778', () => {
    expect(flagMissingFromPrint(oldTemplate, oldPrinted)).toBe('--permission-mode');
  });

  it('names nothing for the current template', () => {
    expect(flagMissingFromPrint(newTemplate, newPrinted)).toBeUndefined();
  });

  it('names nothing for a file whose code never passes the flag, even if a comment names it', () => {
    expect(flagMissingFromPrint('# --permission-mode is not used here\nclaude -p "x"\n', [])).toBeUndefined();
  });
});

describe('writeProbeOutcome — one answer for both callers', () => {
  it('refuses an observed no with the refusal text', () => {
    const outcome = writeProbeOutcome(answered('no'));
    expect(outcome.answer).toBe('refuse');
    expect(outcome.message).toMatch(/refused every write/);
  });

  it('proceeds silently on yes, unanswerable, a failed call and a plain unaskable', () => {
    const results: PortResult<WriteProbeReading>[] = [
      answered('yes'),
      answered('unanswerable'),
      failed(),
      unaskable('no prompt file to probe'),
    ];
    for (const result of results) {
      expect(writeProbeOutcome(result)).toEqual({ answer: 'proceed' });
    }
  });

  it('proceeds on a stale print and names the template refresh, not a permissions fix', () => {
    const outcome = writeProbeOutcome(unaskable(stalePrintReason('.plot/worker-prompt.sh launches with --permission-mode but its PLOT_PRINT_INVOCATION block does not print it')));
    expect(outcome.answer).toBe('proceed');
    expect(outcome.message).toContain('launches with --permission-mode');
    expect(outcome.message).toContain('skills/plot/templates/worker-prompt.sh');
    expect(outcome.message).not.toMatch(/permissions, then try again/);
  });
});

describe('probeRunReading — only a clean exit without the marker is no (#2778)', () => {
  it('answers no for exit 0 and no marker', () => {
    expect(probeRunReading({ code: 0 }, false)).toBe('no');
  });

  it('answers unanswerable for a non-zero exit, a signal or a timeout without the marker', () => {
    expect(probeRunReading({ code: 1 }, false)).toBe('unanswerable');
    expect(probeRunReading({ code: 1, interrupted: 'signal' }, false)).toBe('unanswerable');
    expect(probeRunReading({ code: 1, interrupted: 'timeout' }, false)).toBe('unanswerable');
  });

  it('answers yes whenever the marker exists', () => {
    expect(probeRunReading({ code: 0 }, true)).toBe('yes');
    expect(probeRunReading({ code: 1 }, true)).toBe('yes');
  });
});

describe('writeProbeReusable — one probe per prompt file, then a backoff', () => {
  const MIN = 60_000;
  const held = (over: Partial<WriteProbeHeld> = {}): WriteProbeHeld => ({
    reading: 'no',
    hash: 'h1',
    at: 0,
    backoffMs: WRITE_PROBE_BACKOFF_START_MS,
    ...over,
  });

  it('exports a 5 minute start and a 6 hour bound', () => {
    expect(WRITE_PROBE_BACKOFF_START_MS).toBe(5 * MIN);
    expect(WRITE_PROBE_BACKOFF_MAX_MS).toBe(6 * 60 * MIN);
  });

  it('reuses a yes at any age until the hash changes', () => {
    const yes = held({ reading: 'yes' });
    expect(writeProbeReusable(yes, 'h1', 30 * 24 * 60 * MIN)).toBe(true);
    expect(writeProbeReusable(yes, 'h2', 1)).toBe(false);
  });

  it('reuses a no inside the backoff and not after it', () => {
    expect(writeProbeReusable(held(), 'h1', 5 * MIN - 1)).toBe(true);
    expect(writeProbeReusable(held(), 'h1', 5 * MIN)).toBe(false);
  });

  it('reuses an unanswerable inside the backoff and not after it', () => {
    const u = held({ reading: 'unanswerable' });
    expect(writeProbeReusable(u, 'h1', MIN)).toBe(true);
    expect(writeProbeReusable(u, 'h1', 5 * MIN)).toBe(false);
  });

  it('reuses nothing where nothing is held, the file cannot be read, or the answer lies ahead of now', () => {
    expect(writeProbeReusable(undefined, 'h1', 0)).toBe(false);
    expect(writeProbeReusable(held(), undefined, 0)).toBe(false);
    expect(writeProbeReusable(held({ at: 10 * MIN }), 'h1', 0)).toBe(false);
  });

  it('doubles the backoff on each repeated non-yes answer and stops at the bound', () => {
    const seen: number[] = [];
    let h: WriteProbeHeld | undefined;
    for (let i = 0; i < 10; i += 1) {
      const backoffMs = writeProbeBackoff(h, 'h1', i % 2 === 0 ? 'no' : 'unanswerable');
      seen.push(backoffMs / MIN);
      h = { reading: 'no', hash: 'h1', at: 0, backoffMs };
    }
    expect(seen).toEqual([5, 10, 20, 40, 80, 160, 320, 360, 360, 360]);
  });

  it('ends the backoff at once on a changed hash and starts the next at 5 minutes', () => {
    const long = held({ backoffMs: WRITE_PROBE_BACKOFF_MAX_MS });
    expect(writeProbeReusable(long, 'h2', MIN)).toBe(false);
    expect(writeProbeBackoff(long, 'h2', 'no')).toBe(WRITE_PROBE_BACKOFF_START_MS);
  });

  it('starts at 5 minutes after a yes', () => {
    expect(writeProbeBackoff(held({ reading: 'yes', backoffMs: 80 * MIN }), 'h1', 'no')).toBe(WRITE_PROBE_BACKOFF_START_MS);
  });

  it('reads an answered result as its value and every other result as unanswerable', () => {
    expect(writeProbeResultReading(answered<WriteProbeReading>('no'))).toBe('no');
    expect(writeProbeResultReading(unaskable<WriteProbeReading>('x'))).toBe('unanswerable');
    expect(writeProbeResultReading(failed<WriteProbeReading>())).toBe('unanswerable');
  });

  it('says the next start probes again where no answer is held', () => {
    expect(writeProbeRetryNote(undefined, 0)).toBe('The next start probes again.');
  });

  it('names the next probe and the time left', () => {
    const h = held({ at: Date.UTC(2026, 11, 4, 10, 0, 0), backoffMs: 20 * MIN });
    const note = writeProbeRetryNote(writeProbeNextAt(h), h.at + 5 * MIN);
    expect(note).toContain('2026-12-04T10:20:00.000Z');
    expect(note).toContain('in 15 min');
    expect(note).toContain('editing the prompt file probes at once');
  });

  it('combines per-file results the way the port does: no wins, then the first non-yes', () => {
    const yes = answered<WriteProbeReading>('yes');
    const no = answered<WriteProbeReading>('no');
    const u = unaskable<WriteProbeReading>('x');
    expect(writeProbeCombined([yes, u, no])).toBe(no);
    expect(writeProbeCombined([yes, u])).toBe(u);
    expect(writeProbeCombined([yes, yes])).toEqual(yes);
  });
});
