import fs from 'node:fs';
import path from 'node:path';

import type { PrIndexRow } from '@plot-pm/domain/entities/pr-index';
import type { TicketPlanRecord } from '@plot-pm/domain/entities/ticket-plan-record';
import type { Refs, TreeBlob } from '@plot-pm/domain/ports/refs';
import type { Trees } from '@plot-pm/domain/ports/trees';
import type { ProcessProbe } from '@plot-pm/domain/ports/process-probe';
import type { ShapeRoundRecordStore } from '@plot-pm/domain/ports/shape-round-record';
import type { TicketPlanRecordStore } from '@plot-pm/domain/ports/ticket-plan-record';
import type { Notifier, NotifySendResult } from '@plot-pm/domain/ports/notifier';
import {
  cycleApprovalPrompt,
  cycleJurorFiles,
  cyclePlanApproval,
  planReviewField,
} from '@plot-pm/domain/rules/cycle-plan-approval';
import { fleetdWroteKeys } from '@plot-pm/domain/rules/fleetd-wrote';
import { panelDir } from '@plot-pm/domain/rules/panel';
import { knownPhaseOf, planPhaseOf } from '@plot-pm/domain/rules/phase-gate';
import { encodeNotifyOutcome } from '@plot-pm/domain/rules/release-prepare';
import { shapeGatesOf } from '@plot-pm/domain/rules/shape-gates';
import { shapeReadingAt } from '@plot-pm/domain/rules/shape-reading';
import { issuesOf } from '@plot-pm/domain/rules/state-transition';
import { TICKET_PLAN_START_GRACE_MS } from '@plot-pm/domain/rules/ticket-plan-run';
import { nobodyCauseOf, nobodyEpisodeKey, nobodyEpisodesOf } from '@plot-pm/domain/rules/whose-turn';
import { prIndexFile, refsGit, shapeRoundRecordFile, ticketPlanRecordFile, treesGit } from '@plot-pm/domain/adapters';
import { processProbeSystem } from '@plot-pm/domain/adapters/process-probe/process-probe-system';

import { hostOf, planNameOf, runLogOf, scriptsOf, type ActOptions } from './action-log.ts';
import { agentLogDir, agentLogPath } from './agent-log.ts';
import { INTERROGATE_COMMAND_KEY } from './auto-shape-round.ts';
import { startBoardRun, type BoardRunSpec } from './board-run.ts';
import { readConfig } from './config-reader.ts';
import { readSwitch } from './fleet-settings-store.ts';
import { usableCommand } from './usable-command.ts';

/** The `nobody` cause of a cycle plan the decision panel did not approve. */
export const TICKET_PLAN_UNAPPROVED = 'ticket-plan-unapproved';

/** The entry fleetd approves a cycle plan through. */
export const APPROVE_SCRIPT = 'board/plot-approve.mjs';

/** How long one `plot-approve.mjs` call may take, in ms. */
const APPROVE_TIMEOUT_MS = 10 * 60_000;

/** How close the process table's start time must lie to the recorded one, in ms. */
const PID_START_SLACK_MS = 3000;

/** What the approval pass reads and acts through; a test replaces each. */
export interface CycleApprovalWorld {
  readonly autoAdmit: (opts: ActOptions) => boolean;
  /** The PR index's rows; `null` where the backend or the index cannot be read. */
  readonly prRows: (opts: ActOptions) => Promise<readonly PrIndexRow[] | null>;
  readonly refs: (opts: ActOptions) => Pick<Refs, 'defaultBranch' | 'listBlobs' | 'readBlobs'>;
  readonly ticketPlans: (opts: ActOptions) => TicketPlanRecordStore;
  readonly shapeRounds: (opts: ActOptions) => Pick<ShapeRoundRecordStore, 'read'>;
  readonly probe: () => Pick<ProcessProbe, 'alive' | 'startedAt'>;
  /** The configured `Interrogate command`, as written; `''` where absent. */
  readonly command: (opts: ActOptions) => string;
  /** The `Shape gates` config value; `''` where absent. */
  readonly shapeGates: (opts: ActOptions) => string;
  /** The `Plan directory` config value. */
  readonly planDir: (opts: ActOptions) => string;
  readonly trees: (opts: ActOptions) => Pick<Trees, 'add' | 'removeOnly'>;
  readonly start: (opts: ActOptions, spec: BoardRunSpec) => Promise<'command' | 'sdk' | 'refused'>;
  /** Writes the prompt file the run is told to read. */
  readonly writePrompt: (file: string, text: string) => void;
}

/** One fleetd-written Draft plan on an open draft plan PR, with its settled start record. */
interface Candidate {
  readonly plan: string;
  readonly file: string;
  readonly row: PrIndexRow;
  readonly head: string;
  readonly text: string;
  readonly record: TicketPlanRecord;
}

const readPrRows = async (opts: ActOptions): Promise<readonly PrIndexRow[] | null> => {
  const backend = await hostOf(opts).backend();
  if (!backend.ok) return null;
  const store = await prIndexFile({ cwd: opts.repoRoot }).read(backend.value);
  return store.ok && store.value !== null ? store.value.rows : null;
};

const defaultWorld: CycleApprovalWorld = {
  autoAdmit: (opts) => readSwitch(opts, 'autoAdmit'),
  prRows: readPrRows,
  refs: (opts) => refsGit({ repoRoot: opts.repoRoot, scriptDir: opts.scriptsDir }),
  ticketPlans: (opts) => ticketPlanRecordFile(opts.repoRoot),
  shapeRounds: (opts) => shapeRoundRecordFile(opts.repoRoot),
  probe: processProbeSystem,
  command: (opts) => readConfig(opts, INTERROGATE_COMMAND_KEY, ''),
  shapeGates: (opts) => readConfig(opts, 'Shape gates', ''),
  planDir: (opts) => readConfig(opts, 'Plan directory', 'docs/plans/'),
  trees: (opts) => treesGit({ repoRoot: opts.repoRoot, scriptDir: opts.scriptsDir }),
  start: startBoardRun,
  writePrompt: (file, text) => fs.writeFileSync(file, text, 'utf8'),
};

/** The panel run's state: `live` covers a live pid, an unanswerable one, and a young record with no pid. */
const panelRunOf = (
  record: TicketPlanRecord,
  probe: Pick<ProcessProbe, 'alive' | 'startedAt'>,
  now: number,
): 'live' | 'dead' => {
  if (record.interrogatePid === undefined) {
    const at = Date.parse(record.interrogatedAt ?? '');
    return Number.isFinite(at) && now - at < TICKET_PLAN_START_GRACE_MS ? 'live' : 'dead';
  }
  const alive = probe.alive(record.interrogatePid);
  if (alive === null) return 'live';
  if (!alive) return 'dead';
  if (record.interrogatePidStartedAt === undefined) return 'live';
  const startedAt = probe.startedAt(record.interrogatePid);
  if (startedAt === null) return 'live';
  return Math.abs(startedAt - record.interrogatePidStartedAt) <= PID_START_SLACK_MS ? 'live' : 'dead';
};

/** The plan files directly in the plan directory: no symlink, no index subdirectory. */
const planBlobs = (blobs: readonly TreeBlob[], dir: string): TreeBlob[] =>
  blobs.filter(
    (blob) => blob.mode !== '120000' && blob.path.endsWith('.md') && path.posix.dirname(blob.path) === dir,
  );

/** The worktree a plan's decision panel works in, under the agent log dir. */
const treeOf = (repoRoot: string, plan: string): string => path.join(agentLogDir(repoRoot), `cycle-approval-${plan}`);

/**
 * The files directly in a plan's panel directory at a head.
 *
 * @returns the names and texts; `[]` for no directory; `null` where the
 *   listing or a blob cannot be read.
 */
const panelFilesAt = async (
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
 * Writes one `nobody` line with the cause `ticket-plan-unapproved`, once per
 * plan PR and finding head.
 *
 * @returns whether the run log holds the line after the call.
 */
const recordUnapproved = async (opts: ActOptions, candidate: Candidate, why: string, now: number): Promise<boolean> => {
  const log = runLogOf(opts);
  const read = await log.read();
  if (!read.ok) return false;
  const branch = candidate.row.head;
  const head = candidate.head;
  if (nobodyEpisodesOf(read.value).has(nobodyEpisodeKey(branch, head, TICKET_PLAN_UNAPPROVED))) return true;
  const sender: Notifier | null = opts.notifier === undefined ? null : await opts.notifier();
  const message = `PR #${candidate.row.number} (${branch}): the decision panel did not approve cycle plan ${candidate.plan} for ticket ${candidate.record.ticket} — ${why} (${TICKET_PLAN_UNAPPROVED}).`;
  const sent: NotifySendResult = sender === null ? { ok: false, why: 'unaskable' } : await sender.notify(message);
  const status = sent.ok ? 'sent' : sent.why === 'unaskable' ? 'unaskable' : `failed ${sent.code}`;
  const appended = await log.append({
    plan: (await planNameOf(opts, branch)) || candidate.plan,
    branch,
    pr: String(candidate.row.number),
    head,
    step: 'nobody',
    outcome: encodeNotifyOutcome(status, [TICKET_PLAN_UNAPPROVED]),
    at: new Date(now).toISOString(),
  });
  return appended.ok;
};

/**
 * One cycle-plan approval pass: decide on the decision panels this fleet
 * started, then start at most one.
 *
 * With the `Auto-admit` switch off the pass reads nothing, writes nothing and
 * starts nothing. Otherwise it reads each OPEN, draft `idea/` row of the PR
 * index that carries a `headSha`, and at that head the Draft plan files the
 * default branch does not hold. A plan qualifies where a ticket its `Issue:`
 * names has a ticket-plan start record settled `ended: 'plan-written'`. A row
 * a person took out of draft is that person's approval and is not read.
 *
 * A plan with no `interrogatedAt` starts a decision panel once the shape round
 * on the same head has settled: the head holds a juror reading, or the
 * shape-round record names the head and carries `ended` or `start`. The pass
 * writes `interrogatedAt` to the start record BEFORE it cuts a detached
 * worktree of the head and starts the `Interrogate command`, and adds
 * `interrogatePid` and `interrogatePidStartedAt` after. At most one panel
 * starts per pass.
 *
 * A plan with `interrogatedAt` is decided only once its panel run is dead.
 * `cyclePlanApproval` reads the head's `.plot/panels/<plan>/` files. With no
 * `panel.md`, the run counts as ended once `deadSince` has held its death for
 * 10 minutes, so a PR index that lags the run's push does not decide early. On
 * `approve` the pass runs `plot-approve.mjs --dry-run <slug>`, then
 * `Host.prReady`, then `plot-approve.mjs <slug>`, each under
 * `PLOT_UNATTENDED=1`; a refused dry run or approval, and every `unapproved`
 * answer, writes one `nobody` line with the cause `ticket-plan-unapproved` on
 * the plan PR's head. The pass decides a plan no more once the run log holds
 * such a line for its branch, on any head, and a run log that does not read
 * holds the plan. A failed `prReady` writes nothing and is tried on the next
 * pass.
 *
 * A PR index, default branch, listing, blob or record that cannot be read
 * decides and starts nothing for what it covers; each such note is logged once
 * per daemon life through `logged`.
 *
 * @param opts - where the fleet acts.
 * @param logged - the notes already printed this daemon life.
 * @param deadSince - per ticket, when this daemon first saw its panel run dead with no moderation.
 * @param now - epoch milliseconds.
 * @param world - what the pass reads and does.
 * @returns the basenames of the plans whose panel started.
 */
export const runAutoCycleApprovalPass = async (
  opts: ActOptions,
  logged: Set<string>,
  deadSince: Map<string, number> = new Map(),
  now: number = Date.now(),
  world: CycleApprovalWorld = defaultWorld,
): Promise<string[]> => {
  const once = (key: string, line: string): void => {
    if (logged.has(key)) return;
    logged.add(key);
    console.log(`plot-fleetd: cycle-approval: ${line}`);
  };

  if (!world.autoAdmit(opts)) return [];
  const rows = await world.prRows(opts);
  if (rows === null) {
    once('rows-unread', 'cannot read the PR index; deciding and starting nothing');
    return [];
  }
  const planRows = rows.filter(
    (row) =>
      row.state === 'OPEN' && row.draft && row.head.startsWith('idea/') && row.headSha !== undefined && row.headSha !== '',
  );
  if (planRows.length === 0) return [];

  const refs = world.refs(opts);
  const main = await refs.defaultBranch();
  if (!main.ok || main.value === '') {
    once('main-unread', 'cannot name the default branch; deciding and starting nothing');
    return [];
  }
  const dir = world.planDir(opts).replace(/\/+$/, '');
  const onMain = await refs.listBlobs(`origin/${main.value}`, dir);
  if (!onMain.ok) {
    once('main-unread', `cannot list ${dir} at origin/${main.value}; deciding and starting nothing`);
    return [];
  }
  const mainPaths = new Set(planBlobs(onMain.value, dir).map((blob) => blob.path));
  const ticketPlans = world.ticketPlans(opts);

  const candidates: Candidate[] = [];
  const seen = new Set<string>();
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
      const plan = path.posix.basename(blob.path, '.md');
      if (seen.has(plan)) continue;
      seen.add(plan);
      let record: TicketPlanRecord | undefined;
      let unread = false;
      for (const key of fleetdWroteKeys(issuesOf(text))) {
        const read = await ticketPlans.read(key);
        if (!read.ok || read.value === 'unreadable') {
          unread = true;
          continue;
        }
        if (read.value !== 'none' && read.value.ended === 'plan-written') {
          record = read.value;
          break;
        }
      }
      if (record === undefined) {
        if (unread) once(`record-unread:${plan}`, `cannot read a ticket-plan start record of plan ${plan}; holding it`);
        continue;
      }
      candidates.push({ plan, file: blob.path, row, head, text, record });
    }
  }

  const probe = world.probe();
  const started: string[] = [];
  for (const candidate of candidates) {
    const files = await panelFilesAt(refs, candidate.head, panelDir(candidate.plan));
    if (files === null) {
      once(`panel-unread:${candidate.plan}:${candidate.head}`, `cannot read the panel files of plan ${candidate.plan} at ${candidate.head.slice(0, 12)}`);
      continue;
    }
    const shape = shapeReadingAt(candidate.text, files);
    if (candidate.record.interrogatedAt === undefined) {
      if (started.length > 0) continue;
      if (!(await shapeRoundSettled(world, opts, candidate, shape.juror.juror))) continue;
      if (await startPanel(opts, world, ticketPlans, probe, candidate, now, once)) started.push(candidate.plan);
      continue;
    }
    if (panelRunOf(candidate.record, probe, now) === 'live') {
      deadSince.delete(candidate.record.ticket);
      continue;
    }
    if (await unapprovedBefore(opts, candidate)) continue;
    const moderation = files.find((f) => f.name === 'panel.md')?.text ?? null;
    if (moderation === null && !deadSince.has(candidate.record.ticket)) deadSince.set(candidate.record.ticket, now);
    const ended = now - (deadSince.get(candidate.record.ticket) ?? now) >= TICKET_PLAN_START_GRACE_MS;
    const gates = shapeGatesOf(world.shapeGates(opts));
    const answer = cyclePlanApproval({
      slug: candidate.plan,
      jurors: cycleJurorFiles(files),
      moderation,
      ended,
      plan: { phase: knownPhaseOf(planPhaseOf(candidate.text)) ?? '', review: planReviewField(candidate.text) },
      shape:
        gates.gates === 'unrecognised'
          ? gates
          : gates.gates === 'off'
            ? { gates: 'off' }
            : { gates: gates.gates, reading: shape, head: candidate.head, fleetdWrote: 'yes', ticket: candidate.record.ticket },
      branches: [...new Set(shape.slices.map((s) => s.branch))],
    });
    if (answer.decision === 'wait') continue;
    if (answer.decision === 'unapproved') {
      await recordUnapproved(opts, candidate, answer.why, now);
      continue;
    }
    await approve(opts, candidate, now, once);
  }
  return started;
};

/** Whether the shape round on the candidate's head has settled, so a decision panel does not race its push. */
/**
 * Whether the run log already holds a `ticket-plan-unapproved` line for the
 * plan PR's branch, on any head. Such a plan waits for a person, so the pass
 * decides it no more: a person's later push does not approve the plan on panel
 * files that no panel read on that head.
 *
 * @returns `true` also where the run log does not read, so the plan holds.
 */
const unapprovedBefore = async (opts: ActOptions, candidate: Candidate): Promise<boolean> => {
  const read = await runLogOf(opts).read();
  if (!read.ok) return true;
  return read.value.some(
    (line) => line.step === 'nobody' && line.branch === candidate.row.head && nobodyCauseOf(line.outcome) === TICKET_PLAN_UNAPPROVED,
  );
};

const shapeRoundSettled = async (
  world: CycleApprovalWorld,
  opts: ActOptions,
  candidate: Candidate,
  juror: string,
): Promise<boolean> => {
  if (juror !== 'absent') return true;
  const read = await world.shapeRounds(opts).read(candidate.plan);
  if (!read.ok || typeof read.value !== 'object') return false;
  return read.value.head === candidate.head && (read.value.ended !== undefined || read.value.start !== undefined);
};

/** Tries the approval: a dry run, then `prReady`, then `plot-approve.mjs`. */
const approve = async (
  opts: ActOptions,
  candidate: Candidate,
  now: number,
  once: (key: string, line: string) => void,
): Promise<void> => {
  const scripts = scriptsOf(opts);
  const run = (args: readonly string[]) =>
    scripts.awaited(APPROVE_SCRIPT, args, { env: { PLOT_UNATTENDED: '1' }, timeoutMs: APPROVE_TIMEOUT_MS });
  const lastLine = (out: { stdout: string; stderr: string }): string =>
    `${out.stderr}\n${out.stdout}`.trim().split('\n').filter((l) => l.trim() !== '').slice(-1)[0] ?? '';
  const dry = await run(['--dry-run', candidate.plan]);
  if (dry.code !== 0) {
    await recordUnapproved(opts, candidate, `plot-approve.mjs --dry-run refused: ${lastLine(dry)}`, now);
    return;
  }
  const ready = await hostOf(opts).prReady(candidate.row.number);
  if (!ready.ok) {
    once(`ready-failed:${candidate.row.number}:${candidate.head}`, `cannot take PR #${candidate.row.number} out of draft; trying again next pass`);
    return;
  }
  const approved = await run([candidate.plan]);
  if (approved.code !== 0) {
    await recordUnapproved(opts, candidate, `plot-approve.mjs refused: ${lastLine(approved)}`, now);
    return;
  }
  console.log(`plot-fleetd: cycle-approval: approved plan ${candidate.plan} (PR #${candidate.row.number})`);
};

/**
 * Writes `interrogatedAt`, then starts the `Interrogate command` in a
 * detached worktree of the head.
 *
 * @returns whether the run started.
 */
const startPanel = async (
  opts: ActOptions,
  world: CycleApprovalWorld,
  store: TicketPlanRecordStore,
  probe: Pick<ProcessProbe, 'alive' | 'startedAt'>,
  candidate: Candidate,
  now: number,
  once: (key: string, line: string) => void,
): Promise<boolean> => {
  if (usableCommand(world.command(opts)) === '') {
    once(`no-command:${candidate.plan}`, `no usable \`${INTERROGATE_COMMAND_KEY}\` in Plot Config; plan ${candidate.plan} gets no decision panel`);
    return false;
  }
  let current: TicketPlanRecord = { ...candidate.record, interrogatedAt: new Date(now).toISOString() };
  // THE FIELD IS WRITTEN BEFORE THE SPAWN: a crash between the two leaves
  // `interrogatedAt` set, so no second panel starts for the plan.
  const wrote = await store.write(current);
  if (!wrote.ok) {
    once(`record-unwritten:${candidate.plan}`, `cannot write the ticket-plan start record of plan ${candidate.plan}; starting nothing`);
    return false;
  }
  const patch = async (fields: Partial<TicketPlanRecord>): Promise<void> => {
    current = { ...current, ...fields };
    const written = await store.write(current);
    if (!written.ok) console.log(`plot-fleetd: cycle-approval: cannot update the ticket-plan start record of plan ${candidate.plan}`);
  };
  // THE PID WRITE IS AWAITED before the pass returns, so no later write races
  // it through the store's one temp file.
  let pidWrite: Promise<void> = Promise.resolve();
  const refused = async (why: string): Promise<boolean> => {
    await pidWrite;
    once(`start-failed:${candidate.plan}`, `the decision panel for plan ${candidate.plan} did not start: ${why}`);
    return false;
  };
  const trees = world.trees(opts);
  const tree = treeOf(opts.repoRoot, candidate.plan);
  await trees.removeOnly(tree);
  const added = await trees.add(tree, candidate.head);
  if (!added.ok) return refused('its worktree could not be made');
  const id = `cycle-${candidate.plan}`;
  const promptPath = agentLogPath(opts.repoRoot, 'interrogate', id, 'prompt');
  try {
    world.writePrompt(promptPath, cycleApprovalPrompt({ planPath: candidate.file, branch: candidate.row.head, head: candidate.head }));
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
      env: { PLOT_UNATTENDED: '1', PLOT_INTERROGATE_BRANCH: candidate.row.head },
      logFile: agentLogPath(opts.repoRoot, 'interrogate', id, 'log'),
      statePath: null,
      onStarted: (pid) => {
        pidWrite = patch({ interrogatePid: pid, interrogatePidStartedAt: probe.startedAt(pid) ?? undefined });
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
