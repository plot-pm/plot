import { describe, it, expect } from 'vitest';
import {
  ENDING_FILENAME,
  EndingActorSchema,
  EndingReasonSchema,
  EndingSchema,
  endedOnAReading,
  endedSpent,
  readEnding,
} from '../src/package-entry.ts';

/**
 * The record `_ended_detail` never had.
 *
 * `plot-worker-loop.sh` set it at three points and wrote it nowhere — no file,
 * no stdout — so the distinction it drew lived for one stderr line and reached
 * no reader that outlived the process. The assertion the plan makes is the one
 * this file exists to hold: **a bound expiry and a context exhaustion are
 * different endings**, because today they are the same one.
 */

/** An ending as JSON, with any field overridden — INCLUDING an invalid one. */
const ended = (over: Record<string, unknown> = {}) => JSON.stringify({
  reason: 'bound',
  actor: 'bound',
  branch: 'feature/x',
  detail: 'exceeded the 28800s bound',
  ...over,
});

describe('the ending sits beside the exit code', () => {
  it('joins the family the desk already uses', () => {
    expect(ENDING_FILENAME).toBe('.plot-worker.ending.json');
  });

  it('is one per worker, so its filename does not name a branch', () => {
    // A declaration is per BRANCH because a worker hops. An ending happens once
    // to the worker, and the branch is a field rather than the subject.
    expect(ENDING_FILENAME).not.toContain('{');
  });
});

describe('a bound expiry and a context exhaustion are different endings', () => {
  it('reads the eighteen reasons apart', () => {
    expect(EndingReasonSchema.options).toEqual([
      'bound',
      'quiet',
      'unreadable',
      'spent',
      'unstarted',
      'limited',
      'unregistered',
      'holding-work',
      'blocked',
      'checks-unanswered',
      'corrections-spent',
      'turn-limit',
      'run-limit',
      'spend-limit',
      'nothing-done',
      'permission-denied',
      'stopped',
      'free-wait-expired',
    ]);
  });

  it('parses an ending with reason permission-denied and actor agent', () => {
    const reading = readEnding(ended({ reason: 'permission-denied', actor: 'agent' }));
    expect(reading).toEqual({
      read: 'ended',
      ending: {
        reason: 'permission-denied',
        actor: 'agent',
        branch: 'feature/x',
        detail: 'exceeded the 28800s bound',
        refusedAssignment: '',
        resumeId: '',
      },
    });
  });

  it('keeps a usage limit apart from a prompt that never started', () => {
    // #1141: both are a non-zero prompt exit, and the repair differs —
    // `unstarted` asks for a prompt fix, `limited` asks for time.
    const unstarted = readEnding(ended({ reason: 'unstarted', actor: 'agent' }));
    const limited = readEnding(ended({ reason: 'limited', actor: 'agent' }));

    expect(unstarted.read).toBe('ended');
    expect(limited.read).toBe('ended');
    expect(unstarted).not.toEqual(limited);
  });

  it('keeps a spent correction budget apart from a prompt that never started', () => {
    // The shell wrote `corrections-spent` as `unstarted` until this value
    // existed, which is the same collapse #1141 named for `limited` above.
    const correctionsSpent = readEnding(ended({ reason: 'corrections-spent', actor: 'agent' }));
    const unstarted = readEnding(ended({ reason: 'unstarted', actor: 'agent' }));

    expect(correctionsSpent.read).toBe('ended');
    expect(correctionsSpent).not.toEqual(unstarted);
  });

  it('does not collapse spent into bound', () => {
    const clock = readEnding(ended({ reason: 'bound' }));
    const context = readEnding(ended({ reason: 'spent', actor: 'monitor' }));

    expect(clock.read).toBe('ended');
    expect(context.read).toBe('ended');
    // The whole point of the record: these two were indistinguishable before it.
    expect(clock).not.toEqual(context);
    expect(endedSpent(context)).toBe(true);
    expect(endedSpent(clock)).toBe(false);
  });

  it('keeps unreadable apart from bound, though both are the floor firing', () => {
    // They differ in what was known WHILE the worker ran, not in what stopped
    // it. Collapsing them claims a measurement came back empty when Plot never
    // had the reading.
    const floor = readEnding(ended({ reason: 'bound' }));
    const blind = readEnding(ended({ reason: 'unreadable' }));

    expect(floor).not.toEqual(blind);
    expect(endedOnAReading(floor)).toBe(false);
    expect(endedOnAReading(blind)).toBe(false);
  });

  it('separates a finding from a clock', () => {
    expect(endedOnAReading(readEnding(ended({ reason: 'quiet', actor: 'monitor' })))).toBe(true);
    expect(endedOnAReading(readEnding(ended({ reason: 'spent', actor: 'monitor' })))).toBe(true);
    expect(endedOnAReading(readEnding(ended({ reason: 'bound' })))).toBe(false);
    expect(endedOnAReading(readEnding(ended({ reason: 'unreadable' })))).toBe(false);
    // An exit code is a fact about a command, not a measurement of an agent —
    // and no slice ran for anything to be read about.
    expect(endedOnAReading(readEnding(ended({ reason: 'unstarted', actor: 'agent' })))).toBe(false);
  });

  it('keeps a prompt that never ran apart from every ending a watcher produced', () => {
    // The other four are the floor firing or the monitor publishing. This one
    // is the agent's own process reporting its command's exit code, which is
    // why its actor is `agent` — `EndingActorSchema`'s only unwritten value
    // until 2026-09-05, when three agents were refused
    // `Session ID … is already in use` and each sub-second exit read as a
    // completed slice.
    const unstarted = readEnding(ended({
      reason: 'unstarted',
      actor: 'agent',
      detail: 'the worker prompt exited 1 without running, on 3 attempts',
    }));

    expect(unstarted.read).toBe('ended');
    expect(unstarted).not.toEqual(readEnding(ended({ reason: 'bound' })));
    expect(unstarted).not.toEqual(readEnding(ended({ reason: 'quiet', actor: 'monitor' })));
    expect(unstarted).not.toEqual(readEnding(ended({ reason: 'unreadable' })));
    expect(endedSpent(unstarted)).toBe(false);
    // `detail` carries the whole diagnosis, which is why no actor names the
    // runtime.
    expect(unstarted.read === 'ended' && unstarted.ending.detail).toContain('without running');
  });

  it('keeps a vanished manifest apart from every other reason', () => {
    // #1101: a FREE loop whose manifest disappeared mid-wait is a reading no
    // watcher produced, same family as unstarted and limited.
    const unregistered = readEnding(ended({
      reason: 'unregistered',
      actor: 'agent',
      detail: 'the manifest named at /estate/.plot/agents/free.json is gone',
    }));

    expect(unregistered.read).toBe('ended');
    expect(unregistered).not.toEqual(readEnding(ended({ reason: 'unstarted', actor: 'agent' })));
    expect(unregistered).not.toEqual(readEnding(ended({ reason: 'limited', actor: 'agent' })));
    expect(unregistered).not.toEqual(readEnding(ended({ reason: 'bound' })));
    expect(endedSpent(unregistered)).toBe(false);
    expect(endedOnAReading(unregistered)).toBe(false);
  });

  it('keeps a desk holding unlanded work apart from every other reason', () => {
    // #1246: the loop's own desk held uncommitted changes or unpushed commits
    // after a prompt exited `ran` — no watcher fired, same family as
    // unstarted, limited and unregistered.
    const holdingWork = readEnding(ended({
      reason: 'holding-work',
      actor: 'agent',
      detail: 'uncommitted changes in 14 file(s)',
    }));

    expect(holdingWork.read).toBe('ended');
    expect(holdingWork).not.toEqual(readEnding(ended({ reason: 'unstarted', actor: 'agent' })));
    expect(holdingWork).not.toEqual(readEnding(ended({ reason: 'limited', actor: 'agent' })));
    expect(holdingWork).not.toEqual(readEnding(ended({ reason: 'unregistered', actor: 'agent' })));
    expect(holdingWork).not.toEqual(readEnding(ended({ reason: 'bound' })));
    expect(endedSpent(holdingWork)).toBe(false);
    expect(endedOnAReading(holdingWork)).toBe(false);
  });

  it('keeps a blocked agent apart from every other reason', () => {
    // The agent wrote its own PLOT-BLOCKED marker, or the loop's own retries or
    // corrections ran out while one was owed — again no watcher fired.
    const blocked = readEnding(ended({
      reason: 'blocked',
      actor: 'agent',
      detail: 'the agent wrote PLOT-BLOCKED, asking whether to use fetch or axios',
    }));

    expect(blocked.read).toBe('ended');
    expect(blocked).not.toEqual(readEnding(ended({ reason: 'unstarted', actor: 'agent' })));
    expect(blocked).not.toEqual(readEnding(ended({ reason: 'holding-work', actor: 'agent' })));
    expect(blocked).not.toEqual(readEnding(ended({ reason: 'bound' })));
    expect(endedSpent(blocked)).toBe(false);
    expect(endedOnAReading(blocked)).toBe(false);
  });

  it('keeps an unanswered CI wait apart from every other reason', () => {
    // #1199, #1255: the loop's own CI wait gave up, either on `Checks wait` or
    // on a remote tip that moved out from under the pushed commit.
    const unanswered = readEnding(ended({
      reason: 'checks-unanswered',
      actor: 'agent',
      detail: 'no-answer: no build for f743e573 by the 3600s Checks wait',
    }));

    expect(unanswered.read).toBe('ended');
    expect(unanswered).not.toEqual(readEnding(ended({ reason: 'blocked', actor: 'agent' })));
    expect(unanswered).not.toEqual(readEnding(ended({ reason: 'unregistered', actor: 'agent' })));
    expect(unanswered).not.toEqual(readEnding(ended({ reason: 'bound' })));
    expect(endedSpent(unanswered)).toBe(false);
    expect(endedOnAReading(unanswered)).toBe(false);
  });

  it('refuses a reason nobody defined', () => {
    expect(readEnding(ended({ reason: 'crashed' })).read).toBe('unreadable');
  });
});

describe('the actor is carried with the reason, and does not follow from it', () => {
  it('reads the five actors', () => {
    expect(EndingActorSchema.options).toEqual(['bound', 'monitor', 'agent', 'operator', 'supervisor']);
  });

  it('parses an ending that attributes itself to the agent, and judges it elsewhere', () => {
    // `agent` was admitted here from the start, written by nobody, and removed
    // on 2026-09-04 on that measurement. The `unstarted` writer arrived the
    // next day and it is back — for that reason ONLY, which is the pair
    // `endingIsAttributable` reads.
    //
    // THE PARSE DECIDES SHAPE AND THE TRANSITION DECIDES ATTRIBUTION, which is
    // the division this file already draws for `reason` and `actor` not
    // determining each other. `{ reason: 'bound', actor: 'agent' }` is a
    // well-formed record making a claim nothing may act on, and reporting it
    // `unreadable` would say the bytes were bad when what is wrong is what they
    // assert.
    expect(readEnding(ended({ reason: 'bound', actor: 'agent' })).read).toBe('ended');
    expect(readEnding(ended({ reason: 'unstarted', actor: 'agent' })).read).toBe('ended');
  });

  it('lets one actor end a worker for more than one reason', () => {
    // The floor ends a worker for `bound` and for `unreadable` alike.
    const first = readEnding(ended({ reason: 'bound', actor: 'bound' }));
    const second = readEnding(ended({ reason: 'unreadable', actor: 'bound' }));

    expect(first.read === 'ended' && first.ending.actor).toBe('bound');
    expect(second.read === 'ended' && second.ending.actor).toBe('bound');
    expect(first.read === 'ended' && first.ending.reason).not.toBe(
      second.read === 'ended' ? second.ending.reason : null,
    );
  });

  it('refuses an actor nobody defined', () => {
    expect(readEnding(ended({ actor: 'kernel' })).read).toBe('unreadable');
  });
});

describe('absence is not unreadability', () => {
  it('reads no file as absent', () => {
    // A SIGKILLed worker never reaches the write, and one that predates this
    // record never had it. Nobody measured anything.
    expect(readEnding(null)).toEqual({ read: 'absent' });
  });

  it('reads a file that exists and holds nothing as unreadable', () => {
    const reading = readEnding('');
    expect(reading.read).toBe('unreadable');
  });

  it('reads bytes that are not JSON as unreadable, naming why', () => {
    const reading = readEnding('{ half-written');
    expect(reading).toEqual({ read: 'unreadable', why: 'not JSON' });
  });

  it('does not report an unreadable file as absent', () => {
    // Reporting it as absent would claim nothing was written.
    expect(readEnding('{ half-written').read).not.toBe('absent');
    expect(readEnding(ended({ reason: 'nonsense' })).read).not.toBe('absent');
  });

  it('answers neither verdict for an ending it could not read', () => {
    // *Cannot answer* is not *no* — but it is not *yes* either.
    for (const text of [null, '', '{ half-written']) {
      expect(endedOnAReading(readEnding(text))).toBe(false);
      expect(endedSpent(readEnding(text))).toBe(false);
    }
  });
});

describe('what a worker knew at the time', () => {
  it('keeps the branch it held and the sentence naming the reading', () => {
    const reading = readEnding(ended({ reason: 'quiet', actor: 'monitor', detail: 'the WorkerMonitor reported idle' }));

    expect(reading).toEqual({
      read: 'ended',
      ending: {
        reason: 'quiet',
        actor: 'monitor',
        branch: 'feature/x',
        detail: 'the WorkerMonitor reported idle',
        refusedAssignment: '',
        resumeId: '',
      },
    });
  });

  it('defaults branch, detail, the refused assignment and the resume id to empty rather than refusing', () => {
    // A worker that ended before it claimed anything holds no branch, and that
    // is an absence rather than a malformed record.
    const reading = readEnding(JSON.stringify({ reason: 'bound', actor: 'bound' }));

    expect(reading).toEqual({
      read: 'ended',
      ending: { reason: 'bound', actor: 'bound', branch: '', detail: '', refusedAssignment: '', resumeId: '' },
    });
  });

  it('reads an ending written before resumeId existed as absent rather than a malformed record', () => {
    // An old blob simply never had the key; `safeParse` drops/defaults
    // missing keys per the schema's existing policy, so an `unstarted`
    // ending from before this field shipped reads `resumeId: ''` — no
    // recorded handle — rather than refusing to parse.
    const reading = readEnding(JSON.stringify({ reason: 'unstarted', actor: 'agent', branch: 'feature/x', detail: 'the prompt never started, retries spent' }));

    expect(reading).toEqual({
      read: 'ended',
      ending: {
        reason: 'unstarted',
        actor: 'agent',
        branch: 'feature/x',
        detail: 'the prompt never started, retries spent',
        refusedAssignment: '',
        resumeId: '',
      },
    });
  });

  it('refuses a record naming no reason, and one naming no actor', () => {
    expect(readEnding(JSON.stringify({ actor: 'bound' })).read).toBe('unreadable');
    expect(readEnding(JSON.stringify({ reason: 'bound' })).read).toBe('unreadable');
  });

  it('drops a key it does not know rather than refusing the record', () => {
    // A newer worker writing a field this parse does not know has not written a
    // broken record.
    const reading = readEnding(ended({ machineAtDeath: 'laptop-1' }));

    expect(reading.read).toBe('ended');
    expect(reading.read === 'ended' && reading.ending).not.toHaveProperty('machineAtDeath');
  });

  it('parses the schema directly to the same shape', () => {
    expect(EndingSchema.parse({ reason: 'spent', actor: 'monitor' })).toEqual({
      reason: 'spent',
      actor: 'monitor',
      branch: '',
      detail: '',
      refusedAssignment: '',
      resumeId: '',
    });
  });

  it('carries the resume id an unstarted ending records', () => {
    const reading = readEnding(ended({ reason: 'unstarted', actor: 'agent', resumeId: 'abc-123' }));

    expect(reading.read === 'ended' && reading.ending.resumeId).toBe('abc-123');
  });

  it('reads the assignment a take-up refused, beside the desk\'s own branch', () => {
    const reading = readEnding(ended({ reason: 'holding-work', actor: 'agent', branch: 'infra/prior', refusedAssignment: 'infra/x' }));
    expect(reading.read === 'ended' && reading.ending).toMatchObject({ branch: 'infra/prior', refusedAssignment: 'infra/x' });
  });
});

describe('a quiet ending carries the idle verdict inputs', () => {
  const inputs = { logBytes: 120, logMtimeMs: 1_700_000_000_000, log: 'idle', cpuRead: true, cpuDeltaCentis: 0 };

  it('reads the inputs back from the record', () => {
    const reading = readEnding(ended({ reason: 'quiet', actor: 'monitor', idle: inputs }));
    expect(reading).toEqual({ read: 'ended', ending: expect.objectContaining({ reason: 'quiet', idle: inputs }) });
  });

  it('reads a record without them as having none', () => {
    const reading = readEnding(ended());
    expect(reading.read === 'ended' && 'idle' in reading.ending).toBe(false);
  });

  it('refuses inputs of the wrong shape', () => {
    expect(readEnding(ended({ idle: { ...inputs, log: 'busy' } })).read).toBe('unreadable');
  });
});
