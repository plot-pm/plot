import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { hostFor, planStoreFor, treesFor } from './board.ts';
import type { BuildBoardOptions } from './board.ts';
import { failed, parsePersonDirectory, type PersonDirectory } from '@plot-pm/domain';
import type { ServerInfo } from '../contract/schema.ts';

/**
 * What the page needs in order to name a way out when this server stops
 * answering: the command that starts it, and the port it bound.
 *
 * Its own module rather than a few lines in `board.ts`, because the two halves
 * come from different places and only one of them is plan data. The command is
 * read from the adopting project's `## Plot Config`; the port is known only
 * inside `listen()`, so it arrives as an argument from `index.ts` — the same
 * place `dispatch` is attached, and for the same reason.
 *
 * Both travel with the LAST SUCCESSFUL poll. A page whose server has died
 * cannot ask it anything, so whatever the overlay says must already be in
 * hand before the silence begins.
 */

/**
 * The `## Plot Config` key an adopting project uses to name its own start
 * command.
 *
 * The whole reason this is configuration rather than a constant: `pnpm board`
 * is *this* repo's convention (Principle 5 — Plot hardcodes no project
 * conventions). A project that starts its board with `npm run board`, `make
 * board` or a script of its own would otherwise read an overlay confidently
 * telling it to run something that does not exist.
 */
export const BOARD_COMMAND_KEY = 'Board command';

/**
 * The fallback when the project declares none.
 *
 * Empty, deliberately — NOT `pnpm board`. A guessed command is worse than no
 * command in exactly the case the overlay is for: a reader staring at a frozen
 * board, ready to believe the one instruction on screen. The overlay renders
 * the silence and the port without a command rather than inventing one, which
 * is the same rule `CardPrSchema` states for a PR with no reported URL.
 */
const NO_COMMAND = '';

/**
 * The branch this process serves, re-read on a short TTL.
 *
 * `serverInfo()` runs on every /api/board response, and this repo spent
 * measured effort taking a per-request `git` fork off that path
 * (`no-network.test.ts`). A process serves exactly one worktree for its whole
 * life — but that worktree can change BRANCH, so this is not a startup fact.
 * Cached for `BRANCH_TTL_MS` rather than forever: the fork stays off the
 * per-request path, and a checkout shows up within seconds.
 *
 * `Trees.currentBranch` answers the branch, or `''` for a detached HEAD —
 * several worktrees here are detached. Empty is the honest answer for
 * *detached or unreadable*: the header renders no element rather than inventing
 * a short SHA, which would read as a branch name to anyone skimming. A port
 * that cannot answer at all (not a git repo, git absent) lands on the same
 * empty string, since the page's response to *cannot say* is identical to its
 * response to *detached* — show nothing. The port keeps the two DISTINGUISHABLE
 * in `ok`, which the old `execFileSync` did not; this caller is one that has
 * decided the distinction does not change what it renders.
 */
let cachedBranch: string | null = null;
let cachedAt = 0;

/**
 * How long a read stands. Long enough that the per-request fork this file was
 * written to avoid stays avoided — a board polls /api/board every few seconds —
 * and short enough that a reader who switches branch sees it before deciding
 * the board is broken.
 */
const BRANCH_TTL_MS = 5_000;

async function currentBranch(opts: BuildBoardOptions): Promise<string> {
  // A PROCESS SERVES ONE WORKTREE, BUT A WORKTREE CHANGES BRANCH. The original
  // memo read once for the life of the server on the first half of that
  // sentence, which is true; the second half is what broke it.
  //
  // Measured 2026-08-25: clicking *Create plan* spawned an agent in the board's
  // own checkout, `/plot-idea` ran `git checkout -b idea/<slug>` there, and the
  // header went on reading `main` for the rest of the process's life. That is
  // the worst possible failure for THIS field — the checklist tells a reader to
  // trust the header when a row looks stale, so the one display kept as ground
  // truth was the one that had gone stale.
  //
  // The spawn is fixed in `idea.ts` (its own worktree), and this stays as well:
  // that fix stops the board's own agent from moving it, not a person running
  // `git checkout` in the same tree.
  const now = Date.now();
  if (cachedBranch === null || now - cachedAt > BRANCH_TTL_MS) {
    // THE SERVER'S OWN CHECKOUT, asked by path. `Trees.list()` would answer it
    // too, and `fleet.ts` uses that call for the MAIN checkout — but finding
    // this tree in a listing means comparing `opts.repoRoot` against git's
    // reported path, and a temporary directory is a symlink on macOS, so the
    // two spellings of one path would not match. `currentBranch(path)` asks
    // about one checkout and needs no comparison.
    const read = await treesFor(opts).currentBranch(opts.repoRoot);
    cachedBranch = read.ok ? read.value : '';
    cachedAt = now;
  }
  return cachedBranch;
}

/**
 * Read one `## Plot Config` key through the `PlanStore` port (with a default).
 *
 * `plan-store.config(key, fallback)` is the async twin of the `execFileSync`
 * that ran here until 2026-09-01. The port already applies the fallback for an
 * absent key, so a non-answer and an empty answer land on the same value —
 * which is what this caller wants, because {@link NO_COMMAND} is what the
 * overlay renders when it has no command to name and a guessed command is
 * worse than none.
 */
const readConfig = async (
  opts: BuildBoardOptions,
  key: string,
  fallback: string,
): Promise<string> => {
  const read = await planStoreFor(opts).config(key, fallback);
  return (read.ok ? read.value.trim() : '') || fallback;
};

/** The `## Plot Config` key naming the repository's CI system. */
const CI_KEY = 'CI';

/**
 * The CI system this repository declared.
 *
 * No longer memoised for the process's life: {@link readConfig} already reads
 * through `planStoreFor(opts).config`, which shares this board's held-answers
 * cache over `CLAUDE.md`/`AGENTS.md` — so a repeat call still costs no spawn,
 * and a startup read that failed is asked again rather than held as `''`
 * forever.
 *
 * AN UNREADABLE KEY IS `''`, which `checksUnaskableNote` renders as the unnamed
 * sentence. A board that could not read the key knows less than one that did,
 * and naming a system it never read would be worse than naming none.
 */

/**
 * What a person calls each CI system, keyed by the word its config uses.
 *
 * THE VENDOR NAMES LIVE HERE AND NOT IN THE RULE — the same split
 * `entry/stack-readings.ts` already makes, and CI's *domain names no vendor*
 * gate enforces. `github-actions` is a key's VALUE; `GitHub Actions` is what a
 * reader calls it, and a board printing the key makes its reader translate.
 *
 * A SYSTEM THAT IS NOT LISTED IS SHOWN AS ITSELF. A repository may declare a CI
 * Plot has no connector for, and printing that word back is honest where a
 * placeholder would hide which system was asked. So a third CI system needs an
 * entry here to read well, and needs nothing anywhere to work.
 */
const CI_DISPLAY_NAMES: Readonly<Record<string, string>> = {
  'github-actions': 'GitHub Actions',
  jenkins: 'Jenkins',
};

const ciSystem = async (opts: BuildBoardOptions): Promise<string> => {
  const declared = await readConfig(opts, CI_KEY, '');
  const key = declared.trim().toLowerCase();
  return key === '' ? '' : (CI_DISPLAY_NAMES[key] ?? declared.trim());
};

/** The `## Plot Config` key declaring each person's spellings. */
const PEOPLE_KEY = 'People';

/** The directory {@link people} last answered, per repository root. */
const heldPeople = new Map<string, PersonDirectory>();

/**
 * The declared spellings of each person — a startup fact, like `CI`, now read
 * through {@link readConfig}'s own cache rather than held for the process's
 * life. `{}` where the key is absent or unreadable, which the ownership rule
 * reads as no spelling declared.
 */
export const people = async (opts: BuildBoardOptions): Promise<PersonDirectory> => {
  const directory = parsePersonDirectory(await readConfig(opts, PEOPLE_KEY, ''));
  heldPeople.set(opts.repoRoot, directory);
  return directory;
};

/** Who is reading this board: the host user and git's email, `''` where absent. */
interface Identity {
  hostUser: string;
  gitEmail: string;
}

let cachedIdentity: Identity | null = null;
let identityStamp = '';

/**
 * The files whose change can change who is reading: `gh`'s `hosts.yml`, the
 * repository's `.git/config`, and the user's git config. Bitbucket's answer
 * reads no file (`plot-host.sh account` exits 4 there), and
 * `PLOT_BUDGET_ACCOUNT` is the process's own environment.
 *
 * @param repoRoot - the repository the board serves.
 * @param env - the process environment.
 * @param home - the user's home directory.
 * @returns the absolute paths, in a fixed order.
 */
export const identityFiles = (
  repoRoot: string,
  env: Record<string, string | undefined> = process.env,
  home: string = os.homedir(),
): string[] => {
  const ghDir = env.GH_CONFIG_DIR ?? path.join(env.XDG_CONFIG_HOME ?? path.join(home, '.config'), 'gh');
  const gitDir = (() => {
    const dotGit = path.join(repoRoot, '.git');
    try {
      if (fs.statSync(dotGit).isDirectory()) return dotGit;
      const pointer = /^gitdir: (.+)$/m.exec(fs.readFileSync(dotGit, 'utf8'))?.[1]?.trim();
      if (pointer === undefined) return dotGit;
      const linked = path.resolve(repoRoot, pointer);
      // A linked worktree keeps its config in the common git directory.
      const common = fs.readFileSync(path.join(linked, 'commondir'), 'utf8').trim();
      return path.resolve(linked, common);
    } catch {
      return dotGit;
    }
  })();
  return [
    path.join(ghDir, 'hosts.yml'),
    path.join(gitDir, 'config'),
    path.join(home, '.gitconfig'),
    path.join(env.XDG_CONFIG_HOME ?? path.join(home, '.config'), 'git', 'config'),
  ];
};

/** The size and mtime of each identity file, `-` for one that cannot be stat'ed, joined into one string. */
const stampOf = (files: readonly string[]): string =>
  files
    .map((file) => {
      try {
        const stat = fs.statSync(file);
        return `${file}:${stat.size}:${stat.mtimeMs}`;
      } catch {
        return `${file}:-`;
      }
    })
    .join('\n');

/**
 * Who is reading, asked through the host adapter and `opts.gitIdentity` once
 * per process and again only when the `fs.stat` stamp of {@link identityFiles}
 * changed. An unchanged stamp answers from memory and starts no process.
 *
 * Each reading that does not answer is `''`, never a placeholder word, and so
 * is the email where `opts.gitIdentity` is absent. The rule that consumes it
 * shows a row whose owner cannot be determined, and it needs an honest empty
 * value to test on.
 */
export const identity = async (opts: BuildBoardOptions): Promise<Identity> => {
  const stamp = stampOf(identityFiles(opts.repoRoot));
  if (cachedIdentity === null || stamp !== identityStamp) {
    const [user, email] = await Promise.all([
      hostFor(opts).account(),
      opts.gitIdentity?.userEmail(opts.repoRoot) ?? failed<string>(),
    ]);
    cachedIdentity = {
      hostUser: user.ok ? user.value : '',
      gitEmail: email.ok ? email.value : '',
    };
    identityStamp = stamp;
  }
  return cachedIdentity;
};

/**
 * Who is reading, as {@link identity} last asked it; asks only where nothing
 * is held yet. The PR beat reads this, so a board whose page attaches its
 * event stream starts no `plot-host.sh account` and no `git config` per beat:
 * `/api/board`'s {@link serverInfo} keeps the reading current with its stamp.
 */
export const heldIdentity = async (opts: BuildBoardOptions): Promise<Identity> =>
  cachedIdentity ?? identity(opts);

/**
 * Who is reading, from what {@link identity} and {@link people} last answered
 * in this process. Asks nothing and starts no process.
 *
 * @param opts - the board's repo root.
 * @returns the held identity and directory; `''` and `{}` where nothing is held.
 */
export const knownReader = (opts: BuildBoardOptions): { hostUser: string; gitEmail: string; directory: PersonDirectory } => ({
  hostUser: cachedIdentity?.hostUser ?? '',
  gitEmail: cachedIdentity?.gitEmail ?? '',
  directory: heldPeople.get(opts.repoRoot) ?? parsePersonDirectory(''),
});

/**
 * Assemble the server's self-description for the board payload.
 *
 * `port` must be the port actually BOUND, never the one requested: under
 * `PORT=0` they differ and the requested one is the literal 0, which would put
 * `localhost:0` in front of a reader as the address to go back to.
 */
export async function serverInfo(
  opts: BuildBoardOptions,
  port: number,
): Promise<ServerInfo> {
  // ASKED TOGETHER, because neither answer depends on the other. Both used to
  // be synchronous spawns on the `/api/board` path, which is the defect this
  // migration exists for: a synchronous spawn cannot yield, so the loop served
  // nothing while either ran.
  const [restartCommand, branch, ci, who, directory] = await Promise.all([
    readConfig(opts, BOARD_COMMAND_KEY, NO_COMMAND),
    currentBranch(opts),
    ciSystem(opts),
    identity(opts),
    people(opts),
  ]);
  return {
    restartCommand,
    port,
    // Memoised on a 5 s TTL. Empty for a detached HEAD or an unreadable repo,
    // which the header renders as no element rather than a fabricated name.
    branch,
    // Both identities travel: they spell one person two ways, and each matches
    // a different kind of row. Asked again when an identity file changes.
    hostUser: who.hostUser,
    gitEmail: who.gitEmail,
    // The spellings the ownership rule resolves an assignee and an author
    // through. Memoised for the process, like `ci`.
    people: directory,
    // A STARTUP FACT, like `branch`, and already resolved before the first
    // response — `repoRoot` is what every helper spawn is measured against, so
    // this reports a value the server already holds rather than computing one.
    repo: opts.repoRoot,
    // MEMOISED FOR THE PROCESS, not per request: a worktree's `CI` key is a
    // startup fact. Empty where none is declared or the key is unreadable, and
    // the board then says the unnamed sentence rather than naming a guess.
    ci,
  };
}
