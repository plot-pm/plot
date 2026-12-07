import { describe, expect, it } from 'vitest';
import { answered, failed } from '@plot-pm/domain';
import type { RemoteShaReading } from '@plot-pm/domain/ports/refs';
import { run, type PinnedDeletePorts } from '../../src/server/entry/pinned-delete.js';

const TIP = 'a'.repeat(40);
const MOVED = 'b'.repeat(40);

/** Ports that record each delete, with the pin, delete and remote reading given. */
const portsWith = (opts: { pin: boolean; delete: boolean; remote?: RemoteShaReading }) => {
  const deletes: string[] = [];
  const ports: PinnedDeletePorts = {
    pinnedTips: {
      pin: async (branch, sha) => (opts.pin ? answered(`refs/plot/reaped/${branch}/${sha}`) : failed<string>()),
    },
    trees: {
      deleteRemoteBranch: async (branch, tip) => {
        deletes.push(`${branch}@${tip}`);
        return opts.delete ? answered(undefined) : failed<void>();
      },
    },
    refs: { remoteSha: async () => answered<RemoteShaReading>(opts.remote ?? 'unknown') },
  };
  return { ports, deletes };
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

  it('a refused lease exits 4 and names the old and the new tip', async () => {
    const { ports, deletes } = portsWith({ pin: true, delete: false, remote: { sha: MOVED } });
    const res = await ask(['bug/x', TIP], ports);
    expect(res.code).toBe(4);
    expect(deletes).toEqual([`bug/x@${TIP}`]);
    expect(res.stderr).toBe(`origin/bug/x moved since the read (${TIP} → ${MOVED}); nothing was deleted\n`);
  });

  it('a failed delete with the remote still at the read tip exits 1', async () => {
    const { ports } = portsWith({ pin: true, delete: false, remote: { sha: TIP } });
    const res = await ask(['bug/x', TIP], ports);
    expect(res.code).toBe(1);
    expect(res.stderr).toBe('could not delete origin/bug/x\n');
  });

  it('a failed delete with an unreadable remote exits 1', async () => {
    const { ports } = portsWith({ pin: true, delete: false });
    expect((await ask(['bug/x', TIP], ports)).code).toBe(1);
  });

  it('a landed delete prints the pinned ref and exits 0', async () => {
    const { ports, deletes } = portsWith({ pin: true, delete: true });
    const res = await ask(['bug/x', TIP], ports);
    expect(res).toEqual({ code: 0, stdout: `refs/plot/reaped/bug/x/${TIP}\n`, stderr: '' });
    expect(deletes).toEqual([`bug/x@${TIP}`]);
  });

  it('refuses a missing or malformed sha with exit 2 and deletes nothing', async () => {
    const { ports, deletes } = portsWith({ pin: true, delete: true });
    expect((await ask(['bug/x'], ports)).code).toBe(2);
    expect((await ask(['bug/x', 'not-a-sha'], ports)).code).toBe(2);
    expect(deletes).toEqual([]);
  });
});
