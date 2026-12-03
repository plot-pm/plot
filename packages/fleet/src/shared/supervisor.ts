import { readFileSync, existsSync, realpathSync } from 'node:fs';
import { join } from 'node:path';

import {
  DECLARATION_FILENAME,
  readDeclaration,
  type DeclarationReading,
} from '@plot-pm/domain/entities/declaration';
import { headroomFor, type Headroom } from '@plot-pm/domain/entities/machine';
import {
  ALL_GATES,
  changesetGate,
  planAnnotatedGate,
  type ChangesetFile,
  type DeskReadings,
  type Gate,
  type PlanBranchLine,
} from '@plot-pm/domain/rules/gates';
import type { DeskMergeReading } from '@plot-pm/domain/rules/gates';
import type { ChangesetsUse } from '@plot-pm/domain/rules/agent-finding';
import { needsHeadroom, type SupervisionReadings } from '@plot-pm/domain/rules/supervision';
import { deskManifest, type ManifestReading } from '@plot-pm/domain/rules/desk-manifest';
import type { RegisteredTreeReadings } from '@plot-pm/domain/rules/unclaimed';
import type { SuperviseReadings } from '@plot-pm/domain/workflows/supervise';

import { type AgentEntry } from './registry.js';
import { transcriptDir, transcriptFile } from './transcript.js';

/**
 * What the supervisor reads the world through, so a test can hand it a world.
 *
 * Every member is a question the tick asks ONCE per agent. They arrive as
 * functions rather than as ports because the tick's readings are per-agent and
 * the ports are per-capability: `treesGit.dirtyPaths` and `hostShell.prMerged`
 * are two adapters answering about one desk, and the daemon is where they are
 * joined.
 *
 * Everything here is a READ. The supervisor's writes go through the decision it
 * returns, so this interface holds no way to spawn, kill or remove anything —
 * which is what keeps a bug here from being a bug that destroys work.
 */
export interface SupervisorWorld {
  /**
   * Called at the top of every tick, before any reading is taken.
   *
   * THE ONLY LIFETIME THIS INTERFACE HAS. A world may hold a reading that is
   * expensive per tick and cheap per agent — the plan estate is the measured
   * one: reading it per agent cost 10.0-11.5 s for three agents against 976 ms
   * without it, because `readPlans` walks 172 files.
   *
   * A memo that outlived the tick would make the daemon hold state, which is the
   * one property this design does not have. This is where a world drops it, so
   * `kill -9` still costs one tick and nothing else.
   */
  beginTick?(): void;
  /** Whether a worker process is alive in this desk. */
  workerAlive(worktree: string): Promise<boolean>;
  /** What the host said about any PR for this branch. */
  merge(branch: string): Promise<DeskMergeReading>;
  /** The first uncommitted path in the desk, or `''` when it is clean. */
  dirtyPath(worktree: string): Promise<string>;
  /** The `PLOT-BLOCKED*` marker's filename, or `''` when the desk carries none. */
  blockedMarker(worktree: string): Promise<string>;
  /** The changeset files the desk added. */
  changesets(worktree: string): Promise<readonly ChangesetFile[]>;
  /** The workspace's package names, for the changeset gate. */
  workspacePackages(): Promise<readonly string[]>;
  /**
   * Whether the repository uses Changesets, read at the default branch and
   * asked once per tick; only `uses` runs the changeset gate.
   */
  usesChangesets(): Promise<ChangesetsUse>;
  /** The plan's line for this branch, or null where no plan or no reading. */
  planLine(branch: string): Promise<PlanBranchLine | null>;
  /** Whether the desk's branch holds commits the last worker made. */
  madeProgress(worktree: string, branch: string): Promise<boolean>;
  /** The machine's headroom, asked once per tick rather than per agent. */
  headroom(): Promise<Headroom>;
  /** The text of one file in a desk, or null when it is not there. */
  deskFile(worktree: string, name: string): string | null;
  /** Whether a transcript exists for a session id, from this desk. */
  transcriptFound(worktree: string, sessionId: string): boolean;
  /**
   * Every worktree git lists, with what the machine can say about each — or
   * absent where this world does not read them.
   *
   * **ASKED ONCE PER TICK, NOT PER AGENT.** It is a property of the machine
   * rather than of an agent, the same rule {@link SupervisorWorld.headroom}
   * follows, and the population it reports is precisely the one no agent entry
   * names.
   *
   * **IT DOES NOT ANSWER `registered`.** That is the registry's fact and
   * {@link readTick} already holds the list, so a world that answered it would
   * be a second reader of the manifests — able to disagree with the pass that
   * supervises them, within one tick.
   *
   * OPTIONAL, so a world built before the finding existed still supervises
   * every desk. An absent member reports no unclaimed tree rather than an
   * estate with none.
   */
  trees?(): Promise<readonly TreeReading[]>;
  /**
   * A path through `realpath`, or `undefined` when it cannot be resolved.
   *
   * SYNCHRONOUS AND OPTIONAL, because it answers a question about a NAME rather
   * than about a desk's contents: `deskManifest` matches a desk against the
   * manifests on both the path as given and its resolved form, and a desk
   * registered by a symlinked path is found by its real one only if something
   * resolves it. A world that does not read the filesystem omits it and the
   * match runs on the given forms alone — which is the behaviour before this
   * member existed.
   *
   * `undefined` for an unresolvable path is an ANSWER, not a failure: a desk
   * that is gone has no realpath, and the rule then matches on one form.
   */
  realpath?(p: string): string | undefined;
}

/**
 * What the machine can say about one registered worktree.
 *
 * {@link RegisteredTreeReadings} without `registered`, which the tick fills
 * from the registry it already read. Named rather than derived with `Omit`
 * because a reader of a world member should see its fields.
 */
export interface TreeReading {
  /** The absolute path — git's own identity for the entry. */
  path: string;
  /** The branch it holds, or `''` when HEAD is detached. */
  branch: string;
  /** Whether this is the main checkout. */
  isMain: boolean;
  /** Git's own view that the directory is gone. */
  prunable: boolean;
  /** Whether any plan names the branch it holds. */
  planNamed: boolean;
  /** The plan that names the branch, as its file name without `.md`; absent where unknown. */
  plan?: string;
  /** How many uncommitted paths it carries. */
  dirtyCount: number;
}

/**
 * Reads what one tick needs, for every agent the registry holds.
 *
 * ONE PASS, AND IT KEEPS NOTHING. The daemon re-reads the manifests and the
 * desks they name on every tick, so a process SIGKILLed mid-pass loses one
 * tick's readings and no decision — there is nothing to lose, because the
 * verdict is a function of what is on disk.
 *
 * The machine is asked at most ONCE and its answer is shared across every
 * agent. It is a property of the machine rather than of an agent, and asking
 * per agent would both cost N samples and let two agents in one tick see
 * different headroom. It is asked only where an agent's verdict would relaunch
 * it ({@link needsHeadroom}); a tick with no such agent measures nothing, and
 * every other agent reads `unmeasured`, which no verdict of theirs consults.
 *
 * @param entries - the registry's manifests, as `readAgentRegistry` reports them.
 * @param world - what to read the estate through.
 * @returns the tick's input, one entry per agent in registry order.
 */
export const readTick = async (
  entries: readonly AgentEntry[],
  world: SupervisorWorld,
): Promise<SuperviseReadings> => {
  world.beginTick?.();
  // THE MACHINE IS ASKED ONLY FOR A RELAUNCH VERDICT, and at most once per tick.
  let headroom: Promise<Headroom> | undefined;
  const askHeadroom = (): Promise<Headroom> => (headroom ??= world.headroom());
  const workspacePackages = await world.workspacePackages();
  const usesChangesets = await world.usesChangesets();
  const agents: SupervisionReadings[] = [];

  for (const entry of entries) {
    agents.push(await readAgent(entry, world, askHeadroom, workspacePackages, usesChangesets));
  }

  // THE REGISTRY LIST IS THE ONE THE AGENTS WERE SUPERVISED FROM. Reading the
  // manifests again here would let one tick supervise one set of desks and
  // judge another set unclaimed — which is the disagreement that would name a
  // live worker's desk as a leftover.
  //
  // THE MATCH IS `deskManifest`'s, NOT A RAW-PATH SET. This was
  // `new Set(entries.map((e) => e.worktree)).has(tree.path)` until 2026-10-02:
  // the one reader of the four that matched on the path alone, so a desk
  // registered by its symlinked path and listed by its real one read as
  // unregistered — and an unregistered live desk is what `isUnclaimedTree`
  // reports as a leftover. Both sides now carry both forms.
  const manifests: ManifestReading[] = entries
    .filter((entry) => entry.worktree)
    .map((entry) => ({
      path: entry.worktree,
      worktree: entry.worktree,
      worktreeReal: world.realpath?.(entry.worktree),
    }));
  const trees =
    world.trees === undefined
      ? undefined
      : (await world.trees()).map((tree): RegisteredTreeReadings => ({
          ...tree,
          registered:
            deskManifest({
              desk: tree.path,
              deskReal: world.realpath?.(tree.path) ?? tree.path,
              manifests,
            }).kind !== 'unnamed',
        }));

  return { agents, trees };
};

/**
 * Reads what one tick needs about ONE agent.
 *
 * The liveness question is asked first and the rest are asked anyway. A live
 * worker's readings are discarded by the rule, which costs one pass over a desk
 * and buys a reader that cannot be surprised: a tick that skipped the reads
 * would report a live agent with fields that look measured and are not.
 *
 * @param entry - the agent's manifest.
 * @param world - what to read the estate through.
 * @param askHeadroom - the machine's answer, taken at most once for the whole tick.
 * @param workspacePackages - the workspace's package names.
 * @param usesChangesets - whether the repository uses Changesets, read once for the tick.
 * @returns everything the rule reads about this agent.
 */
const readAgent = async (
  entry: AgentEntry,
  world: SupervisorWorld,
  askHeadroom: () => Promise<Headroom>,
  workspacePackages: readonly string[],
  usesChangesets: ChangesetsUse,
): Promise<SupervisionReadings> => {
  const { branch, worktree } = entry;
  const [workerAlive, merge, dirtyPath, blockedMarker, changesets, planLine, madeProgress] =
    await Promise.all([
      world.workerAlive(worktree),
      world.merge(branch),
      world.dirtyPath(worktree),
      world.blockedMarker(worktree),
      world.changesets(worktree),
      world.planLine(branch),
      world.madeProgress(worktree, branch),
    ]);

  const desk: DeskReadings = {
    branch,
    merge,
    changesets,
    workspacePackages,
    dirtyPath,
    blockedMarker,
    planLine,
  };

  const readings: Omit<SupervisionReadings, 'headroom'> = {
    branch,
    worktree,
    // The identity, straight off the manifest the registry already read. `''`
    // when no dispatcher minted one, which a marker reports as undeclared
    // rather than inventing a name for.
    session: entry.session,
    workerAlive,
    declaration: declarationOf(worktree, world),
    desk,
    gates: gatesFor(planLine, usesChangesets),
    resume: {
      resumeId: entry.resumeId,
      transcriptFound:
        entry.resumeId !== '' && world.transcriptFound(worktree, entry.resumeId),
    },
    attempts: entry.attempts,
    madeProgress,
  };

  // UNMEASURED MEANS NOT ASKED, and the rule agrees: no verdict that is not a
  // relaunch consults the headroom.
  return {
    ...readings,
    headroom: needsHeadroom(readings) ? await askHeadroom() : 'unmeasured',
  };
};

/**
 * Reads one desk's declaration.
 *
 * A file that is not there reads `absent`, which is the load-bearing case: an
 * agent killed by the `Worker bound` never reaches the write, so absence means
 * incomplete whatever the exit code says.
 *
 * @param worktree - the desk to read.
 * @param world - what to read it through.
 * @returns what the desk declared, or why it could not be read.
 */
export const declarationOf = (worktree: string, world: SupervisorWorld): DeclarationReading =>
  readDeclaration(world.deskFile(worktree, DECLARATION_FILENAME));

/**
 * The gates a tick may honestly run, given what the plan reading could answer.
 *
 * **THE ANNOTATION GATE IS DROPPED WHERE THE PER-LINE PRs CANNOT BE READ, and
 * that is a gap in the plan-store port rather than a choice.**
 * `PlanRecordBranch` carries `deferred`, `deferredReason` and `claimed` and no
 * PR numbers; `plot-plan-meta.sh` emits the PRs a plan annotates as ONE array
 * for the whole plan. So a branch whose line reads `— did the thing → #692`
 * cannot be told from one whose line reads `— did the thing`.
 *
 * Running the gate on that reading would fail EVERY correctly annotated branch
 * and hand its agent a correction telling it to write a number that is already
 * there. Dropping the gate reports one thing less; running it reports one thing
 * wrong, and a supervisor that corrects an agent for work it did is worse than
 * one that does not notice the work.
 *
 * The changeset gate runs only where the default branch holds
 * `.changeset/config.json`. A repository without one refuses a changeset, and
 * a reading that failed is one the gate must not claim.
 *
 * @param planLine - the plan's line for the branch, or null.
 * @param usesChangesets - whether the repository uses Changesets.
 * @returns every gate, less the annotation gate where the line's PRs are
 *   unread and less the changeset gate where the reading is not `uses`.
 */
export const gatesFor = (planLine: PlanBranchLine | null, usesChangesets: ChangesetsUse): readonly Gate[] => {
  const annotated = planLine !== null && planLine.prs.length > 0;
  return ALL_GATES.filter(
    (gate) => (annotated || gate !== planAnnotatedGate) && (usesChangesets === 'uses' || gate !== changesetGate),
  );
};

/**
 * Reads the estate through this machine.
 *
 * @param options - where the repository is, and the ports to ask.
 * @returns the world the tick reads through.
 */
export interface WorldOptions {
  /** The repository root. */
  repoRoot: string;
  /** Called at the top of every tick, for a world holding a per-tick reading. */
  beginTick?(): void;
  /** Whether a pid is alive. */
  isAlive(pid: number): Promise<boolean>;
  /** What the host says about a branch. */
  prMerged(branch: string): Promise<DeskMergeReading>;
  /** The uncommitted paths in a desk. */
  dirtyPaths(worktree: string): Promise<readonly string[]>;
  /** The `PLOT-BLOCKED*` markers in a desk. */
  markers(worktree: string, prefix: string): Promise<readonly string[]>;
  /** The plan line for a branch. */
  planLine(branch: string): Promise<PlanBranchLine | null>;
  /** The workspace's package names. */
  workspacePackages(): Promise<readonly string[]>;
  /** Whether the repository uses Changesets, read at the default branch. */
  usesChangesets(): Promise<ChangesetsUse>;
  /** Whether the branch holds commits its last worker made. */
  madeProgress(worktree: string, branch: string): Promise<boolean>;
  /** The machine's spawn cost, in milliseconds; null when unmeasured. */
  spawnCostMs(): Promise<number | null>;
  /** The pid recorded for a desk, or null when none was recorded. */
  recordedPid(worktree: string): number | null;
  /** The home directory transcripts are looked for under. */
  home?: string;
  /**
   * Every worktree git lists, or absent where this world does not read them.
   *
   * Passed through untouched: the join is {@link readTick}'s, and adding the
   * registry's answer here would put it behind an option a caller can forget.
   */
  worktrees?(): Promise<readonly TreeReading[]>;
}

/** The prefix a blocked marker's filename carries. */
const BLOCKED_PREFIX = 'PLOT-BLOCKED';

/**
 * Builds the world from a set of port-backed answers.
 *
 * Every member is a thin join of what a port already answers — which is the
 * point: this file adds the per-agent shape and nothing else, so a wrong answer
 * here is a wrong join rather than a second implementation of a reading.
 *
 * @param options - the port-backed answers.
 * @returns the world the tick reads through.
 */
export const worldFrom = (options: WorldOptions): SupervisorWorld => ({
  // OMITTED RATHER THAN STUBBED when the caller gave none. A member answering
  // an empty list would report an estate carrying no worktree at all, which is
  // false of every machine — `readTick` reads the member's ABSENCE as *nobody
  // asked*, and a stub would take that distinction away from it.
  ...(options.worktrees === undefined ? {} : { trees: options.worktrees }),
  beginTick: () => options.beginTick?.(),
  workerAlive: async (worktree) => {
    const pid = options.recordedPid(worktree);
    // A DESK WITH NO RECORDED PID HAS NO LIVE WORKER, and that is a reading
    // rather than a guess: the wrapper stamps `.plot-worker.pid` the instant it
    // learns its own child, so its absence means nothing was ever started here.
    if (pid === null) return false;
    return options.isAlive(pid);
  },
  merge: (branch) => options.prMerged(branch),
  dirtyPath: async (worktree) => (await options.dirtyPaths(worktree))[0] ?? '',
  blockedMarker: async (worktree) =>
    (await options.markers(worktree, BLOCKED_PREFIX))[0] ?? '',
  changesets: async (worktree) => changesetsIn(worktree),
  workspacePackages: () => options.workspacePackages(),
  usesChangesets: () => options.usesChangesets(),
  planLine: (branch) => options.planLine(branch),
  madeProgress: (worktree, branch) => options.madeProgress(worktree, branch),
  headroom: async () => headroomFor(await options.spawnCostMs()),
  deskFile: (worktree, name) => fileOrNull(join(worktree, name)),
  transcriptFound: (worktree, sessionId) =>
    transcriptFile(transcriptDir(worktree, options.home), sessionId) !== null,
  realpath: (p) => realpathOrUndefined(p),
});

/**
 * A path through `realpath`, or `undefined` when it cannot be resolved.
 *
 * Local filesystem work rather than a port call, the way {@link fileOrNull}
 * beside it is: it resolves a NAME and reads nothing, so there is no estate
 * reading for a port to own.
 *
 * @param p - the path to resolve.
 * @returns the resolved path, or undefined when it cannot be resolved.
 */
const realpathOrUndefined = (p: string): string | undefined => {
  try {
    return realpathSync(p);
  } catch {
    return undefined;
  }
};

/**
 * Reads one file, treating absence as `null` rather than as an empty file.
 *
 * The distinction is the declaration's: `null` is a file that is not there,
 * `''` is a file that exists and holds nothing, and the second is unreadable
 * rather than absent.
 *
 * @param file - the path to read.
 * @returns the file's text, or null when it is not there or cannot be read.
 */
export const fileOrNull = (file: string): string | null => {
  try {
    return existsSync(file) ? readFileSync(file, 'utf8') : null;
  } catch {
    return null;
  }
};

/**
 * Reads the changeset files one desk added.
 *
 * Reads the directory rather than asking git what changed: a changeset the
 * agent wrote and did not commit is still a changeset, and the clean-tree gate
 * is what reports the uncommitted half of that.
 *
 * @param worktree - the desk to read.
 * @returns the changeset files, with their text; empty when the desk has none.
 */
export const changesetsIn = async (worktree: string): Promise<readonly ChangesetFile[]> => {
  const dir = join(worktree, '.changeset');
  const { readdir } = await import('node:fs/promises');
  let names: string[];
  try {
    names = await readdir(dir);
  } catch {
    return [];
  }
  const files: ChangesetFile[] = [];
  for (const name of names) {
    // `_template` and `README.md` are Changesets' own furniture, and `config.json`
    // is its configuration. None is a changeset, and counting one would let a
    // desk that added nothing pass the gate.
    if (!name.endsWith('.md') || name === 'README.md') continue;
    const text = fileOrNull(join(dir, name));
    if (text !== null) files.push({ path: `.changeset/${name}`, text });
  }
  return files;
};
