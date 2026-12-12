import fs from 'node:fs';
import path from 'node:path';

import { SHAPE_ROUND_RECORD_VERSION, type ShapeRoundRecord } from '@plot-pm/domain/entities/shape-round-record';
import type { PrIndexRow } from '@plot-pm/domain/entities/pr-index';
import type { Refs, TreeBlob } from '@plot-pm/domain/ports/refs';
import type { Trees } from '@plot-pm/domain/ports/trees';
import type { ProcessProbe } from '@plot-pm/domain/ports/process-probe';
import type { ShapeRoundRecordStore } from '@plot-pm/domain/ports/shape-round-record';
import type { TicketPlanRecordStore } from '@plot-pm/domain/ports/ticket-plan-record';
import { fleetdWroteKeys, fleetdWroteOf, fleetdWroteOver } from '@plot-pm/domain/rules/fleetd-wrote';
import { panelDir } from '@plot-pm/domain/rules/panel';
import { planPhaseOf } from '@plot-pm/domain/rules/phase-gate';
import { shapeReadingAt } from '@plot-pm/domain/rules/shape-reading';
import { shapeRoundNext, type ShapeRoundLiveness } from '@plot-pm/domain/rules/shape-round-next';
import { shapeRoundPrompt } from '@plot-pm/domain/rules/shape-round-prompt';
import { issuesOf } from '@plot-pm/domain/rules/state-transition';
import { prIndexFile, refsGit, shapeRoundRecordFile, ticketPlanRecordFile, treesGit } from '@plot-pm/domain/adapters';
import { processProbeSystem } from '@plot-pm/domain/adapters/process-probe/process-probe-system';

import { hostOf, type ActOptions } from './action-log.ts';
import { agentLogDir, agentLogPath } from './agent-log.ts';
import { startBoardRun, type BoardRunSpec } from './board-run.ts';
import { readConfig } from './config-reader.ts';
import { readSwitch } from './fleet-settings-store.ts';
import { usableCommand } from './usable-command.ts';

/** The `## Plot Config` key naming the command a shape round runs. */
export const INTERROGATE_COMMAND_KEY = 'Interrogate command';

/** How close the process table's start time must lie to the recorded one, in ms. */
const PID_START_SLACK_MS = 3000;

/** What the shape-round pass reads and acts through; a test replaces each. */
export interface ShapeRoundWorld {
  readonly autoAdmit: (opts: ActOptions) => boolean;
  /** The PR index's rows; `null` where the backend or the index cannot be read. */
  readonly prRows: (opts: ActOptions) => Promise<readonly PrIndexRow[] | null>;
  readonly refs: (opts: ActOptions) => Pick<Refs, 'defaultBranch' | 'listBlobs' | 'readBlobs'>;
  readonly ticketPlans: (opts: ActOptions) => Pick<TicketPlanRecordStore, 'read'>;
  readonly records: (opts: ActOptions) => ShapeRoundRecordStore;
  readonly probe: () => Pick<ProcessProbe, 'alive' | 'startedAt'>;
  /** The configured `Interrogate command`, as written; `''` where absent. */
  readonly command: (opts: ActOptions) => string;
  /** The `Plan directory` config value. */
  readonly planDir: (opts: ActOptions) => string;
  readonly trees: (opts: ActOptions) => Pick<Trees, 'add' | 'removeOnly'>;
  readonly start: (opts: ActOptions, spec: BoardRunSpec) => Promise<'command' | 'sdk' | 'refused'>;
  /** Writes the prompt file the run is told to read. */
  readonly writePrompt: (file: string, text: string) => void;
}

/** One Draft plan that an open plan PR's head adds. */
export interface PlanPrDraft {
  /** The plan file's basename without `.md`. */
  readonly plan: string;
  readonly file: string;
  /** The plan PR's number. */
  readonly pr: number;
  readonly branch: string;
  readonly head: string;
  readonly text: string;
}

type Candidate = PlanPrDraft;

/** The PR index's rows for this repository's backend; `null` where the backend or the index cannot be read. */
export const readPrRows = async (opts: ActOptions): Promise<readonly PrIndexRow[] | null> => {
  const backend = await hostOf(opts).backend();
  if (!backend.ok) return null;
  const store = await prIndexFile({ cwd: opts.repoRoot }).read(backend.value);
  return store.ok && store.value !== null ? store.value.rows : null;
};

const defaultWorld: ShapeRoundWorld = {
  autoAdmit: (opts) => readSwitch(opts, 'autoAdmit'),
  prRows: readPrRows,
  refs: (opts) => refsGit({ repoRoot: opts.repoRoot, scriptDir: opts.scriptsDir }),
  ticketPlans: (opts) => ticketPlanRecordFile(opts.repoRoot),
  records: (opts) => shapeRoundRecordFile(opts.repoRoot),
  probe: processProbeSystem,
  command: (opts) => readConfig(opts, INTERROGATE_COMMAND_KEY, ''),
  planDir: (opts) => readConfig(opts, 'Plan directory', 'docs/plans/'),
  trees: (opts) => treesGit({ repoRoot: opts.repoRoot, scriptDir: opts.scriptsDir }),
  start: startBoardRun,
  writePrompt: (file, text) => fs.writeFileSync(file, text, 'utf8'),
};

/** The process table's answer for a record's pid and start time. */
const livenessOf = (record: ShapeRoundRecord, probe: Pick<ProcessProbe, 'alive' | 'startedAt'>): ShapeRoundLiveness => {
  if (record.pid === undefined) return 'unknown';
  const alive = probe.alive(record.pid);
  if (alive === null) return 'unknown';
  if (!alive) return 'dead';
  if (record.pidStartedAt === undefined) return 'alive';
  const startedAt = probe.startedAt(record.pid);
  if (startedAt === null) return 'unknown';
  return Math.abs(startedAt - record.pidStartedAt) <= PID_START_SLACK_MS ? 'alive' : 'dead';
};

/** The plan files directly in the plan directory: no symlink, no index subdirectory. */
export const planBlobs = (blobs: readonly TreeBlob[], dir: string): TreeBlob[] =>
  blobs.filter(
    (blob) => blob.mode !== '120000' && blob.path.endsWith('.md') && path.posix.dirname(blob.path) === dir,
  );

/** The worktree a plan's shape round works in, under the agent log dir. */
const treeOf = (repoRoot: string, plan: string): string => path.join(agentLogDir(repoRoot), `shape-round-${plan}`);

/**
 * One shape-round pass: settle the rounds this fleet started, then start a
 * blind shape round for each fleetd-written Draft plan whose plan PR head
 * holds no juror letter.
 *
 * With the `Auto-admit` switch off the pass reads nothing, writes no record
 * and starts nothing. Otherwise it reads each OPEN `idea/` row of the PR
 * index that carries a `headSha`, and at that head the plan files the default
 * branch does not hold. A plan reads fleetd-written where the ticket-plan
 * start record of a ticket its `Issue:` names exists (`fleetdWroteOf`); a
 * plan with no record starts nothing. The juror reading is `shapeReadingAt`
 * over the head's `.plot/panels/<plan basename>/` files, and `shapeRoundNext`
 * decides. A start writes `.plot/state/shape-rounds/<plan basename>.json`
 * with `plan`, `head` and `at` BEFORE it cuts a detached worktree of the head
 * and starts the `Interrogate command`, then adds `pid` and `pidStartedAt`.
 * A worktree, prompt or start that fails settles `start: 'failed'`. An absent
 * or `none` command writes `start: 'no-command'` and logs once per plan.
 *
 * A PR index, default branch, listing or blob that cannot be read starts and
 * settles nothing for what it covers; each such note is logged once per
 * daemon life through `logged`.
 *
 * @param opts - where the fleet acts.
 * @param logged - the notes already printed this daemon life.
 * @param now - epoch milliseconds.
 * @param world - what the pass reads and does.
 * @returns the basenames of the plans whose round started.
 */
export const runAutoShapeRoundPass = async (
  opts: ActOptions,
  logged: Set<string>,
  now: number = Date.now(),
  world: ShapeRoundWorld = defaultWorld,
): Promise<string[]> => {
  const once = (key: string, line: string): void => {
    if (logged.has(key)) return;
    logged.add(key);
    console.log(`plot-fleetd: shape-round: ${line}`);
  };

  if (!world.autoAdmit(opts)) return [];
  const rows = await world.prRows(opts);
  if (rows === null) {
    once('rows-unread', 'cannot read the PR index; settling and starting nothing');
    return [];
  }
  const planRows = rows.filter(
    (row) => row.state === 'OPEN' && row.head.startsWith('idea/') && row.headSha !== undefined && row.headSha !== '',
  );
  if (planRows.length === 0) return [];

  const refs = world.refs(opts);
  const main = await refs.defaultBranch();
  if (!main.ok || main.value === '') {
    once('main-unread', 'cannot name the default branch; settling and starting nothing');
    return [];
  }
  const dir = world.planDir(opts).replace(/\/+$/, '');
  const onMain = await refs.listBlobs(`origin/${main.value}`, dir);
  if (!onMain.ok) {
    once('main-unread', `cannot list ${dir} at origin/${main.value}; settling and starting nothing`);
    return [];
  }
  const mainPaths = new Set(planBlobs(onMain.value, dir).map((blob) => blob.path));

  const candidates: Candidate[] = await planPrDrafts(refs, planRows, dir, mainPaths, once);

  const ticketPlans = world.ticketPlans(opts);
  const store = world.records(opts);
  const probe = world.probe();
  const command = usableCommand(world.command(opts));
  const trees = world.trees(opts);
  const iso = new Date(now).toISOString();
  const started: string[] = [];
  const seen = new Set<string>();
  for (const candidate of candidates) {
    if (seen.has(candidate.plan)) continue;
    seen.add(candidate.plan);
    const answers = [];
    for (const key of fleetdWroteKeys(issuesOf(candidate.text))) {
      answers.push({ key, wrote: fleetdWroteOf(await ticketPlans.read(key)) });
    }
    const wrote = fleetdWroteOver(answers);
    if (wrote.fleetdWrote === 'unread') {
      once(`wrote-unread:${candidate.plan}`, `cannot read the ticket-plan start record of plan ${candidate.plan}; starting nothing for it`);
    }
    if (wrote.fleetdWrote !== 'yes') continue;

    const read = await store.read(candidate.plan);
    const record = read.ok ? read.value : 'unread';
    const files = await panelFilesAt(refs, candidate.head, panelDir(candidate.plan));
    if (files === null) {
      once(`panel-unread:${candidate.plan}:${candidate.head}`, `cannot read the panel files of plan ${candidate.plan} at ${candidate.head.slice(0, 12)}`);
      continue;
    }
    const next = shapeRoundNext({
      record,
      head: candidate.head,
      juror: shapeReadingAt(candidate.text, files).juror.juror,
      command: command !== '',
      live: typeof record === 'object' ? livenessOf(record, probe) : 'unknown',
      now,
    });
    if (next.next === 'skip') {
      if (next.why === 'held') once(`record-held:${candidate.plan}`, `the shape-round record of plan ${candidate.plan} does not read; holding it`);
      continue;
    }
    if (next.next === 'settle') {
      if (typeof record === 'object') await store.write({ ...record, ...next.fields });
      continue;
    }
    const fresh: ShapeRoundRecord = { v: SHAPE_ROUND_RECORD_VERSION, plan: candidate.plan, head: candidate.head, at: iso };
    if (next.next === 'no-command') {
      await store.write({ ...fresh, start: 'no-command' });
      once(`no-command:${candidate.plan}`, `no usable \`${INTERROGATE_COMMAND_KEY}\` in Plot Config; plan ${candidate.plan} gets no shape round`);
      continue;
    }
    if (await startRound(opts, world, store, trees, probe, candidate, fresh, once)) started.push(candidate.plan);
  }
  return started;
};

/**
 * The Draft plans each plan PR's head adds to the plan directory.
 *
 * @param refs - the git reader.
 * @param planRows - the OPEN `idea/` rows that carry a `headSha`.
 * @param dir - the plan directory, with no trailing slash.
 * @param mainPaths - the plan files the default branch holds.
 * @param once - logs a note once per key.
 * @returns the Draft plans, in row order; a head whose listing or blobs cannot
 *   be read gives none and is logged once.
 */
export const planPrDrafts = async (
  refs: Pick<Refs, 'listBlobs' | 'readBlobs'>,
  planRows: readonly PrIndexRow[],
  dir: string,
  mainPaths: ReadonlySet<string>,
  once: (key: string, line: string) => void,
): Promise<PlanPrDraft[]> => {
  const drafts: PlanPrDraft[] = [];
  for (const row of planRows) {
    const head = row.headSha as string;
    const listed = await refs.listBlobs(head, dir);
    if (!listed.ok) {
      once(`head-unread:${row.number}:${head}`, `cannot list ${dir} at PR #${row.number}'s head ${head.slice(0, 12)}`);
      continue;
    }
    const added = planBlobs(listed.value, dir).filter((blob) => !mainPaths.has(blob.path));
    if (added.length === 0) continue;
    const texts = await refs.readBlobs(added.map((blob) => blob.sha));
    if (!texts.ok) {
      once(`head-unread:${row.number}:${head}`, `cannot read the plans at PR #${row.number}'s head ${head.slice(0, 12)}`);
      continue;
    }
    for (const blob of added) {
      const text = texts.value.get(blob.sha);
      if (text === undefined || planPhaseOf(text) !== 'draft') continue;
      drafts.push({ plan: path.posix.basename(blob.path, '.md'), file: blob.path, pr: row.number, branch: row.head, head, text });
    }
  }
  return drafts;
};

/**
 * The files directly in a plan's panel directory at a head.
 *
 * @returns the names and texts; `[]` for no directory; `null` where the
 *   listing or a blob cannot be read.
 */
export const panelFilesAt = async (
  refs: Pick<Refs, 'listBlobs' | 'readBlobs'>,
  head: string,
  dir: string,
): Promise<{ name: string; text: string }[] | null> => {
  const listed = await refs.listBlobs(head, dir);
  if (!listed.ok) return null;
  const direct = listed.value.filter((blob) => blob.mode !== '120000' && path.posix.dirname(blob.path) === dir);
  if (direct.length === 0) return [];
  const texts = await refs.readBlobs(direct.map((blob) => blob.sha));
  if (!texts.ok) return null;
  const files: { name: string; text: string }[] = [];
  for (const blob of direct) {
    const text = texts.value.get(blob.sha);
    if (text === undefined) return null;
    files.push({ name: path.posix.basename(blob.path), text });
  }
  return files;
};

/**
 * Writes a round's record, then starts its `Interrogate command` in a
 * detached worktree of the head.
 *
 * @returns whether the run started.
 */
const startRound = async (
  opts: ActOptions,
  world: ShapeRoundWorld,
  store: ShapeRoundRecordStore,
  trees: Pick<Trees, 'add' | 'removeOnly'>,
  probe: Pick<ProcessProbe, 'alive' | 'startedAt'>,
  candidate: Candidate,
  fresh: ShapeRoundRecord,
  once: (key: string, line: string) => void,
): Promise<boolean> => {
  let current = fresh;
  // THE RECORD IS WRITTEN BEFORE THE SPAWN: a crash between the two leaves a
  // record for this head, so no second round starts for it.
  const wrote = await store.write(current);
  if (!wrote.ok) {
    once(`record-unwritten:${candidate.plan}`, `cannot write the shape-round record of plan ${candidate.plan}; starting nothing`);
    return false;
  }
  const patch = async (fields: Partial<ShapeRoundRecord>): Promise<void> => {
    current = { ...current, ...fields };
    const written = await store.write(current);
    if (!written.ok) console.log(`plot-fleetd: shape-round: cannot update the shape-round record of plan ${candidate.plan}`);
  };
  // THE PID WRITE IS AWAITED before the pass writes the record again, so no
  // later write races it through the store's one temp file.
  let pidWrite: Promise<void> = Promise.resolve();
  const refused = async (why: string): Promise<boolean> => {
    await pidWrite;
    await patch({ start: 'failed' });
    once(`start-failed:${candidate.plan}:${candidate.head}`, `the shape round for plan ${candidate.plan} did not start: ${why}`);
    return false;
  };
  const tree = treeOf(opts.repoRoot, candidate.plan);
  await trees.removeOnly(tree);
  const added = await trees.add(tree, candidate.head);
  if (!added.ok) return refused('its worktree could not be made');
  const id = `shape-${candidate.plan}`;
  const promptPath = agentLogPath(opts.repoRoot, 'interrogate', id, 'prompt');
  try {
    world.writePrompt(promptPath, shapeRoundPrompt({ planPath: candidate.file, branch: candidate.branch, head: candidate.head }));
  } catch {
    await trees.removeOnly(tree);
    return refused('its prompt could not be written');
  }
  const answer = await world
    .start(opts, {
      role: 'interrogate',
      fragmentKey: INTERROGATE_COMMAND_KEY,
      tree,
      prompt: `Read ${promptPath} and follow it.`,
      env: { PLOT_UNATTENDED: '1', PLOT_INTERROGATE_BRANCH: candidate.branch },
      logFile: agentLogPath(opts.repoRoot, 'interrogate', id, 'log'),
      statePath: null,
      onStarted: (pid) => {
        pidWrite = patch({ pid, pidStartedAt: probe.startedAt(pid) ?? undefined });
      },
    })
    .catch(() => 'refused' as const);
  await pidWrite;
  if (answer === 'refused') {
    await trees.removeOnly(tree);
    return refused(`the ${INTERROGATE_COMMAND_KEY} was refused`);
  }
  return true;
};
