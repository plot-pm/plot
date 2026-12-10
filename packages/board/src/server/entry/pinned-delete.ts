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
 * The pin is read back before the delete. A failed delete is verified with one
 * `fetchRemoteHead` reading, because the host has answered 503 on a push that
 * landed. Stdout carries one line, `<state> <pinned ref>`, on exit 0, 1 and
 * 5, and only after the pin read back as `<sha>`: `deleted` where the push
 * succeeded, `gone` where it failed and origin no longer holds the branch
 * (this run's push may have landed, or another process deleted it), and
 * `pinned` on exit 1 and 5. Stderr carries one line for each failure. Exit codes:
 *
 * - 0: origin no longer holds the branch, and this clone's
 *   `refs/remotes/origin/<branch>` is gone too.
 * - 1: git refused the delete, and origin still holds the branch at `<sha>` or
 *   could not be read. The line is `could not delete origin/<branch>:`
 *   followed by git's stderr.
 * - 2: bad arguments or no repository.
 * - 3: the pin did not land or did not read back as `<sha>`; nothing was
 *   deleted.
 * - 4: the lease refused because `origin/<branch>` moved; nothing was deleted.
 * - 5: the entry threw. Whether origin still holds the branch is not known.
 *   Stdout names the pin where the throw came after the read-back, and is
 *   empty where it came before.
 */

const USAGE = 'usage: plot-pinned-delete.mjs <branch> <sha>';

type Printer = (s: string) => void;

/** The ports the entry pins and deletes through; a test replaces each. */
export interface PinnedDeletePorts {
  readonly pinnedTips: Pick<PinnedTips, 'pin'>;
  readonly trees: Pick<Trees, 'deleteRemoteBranch' | 'dropRemoteTracking'>;
  readonly refs: Pick<Refs, 'fetchRemoteHead' | 'resolve'>;
}

/** The adapters over one repository. */
export const pinnedDeletePorts = (repoRoot: string, scriptDir: string): PinnedDeletePorts => {
  const context = { repoRoot, scriptDir };
  return {
    pinnedTips: pinnedTipsFile({ cwd: repoRoot }),
    trees: treesGit(context),
    refs: { fetchRemoteHead: refsRemoteGit(context).fetchRemoteHead, resolve: refsGit(context).resolve },
  };
};

/**
 * Pins, reads the pin back, deletes, and verifies a failed delete. `verified`
 * receives the pin once it reads back as `sha`, so a later throw can name it.
 */
const pinAndDelete = async (
  branch: string,
  sha: string,
  use: PinnedDeletePorts,
  write: Printer,
  warn: Printer,
  verified: { pin?: string },
): Promise<number> => {
  const pinned = await use.pinnedTips.pin(branch, sha);
  if (!pinned.ok) {
    warn(`could not pin ${sha} — nothing was deleted\n`);
    return 3;
  }
  const read = await use.refs.resolve(pinned.value);
  if (!read.ok) {
    warn(`could not read ${pinned.value} back — nothing was deleted\n`);
    return 3;
  }
  if (!read.value.startsWith(sha)) {
    warn(`${pinned.value} reads back as ${read.value}, not ${sha} — nothing was deleted\n`);
    return 3;
  }
  verified.pin = pinned.value;
  const deleted = await use.trees.deleteRemoteBranch(branch, sha);
  if (deleted.ok) {
    write(`deleted ${pinned.value}\n`);
    return 0;
  }
  // ONE READING answers both questions: a fetch that lands also moves
  // `refs/remotes/origin/<branch>`, so the moved check reads that ref first.
  const held = await use.refs.fetchRemoteHead(branch);
  const state = held.ok ? held.value : 'unknown';
  if (state === 'present') {
    const now = await use.refs.resolve(`refs/remotes/origin/${branch}`);
    if (now.ok && !now.value.startsWith(sha)) {
      warn(`origin/${branch} moved since the read (${sha} → ${now.value}); nothing was deleted\n`);
      return 4;
    }
  }
  if (state === 'absent') {
    const dropped = await use.trees.dropRemoteTracking(branch);
    if (!dropped.ok) warn(`could not drop refs/remotes/origin/${branch}: ${dropped.reason ?? 'git gave no reason'}\n`);
    write(`gone ${pinned.value}\n`);
    return 0;
  }
  const why = deleted.reason ?? 'git gave no reason';
  const remote = state === 'present' ? '' : '; the remote could not be read';
  warn(`could not delete origin/${branch}: ${why}${remote}\n`);
  write(`pinned ${pinned.value}\n`);
  return 1;
};

/**
 * Runs the pinned delete.
 *
 * @param argv - the branch and the tip the caller read.
 * @param cwd - where the command runs; the repository is found from it.
 * @param ports - the ports; the adapters over the repository where absent.
 * @param write - where the state and the pinned ref go.
 * @param warn - where the failure line goes.
 * @returns the process exit code: 0 to 5 as the module doc names them. A throw
 *   inside returns 5, never 1, so 1 means only that git refused the delete.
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
  const verified: { pin?: string } = {};
  try {
    let use = ports;
    if (use === undefined) {
      const probe = await refsGit({ repoRoot: cwd, scriptDir: cwd }).repoRoot();
      if (!probe.ok) {
        warn('plot-pinned-delete: not a git repository — run this from inside the checkout\n');
        return 2;
      }
      use = pinnedDeletePorts(probe.value, cwd);
    }
    return await pinAndDelete(branch, sha, use, write, warn, verified);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    warn(`plot-pinned-delete: threw: ${message} — whether origin/${branch} still exists is not known\n`);
    if (verified.pin !== undefined) write(`pinned ${verified.pin}\n`);
    return 5;
  }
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
