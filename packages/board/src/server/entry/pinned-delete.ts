// THROUGH THE NARROW PATHS, not the package roots: the root import bundles
// every entity and rule.
import { realpathSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { refsGit } from '@plot-pm/domain/adapters/refs/refs-git';
import { refsRemoteGit } from '@plot-pm/domain/adapters/refs/refs-remote-git';
import { treesGit } from '@plot-pm/domain/adapters/trees/trees-git';
import { pinnedTipsFile } from '@plot-pm/domain/adapters/pinned-tips/pinned-tips-file';
import { endEntry } from '@plot-pm/domain/adapters/entry-exit';
import type { PinnedTips } from '@plot-pm/domain/ports/pinned-tips';
import type { Refs } from '@plot-pm/domain/ports/refs';
import type { Trees } from '@plot-pm/domain/ports/trees';

/**
 * Pins a remote branch's tip, then deletes the remote branch with a lease on
 * that tip, for `plot-dispatch.sh --release`.
 *
 * ```
 * node plot-pinned-delete.mjs <branch> <sha>
 * ```
 *
 * Prints the pinned ref on stdout on exit 0 only, and one line on stderr for
 * each failure. The pin is read back before the delete, and a failed delete is
 * verified against the remote, because the host has answered 503 on a push
 * that landed. Exit codes:
 *
 * - 0: origin no longer holds the branch, and the pin reads back as `<sha>`.
 *   Either the delete succeeded, or it failed and `ls-remote` reports the
 *   branch absent.
 * - 1: the delete failed and origin still holds the branch at `<sha>`, or the
 *   remote could not be read. The line is `could not delete origin/<branch>:`
 *   followed by git's stderr.
 * - 2: bad arguments or no repository.
 * - 3: the pin did not land or does not read back as `<sha>`; nothing was
 *   deleted.
 * - 4: the lease refused because `origin/<branch>` moved; nothing was deleted.
 */

const USAGE = 'usage: plot-pinned-delete.mjs <branch> <sha>';

type Printer = (s: string) => void;

/** The ports the entry pins and deletes through; a test replaces each. */
export interface PinnedDeletePorts {
  readonly pinnedTips: Pick<PinnedTips, 'pin'>;
  readonly trees: Pick<Trees, 'deleteRemoteBranch'>;
  readonly refs: Pick<Refs, 'remoteSha' | 'remoteRef' | 'resolve'>;
}

/** The adapters over one repository. */
export const pinnedDeletePorts = (repoRoot: string, scriptDir: string): PinnedDeletePorts => {
  const context = { repoRoot, scriptDir };
  return {
    pinnedTips: pinnedTipsFile({ cwd: repoRoot }),
    trees: treesGit(context),
    refs: {
      remoteSha: refsRemoteGit(context).remoteSha,
      remoteRef: refsRemoteGit(context).remoteRef,
      resolve: refsGit(context).resolve,
    },
  };
};

/**
 * Runs the pinned delete.
 *
 * @param argv - the branch and the tip the caller read.
 * @param cwd - where the command runs; the repository is found from it.
 * @param ports - the ports; the adapters over the repository where absent.
 * @param write - where the pinned ref goes.
 * @param warn - where the failure line goes.
 * @returns the process exit code: 0, 1, 2, 3 or 4 as the module doc names them.
 */
export const run = async (
  argv: readonly string[],
  cwd: string,
  ports?: PinnedDeletePorts,
  write: Printer = (s) => process.stdout.write(s),
  warn: Printer = (s) => process.stderr.write(s),
): Promise<number> => {
  const [branch, sha, ...extra] = argv;
  if (branch === undefined || branch === '' || sha === undefined || !/^[0-9a-f]{7,64}$/.test(sha) || extra.length > 0) {
    warn(`plot-pinned-delete: ${USAGE}\n`);
    return 2;
  }
  let use = ports;
  if (use === undefined) {
    const probe = await refsGit({ repoRoot: cwd, scriptDir: cwd }).repoRoot();
    if (!probe.ok) {
      warn('plot-pinned-delete: not a git repository — run this from inside the checkout\n');
      return 2;
    }
    use = pinnedDeletePorts(probe.value, cwd);
  }
  const pinned = await use.pinnedTips.pin(branch, sha);
  if (!pinned.ok) {
    warn(`could not pin ${sha} — nothing was deleted\n`);
    return 3;
  }
  const read = await use.refs.resolve(pinned.value);
  if (!read.ok || !read.value.startsWith(sha)) {
    warn(`${pinned.value} does not read back as ${sha} — nothing was deleted\n`);
    return 3;
  }
  const deleted = await use.trees.deleteRemoteBranch(branch, sha);
  if (deleted.ok) {
    write(`${pinned.value}\n`);
    return 0;
  }
  const now = await use.refs.remoteSha(branch);
  if (now.ok && now.value !== 'unknown' && now.value.sha !== sha) {
    warn(`origin/${branch} moved since the read (${sha} → ${now.value.sha}); nothing was deleted\n`);
    return 4;
  }
  const held = await use.refs.remoteRef(branch);
  if (held.ok && held.value === 'absent') {
    write(`${pinned.value}\n`);
    return 0;
  }
  const why = deleted.reason ?? 'git gave no reason';
  const remote = held.ok && held.value === 'present' ? '' : '; the remote could not be read';
  warn(`could not delete origin/${branch}: ${why}${remote}\n`);
  return 1;
};

// Only when RUN, never when imported; see `dispatch-command.ts` for why.
declare const PLOT_EMBEDDED: boolean | undefined;
if (
  typeof PLOT_EMBEDDED === 'undefined' &&
  process.argv[1] &&
  import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href
) {
  void endEntry(await run(process.argv.slice(2), process.cwd()));
}
