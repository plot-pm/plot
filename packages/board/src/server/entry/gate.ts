import { existsSync, lstatSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { MANAGED_PROCESS_MARKERS, controllerHttpAction, controllerInvocation, unreadableWord } from '@plot-pm/domain/rules/ci-suite';
import {
  actionEntry,
  carriesSpikeFlag,
  controllerGateArm,
  controllerRefusal,
  finalControllerRefusal,
  hasNoReceipt,
  isFinalHttpAction,
  mayRunController,
  mergeTargets,
  prHoldMergeRefusal,
  prHoldUnreadRefusal,
  withoutMessageSinks,
  withoutQuotedHeredocs,
  type ControllerGateReadings,
} from '@plot-pm/domain/rules/controller-gate';
import {
  commitDirs,
  gatesMainCheckout,
  gatesStrandingReset,
  gitWriteDirs,
  mainCheckoutWriteRefusal,
  makesCommit,
  mutatesGitState,
  strandingResetRefusal,
  strandsTree,
  treeStrandingResetDirs,
} from '@plot-pm/domain/rules/main-checkout-write';
import { SPAWN_CONTRACT, spawnContractReading } from '@plot-pm/domain/rules/spawn-contract';
import { endEntry } from '@plot-pm/domain/adapters/entry-exit';
import { licensedSpike, type LicensedSpike } from '@plot-pm/domain/rules/spike';
import type { PlanRecord } from '@plot-pm/domain/ports/plan-store';
import type { PrHoldReading } from '@plot-pm/domain/entities/pr-hold-person';
import type { PortResult } from '@plot-pm/domain';
import { prPersonHold } from '@plot-pm/domain/rules/pr-hold-person';

/**
 * The `node` entry point `plot-gates.sh` launches: one PreToolUse hook that
 * answers every public Plot gate for a Bash call. The work entry, `work-gate.ts`
 * behind `plot-work-gates.sh`, answers the gates that guard fleet work, and
 * imports its shared parts from here.
 *
 * ```
 * echo '{"tool_input":{"command":"git commit -m x"}}' | plot-gate.mjs --all
 * echo '{"tool_input":{"command":"git commit -m x"}}' | plot-gate.mjs state controller
 * plot-gate.mjs --list
 * ```
 *
 * **Exit 2 refuses and stderr reaches the agent; any other exit allows.** That
 * is the hook contract, and it does not change here. Only `tool_input.command`
 * is read from the hook JSON, once.
 *
 * **One start replaces five.** Measured 2026-10-10 on `c9d63311d` for `ls -la`
 * (no commit, no gated script): the five `plot-*-gate.sh` hooks cost 70.5 ms
 * wall and 59 ms CPU summed; one `bash` → `exec node` launcher over a small
 * bundle costs 33.9 ms wall and 28 ms CPU. Five launchers would cost
 * 140–310 ms CPU, so the entry answers every gate in one process.
 *
 * **Ask first, load later.** A gate declares `wants(command)`, a pure
 * predicate, and `ask(command)`, which is where its adapters are imported
 * (`await import(...)`). A call no gate wants never loads an adapter. Gates
 * register by adding a row to `GATES`.
 *
 * **One gate's failure never decides another's answer.** Each gate runs inside
 * its own `try`. A gate that throws in `wants` or `ask` is named on stderr and
 * answers by its own `onError`: `'allow'` lets the call through and says the
 * gate went UNVERIFIED; `'refuse'` exits 2 and names the gate (#1245).
 */

/** One gate: when it applies and how it answers. */
export interface Gate {
  /** The name given on the command line, e.g. `state` for `plot-state-gate.sh`. */
  readonly name: string;
  /** Pure: whether this gate needs any reading for `command`. */
  readonly wants: (command: string) => boolean;
  /** The refusal text, or `null` to allow. Imports its adapters lazily. */
  readonly ask: (command: string) => Promise<string | null>;
  /** The answer when `wants` or `ask` throws: allow and say so, or refuse. */
  readonly onError: 'allow' | 'refuse';
}

/**
 * The distinct repository roots a commit-gate must ask about for `command`,
 * resolved from {@link commitDirs} against `cwd`. One entry per distinct
 * root — never one per `commitDirs` entry — because the `state` gate spends a
 * single-use receipt per transition: `git commit -m a && git -C sub commit -m
 * b` in one worktree must ask once, or a second ask finds its own receipt
 * already spent and refuses a transition its first ask already cleared.
 *
 * An `'unplaced'` entry (a `-C` or `cd` argument the text cannot give) is
 * read at `process.cwd()`, same as a gate with no root loop would read it
 * today, and reported on stderr naming `gateName` and `command` — the panel's
 * explicit rejection of a silent allow for a call no root loop can place.
 *
 * A command with no committing call the walk can read — one only the
 * `git commit` substring floor matches — is read at `cwd`, so each gate takes
 * its whole-line reading there.
 *
 * A root `refs.repoRoot()` cannot resolve is dropped: with no root, a gate
 * cannot place the call in any checkout to ask about, the same as today's
 * single-root gates already read a failed `repoRoot()` as "nothing to ask".
 *
 * @param command - the command line.
 * @param cwd - the working directory the hook itself runs in.
 * @param scriptDir - the script directory passed to `refsGit`.
 * @param gateName - the gate naming an unplaced entry on stderr.
 */
export const commitRootsFor = async (command: string, cwd: string, scriptDir: string, gateName: string): Promise<readonly string[]> => {
  const { refsGit } = await import('@plot-pm/domain/adapters/refs/refs-git');
  const roots = new Set<string>();
  const dirs = commitDirs(command);
  // A line only the `git commit` substring floor matches (`bash -c "git
  // commit -am x"`, `sudo git commit`) has no committing call the walk can
  // read, so it is read at `cwd` as a whole line.
  for (const dir of dirs.length === 0 ? [null] : dirs) {
    if (dir === 'unplaced') {
      process.stderr.write(`${gateName}: a committing call's directory is not given in the text: ${command}\n`);
    }
    const at = dir === 'unplaced' || dir === null ? cwd : resolve(cwd, dir);
    const root = await refsGit({ repoRoot: at, scriptDir }).repoRoot();
    if (root.ok) roots.add(root.value);
  }
  return [...roots];
};

/**
 * `bundle-commit`: refuses a commit that stages a generated board bundle.
 *
 * `wants` is a pure string test — no adapter loads for a command with no
 * `git commit` in it. `ask` asks once per distinct repository root among the
 * committing calls `command` makes ({@link commitRootsFor}); within a root it
 * reads that root's `packages/board/build.ts` (a repository with none builds
 * no bundle, so it allows), the staged paths and, only when one of them is in
 * the declared set, the merge base the commit will have against
 * `origin/main` (over every `MERGE_HEAD` during a merge) and the (mode, sha)
 * it holds at each such path. All of it goes to {@link bundleCommitRefusal},
 * which compares it with the index; the first root that refuses decides.
 */
const bundleCommitGate: Gate = {
  name: 'bundle-commit',
  wants: (command) => command.includes('git commit') || makesCommit(command),
  ask: async (command) => {
    const { refsGit } = await import('@plot-pm/domain/adapters/refs/refs-git');
    const { bundleCommitPaths, bundleCommitRefusal, shippedPathsOf } = await import(
      '@plot-pm/domain/rules/bundle-commit'
    );

    const cwd = process.cwd();
    const scriptDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
    const roots = await commitRootsFor(command, cwd, scriptDir, 'bundle-commit');
    for (const root of roots) {
      const refs = refsGit({ repoRoot: root, scriptDir });

      const buildFile = join(root, 'packages/board/build.ts');
      if (!existsSync(buildFile)) continue;
      const generated = shippedPathsOf(readFileSync(buildFile, 'utf8'));
      if (generated.length === 0) continue;

      const staged = await refs.stagedEntries();
      if (!staged.ok) continue;
      const touched = bundleCommitPaths({ generated, staged: staged.value });
      if (touched.length === 0) continue;

      // The base the commit will have: against a merge in progress, the merge
      // base of `origin/main`, `HEAD` and every `MERGE_HEAD`. Every failed read
      // reaches the rule as `null` and refuses there.
      const parents = await refs.mergeParents();
      const heads: string[] = [];
      let readable = parents.ok;
      for (const head of parents.ok ? parents.value : []) {
        const resolved = await refs.resolve(head);
        if (resolved.ok) heads.push(resolved.value);
        else readable = false;
      }
      const mergeBaseResult = readable ? await refs.mergeBase('origin/main', 'HEAD', ...heads) : null;
      const mergeBase = mergeBaseResult?.ok ? mergeBaseResult.value : null;
      const entries = mergeBase === null ? null : await refs.entriesAt(mergeBase, touched);
      const mainTip = await refs.resolve('origin/main');

      const refusal = bundleCommitRefusal({
        generated,
        staged: staged.value,
        mergeBase,
        atMergeBase: entries?.ok ? entries.value : null,
        mainTip: mainTip.ok ? mainTip.value : null,
        merging: heads.length > 0,
      });
      if (refusal !== null) return refusal;
    }
    return null;
  },
  onError: 'allow',
};

/**
 * `state`: refuses a commit that changes a `State:` line in a plan or sprint
 * file's `## Status` section unless a receipt from the script that owns the
 * write clears it.
 *
 * `wants` is a pure string test. `ask` reads the index (deletions and modes
 * included), the working tree's changes and the show-prefix; `effectivePaths`
 * decides which paths the commit carries and, for each, whether it takes the
 * staged text or the working copy (`-a`, `--all` or a chained `git add`, which
 * runs after this hook). For each path under the plan or sprint directory, and
 * for the old path of each rename git paired, it reads `HEAD`'s version and
 * the version the commit takes, each with whether it is a symbolic link (the
 * mode git holds, or `lstat` for a working copy, which is never followed).
 * It also reads `MERGE_HEAD` (worktree-aware, octopus included) and, for each
 * path, every other parent's version the same way; a plain commit reads
 * `MERGE_HEAD` as absent and so reads no other parents. `stateTransitionsOf`
 * finds the transitions — a merge whose staged text equals another parent's
 * clears with no receipt — and only then is a path's receipt spent. A failed
 * config read throws, which `onError: 'allow'` reports as UNVERIFIED; an
 * unreadable `HEAD` or index allows. A transition seen with no clearing
 * receipt refuses.
 */
const stateGate: Gate = {
  name: 'state',
  wants: (command) => command.includes('git commit') || makesCommit(command),
  ask: async (command) => {
    const { refsGit } = await import('@plot-pm/domain/adapters/refs/refs-git');
    const { scriptsShell } = await import('@plot-pm/domain/adapters/scripts/scripts-shell');
    const { stateReceiptsFile } = await import('@plot-pm/domain/adapters/state-receipts/state-receipts-file');
    const { chainedAddsOf } = await import('@plot-pm/domain/rules/chained-add');
    const { commitCallsOf } = await import('@plot-pm/domain/rules/main-checkout-write');
    const {
      SYMLINK_MODE,
      effectivePaths,
      lifecycleKindOf,
      pickedClears,
      pickedTransitionOf,
      receiptOf,
      squashOfStateTip,
      stateTransitionRefusal,
      stateTransitionsOf,
    } = await import('@plot-pm/domain/rules/state-transition');
    const { writeTarget } = await import('@plot-pm/domain/rules/write-target');
    const { gitBlobOid } = await import('./ladder.ts');

    const cwd = process.cwd();
    const scriptDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
    const roots = await commitRootsFor(command, cwd, scriptDir, 'state');
    const calls = commitCallsOf(command);
    const at = (dir: string | null | 'unplaced') => (dir === null || dir === 'unplaced' ? cwd : resolve(cwd, dir));

    // `effectivePaths`'s `inRoot` is a synchronous predicate, so every distinct
    // dir a chained add or committing call names is resolved to its own root
    // once, ahead of the per-root loop below.
    const rootByDir = new Map<string | null | 'unplaced', string | null>();
    const resolveDir = async (dir: string | null | 'unplaced') => {
      if (rootByDir.has(dir)) return;
      const read = await refsGit({ repoRoot: at(dir), scriptDir }).repoRoot();
      rootByDir.set(dir, read.ok ? read.value : null);
    };
    for (const add of chainedAddsOf(command)) await resolveDir(add.dir);
    for (const call of calls) await resolveDir(call.placed ? call.dir : 'unplaced');

    const uncleared = [];

    for (const root of roots) {
      const refs = refsGit({ repoRoot: root, scriptDir });

      const scripts = scriptsShell({ repoRoot: root, scriptDir });
      const planDir = await scripts.config('Plan directory', 'docs/plans/');
      const sprintDir = await scripts.config('Sprint directory', 'docs/sprints/');
      if (!planDir.ok || !sprintDir.ok) throw new Error('the Plan directory or Sprint directory config read failed');

      const staged = await refs.stagedEntries();
      const workingChanges = await refs.workingChanges();
      const showPrefix = await refs.showPrefix();
      if (!staged.ok) continue;

      const own = calls.find((call) => call.placed && rootByDir.get(call.dir) === root);
      const commitArgs = own === undefined ? null : own.args;
      const carried = effectivePaths(
        {
          staged: staged.value.map((entry) => entry.path),
          workingChanges: workingChanges.ok ? workingChanges.value : [],
          showPrefix: showPrefix.ok ? showPrefix.value : '',
        },
        command,
        commitArgs,
        (dir) => rootByDir.get(dir) === root,
      );

      // `ls-tree` reads its pathspec against the cwd, so `HEAD`'s mode is read
      // from the repository root.
      const atRoot = refsGit({ repoRoot: root, scriptDir });
      const versionAt = async (ref: string, path: string) => {
        const text = await refs.showFile(ref, path);
        if (!text.ok) return null;
        const blobs = await atRoot.listBlobs(ref, path);
        const link = blobs.ok && blobs.value.some((blob) => blob.path === path && blob.mode === SYMLINK_MODE);
        return { text: text.value, link };
      };
      const headOf = (path: string) => versionAt('HEAD', path);
      // `MERGE_HEAD` exists only between a merge that did not fast-forward and
      // the commit that completes it, so a plain commit reads no other parents.
      const mergeParents = await refs.mergeParents();
      const otherParentShas = mergeParents.ok ? mergeParents.value : [];
      // A merge parent proves provenance only where `origin/<main>` contains
      // it (`no` and `unknown` count it out) and only against its merge base
      // with `HEAD`, which tells whose move a change is. A plain commit reads
      // neither.
      let provenance: readonly { sha: string; base: string | null; contained: boolean }[] = [];
      if (otherParentShas.length > 0) {
        const stateMainRead = await scripts.config('Main branch', '');
        let stateMain = stateMainRead.ok ? stateMainRead.value.trim() : '';
        if (stateMain === '') {
          const head = await refs.defaultBranch();
          stateMain = head.ok && head.value.trim() !== '' ? head.value.trim() : 'main';
        }
        provenance = await Promise.all(
          otherParentShas.map(async (sha) => {
            const [containment, base] = await Promise.all([
              refs.contains(sha, `origin/${stateMain}`),
              refs.mergeBase('HEAD', sha),
            ]);
            return {
              sha,
              base: base.ok && base.value.trim() !== '' ? base.value.trim() : null,
              contained: containment.ok && containment.value === 'yes',
            };
          }),
        );
      }
      // A merge base that holds no such path reads as an empty text, so a file
      // the other side added counts against `HEAD`'s side holding none; only a
      // merge base that cannot be read reads as `null`.
      const baseVersionAt = async (ref: string, path: string) => {
        const version = await versionAt(ref, path);
        if (version !== null) return version;
        const blobs = await atRoot.listBlobs(ref, path);
        return blobs.ok && !blobs.value.some((blob) => blob.path === path) ? { text: '', link: false } : null;
      };
      const otherParentsOf = async (path: string) =>
        Promise.all(
          provenance.map(async ({ sha, base, contained }) => ({
            version: await versionAt(sha, path),
            base: base === null ? null : await baseVersionAt(base, path),
            contained,
          })),
        );
      const indexModes = new Map(staged.value.map((entry) => [entry.path, entry.indexMode]));
      const readings = [];
      for (const { path, carries } of carried) {
        const kind = lifecycleKindOf(path, planDir.value.trim(), sprintDir.value.trim());
        if (kind === null) continue;
        let committed = null;
        if (carries === 'working') {
          try {
            const full = join(root, path);
            committed = lstatSync(full).isSymbolicLink()
              ? { text: readlinkSync(full), link: true }
              : { text: readFileSync(full, 'utf8'), link: false };
          } catch {
            // No working copy: the commit carries a deletion.
          }
        } else {
          const index = await refs.showFile(':0', path);
          if (index.ok) committed = { text: index.value, link: indexModes.get(path) === SYMLINK_MODE };
        }
        readings.push({ path, kind, head: await headOf(path), committed, otherParents: await otherParentsOf(path) });
      }
      // Git pairs a staged rename into one entry under its new path, so the
      // path it left is read here.
      for (const entry of staged.value) {
        if (entry.from === undefined || readings.some((reading) => reading.path === entry.from)) continue;
        const kind = lifecycleKindOf(entry.from, planDir.value.trim(), sprintDir.value.trim());
        if (kind !== null) {
          readings.push({
            path: entry.from,
            kind,
            head: await headOf(entry.from),
            committed: null,
            otherParents: await otherParentsOf(entry.from),
          });
        }
      }

      // A rebase or cherry-pick stopped on a conflict re-presents the commit it is
      // replaying; its own first run already spent the receipt, so a transition
      // the picked commit made identically against its own first parent clears
      // with no second receipt. `git am --continue` leaves neither file and reads
      // as a plain commit, carrying no picked commit to compare against.
      const pickedRead = await refs.pickedHead();
      const pickedSha = pickedRead.ok ? pickedRead.value : null;
      const pickedValueAt = async (path: string) => {
        if (pickedSha === null) return null;
        const [parent, picked] = await Promise.all([refs.showFile(`${pickedSha}^`, path), refs.showFile(pickedSha, path)]);
        return { parentText: parent.ok ? parent.value : null, pickedText: picked.ok ? picked.value : null };
      };

      // A squash of the state ref's tip (`[decision-gate-accepts-state-tip-squash]`,
      // plan `state-branch`) carries lifecycle writes the state ref already took
      // under their receipts, so its tree equals the tip's.
      let squash = false;
      const stateKey = await scripts.config('State branch', '');
      if (stateKey.ok && stateKey.value.trim() !== '') {
        const head = await refs.defaultBranch();
        const target = writeTarget(stateKey.value, head.ok ? head.value : 'main');
        if (target.kind === 'state') {
          const tip = await refs.resolve(target.trackRef);
          const tipTree = tip.ok ? await refs.resolve(`${tip.value}^{tree}`) : null;
          const indexTree = await refs.indexTree();
          squash = squashOfStateTip(
            indexTree.ok ? indexTree.value.trim() : '',
            tipTree !== null && tipTree.ok ? tipTree.value.trim() : '',
            otherParentShas,
          );
        }
      }

      const receipts = stateReceiptsFile(root, gitBlobOid);
      for (const transition of stateTransitionsOf(readings, planDir.value.trim(), sprintDir.value.trim())) {
        if (squash) continue;
        const { key, value } = receiptOf(transition);
        const spent = await receipts.spend(key, value);
        if (spent.ok && spent.value) continue;
        const picked = await pickedValueAt(transition.path);
        if (picked !== null) {
          const { before, after } = pickedTransitionOf(transition.field, picked.parentText, picked.pickedText);
          if (pickedClears(transition, before, after)) continue;
        }
        uncleared.push(transition);
      }
    }
    return stateTransitionRefusal(uncleared);
  },
  onError: 'allow',
};

/**
 * Refuses a commit that adds or moves a sprint member line onto an open sprint
 * while the plan's `- **Sprint:**` field disagrees with `sprintOfPlan` over the
 * tree the commit leaves.
 *
 * Reads what `stateGate` reads: `effectivePaths` decides which paths the commit
 * carries and whether each takes the staged text or the working copy. `HEAD` is
 * the base. A plan whose field a commit sets to a sprint that does not list it
 * is reported on stderr and never refused. A failed config read throws, which
 * `onError: 'allow'` reports as UNVERIFIED.
 */
const sprintMemberGate: Gate = {
  name: 'sprint-member',
  wants: (command) => command.includes('git commit') || makesCommit(command),
  ask: async (command) => {
    const { refsGit } = await import('@plot-pm/domain/adapters/refs/refs-git');
    const { scriptsShell } = await import('@plot-pm/domain/adapters/scripts/scripts-shell');
    const { chainedAddsOf } = await import('@plot-pm/domain/rules/chained-add');
    const { commitCallsOf } = await import('@plot-pm/domain/rules/main-checkout-write');
    const { effectivePaths } = await import('@plot-pm/domain/rules/state-transition');
    const { sprintMemberRefusalText } = await import('@plot-pm/domain/rules/sprint-member-gate');
    const { checkSprintMembers } = await import('./sprint-member-check.ts');

    const cwd = process.cwd();
    const scriptDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
    const roots = await commitRootsFor(command, cwd, scriptDir, 'sprint-member');
    const calls = commitCallsOf(command);
    const at = (dir: string | null | 'unplaced') => (dir === null || dir === 'unplaced' ? cwd : resolve(cwd, dir));
    const rootByDir = new Map<string | null | 'unplaced', string | null>();
    const resolveDir = async (dir: string | null | 'unplaced') => {
      if (rootByDir.has(dir)) return;
      const read = await refsGit({ repoRoot: at(dir), scriptDir }).repoRoot();
      rootByDir.set(dir, read.ok ? read.value : null);
    };
    for (const add of chainedAddsOf(command)) await resolveDir(add.dir);
    for (const call of calls) await resolveDir(call.placed ? call.dir : 'unplaced');

    const texts: string[] = [];
    for (const root of roots) {
      const refs = refsGit({ repoRoot: root, scriptDir });
      const scripts = scriptsShell({ repoRoot: root, scriptDir });
      const planDirRead = await scripts.config('Plan directory', 'docs/plans/');
      const sprintDirRead = await scripts.config('Sprint directory', 'docs/sprints/');
      if (!planDirRead.ok || !sprintDirRead.ok) throw new Error('the Plan directory or Sprint directory config read failed');
      const planDir = planDirRead.value.trim().replace(/\/+$/, '');
      const sprintDir = sprintDirRead.value.trim().replace(/\/+$/, '');

      const staged = await refs.stagedEntries();
      const workingChanges = await refs.workingChanges();
      const showPrefix = await refs.showPrefix();
      if (!staged.ok) continue;
      const own = calls.find((call) => call.placed && rootByDir.get(call.dir) === root);
      const carried = effectivePaths(
        {
          staged: staged.value.map((entry) => entry.path),
          workingChanges: workingChanges.ok ? workingChanges.value : [],
          showPrefix: showPrefix.ok ? showPrefix.value : '',
        },
        command,
        own === undefined ? null : own.args,
        (dir) => rootByDir.get(dir) === root,
      );

      // What the commit leaves, per carried path; `null` is a deletion.
      const left = new Map<string, string | null>();
      for (const { path, carries } of carried) {
        if (!path.startsWith(`${planDir}/`) && !path.startsWith(`${sprintDir}/`)) continue;
        if (carries === 'working') {
          try {
            left.set(path, readFileSync(join(root, path), 'utf8'));
          } catch {
            left.set(path, null);
          }
        } else {
          const index = await refs.showFile(':0', path);
          left.set(path, index.ok ? index.value : null);
        }
      }
      if (left.size === 0) continue;

      const headText = async (path: string) => {
        const text = await refs.showFile('HEAD', path);
        return text.ok ? text.value : null;
      };
      const listed = async (dir: string) => {
        const base = dir.replace(/\/+$/, '');
        const blobs = await refs.listBlobs('HEAD', base);
        const names = new Set((blobs.ok ? blobs.value : []).map((blob) => blob.path));
        for (const [path, text] of left) if (text !== null && path.startsWith(`${base}/`)) names.add(path);
        return [...names].filter((p) => p.endsWith('.md') && !p.slice(base.length + 1).includes('/'));
      };
      const answer = await checkSprintMembers(
        { list: listed, before: headText, after: async (path) => (left.has(path) ? left.get(path)! : headText(path)) },
        [...left.keys()],
        planDir,
        sprintDir,
      );
      for (const notice of answer.notices) {
        process.stderr.write(`sprint-member: plan '${notice.slug}' names sprint '${notice.field}', which does not list it yet (not refused).\n`);
      }
      const text = sprintMemberRefusalText(answer.refusals);
      if (text !== null) texts.push(text);
    }
    return texts.length === 0 ? null : texts.join('\n');
  },
  onError: 'allow',
};

/**
 * The branch a plan's `Spike approved:` record licenses, or why it licenses none.
 *
 * @param record - the plan as the plan store parsed it.
 * @returns `licensedSpike`'s answer over the record and the plan's slices.
 */
export const spikeBranchOfRecord = (record: PlanRecord): LicensedSpike =>
  licensedSpike(record.spikeApprovedRaw, record.slices);

/**
 * The plan text's licensed spike, parsed in a private scratch directory.
 *
 * An unparseable plan answers `spike-record-absent`: it admits nothing.
 */
const licensedSpikeOf = async (text: string, planPath: string, cwd: string, scriptDir: string): Promise<LicensedSpike> => {
  const { planStoreShell } = await import('@plot-pm/domain/adapters/plan-store/plan-store-shell');
  const store = planStoreShell({ repoRoot: cwd, scriptDir });
  const dir = mkdtempSync(join(tmpdir(), 'plot-gate-plan-'));
  try {
    const scratch = join(dir, basename(planPath));
    const written = await store.writeText(scratch, text);
    if (!written.ok) return { licensed: false, reason: 'spike-record-absent' };
    const read = await store.readPlan(scratch);
    if (!read.ok) return { licensed: false, reason: 'spike-record-absent' };
    return spikeBranchOfRecord(read.value);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

/**
 * `phase`: refuses an implementation commit while its plan is still Draft or
 * Design on a shared ref, and a commit on a branch named in `.plot/hold`.
 *
 * `wants` is a pure string test. `ask` reads the current branch, the config
 * (`Plan directory`, `Story directory`, `Branch prefixes`, `Main branch`) and
 * `effectivePaths`. `holdRefusal` runs first and for any branch. For a branch
 * under an implementation prefix whose commit carries a path outside the
 * plan directory, it reads the plan from `origin/<main>`, then
 * from `origin/<branch>`, never the working tree. A plan on neither shared ref
 * but present locally, and an unreadable `origin/<main>`, allow and print that
 * the phase went UNVERIFIED; a plan nowhere allows silently. A failed config
 * read throws, which `onError: 'allow'` reports as UNVERIFIED.
 */
const phaseGate: Gate = {
  name: 'phase',
  wants: (command) => command.includes('git commit') || makesCommit(command),
  ask: async (command) => {
    const { refsGit } = await import('@plot-pm/domain/adapters/refs/refs-git');
    const { scriptsShell } = await import('@plot-pm/domain/adapters/scripts/scripts-shell');
    const { commitCallsOf } = await import('@plot-pm/domain/rules/main-checkout-write');
    const { effectivePaths } = await import('@plot-pm/domain/rules/state-transition');
    const {
      holdRefusal,
      implementationPrefixesOf,
      mergeOwnPathsOf,
      outsidePlanDir,
      phaseGateRefusal,
      planPathFor,
      knownPhaseOf,
      planPhaseOf,
      slugOfBranch,
      unpushedPlanNote,
      unreadableRefNote,
    } = await import('@plot-pm/domain/rules/phase-gate');

    const cwd = process.cwd();
    const scriptDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
    const roots = await commitRootsFor(command, cwd, scriptDir, 'phase');
    const calls = commitCallsOf(command);
    const at = (dir: string | null | 'unplaced') => (dir === null || dir === 'unplaced' ? cwd : resolve(cwd, dir));

    // `effectivePaths`'s `inRoot` is a synchronous predicate, so every distinct
    // dir a committing call names is resolved to its own root once, ahead of
    // the per-root loop below.
    const rootByDir = new Map<string | null | 'unplaced', string | null>();
    for (const call of calls) {
      const dir = call.placed ? call.dir : 'unplaced';
      if (rootByDir.has(dir)) continue;
      const read = await refsGit({ repoRoot: at(dir), scriptDir }).repoRoot();
      rootByDir.set(dir, read.ok ? read.value : null);
    }

    for (const root of roots) {
      const refs = refsGit({ repoRoot: root, scriptDir });
      const branchRead = await refs.currentBranch();
      if (!branchRead.ok) continue;
      const branch = branchRead.value;

      const scripts = scriptsShell({ repoRoot: root, scriptDir });
      const planDirRead = await scripts.config('Plan directory', 'docs/plans/');
      const storyDirRead = await scripts.config('Story directory', 'docs/stories/');
      const prefixRead = await scripts.config('Branch prefixes', 'idea/, feature/, bug/, docs/, infra/');
      if (!planDirRead.ok || !storyDirRead.ok || !prefixRead.ok) {
        throw new Error('the Plan directory, Story directory or Branch prefixes config read failed');
      }
      const homes = {
        planDir: planDirRead.value.trim().replace(/\/+$/, ''),
        storyDir: storyDirRead.value.trim().replace(/\/+$/, ''),
      };

      const own = calls.find((call) => call.placed && rootByDir.get(call.dir) === root);
      const commitArgs = own === undefined ? null : own.args;
      const staged = await refs.stagedPaths();
      const workingChanges = await refs.workingChanges();
      const showPrefix = await refs.showPrefix();
      let paths = (
        staged.ok
          ? effectivePaths(
              {
                staged: staged.value.map((entry) => entry.path),
                workingChanges: workingChanges.ok ? workingChanges.value : [],
                showPrefix: showPrefix.ok ? showPrefix.value : '',
              },
              command,
              commitArgs,
              (dir) => rootByDir.get(dir) === root,
            )
          : []
      ).map((entry) => entry.path);

      const mainRead = await scripts.config('Main branch', '');
      let main = mainRead.ok ? mainRead.value.trim() : '';
      if (main === '') {
        const head = await refs.defaultBranch();
        main = head.ok && head.value.trim() !== '' ? head.value.trim() : 'main';
      }
      const mainRef = `origin/${main}`;

      // Completing a conflicted `git merge origin/<main>` stages every path the
      // merge resolved, including every path main touched that the branch never
      // did; those are not the branch's own and must not trip the checks below.
      // The carve-out runs only once every `MERGE_HEAD` commit is confirmed
      // contained in `origin/<main>` — never on `no` or `unknown` — so a merge of
      // some other branch gets no such pass.
      const mergeParentsRead = await refs.mergeParents();
      const mergeParentShas = mergeParentsRead.ok ? mergeParentsRead.value : [];
      if (mergeParentShas.length > 0) {
        const containments = await Promise.all(mergeParentShas.map((sha) => refs.contains(sha, mainRef)));
        if (containments.every((containment) => containment.ok && containment.value === 'yes')) {
          const entries = await refs.stagedEntries();
          const blobs = entries.ok
            ? entries.value.filter((entry) => entry.status !== 'deleted').map((entry) => ({ path: entry.path, sha: entry.indexSha }))
            : [];
          const atMergeHeads = await Promise.all(
            mergeParentShas.map(async (sha) => {
              const read = await refs.entriesAt(sha, blobs.map((blob) => blob.path));
              return read.ok ? read.value : {};
            }),
          );
          const drop = new Set(mergeOwnPathsOf(blobs, atMergeHeads));
          if (drop.size > 0) paths = paths.filter((path) => !drop.has(path));
        }
      }

      let hold: string | null = null;
      try {
        hold = readFileSync(join(root, '.plot', 'hold'), 'utf8');
      } catch {
        // No hold file holds nothing.
      }
      const held = holdRefusal({ branch, hold, paths, ...homes });
      if (held !== null) return held;

      const slug = slugOfBranch(branch, implementationPrefixesOf(prefixRead.value));
      if (slug === null || !paths.some((path) => outsidePlanDir(path, homes.planDir))) continue;

      let ref = mainRef;
      const mainTip = await refs.resolve(`${ref}^{commit}`);
      if (!mainTip.ok) {
        process.stderr.write(`${unreadableRefNote(ref)}\n`);
        continue;
      }

      // `ls-tree` reads its pathspec against the cwd, so the plan is listed
      // from the repository root: a commit run from a subdirectory reads the
      // same plan directory as one run from the top.
      const atRoot = refsGit({ repoRoot: root, scriptDir });
      const planOn = async (at: string): Promise<string | null> => {
        const tip = await refs.resolve(`${at}^{commit}`);
        if (!tip.ok) return null;
        const blobs = await atRoot.listBlobs(at, `${homes.planDir}/`);
        return blobs.ok ? planPathFor(blobs.value.map((blob) => blob.path), homes.planDir, slug) : null;
      };
      let planPath = await planOn(ref);
      if (planPath === null) {
        planPath = await planOn(`origin/${branch}`);
        if (planPath === null) {
          let local: string[] = [];
          try {
            local = readdirSync(join(root, homes.planDir)).map((name) => `${homes.planDir}/${name}`);
          } catch {
            // No plan directory: no local plan.
          }
          if (planPathFor(local, homes.planDir, slug) !== null) {
            process.stderr.write(`${unpushedPlanNote(slug, ref, branch)}\n`);
          }
          continue;
        }
        ref = `origin/${branch}`;
      }

      const text = await refs.showFile(ref, planPath);
      if (!text.ok) continue;
      const phase = knownPhaseOf(planPhaseOf(text.value));
      // Only a Design plan can admit a branch, so only then is the plan parsed.
      const spike = phase === 'design' ? await licensedSpikeOf(text.value, planPath, root, scriptDir) : undefined;
      const refusal = phaseGateRefusal({
        branch, slug, ref, phase, paths, planDir: homes.planDir,
        spikeBranch: spike?.licensed ? spike.branch : '',
        ...(spike && !spike.licensed ? { spikeUnlicensed: spike.reason } : {}),
      });
      if (refusal !== null) return refusal;
    }
    return null;
  },
  onError: 'allow',
};

/** Where a call runs, read from git. */
export interface Where {
  /** The repository's top-level path, or a failure where no git answers. */
  readonly root: { ok: true; value: string } | { ok: false };
  /** Whether the checkout is a linked worktree — a desk. */
  readonly linked: boolean;
}

/**
 * Reads {@link Where} through the refs port: `--show-toplevel`, then
 * `--absolute-git-dir` against `--git-common-dir`.
 *
 * A failed `linkedWorktree()` read reads as `linked: false`, the same as a
 * confirmed main checkout: with `root.ok`, the gate cannot tell a broken read
 * from the main checkout, and refusing is the safer default. A failed
 * `repoRoot()` read is the one case that allows — without a root, the gate
 * cannot place the command in any checkout at all.
 */
export const gitWhere = async (cwd: string, scriptDir: string): Promise<Where> => {
  const { refsGit } = await import('@plot-pm/domain/adapters/refs/refs-git');
  const refs = refsGit({ repoRoot: cwd, scriptDir });
  const root = await refs.repoRoot();
  if (!root.ok) return { root: { ok: false }, linked: false };
  const linked = await refs.linkedWorktree();
  return { root, linked: linked.ok && linked.value };
};

/** What the main-checkout gate reads from the world, so a test can replace it. */
export interface MainCheckoutReadings {
  readonly where: (cwd: string, scriptDir: string) => Promise<Where>;
}

/**
 * `main-checkout`: refuses an unattended agent's (`PLOT_UNATTENDED=1`) git
 * command that mutates `HEAD`, the index, or a ref in the repository's MAIN
 * checkout rather than a linked (desk) worktree.
 *
 * Without `PLOT_UNATTENDED=1`, or with `PLOT_MAIN_CHECKOUT_WRITER=1`, it allows
 * everything and reads nothing ({@link gatesMainCheckout}): an interactive
 * session, and the deliver, reslice, story, auto-deliver and brief runs whose
 * spawn sets the marker, commit in the main checkout by design. Otherwise
 * `wants` is a string test over {@link mutatesGitState}, so a read-only
 * command never reads git. `ask` reads, for each mutating call, the directory
 * its `cd` and `-C` arguments name (or the working directory) and refuses where that is
 * not a linked worktree. A root read that fails allows: without git this gate
 * cannot tell a desk from the main checkout. A linked-worktree read that fails
 * refuses instead ({@link gitWhere}): with a root, passing a broken read would
 * hide it behind a silent allow.
 *
 * A second arm ignores the marker: a mixed `git reset` in the main checkout is
 * refused for every unattended caller ({@link gatesStrandingReset}), because it
 * leaves the working tree behind `HEAD`. Each arm returns its OWN text: a
 * marked writer whose mixed reset trips the second arm reads {@link
 * strandingResetRefusal}, never a sentence about a missing marker it does
 * carry; the first arm's {@link mainCheckoutWriteRefusal} additionally names a
 * proven spawn-contract skew (#2728), read via {@link spawnContractReading}.
 */
export const mainCheckoutGateOf = (readings: MainCheckoutReadings): Gate => ({
  name: 'main-checkout',
  wants: (command) =>
    (gatesMainCheckout(process.env) && mutatesGitState(command)) || (gatesStrandingReset(process.env) && strandsTree(command)),
  ask: async (command) => {
    const cwd = process.cwd();
    const scriptDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
    // A marked writer is exempt from the gate but not from the mixed-reset refusal.
    const mainCheckoutArm = gatesMainCheckout(process.env);
    const dirs = mainCheckoutArm ? gitWriteDirs(command) : treeStrandingResetDirs(command);
    for (const dir of dirs) {
      const where = await readings.where(dir === null ? cwd : resolve(cwd, dir), scriptDir);
      if (where.root.ok && !where.linked) {
        return mainCheckoutArm
          ? mainCheckoutWriteRefusal(scriptDir, spawnContractReading(process.env))
          : strandingResetRefusal(scriptDir);
      }
    }
    return null;
  },
  onError: 'allow',
});

const mainCheckoutGate = mainCheckoutGateOf({ where: gitWhere });

/** The backend `plot-host.sh` resolves, or `''` where it does not answer. */
export const hostBackend = async (cwd: string, scriptDir: string): Promise<string> => {
  const { hostShell } = await import('@plot-pm/domain/adapters/host/host-shell');
  const backend = await hostShell({ repoRoot: cwd, scriptDir }).backend();
  return backend.ok ? backend.value : '';
};

/** Whether `dir` holds one of the markers of a managed process. */
export const holdsMarker = (dir: string): boolean => MANAGED_PROCESS_MARKERS.some((marker) => existsSync(join(dir, marker)));

/**
 * Whether `dir` or a directory above it holds `.plot-worker.pid`, the marker a
 * desk holds, or `.plot-verify.pid`, the marker of a verification run's `pin/`.
 *
 * PARTIAL: this closes the `CI suites` refusal for a tree that carries the
 * marker. Telling a verification session from an ordinary checkout at every
 * other call site of the controller gate ships with the next plugin release.
 */
export const underDesk = (dir: string): boolean => {
  for (let at = dir; ; at = dirname(at)) {
    if (holdsMarker(at)) return true;
    if (dirname(at) === at) return false;
  }
};

/** What the controller gate reads from the world, so a test can replace it. */
export interface ControllerReadings {
  readonly desk: (cwd: string) => boolean;
  readonly where: (cwd: string, scriptDir: string) => Promise<Where>;
  readonly backend: (cwd: string, scriptDir: string) => Promise<string>;
  /** Reads the PR hold record of `pr` from the state home that `cwd`'s repository shares with every worktree. */
  readonly prHold: (cwd: string, pr: number) => Promise<PortResult<PrHoldReading>>;
}

/**
 * Reads one PR's hold record from the state home under the common git
 * directory, so a linked worktree reads the main checkout's record.
 *
 * @param cwd - the working directory of the call.
 * @param pr - the PR's number.
 * @returns the store's reading; a failed result where the state home or the file does not read.
 */
export const prHoldReadingAt = async (cwd: string, pr: number): Promise<PortResult<PrHoldReading>> => {
  const { stateHomeAtSync } = await import('@plot-pm/domain/adapters/main-checkout');
  const { prHoldPersonFile } = await import('@plot-pm/domain/adapters/pr-hold-person/pr-hold-person-file');
  const answer = stateHomeAtSync(cwd);
  return 'home' in answer ? prHoldPersonFile(answer.home).read(pr) : { ok: false, why: 'failed' };
};

/**
 * The refusals for each merge in `command` whose PR a person's hold holds, or
 * whose hold does not read. A merge with no PR number gives nothing to read.
 */
const prHoldRefusals = async (readings: ControllerReadings, command: string, cwd: string, scriptDir: string): Promise<string[]> => {
  const prs = [...new Set(mergeTargets(command).flatMap(({ pr }) => (pr === null ? [] : [pr])))];
  const refusals: string[] = [];
  for (const pr of prs) {
    const read = await readings.prHold(cwd, pr);
    if (!read.ok) {
      refusals.push(prHoldUnreadRefusal(pr));
      continue;
    }
    const hold = prPersonHold(pr, read.value);
    if (hold.holds) refusals.push(prHoldMergeRefusal(hold, scriptDir));
  }
  return refusals;
};

/** The refusal for a word the gate cannot read (`unreadableWord`): final, with no receipt escape, and naming no action. */
const unreadableWordRefusal = (word: string): string =>
  `plot-controller-gate: refused — unreadable-word: ${JSON.stringify(word)} is a glob word the gate cannot read, and it may run a controller-owned script. Name the script without the pattern. No receipt bypasses this refusal.`;

/**
 * `controller`: the public half of the controller gate. It refuses a command
 * that runs a public controller action (`approve`, `deliver`, `release`,
 * `release-approve`, `release-finish`, `needs-design`, `supersede`,
 * `story-status`, `pr-hold`, `pr-hold-lift`; {@link actionEntry}) without the
 * controller's receipt, and a merge of a PR that a person's hold holds. The
 * work entry, `work-gate.ts`, answers every other action and the merge pin.
 *
 * `ask` runs in order: the single-quoted heredoc blank, then the
 * message-sink blank ({@link withoutMessageSinks} — a `git commit
 * -m`/`--message` value, the body of a heredoc the `git commit -F -` command
 * itself opens, and a `plot-state-receipt.sh --unowned-action` reason are
 * message text a process never runs, and a span that holds a substitution
 * stays); then, for a named call, a word `unreadableWord` names refuses as
 * `unreadable-word`, before git is read, from any checkout and with no receipt
 * escape; then a public action with no receipt escape refuses; then each
 * `gh pr merge <n>` and `plot-host.sh pr-merge <n>` reads PR `<n>`'s hold
 * record through `readings.prHold`, and a record that holds, a hold file that
 * does not read, or a failed read refuses before git is read, from any
 * checkout. Then git is read once: the repository root and whether it is a
 * linked worktree. No git allows and says it went UNVERIFIED; a linked
 * worktree (a desk) is a worker's own call and is allowed; else the action
 * receipt is read and left in place. No `.plot/state/` allows the action and
 * says it went UNVERIFIED.
 *
 * A git reading that throws allows the call and says so, unless the command
 * runs a public controller action: that refuses, because the gate cannot tell
 * a desk from the master agent.
 */
export const controllerGateOf = (readings: ControllerReadings): Gate => ({
  name: 'controller',
  wants: (command) => mayRunController(command),
  ask: async (command) => {
    const stripped = withoutMessageSinks(withoutQuotedHeredocs(command));
    if (!mayRunController(stripped)) return null;
    const cwd = process.cwd();
    const scriptDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');

    const unreadable = unreadableWord(stripped);
    if (unreadable !== null) return unreadableWordRefusal(unreadable);
    const invoked = controllerInvocation(stripped);
    const action = invoked !== null && actionEntry(invoked) === 'public' ? invoked : null;
    // A release approval, and an HTTP POST to a gated board route, refuse
    // before git is read and with no receipt able to clear them. `release`
    // also names a script call (`plot-deliver.sh --release`) that stays under
    // the receipt below — only its HTTP form is final here. `plot-ask.mjs`
    // writes its own receipt for `release-approve` before it decides, so a
    // receipt check would let that very call defeat the gate guarding it.
    if (action === 'release-approve') return finalControllerRefusal('release-approve', scriptDir);
    const httpAction = controllerHttpAction(stripped);
    if (httpAction !== null && actionEntry(httpAction) === 'public' && isFinalHttpAction(httpAction)) {
      return finalControllerRefusal(httpAction, scriptDir);
    }

    // A merge of a held PR refuses from any checkout: before git is read and
    // before the linked-worktree return, so a desk agent meets the hold too.
    const held = await prHoldRefusals(readings, stripped, cwd, scriptDir);
    if (held.length > 0) return held.join('\n').trimEnd();

    const facts: ControllerGateReadings = {
      named: true,
      guarded: action !== null,
      unattended: false,
      underDesk: false,
      where: null,
      suite: 'unasked',
    };
    let where: Where;
    try {
      where = await readings.where(cwd, scriptDir);
    } catch (error) {
      if (controllerGateArm({ ...facts, where: 'threw' }) === 'refuse-unread') throw error;
      process.stderr.write('plot-controller-gate: git could not be read here — controller routing went UNVERIFIED.\n');
      return null;
    }
    const { root, linked } = where;
    const arm = controllerGateArm({ ...facts, where: { rootOk: root.ok, linked, rootHoldsMarker: false } });
    if (arm === 'worker-own-call') return null;
    if (arm === 'unverified-no-git' || !root.ok) {
      process.stderr.write('plot-controller-gate: no git here — controller routing went UNVERIFIED.\n');
      return null;
    }
    if (action === null) return null;
    if (hasNoReceipt(action)) return finalControllerRefusal(action, scriptDir);
    if (!existsSync(join(root.value, '.plot', 'state'))) {
      process.stderr.write(`plot-controller-gate: no .plot/state/ — controller routing went UNVERIFIED for ${action}.\n`);
      return null;
    }
    const { actionReceiptsFile } = await import('@plot-pm/domain/adapters/action-receipts/action-receipts-file');
    const cleared = await actionReceiptsFile(root.value).clears(action);
    return cleared.ok && cleared.value ? null : controllerRefusal(action, scriptDir, carriesSpikeFlag(stripped));
  },
  onError: 'refuse',
});

const controllerGate = controllerGateOf({ desk: underDesk, where: gitWhere, backend: hostBackend, prHold: prHoldReadingAt });

/**
 * The `tool_input.file_path` or `tool_input.path` out of the hook JSON —
 * whichever a Write, Edit or NotebookEdit call names. Unreadable input, a
 * missing field or a non-string yields `''`, which {@link roleDeniesPath}
 * never refuses.
 */
export const pathOf = (stdin: string): string => {
  try {
    const toolInput = (JSON.parse(stdin) as { tool_input?: { file_path?: unknown; path?: unknown } })?.tool_input;
    const value = [toolInput?.file_path, toolInput?.path].find((candidate) => typeof candidate === 'string');
    return typeof value === 'string' ? value : '';
  } catch {
    return '';
  }
};

/** The gates `--list` and `--all` enumerate — the public gates every project's own hooks run. */
export const GATES: readonly Gate[] = [
  bundleCommitGate,
  stateGate,
  sprintMemberGate,
  controllerGate,
  phaseGate,
  mainCheckoutGate,
];

/** The exit codes the hook contract reads. */
export const EXIT = { allow: 0, refuse: 2 } as const;

/**
 * The Bash command out of the hook JSON. Unreadable input, a missing field or
 * a non-string yields the empty string, which no gate wants.
 */
export const commandOf = (stdin: string): string => {
  try {
    const command = (JSON.parse(stdin) as { tool_input?: { command?: unknown } })?.tool_input?.command;
    return typeof command === 'string' ? command : '';
  } catch {
    return '';
  }
};

/**
 * Run the named gates (every registered gate when `names` is `'all'`) against
 * one command. Returns the exit code; each refusal goes to `warn`.
 *
 * `path` carries `tool_input.file_path`/`tool_input.path` for a Write, Edit or
 * NotebookEdit call — `''` for a Bash call, which no gate here reads a path
 * for. A gate exposing `askPath` (today, only `role-deny`) is also asked
 * against `path` when it is non-empty; every other gate ignores it exactly as
 * it already ignores fields it does not destructure.
 */
export const runGates = async (
  gates: readonly Gate[],
  names: readonly string[] | 'all',
  command: string,
  warn: (line: string) => void,
  path = '',
): Promise<number> => {
  const selected =
    names === 'all'
      ? gates
      : names.flatMap((name) => {
          const gate = gates.find((g) => g.name === name);
          if (!gate) warn(`plot-gate: no gate named ${name} — it did not run`);
          return gate ? [gate] : [];
        });
  let code: number = EXIT.allow;
  for (const gate of selected) {
    try {
      if (gate.wants(command)) {
        const refusal = await gate.ask(command);
        if (refusal !== null) {
          warn(refusal);
          code = EXIT.refuse;
        }
      }
      const askPath = (gate as Partial<{ askPath: (path: string) => Promise<string | null> }>).askPath;
      if (path !== '' && askPath) {
        const refusal = await askPath(path);
        if (refusal !== null) {
          warn(refusal);
          code = EXIT.refuse;
        }
      }
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      if (gate.onError === 'refuse') {
        warn(`plot-gate: the ${gate.name} gate failed (${reason}) — it refuses the call because it could not answer`);
        code = EXIT.refuse;
      } else {
        warn(`plot-gate: the ${gate.name} gate failed (${reason}) — it went UNVERIFIED`);
      }
    }
  }
  return code;
};

/** Reads the hook JSON from stdin. */
export const readStdin = async (): Promise<string> => {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString('utf8');
};

/**
 * The CLI an entry shares: `--list` prints the names of `gates`; `--all` runs
 * `gates`; gate names run those of `gates` and `nameOnly` that match. Writes
 * refusals to stderr.
 *
 * @param argv - the arguments after the script path.
 * @param gates - the gates `--list` and `--all` enumerate.
 * @param nameOnly - the gates only a name reaches.
 * @returns the exit code.
 */
export const runEntry = async (argv: readonly string[], gates: readonly Gate[], nameOnly: readonly Gate[]): Promise<number> => {
  if (argv.includes('--list')) {
    for (const gate of gates) process.stdout.write(`${gate.name}\n`);
    return EXIT.allow;
  }
  const names = argv.filter((a) => !a.startsWith('--'));
  const all = argv.includes('--all');
  if (!all && names.length === 0) return EXIT.allow;
  const stdin = await readStdin();
  const command = commandOf(stdin);
  const path = pathOf(stdin);
  return runGates(all ? gates : [...gates, ...nameOnly], all ? 'all' : names, command, (line) => process.stderr.write(`${line}\n`), path);
};

/** The CLI: `--list`, `--all`, `--spawn-contract`, or gate names. Writes refusals to stderr. */
export const run = async (argv: readonly string[]): Promise<number> => {
  // Prints this gate's SPAWN_CONTRACT number and runs no gate. The board's
  // payload (`spawnContractReadingFor`) and its `spawner` status command ask
  // the installed gate through `gateContractFile`, and compare the answer with
  // the number the board or fleetd started with. The number describes the
  // main-checkout gate, which this entry answers.
  if (argv.includes('--spawn-contract') && !argv.includes('--list')) {
    process.stdout.write(`${SPAWN_CONTRACT}\n`);
    return EXIT.allow;
  }
  return runEntry(argv, GATES, []);
};

// Only when RUN, never when imported. `pathToFileURL` over the realpath, for
// the reason `deliver.ts` records: `/tmp` is a symlink on macOS. A bundle that
// embeds this module (the work entry) defines `PLOT_EMBEDDED`, because there
// every module's `import.meta.url` is the bundle's own.
declare const PLOT_EMBEDDED: boolean | undefined;
if (typeof PLOT_EMBEDDED === 'undefined' && process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  void endEntry(await run(process.argv.slice(2)));
}
