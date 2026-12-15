import { afterEach, describe, expect, it, vi } from 'vitest';

import { readingFrom, run } from '../../src/server/entry/old-label.ts';

const LABEL_ARGS = ['pm.plot.fleetd', 'launchd', 'launchctl print gui/501/pm.plot.fleetd', '/work/plot'];

/** Runs the entry and collects what it writes to stdout and to the refusal stream. */
const ask = (text: string, argv: readonly (string | undefined)[]) => {
  let out = '';
  let err = '';
  const code = run(text, argv, (s) => (out += s), (s) => (err += s));
  return { code, out, err };
};

describe('old-label entry: readingFrom', () => {
  it('reads this, another and unknown, with or without the trailing newline', () => {
    expect(readingFrom('this /work/plot\n')).toEqual({ kind: 'this', path: '/work/plot' });
    expect(readingFrom('another /work/other')).toEqual({ kind: 'another', path: '/work/other' });
    expect(readingFrom('unknown\n')).toEqual({ kind: 'unknown' });
  });

  it('throws on a line that is none of the three', () => {
    expect(() => readingFrom('elsewhere /work/plot')).toThrow(/expected 'this <path>'/);
    expect(() => readingFrom('this')).toThrow(/expected 'this <path>'/);
  });
});

describe('old-label entry: unit-name', () => {
  it('prints the unit name for a label, with no stdin reading', () => {
    expect(ask('', ['unit-name', 'pm.plot.fleetd'])).toEqual({ code: 0, out: 'plot-fleetd\n', err: '' });
    expect(ask('', ['unit-name', 'com.plot-pm.registryd.mine'])).toEqual({ code: 0, out: 'plot-registryd-mine\n', err: '' });
  });

  it('exits 2 and prints nothing when the label is missing', () => {
    expect(ask('', ['unit-name'])).toEqual({ code: 2, out: '', err: '' });
  });
});

describe('old-label entry: run', () => {
  const stderr = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
  afterEach(() => stderr.mockClear());

  it.each([
    ['retire', 'this /work/plot\n', 'unload-and-remove'],
    ['retire', 'another /work/other\n', 'leave'],
    ['retire', 'unknown\n', 'refuse'],
    ['status', 'this /work/plot\n', 'note'],
    ['status', 'another /work/other\n', 'leave'],
  ])('%s over %j answers %s', (verb, text, word) => {
    const r = ask(text, [verb]);
    expect(r).toEqual({ code: 0, out: `${word}\n`, err: '' });
  });

  it.each([
    ['start', 'another /work/other\n', 'refuse'],
    ['start-default', 'this /work/plot\n', 'refuse'],
    ['start-default', 'another /work/other\n', 'proceed'],
    ['stop', 'this /work/plot\n', 'proceed'],
    ['stop', 'unknown\n', 'refuse'],
  ])('%s over %j answers %s', (verb, text, word) => {
    const r = ask(text, [verb, ...LABEL_ARGS]);
    expect(r.code).toBe(0);
    expect(r.out).toBe(`${word}\n`);
    if (word === 'refuse') expect(r.err).toMatch(/^plot-fleetctl: 'pm\.plot\.fleetd'/);
    else expect(r.err).toBe('');
  });

  it('serves prints the serves line and never refuses', () => {
    const r = ask('another /work/other\n', ['serves', ...LABEL_ARGS]);
    expect(r).toEqual({ code: 0, out: '  serves:  ANOTHER checkout (/work/other) — this repository is /work/plot\n', err: '' });
  });

  it.each(['start', 'start-default', 'stop', 'serves'])('%s refuses a missing argument with exit 2', (verb) => {
    const r = ask('this /work/plot\n', [verb, ...LABEL_ARGS.slice(0, 3)]);
    expect(r.code).toBe(2);
    expect(r.out).toBe('');
    expect(stderr).toHaveBeenCalledWith(expect.stringMatching(/expected <label> <platform> <read-cmd> <root>, got 3 argument/));
  });

  it('refuses a missing verb with exit 2', () => {
    const r = ask('this /work/plot\n', []);
    expect(r.code).toBe(2);
    expect(r.out).toBe('');
    expect(stderr).toHaveBeenCalledWith(expect.stringMatching(/expected the verb .*, got ''/));
  });

  it('refuses an unreadable line with exit 2', () => {
    const r = ask('elsewhere\n', ['retire']);
    expect(r.code).toBe(2);
    expect(r.out).toBe('');
  });
});
