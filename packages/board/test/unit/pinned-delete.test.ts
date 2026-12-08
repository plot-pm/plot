import { describe, expect, it } from 'vitest';
import { answered, failed } from '@plot-pm/domain';
import type { RemoteHeadAnswer } from '@plot-pm/domain/ports/refs';
import { run, type PinnedDeletePorts } from '../../src/server/entry/pinned-delete.js';

const TIP = 'a'.repeat(40);
const MOVED = 'b'.repeat(40);
const PIN = `refs/plot/reaped/bug/x/${TIP}`;

/**
 * Ports that record each delete and each dropped tracking ref. `readBack` is
 * what the pin resolves to (`null` fails the read), `held` is the one remote
 * reading, `tracking` is what `refs/remotes/origin/<branch>` resolves to after
 * it, and `throws` names the port call that throws.
 */
const portsWith = (opts: {
  pin: boolean;
  delete: boolean;
  readBack?: string | null;
  held?: RemoteHeadAnswer;
  tracking?: string;
  reason?: string;
  throws?: 'pin' | 'delete' | 'fetch';
}) => {
  const deletes: string[] = [];
  const dropped: string[] = [];
  const ports: PinnedDeletePorts = {
    pinnedTips: {
      pin: async (branch, sha) => {
        if (opts.throws === 'pin') throw new Error('spawn git ENOENT');
        return opts.pin ? answered(`refs/plot/reaped/${branch}/${sha}`) : failed<string>();
      },
    },
    trees: {
      deleteRemoteBranch: async (branch, tip) => {
        if (opts.throws === 'delete') throw new Error('spawn git ENOENT');
        deletes.push(`${branch}@${tip}`);
        return opts.delete ? answered(undefined) : failed<void>(opts.reason);
      },
      dropRemoteTracking: async (branch) => {
        dropped.push(branch);
        return answered(undefined);
      },
    },
    refs: {
      fetchRemoteHead: async () => {
        if (opts.throws === 'fetch') throw new Error('spawn git ENOENT');
        return answered<RemoteHeadAnswer>(opts.held ?? 'present');
      },
      resolve: async (ref) => {
        if (ref.startsWith('refs/remotes/')) return answered(opts.tracking ?? TIP);
        const back = opts.readBack === undefined ? TIP : opts.readBack;
        return back === null ? failed<string>() : answered(back);
      },
    },
  };
  return { ports, deletes, dropped };
};

/** Runs the entry, capturing both streams. */
const ask = async (argv: readonly string[], ports: PinnedDeletePorts) => {
  const out: string[] = [];
  const err: string[] = [];
  const code = await run(argv, '/nowhere', ports, (s) => out.push(s), (s) => err.push(s));
  return { code, stdout: out.join(''), stderr: err.join('') };
};

describe('plot-pinned-delete pins before it deletes', () => {
  it('a failed pin calls no deleteRemoteBranch and exits 3', async () => {
    const { ports, deletes } = portsWith({ pin: false, delete: true });
    const res = await ask(['bug/x', TIP], ports);
    expect(res.code).toBe(3);
    expect(deletes).toEqual([]);
    expect(res.stderr).toBe(`could not pin ${TIP} — nothing was deleted\n`);
  });

  it('a refused lease exits 4 and names the old and the new tip, read from the one remote reading', async () => {
    const { ports, deletes } = portsWith({ pin: true, delete: false, held: 'present', tracking: MOVED });
    const res = await ask(['bug/x', TIP], ports);
    expect(res.code).toBe(4);
    expect(res.stdout).toBe('');
    expect(deletes).toEqual([`bug/x@${TIP}`]);
    expect(res.stderr).toBe(`origin/bug/x moved since the read (${TIP} → ${MOVED}); nothing was deleted\n`);
  });

  it('a pin that cannot be read back exits 3 with its own line, prints no ref and deletes nothing', async () => {
    const { ports, deletes } = portsWith({ pin: true, delete: true, readBack: null });
    const res = await ask(['bug/x', TIP], ports);
    expect(res).toEqual({ code: 3, stdout: '', stderr: `could not read ${PIN} back — nothing was deleted\n` });
    expect(deletes).toEqual([]);
  });

  it('a pin that reads back as another sha exits 3, prints no ref and deletes nothing', async () => {
    const { ports, deletes } = portsWith({ pin: true, delete: true, readBack: MOVED });
    const res = await ask(['bug/x', TIP], ports);
    expect(res).toEqual({ code: 3, stdout: '', stderr: `${PIN} reads back as ${MOVED}, not ${TIP} — nothing was deleted\n` });
    expect(deletes).toEqual([]);
  });

  it('a failed delete with the remote branch absent exits 0, says gone, and drops the tracking ref', async () => {
    const { ports, dropped } = portsWith({ pin: true, delete: false, held: 'absent', reason: 'HTTP 503' });
    const res = await ask(['bug/x', TIP], ports);
    expect(res).toEqual({ code: 0, stdout: `gone ${PIN}\n`, stderr: '' });
    expect(dropped).toEqual(['bug/x']);
  });

  it('a failed delete with the remote branch present exits 1, prints the reason and the verified pin', async () => {
    const reason = 'error: failed to push some refs';
    const { ports, dropped } = portsWith({ pin: true, delete: false, held: 'present', reason });
    const res = await ask(['bug/x', TIP], ports);
    expect(res).toEqual({ code: 1, stdout: `pinned ${PIN}\n`, stderr: `could not delete origin/bug/x: ${reason}\n` });
    expect(dropped).toEqual([]);
  });

  it('a failed delete with the remote read unknown exits 1 and still prints the verified pin', async () => {
    const { ports } = portsWith({ pin: true, delete: false, held: 'unknown', reason: 'timeout' });
    const res = await ask(['bug/x', TIP], ports);
    expect(res).toEqual({
      code: 1,
      stdout: `pinned ${PIN}\n`,
      stderr: 'could not delete origin/bug/x: timeout; the remote could not be read\n',
    });
  });

  it('a throw after the pin read back exits 5, never 1, and prints the pinned ref', async () => {
    for (const throws of ['delete', 'fetch'] as const) {
      const { ports } = portsWith({ pin: true, delete: false, throws });
      const res = await ask(['bug/x', TIP], ports);
      expect(res).toEqual({
        code: 5,
        stdout: `pinned ${PIN}\n`,
        stderr: 'plot-pinned-delete: threw: spawn git ENOENT — whether origin/bug/x still exists is not known\n',
      });
    }
  });

  it('a throw before the pin exits 5 and prints no ref', async () => {
    const { ports, deletes } = portsWith({ pin: true, delete: true, throws: 'pin' });
    const res = await ask(['bug/x', TIP], ports);
    expect(res).toEqual({
      code: 5,
      stdout: '',
      stderr: 'plot-pinned-delete: threw: spawn git ENOENT — whether origin/bug/x still exists is not known\n',
    });
    expect(deletes).toEqual([]);
  });

  it('a landed delete says deleted, prints the pinned ref and exits 0', async () => {
    const { ports, deletes } = portsWith({ pin: true, delete: true });
    const res = await ask(['bug/x', TIP], ports);
    expect(res).toEqual({ code: 0, stdout: `deleted ${PIN}\n`, stderr: '' });
    expect(deletes).toEqual([`bug/x@${TIP}`]);
  });

  it('refuses a missing or malformed sha with exit 2 and deletes nothing', async () => {
    const { ports, deletes } = portsWith({ pin: true, delete: true });
    expect((await ask(['bug/x'], ports)).code).toBe(2);
    expect((await ask(['bug/x', 'not-a-sha'], ports)).code).toBe(2);
    expect(deletes).toEqual([]);
  });
});
