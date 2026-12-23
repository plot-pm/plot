import { describe, expect, it } from 'vitest';

import { appKeyStartLines, probeAppKeysAtStart } from '../src/workflows/app-key-start-probe.ts';

describe('appKeyStartLines', () => {
  it('logs nothing for a usable key and for an undeclared one', () => {
    expect(
      appKeyStartLines([
        { configKey: 'Merger app', reading: { read: 'usable' } },
        { configKey: 'Writer app', reading: { read: 'absent' } },
      ]),
    ).toEqual([]);
  });

  it('names the key and the path for an invalid key', () => {
    expect(
      appKeyStartLines([{ configKey: 'Review app', reading: { read: 'invalid', reason: 'cannot be read: /x/k.pem' } }]),
    ).toEqual(["App key 'Review app' is not usable: cannot be read: /x/k.pem"]);
  });

  it('logs an unread check as a check that did not answer', () => {
    const [line] = appKeyStartLines([{ configKey: 'Merger app', reading: { read: 'unread' } }]);
    expect(line).toContain('the check did not answer');
  });

  it('logs a failed probe', () => {
    const [line] = appKeyStartLines([{ configKey: 'Merger app', reading: { read: 'failed', reason: 'boom' } }]);
    expect(line).toContain('probe failed (boom)');
  });
});

describe('probeAppKeysAtStart', () => {
  it('turns a throwing reader into a line and keeps reading', () => {
    const written: string[] = [];
    probeAppKeysAtStart((key) => {
      if (key === 'Review app') throw new Error('spawn failed');
      return { read: 'usable' };
    }, (line) => written.push(line));
    expect(written).toEqual(["App key 'Review app': the start probe failed (spawn failed)"]);
  });

  it('names a thrown value that is not an Error', () => {
    const lines = probeAppKeysAtStart((key) => {
      if (key === 'Merger app') throw 'no shell';
      return { read: 'usable' };
    }, () => {});
    expect(lines).toEqual(["App key 'Merger app': the start probe failed (no shell)"]);
  });
});
