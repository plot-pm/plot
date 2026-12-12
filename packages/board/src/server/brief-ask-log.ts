/**
 * When a branch's brief was ASKED for — read from the log the asker leaves.
 *
 * A leaf module beside {@link ./brief-path.js} and for its reason: three callers
 * would otherwise each carry the path convention, and a fourth spelling of where
 * the log lives is how a reading goes blind to half the asks.
 *
 * **THE READING IS AN AGE AND NEVER A VERDICT.** It answers *when was the ask
 * made* and stops. Whether a writer is still running is a question this
 * deliberately does not ask, and the plan that specified it did so because its
 * own author got it wrong: drafting it, he checked
 * `.plot/brief-a-marker-names-its-writer.log` at 25 and at 40 seconds, found 0
 * bytes with no visible process, and concluded the writer had died. It had not.
 * The log reached 2553 bytes and the brief landed on `origin/main`.
 *
 * So an EMPTY log is an ask like any other. A brief writer takes minutes and
 * writes nothing until it is done, which makes size evidence of nothing at all —
 * the mtime is the fact, and it is the only one read here.
 */
import fs from 'node:fs';
import path from 'node:path';
import { readRunState } from './board-run.js';
import {
  implementBranchStatePath, implementLogPath, implementRunState, readImplementBranch,
  type ImplementRunState,
} from './implement.js';
import { askForBriefLogPath } from './brief-ask.js';
import { readBriefSpent } from '@plot-pm/fleet/shared/brief-spent';
import { readBriefPresence } from '@plot-pm/fleet/shared/auto-dispatch';
import { briefAskReading, type BriefAskReading } from '@plot-pm/domain/rules/brief-ask-reading';

/**
 * Where `plot-dispatch.sh` writes a branch's ask — a shell string a test
 * cannot import, so this constant is what a test PINS against the script's own
 * line (`skills/plot/scripts/plot-dispatch.sh`) rather than trusting the two to
 * agree by inspection. The script keys it on the branch's last path segment.
 */
export const DISPATCH_SCRIPT_ASK_LOG = (slug: string): string => path.join('.plot', `brief-${slug}.log`);

/**
 * The three places an ask leaves its log, one per asker.
 *
 *   `plot-dispatch.sh`     `.plot/brief-<last segment>.log`                keyed on the branch's last segment
 *   `brief-ask.ts`         `.plot-brief-<plan-slug>.<branch key>.log`      keyed on the PLAN and the full BRANCH
 *   `implement.ts`         `.worktrees/plot-implement-<plan-slug>.log`     keyed on the PLAN
 *
 * The implement route is the asker when the dispatch controller writes a
 * slice's brief with `--brief-only`. Each path comes from the function that
 * writes it — `DISPATCH_SCRIPT_ASK_LOG`, `askForBriefLogPath`,
 * `implementLogPath` — never from a copied string.
 *
 * @param repoRoot - absolute path to the repository root, which
 *                   `implementLogPath` needs to compute its path.
 * @param branch - the full branch name.
 * @param planSlug - the plan's slug (its filename without the date prefix and
 *                   `.md`).
 * @returns Repository-relative paths, in the order of the table above.
 */
export const briefAskLogPaths = (repoRoot: string, branch: string, planSlug: string): string[] => [
  DISPATCH_SCRIPT_ASK_LOG(branch.split('/').pop() ?? branch),
  path.relative(repoRoot, askForBriefLogPath(repoRoot, planSlug, branch)),
  path.relative(repoRoot, implementLogPath(repoRoot, planSlug)),
];

/** A file's mtime in epoch milliseconds, or null where it cannot be stat'd. */
const mtimeOf = (file: string): number | null => {
  try {
    return fs.statSync(file).mtimeMs;
  } catch {
    return null;
  }
};

/**
 * The implement run that counts for one branch, or `null` where none does.
 *
 * A run given this branch counts through its own state file. A run given another
 * branch counts for nothing here. A run that named no branch counts for every
 * branch of the plan. `ownBranch` is `true` only when this branch's own state
 * file answered.
 */
const implementRunFor = (
  repoRoot: string,
  branch: string,
  planSlug: string,
): { run: ImplementRunState; ownBranch: boolean } | null => {
  const own = implementBranchStatePath(repoRoot, planSlug, branch);
  if (fs.existsSync(own)) {
    const log = implementLogPath(repoRoot, planSlug);
    return { run: { ...readRunState(own, log), log, statePath: own }, ownBranch: true };
  }
  if (readImplementBranch(repoRoot, planSlug) !== null) return null;
  return { run: implementRunState(repoRoot, planSlug), ownBranch: false };
};

/** What one branch's brief asks say; see `briefAskReading` in `@plot-pm/domain`. */
export type BriefReading = BriefAskReading;

/**
 * Whether `branch`'s brief is on a brief ref of `repoRoot`: `true`, `false`, or
 * `null` where the ref was not read.
 */
export type BriefPresenceReader = (repoRoot: string, branch: string) => boolean | null;

/** Reads `origin/main` of `repoRoot` through `readBriefPresence`. */
const briefOnOrigin: BriefPresenceReader = (repoRoot, branch) =>
  readBriefPresence(repoRoot, [branch]).get(branch) ?? null;

/**
 * Collects one branch's brief-ask readings and answers them through
 * `briefAskReading`.
 *
 * The readings are the mtimes of the dispatch script's log and the board
 * asker's log of this branch, the implement run that counts for the branch
 * (its own state file, or the plan's state file for a run that named no
 * branch), fleetd's spent record, and whether the brief is on a brief ref. The
 * brief's presence is read only where another reading holds something, so a
 * branch with no ask costs no git call. The reading is per machine: an ask made
 * on another machine leaves no log here.
 *
 * @param repoRoot - absolute path to the repository root.
 * @param branch - the full branch name.
 * @param planSlug - the plan's slug. See `briefAskLogPaths`.
 * @param briefPresent - reads the brief's presence; `origin/main` of `repoRoot` where absent.
 * @returns the reading; paths in it are repository-relative.
 */
export const briefReading = (
  repoRoot: string,
  branch: string,
  planSlug: string,
  briefPresent: BriefPresenceReader = briefOnOrigin,
): BriefReading => {
  const [dispatchLog, boardLog] = briefAskLogPaths(repoRoot, branch, planSlug);
  const asks = [dispatchLog, boardLog]
    .map((rel) => mtimeOf(path.join(repoRoot, rel)))
    .filter((at): at is number => at !== null);
  const attributed = implementRunFor(repoRoot, branch, planSlug);
  const run = attributed === null ? null : {
    state: attributed.run.state,
    ownBranch: attributed.ownBranch,
    logAt: mtimeOf(attributed.run.log),
    recordedAt: mtimeOf(attributed.run.statePath),
    log: path.relative(repoRoot, attributed.run.log),
  };
  const record = readBriefSpent(repoRoot, branch);
  const spent = record === null ? null : {
    ends: record.ends,
    log: path.isAbsolute(record.log) ? path.relative(repoRoot, record.log) : record.log,
  };
  const readings = { briefPresent: null, asks, run, spent };
  const unread = briefAskReading(readings);
  const nothing = unread.askedAt === null && unread.failed === null && !unread.writing && unread.spent === null;
  return nothing ? unread : briefAskReading({ ...readings, briefPresent: briefPresent(repoRoot, branch) });
};
