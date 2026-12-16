import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { controllerHttpAction, controllerInvocation } from '@plot-pm/domain/rules/ci-suite';
import {
  actionEntry,
  controllerGateArm,
  controllerRefusal,
  finalControllerRefusal,
  hasNoReceipt,
  isFinalHttpAction,
  mayRunController,
  unpinnedMergeRefusal,
  unpinnedMerges,
  withoutMessageSinks,
  withoutQuotedHeredocs,
  type ControllerGateReadings,
} from '@plot-pm/domain/rules/controller-gate';
import { briefPushDirs, briefPushFinding, briefPushFindingRefusal, gatesBriefPush } from '@plot-pm/domain/rules/brief-push';
import { gitCallsAny, makesCommit } from '@plot-pm/domain/rules/main-checkout-write';
import { gateInsideTree, gateInsideTreeRefusal, roleDeniesCommand, roleDeniesPath, roleOwnBranch, writesReviewStatus } from '@plot-pm/domain/rules/role-gate';
import { endEntry } from '@plot-pm/domain/adapters/entry-exit';
import { commitRootsFor, gitWhere, holdsMarker, runEntry, underDesk, type Gate, type Where } from './gate.ts';

/**
 * The `node` entry point `plot-work-gates.sh` launches: the PreToolUse hook
 * that answers the gates guarding fleet work — `brief-name`, `work-controller`
 * and `brief-push` through `--list` and `--all`, and `role-deny` by name only.
 * `gate.ts` answers the public gates, and this entry shares its runner and
 * its readings.
 *
 * ```
 * echo '{"tool_input":{"command":"gh pr merge 7"}}' | plot-work-gate.mjs --all
 * echo '{"tool_input":{"command":"gh pr merge 7"}}' | plot-work-gate.mjs role-deny
 * plot-work-gate.mjs --list
 * ```
 *
 * Exit 2 refuses and stderr reaches the agent; any other exit allows.
 */

/**
 * `brief-name`: refuses a commit that adds or renames a hand-off brief to
 * `.plot/briefs/<prefix>-<slug>.md` when no branch has that path as its
 * `briefPath`.
 *
 * `wants` is a pure string test. `ask` reads; `briefNameRefusal` decides. It
 * reads the `Branch prefixes` config, the index, and — for a `git add` or
 * `git mv` chained in the same command, which runs after this hook — the
 * untracked files that `git add` would stage and the working directory's
 * offset from the repository root. Only for a path `briefNameCandidates`
 * names does it read more: whether `HEAD` holds it, its text, whether its
 * computed path exists, and the branch names. A failed config read throws,
 * which `onError: 'allow'` reports as UNVERIFIED; a failed git read allows.
 */
const briefNameGate: Gate = {
  name: 'brief-name',
  wants: (command) => command.includes('git commit') || makesCommit(command),
  ask: async (command) => {
    const { refsGit } = await import('@plot-pm/domain/adapters/refs/refs-git');
    const { scriptsShell } = await import('@plot-pm/domain/adapters/scripts/scripts-shell');
    const { DEFAULT_BRANCH_PREFIXES, briefNameCandidates, briefNameRefusal, briefPrefixesOf, chainedStagesOf } =
      await import('@plot-pm/domain/rules/brief-name');

    const cwd = process.cwd();
    const scriptDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
    const roots = await commitRootsFor(command, cwd, scriptDir, 'brief-name');
    const chained = chainedStagesOf(command);
    const at = (dir: string | null | 'unplaced') => (dir === null || dir === 'unplaced' ? cwd : resolve(cwd, dir));
    const rootOf = async (dir: string | null | 'unplaced') => {
      const read = await refsGit({ repoRoot: at(dir), scriptDir }).repoRoot();
      return read.ok ? read.value : null;
    };

    for (const root of roots) {
      const refs = refsGit({ repoRoot: root, scriptDir });
      const config = await scriptsShell({ repoRoot: root, scriptDir }).config('Branch prefixes', DEFAULT_BRANCH_PREFIXES);
      if (!config.ok) throw new Error('the Branch prefixes config read failed');
      const prefixes = briefPrefixesOf(config.value);

      const staged = await refs.stagedPaths();
      if (!staged.ok) continue;

      const untracked: string[] = [];
      for (const add of chained.adds) {
        if ((await rootOf(add.dir)) !== root) continue;
        const callRefs = refsGit({ repoRoot: at(add.dir), scriptDir });
        const showPrefix = await callRefs.showPrefix();
        if (!showPrefix.ok) continue;
        const pathspec = add.spec === null ? null : `${showPrefix.value}${add.spec}`;
        const paths = await refs.untrackedPaths(pathspec);
        if (paths.ok) untracked.push(...paths.value);
      }
      const moves: string[] = [];
      for (const move of chained.moves) {
        if ((await rootOf(move.dir)) !== root) continue;
        const showPrefix = await refsGit({ repoRoot: at(move.dir), scriptDir }).showPrefix();
        if (showPrefix.ok) moves.push(`${showPrefix.value}${move.dest}`);
      }
      const landed = { staged: staged.value, untracked, moves, prefixes };
      const candidates = briefNameCandidates(landed);
      if (candidates.length === 0) continue;

      const inHead = new Set<string>();
      const texts = new Map<string, string>();
      const present = new Set<string>();
      for (const { path, want } of candidates) {
        const held = refs.fileExistsSync('HEAD', path);
        if (held.ok && held.value) inHead.add(path);
        try {
          texts.set(path, readFileSync(join(root, path), 'utf8'));
        } catch {
          // No text in the working tree reads as no branch named.
        }
        if (existsSync(join(root, want))) present.add(want);
      }
      const branches = new Set<string>();
      for (const remote of [false, true]) {
        const names = await refs.listBranches(remote);
        if (names.ok) for (const name of names.value) branches.add(name);
      }

      const refusal = briefNameRefusal({ ...landed, inHead, branches, texts, present });
      if (refusal !== null) return refusal;
    }
    return null;
  },
  onError: 'allow',
};

/** The repository's default branch, `''` where git does not answer. */
const gitDefaultBranch = async (cwd: string): Promise<string> => {
  const { refsGit } = await import('@plot-pm/domain/adapters/refs/refs-git');
  const { shellContext } = await import('@plot-pm/domain/adapters');
  const read = await refsGit(shellContext(cwd)).defaultBranch();
  return read.ok ? read.value : '';
};

/** What the brief-push gate reads from the world, so a test can replace it. */
export interface BriefPushReadings {
  readonly currentBranch: (cwd: string, scriptDir: string) => Promise<string>;
  readonly defaultBranch: (cwd: string) => Promise<string>;
}

/** The branch `cwd` is on, `''` where git does not answer or HEAD is detached. */
const gitCurrentBranch = async (cwd: string, scriptDir: string): Promise<string> => {
  const { treesGit } = await import('@plot-pm/domain/adapters/trees/trees-git');
  const read = treesGit({ repoRoot: cwd, scriptDir }).currentBranchSync(cwd);
  return read.ok ? read.value : '';
};

/**
 * `brief-push`: refuses a `git push` a `--brief-only` implement run
 * (`PLOT_BRIEF_ONLY=1`) must not make. A remote branch is a claim, so such a
 * push holds the slice with no agent behind it.
 *
 * With `PLOT_BRIEF_BRANCH` set, it refuses a push that writes that branch.
 * With it unset, it reads the default branch and refuses a push that writes
 * any other branch, and refuses every push where the default branch does not
 * read. `ask` reads the checked-out branch of each directory a push call runs
 * in (by `cd`, `pushd` or `-C`) where that call names no refspec or names
 * `HEAD`, and refuses such a call whose directory the text does not give.
 * Outside a brief-only run it allows and reads nothing. A thrown read allows
 * where a brief branch is named.
 */
export const briefPushGateOf = (readings: BriefPushReadings): Gate => ({
  name: 'brief-push',
  wants: (command) => gatesBriefPush(process.env) && /\bpush\b/.test(command),
  ask: async (command) => {
    const briefBranch = process.env.PLOT_BRIEF_BRANCH ?? '';
    const calls = gitCallsAny(command, (sub) => sub === 'push');
    if (calls.length === 0) return null;
    const cwd = process.cwd();
    const scriptDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
    const defaultBranch = briefBranch === '' ? await readings.defaultBranch(cwd).catch(() => '') : '';
    const dirs = briefPushDirs(calls);
    const branches = await Promise.all(dirs.map((dir) => readings.currentBranch(dir === null ? cwd : resolve(cwd, dir), scriptDir)));
    const byDir = new Map(dirs.map((dir, i) => [dir, branches[i]]));
    const finding = briefPushFinding(calls, briefBranch, defaultBranch, (dir) => byDir.get(dir) ?? '');
    return finding === null ? null : briefPushFindingRefusal(finding);
  },
  onError: 'allow',
});

const briefPushGate = briefPushGateOf({ currentBranch: gitCurrentBranch, defaultBranch: gitDefaultBranch });

/** What the work controller gate reads from the world, so a test can replace it. */
export interface WorkControllerReadings {
  readonly desk: (cwd: string) => boolean;
  readonly where: (cwd: string, scriptDir: string) => Promise<Where>;
}

const reviewStatusRefusal = (): string =>
  'plot-controller-gate: refused — plot/review has one writer. Run plot-review.mjs <pr>; it writes the status itself. A hand-written commit-status or gh api statuses call does not count.';

/**
 * `work-controller`: the work half of the controller gate. It refuses a
 * command that runs a work controller action (`dispatch`, `restart`,
 * `loose-delete`, `amend`, `route-decide`, `ticket-plan-retry`,
 * `release-hold`, `release-hold-lift`, `edit-hold`, `edit-hold-lift`;
 * {@link actionEntry}) without the controller's receipt, a `gh pr merge` or
 * `pr-merge` with no head pin, a hand-written `plot/review` status, and an
 * unattended desk agent's run of a `CI suites` command.
 *
 * `ask` runs in order: the heredoc and message-sink blanks; the review-status
 * refusal; for a named call, a work action with no receipt escape over HTTP;
 * then two text tests that read no git — the per-word prefilter, and for an
 * unattended agent (`PLOT_UNATTENDED=1`) whether the working directory or one
 * above it holds `.plot-worker.pid` or `.plot-verify.pid`; when both answer
 * no, the call is allowed here. Then git is read once: the repository root
 * and whether it is a linked worktree. The CI-suite arm runs for an
 * unattended agent in a linked worktree holding a marker. After that: no git
 * allows and says it went UNVERIFIED; a linked worktree (a desk) is a
 * worker's own call and is allowed; then the work action, `unpinnedMerges`
 * and the action receipt, which is read and left in place. No `.plot/state/`
 * allows the action and says it went UNVERIFIED.
 *
 * A git reading that throws allows the call and says so, unless the command
 * runs a work controller action or an unpinned merge: that refuses, because
 * the gate cannot tell a desk from the master agent.
 */
export const workControllerGateOf = (readings: WorkControllerReadings): Gate => ({
  name: 'work-controller',
  wants: (command) => (process.env.PLOT_UNATTENDED === '1' && command !== '') || mayRunController(command) || writesReviewStatus(command),
  ask: async (command) => {
    const stripped = withoutMessageSinks(withoutQuotedHeredocs(command));
    const cwd = process.cwd();
    const scriptDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
    const named = mayRunController(stripped);

    // The review status has one writer, plot-review.mjs. This refuses before
    // git is read and before the linked-worktree return, so neither a failing
    // read nor a desk lets the write through.
    if (writesReviewStatus(stripped)) return reviewStatusRefusal();

    const invoked = named ? controllerInvocation(stripped) : null;
    const action = invoked !== null && actionEntry(invoked) === 'work' ? invoked : null;
    // An HTTP POST to a gated work route refuses before git is read and with
    // no receipt able to clear it. `restart` also names a bundle call
    // (`plot-restart-command.mjs`) that stays under the receipt below.
    if (named) {
      const httpAction = controllerHttpAction(stripped);
      if (httpAction !== null && actionEntry(httpAction) === 'work' && isFinalHttpAction(httpAction)) {
        return finalControllerRefusal(httpAction, scriptDir);
      }
    }

    const unpinned = named ? unpinnedMerges(stripped) : [];
    const unattended = process.env.PLOT_UNATTENDED === '1';
    const facts: ControllerGateReadings = {
      named,
      guarded: action !== null || unpinned.length > 0,
      unattended,
      underDesk: unattended && readings.desk(cwd),
      where: null,
      suite: 'unasked',
    };
    if (controllerGateArm(facts) === 'allow') return null;

    let where: Where;
    try {
      where = await readings.where(cwd, scriptDir);
    } catch (error) {
      if (controllerGateArm({ ...facts, where: 'threw' }) === 'refuse-unread') throw error;
      process.stderr.write('plot-controller-gate: git could not be read here — controller routing went UNVERIFIED.\n');
      return null;
    }
    const { root, linked } = where;
    const read: ControllerGateReadings = {
      ...facts,
      where: { rootOk: root.ok, linked, rootHoldsMarker: root.ok && holdsMarker(root.value) },
    };

    let arm = controllerGateArm(read);
    if (arm === 'ci-suite' && root.ok) {
      try {
        const { refuse } = await import('./local-checks.ts');
        let text = '';
        const code = await refuse(root.value, scriptDir, stripped, (s) => {
          text += s;
        });
        if (code === 3) return text.trimEnd();
      } catch {
        // A check against habit: a failure here allows, as the shell arm's ERR trap did.
      }
      arm = controllerGateArm({ ...read, suite: 'declined' });
    }

    if (arm === 'allow' || arm === 'worker-own-call') return null;
    if (arm === 'unverified-no-git' || !root.ok) {
      process.stderr.write('plot-controller-gate: no git here — controller routing went UNVERIFIED.\n');
      return null;
    }

    const refusals = unpinned.map((program) => unpinnedMergeRefusal(scriptDir, program));
    if (action !== null && hasNoReceipt(action)) {
      refusals.unshift(finalControllerRefusal(action, scriptDir));
    } else if (action !== null) {
      if (!existsSync(join(root.value, '.plot', 'state'))) {
        process.stderr.write(`plot-controller-gate: no .plot/state/ — controller routing went UNVERIFIED for ${action}.\n`);
      } else {
        const { actionReceiptsFile } = await import('@plot-pm/domain/adapters/action-receipts/action-receipts-file');
        const cleared = await actionReceiptsFile(root.value).clears(action);
        if (!(cleared.ok && cleared.value)) refusals.unshift(controllerRefusal(action, scriptDir));
      }
    }
    return refusals.length === 0 ? null : refusals.join('\n').trimEnd();
  },
  onError: 'refuse',
});

const workControllerGate = workControllerGateOf({ desk: underDesk, where: gitWhere });

/** What the role-deny gate reads from the world, so a test can replace it. */
export interface RoleDenyReadings {
  readonly defaultBranch: (cwd: string) => Promise<string>;
  readonly currentBranch: (cwd: string, scriptDir: string) => Promise<string>;
  /** The real path of the running gate bundle. */
  readonly gatePath: () => string;
  /** The real path of the working tree `cwd` lies in, `''` where it lies in none. */
  readonly treeRoot: (cwd: string) => string;
}

/** The real path of this module's own file — the bundle a role's hook runs. */
const ownGatePath = (): string => realpathSync(fileURLToPath(import.meta.url));

/** The nearest directory at or above `cwd` that holds a `.git` entry (a checkout or a worktree), as a real path; `''` where none does. */
const nearestTreeRoot = (cwd: string): string => {
  let dir = realpathSync(cwd);
  for (;;) {
    if (existsSync(join(dir, '.git'))) return dir;
    const parent = dirname(dir);
    if (parent === dir) return '';
    dir = parent;
  }
};


/**
 * `role-deny`: a non-reviewer role's own gate — refuses a commit-status
 * write, a review run, a merge, a push to the default branch, a commit
 * message closing an issue, or a write to a path `rules/role-gate.ts`
 * protects (`.claude/**`, `scripts/check-*.sh`, `skills/plot/scripts/*-gate.sh`,
 * `skills/plot/scripts/board/**`, `.github/workflows/**`, and the role-deny
 * rule and this entry).
 *
 * The settings files run this bundle from `$PLOT_ROLE_GATE`, a path the role
 * start sets to the default branch's copy outside the role's tree, and deny
 * every call when it names no file. When this bundle's own real path lies
 * inside the working tree the hook's cwd is in, every call is refused: a gate
 * the role can rewrite is no gate.
 *
 * Only a role whose settings file wires this gate's name ever runs it — it is
 * not in {@link GATES}, so an unqualified `--all` never applies it to the
 * master agent or a desk worker. The path half reads `path`, a second stdin
 * field `run()` parses alongside `command` and passes through for this gate
 * alone; the five command predicates ignore it, the same way every other
 * gate here ignores the fields it does not read.
 */
export const roleDenyGateOf = (readings: RoleDenyReadings): Gate & { readonly askPath: (path: string) => Promise<string | null> } => ({
  name: 'role-deny',
  wants: (command) => command !== '',
  ask: async (command) => {
    const cwd = process.cwd();
    const gatePath = readings.gatePath();
    if (gateInsideTree(gatePath, readings.treeRoot(cwd))) return gateInsideTreeRefusal(gatePath);
    const scriptDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
    const [defaultBranch, currentBranch] = await Promise.all([
      readings.defaultBranch(cwd),
      readings.currentBranch(cwd, scriptDir),
    ]);
    return roleDeniesCommand(command, defaultBranch, currentBranch, roleOwnBranch(process.env.PLOT_ROLE_BRANCH ?? '', currentBranch));
  },
  askPath: async (path) => {
    if (path === '') return null;
    const gatePath = readings.gatePath();
    if (gateInsideTree(gatePath, readings.treeRoot(process.cwd()))) return gateInsideTreeRefusal(gatePath);
    return roleDeniesPath(path);
  },
  onError: 'refuse',
});

const roleDenyGate = roleDenyGateOf({
  defaultBranch: gitDefaultBranch,
  currentBranch: gitCurrentBranch,
  gatePath: ownGatePath,
  treeRoot: nearestTreeRoot,
});

/** The gates `--list` and `--all` enumerate — the work gates a desk's and the master agent's hooks run. */
export const GATES: readonly Gate[] = [briefNameGate, workControllerGate, briefPushGate];

/**
 * Gates reachable only by naming them explicitly — never through `--list` or
 * `--all`. `role-deny` lives here, not in {@link GATES}: an unqualified
 * `--all` is this repository's own project-wide hook registration
 * (`plot-install-hooks.sh`, `plot-work-gates.sh`), run by the master agent and
 * a desk worker, and a pinned `gh pr merge --match-head-commit` that the
 * controller gate allows there must not be refused a second time by a gate
 * meant for a non-reviewer role agent's settings file alone.
 */
export const NAME_ONLY_GATES: readonly Gate[] = [roleDenyGate];

/** The CLI: `--list`, `--all`, or gate names. Writes refusals to stderr. */
export const run = async (argv: readonly string[]): Promise<number> => runEntry(argv, GATES, NAME_ONLY_GATES);

// Only when RUN, never when imported. `pathToFileURL` over the realpath, for
// the reason `deliver.ts` records: `/tmp` is a symlink on macOS.
if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  void endEntry(await run(process.argv.slice(2)));
}
