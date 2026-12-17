import fs from 'node:fs';
import path from 'node:path';

import { TICKET_PLAN_RECORD_VERSION, type TicketPlanRecord } from '@plot-pm/domain/entities/ticket-plan-record';
import type { TicketRecord } from '@plot-pm/domain/entities/ticket-record';
import type { PrIndexRow } from '@plot-pm/domain/entities/pr-index';
import type { Refs } from '@plot-pm/domain/ports/refs';
import type { Trees } from '@plot-pm/domain/ports/trees';
import type { ProcessProbe } from '@plot-pm/domain/ports/process-probe';
import type { TicketRecordStore } from '@plot-pm/domain/ports/ticket-record';
import type { TicketPlanRecordStore } from '@plot-pm/domain/ports/ticket-plan-record';
import type { Notifier, NotifySendResult } from '@plot-pm/domain/ports/notifier';
import { ideaPrompt } from '@plot-pm/domain/rules/idea-prompt';
import { ticketPlanRun, type TicketPlanLiveness, type TicketPlanRunReading } from '@plot-pm/domain/rules/ticket-plan-run';
import { planIndexOf, planOfIssue } from '@plot-pm/domain/rules/plan-reference';
import { issuesOf } from '@plot-pm/domain/rules/state-transition';
import { keyedFindingLines } from '@plot-pm/domain/rules/review-verdict';
import { reviewIssueTitle } from '@plot-pm/domain/rules/review-issue';
import { nobodyEpisodeKey, nobodyEpisodesOf } from '@plot-pm/domain/rules/whose-turn';
import { encodeNotifyOutcome } from '@plot-pm/domain/rules/release-prepare';
import { prIndexFile, refsGit, ticketPlanRecordFile, ticketPlanRecordStem, treesGit } from '@plot-pm/domain/adapters';
import { ticketRecordFile } from '@plot-pm/domain/adapters/ticket-record/ticket-record-file';
import { processProbeSystem } from '@plot-pm/domain/adapters/process-probe/process-probe-system';

import { hostOf, planNameOf, runLogOf, type ActOptions } from './action-log.ts';
import { agentLogDir, agentLogPath } from './agent-log.ts';
import { reviewVerdictPath } from './auto-fixer.ts';
import { startBoardRun, type BoardRunSpec } from './board-run.ts';
import { readConfig } from './config-reader.ts';
import { readSwitch } from './fleet-settings-store.ts';

/** The `nobody` cause a ticket whose plan run wrote no plan carries. */
export const TICKET_PLAN_MISSING = 'ticket-plan-missing';

/** How close the process table's start time must lie to the recorded one, in ms. */
const PID_START_SLACK_MS = 3000;

/** What the ticket-plan pass reads and acts through; a test replaces each. */
export interface TicketPlanWorld {
  /** The PR numbers that hold a ticket record; `null` where the directory cannot be read. */
  readonly ticketPrs: (opts: ActOptions) => Promise<readonly number[] | null>;
  readonly tickets: (opts: ActOptions) => Pick<TicketRecordStore, 'read'>;
  readonly records: (opts: ActOptions) => TicketPlanRecordStore;
  /** Reads a review verdict file; `null` for a file that cannot be read. */
  readonly readVerdictFile: (file: string) => string | null;
  readonly refs: (opts: ActOptions) => Pick<Refs, 'defaultBranch' | 'listBlobs' | 'readBlobs' | 'branchTips'>;
  /** The PR index's rows; `null` where the backend or the index cannot be read. */
  readonly prRows: (opts: ActOptions) => Promise<readonly PrIndexRow[] | null>;
  readonly trees: (opts: ActOptions) => Pick<Trees, 'add' | 'removeOnly'>;
  readonly probe: () => Pick<ProcessProbe, 'alive' | 'startedAt'>;
  readonly start: (opts: ActOptions, spec: BoardRunSpec) => Promise<'command' | 'sdk' | 'refused'>;
  readonly autoAdmit: (opts: ActOptions) => boolean;
  /** The `Plan directory` config value. */
  readonly planDir: (opts: ActOptions) => string;
  /** Writes the prompt file the run is told to read. */
  readonly writePrompt: (file: string, text: string) => void;
}

/** One opened ticket whose every covered head is routed `same-sprint`. */
interface Candidate {
  readonly pr: number;
  readonly ticket: string;
  readonly head: string;
}

/** What the plan search found: the plans' tracker keys, and the PR rows it read. */
interface PlanSearch {
  readonly planned: (ticket: string) => boolean;
  readonly rows: readonly PrIndexRow[];
}

const isMissing = (error: unknown): boolean =>
  typeof error === 'object' && error !== null && (error as { code?: string }).code === 'ENOENT';

const readTicketPrs = async (opts: ActOptions): Promise<readonly number[] | null> => {
  try {
    const names = await fs.promises.readdir(path.join(opts.repoRoot, '.plot', 'state', 'tickets'));
    return names.flatMap((name) => (/^\d+\.json$/.test(name) ? [Number(name.slice(0, -5))] : []));
  } catch (error) {
    return isMissing(error) ? [] : null;
  }
};

const readPrRows = async (opts: ActOptions): Promise<readonly PrIndexRow[] | null> => {
  const backend = await hostOf(opts).backend();
  if (!backend.ok) return null;
  const store = await prIndexFile({ cwd: opts.repoRoot }).read(backend.value);
  return store.ok && store.value !== null ? store.value.rows : null;
};

const readOrNull = (file: string): string | null => {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return null;
  }
};

const defaultWorld: TicketPlanWorld = {
  ticketPrs: readTicketPrs,
  tickets: (opts) => ticketRecordFile(opts.repoRoot),
  records: (opts) => ticketPlanRecordFile(opts.repoRoot),
  readVerdictFile: readOrNull,
  refs: (opts) => refsGit({ repoRoot: opts.repoRoot, scriptDir: opts.scriptsDir }),
  prRows: readPrRows,
  trees: (opts) => treesGit({ repoRoot: opts.repoRoot, scriptDir: opts.scriptsDir }),
  probe: processProbeSystem,
  start: startBoardRun,
  autoAdmit: (opts) => readSwitch(opts, 'autoAdmit'),
  planDir: (opts) => readConfig(opts, 'Plan directory', 'docs/plans/'),
  writePrompt: (file, text) => fs.writeFileSync(file, text, 'utf8'),
};

/**
 * The ticket a record plans, or `null`: an `opened` record with at least one
 * covered head, every one routed `same-sprint`. The candidate's head is the
 * newest covered head.
 */
const candidateOf = (record: TicketRecord): Candidate | null => {
  if (record.ticket !== 'opened' || record.heads.length === 0) return null;
  const routes = record.routes ?? {};
  if (!record.heads.every((head) => routes[head] === 'same-sprint')) return null;
  return { pr: record.pr, ticket: record.id, head: record.heads[record.heads.length - 1] ?? '' };
};

/** The process table's answer for a record's pid and start time. */
const livenessOf = (record: TicketPlanRecord, probe: Pick<ProcessProbe, 'alive' | 'startedAt'>): TicketPlanLiveness => {
  if (record.pid === undefined) return 'unknown';
  const alive = probe.alive(record.pid);
  if (alive === null) return 'unknown';
  if (!alive) return 'dead';
  if (record.pidStartedAt === undefined) return 'alive';
  const startedAt = probe.startedAt(record.pid);
  if (startedAt === null) return 'unknown';
  return Math.abs(startedAt - record.pidStartedAt) <= PID_START_SLACK_MS ? 'alive' : 'dead';
};

/**
 * Searches `origin/<default>`, each `origin/idea/*` ref and each open PR's
 * head for plan files, and indexes their `Issue:` keys.
 *
 * @returns the search, or `null` where any ref, listing, blob or the PR index
 *   could not be read: an unread ref is not proof that no plan exists.
 */
const searchPlans = async (opts: ActOptions, world: TicketPlanWorld): Promise<PlanSearch | null> => {
  const refs = world.refs(opts);
  const main = await refs.defaultBranch();
  if (!main.ok || main.value === '') return null;
  const ideas = await refs.branchTips(['refs/remotes/origin/idea/*']);
  if (!ideas.ok) return null;
  const rows = await world.prRows(opts);
  if (rows === null) return null;
  const heads = rows.filter((row) => row.state === 'OPEN').map((row) => row.head);
  const searched = [
    ...new Set([main.value, ...ideas.value.map((tip) => tip.branch), ...heads].map((branch) => `origin/${branch}`)),
  ];
  const dir = world.planDir(opts).replace(/\/+$/, '');
  const files = new Map<string, Set<string>>();
  for (const ref of searched) {
    const listed = await refs.listBlobs(ref, dir);
    if (!listed.ok) return null;
    for (const blob of listed.value) {
      if (blob.mode === '120000' || !blob.path.endsWith('.md')) continue;
      const shas = files.get(blob.path) ?? new Set<string>();
      shas.add(blob.sha);
      files.set(blob.path, shas);
    }
  }
  const allShas = [...new Set([...files.values()].flatMap((shas) => [...shas]))];
  const texts = allShas.length === 0 ? null : await refs.readBlobs(allShas);
  if (texts !== null && !texts.ok) return null;
  const fleetPlans: Record<string, { file: string; issues: string[] }> = {};
  for (const [file, shas] of files) {
    const issues = new Set<string>();
    for (const sha of shas) {
      const text = texts?.value.get(sha);
      if (text === undefined) return null;
      for (const issue of issuesOf(text)) issues.add(issue);
    }
    const slug = path.basename(file, '.md');
    const known = fleetPlans[slug];
    fleetPlans[slug] = { file, issues: [...new Set([...(known?.issues ?? []), ...issues])] };
  }
  const index = planIndexOf({ fleetPlans });
  return { planned: (ticket) => planOfIssue(ticket, index) !== null, rows };
};

/**
 * Whether a plan names a ticket, over the same plan search the pass runs.
 *
 * @param opts - where the fleet acts.
 * @returns a reader of one ticket key, or `null` where the search could not
 *   read a ref, a listing, a blob or the PR index.
 */
export const ticketPlanSearch = async (opts: ActOptions): Promise<((ticket: string) => boolean) | null> => {
  const search = await searchPlans(opts, defaultWorld);
  return search === null ? null : search.planned;
};

/** The process table's answer for a start record's pid and start time, as the pass reads it. */
export const ticketPlanLiveness = (record: TicketPlanRecord): TicketPlanLiveness => livenessOf(record, processProbeSystem());

/** The finding lines of a head's verdict to hand the run: its HIGH lines, else every keyed line. */
const findingsOf = (text: string): string[] => {
  const keyed = keyedFindingLines(text);
  const high = keyed.filter((line) => /^(?:[-*]\s*)?F\d+\s+HIGH\b/.test(line));
  return high.length > 0 ? high : keyed;
};

/** The worktree a ticket's plan run works in, under the agent log dir. */
const treeOf = (repoRoot: string, stem: string): string => path.join(agentLogDir(repoRoot), `ticket-plan-${stem}`);

/**
 * Appends the one `nobody` line `ticket-plan-missing` for a ticket's PR,
 * after one notification, unless the run log already holds that episode.
 *
 * @returns whether the episode is in the run log now; `false` where the run
 *   log could not be read or the append failed, so the caller settles nothing.
 */
const recordMissing = async (
  opts: ActOptions,
  search: PlanSearch,
  record: TicketPlanRecord,
  now: number,
): Promise<boolean> => {
  const log = runLogOf(opts);
  const read = await log.read();
  if (!read.ok) return false;
  const branch = search.rows.find((row) => row.number === record.pr)?.head ?? '';
  if (nobodyEpisodesOf(read.value).has(nobodyEpisodeKey(branch, record.head, TICKET_PLAN_MISSING))) return true;
  const sender: Notifier | null = opts.notifier === undefined ? null : await opts.notifier();
  const message = `PR #${record.pr} (${branch}) at ${record.head.slice(0, 12)}: ticket ${record.ticket} has no plan (${TICKET_PLAN_MISSING}).`;
  const sent: NotifySendResult = sender === null ? { ok: false, why: 'unaskable' } : await sender.notify(message);
  const status = sent.ok ? 'sent' : sent.why === 'unaskable' ? 'unaskable' : `failed ${sent.code}`;
  const appended = await log.append({
    plan: await planNameOf(opts, branch),
    branch,
    pr: String(record.pr),
    head: record.head,
    step: 'nobody',
    outcome: encodeNotifyOutcome(status, [TICKET_PLAN_MISSING]),
    at: new Date(now).toISOString(),
  });
  return appended.ok;
};

/**
 * One ticket-plan pass: settle the plan runs this fleet started, then start
 * at most one.
 *
 * The candidates are the `opened` ticket records whose every covered head is
 * routed `same-sprint`, in ascending PR order. Each one's start record reads
 * through {@link ticketPlanRun}. Settling reads no switch: an ended run, and a
 * record with no pid older than 10 minutes, settle `ended: 'plan-written'`
 * where the plan search finds a plan naming the ticket, and otherwise
 * `ended: 'no-plan'` or `start: 'lost'` after one `nobody` line with the cause
 * `ticket-plan-missing`. A ticket with no record whose plan exists settles
 * `plan-written` with no run.
 *
 * Starting reads the `Auto-admit` switch. With it on and no run in flight,
 * the first ticket with no record, or with a retry mark, and no plan gets a
 * start record, a detached worktree cut from `origin/<default>` under the
 * agent log dir, and the `Idea command` run with `ideaPrompt`'s text. The
 * record is written before the start, and the run's pid is added once it
 * starts. A worktree that cannot be made, and a start `startBoardRun`
 * refuses, settle `start: 'failed'`.
 *
 * A plan search that cannot read a ref, a listing, a blob or the PR index
 * settles and starts nothing. An unreadable start record holds its ticket,
 * and a verdict with no finding to read starts nothing for its ticket; each
 * is logged once per daemon life through `logged`.
 *
 * @param opts - where the fleet acts.
 * @param logged - the notes already printed this daemon life.
 * @param now - epoch milliseconds.
 * @param world - what the pass reads and does.
 * @returns the ticket keys whose plan run started: none or one.
 */
export const runAutoTicketPlanPass = async (
  opts: ActOptions,
  logged: Set<string>,
  now: number = Date.now(),
  world: TicketPlanWorld = defaultWorld,
): Promise<string[]> => {
  const once = (key: string, line: string): void => {
    if (logged.has(key)) return;
    logged.add(key);
    console.log(`plot-fleetd: ticket-plan: ${line}`);
  };

  const prs = await world.ticketPrs(opts);
  if (prs === null) {
    once('tickets-unread', 'cannot read the ticket records; settling and starting nothing');
    return [];
  }
  const tickets = world.tickets(opts);
  const candidates: Candidate[] = [];
  for (const pr of [...prs].sort((a, b) => a - b)) {
    const read = await tickets.read(pr);
    if (!read.ok || read.value === 'none' || read.value === 'unreadable') continue;
    const candidate = candidateOf(read.value);
    if (candidate !== null && ticketPlanRecordStem(candidate.ticket) !== null) candidates.push(candidate);
  }
  if (candidates.length === 0) return [];

  const store = world.records(opts);
  const probe = world.probe();
  const readings: { candidate: Candidate; record: TicketPlanRecord | 'none'; run: TicketPlanRunReading | null }[] = [];
  for (const candidate of candidates) {
    const read = await store.read(candidate.ticket);
    if (!read.ok) {
      once(`record-unread:${candidate.ticket}`, `cannot read the start record of ticket ${candidate.ticket}; holding it`);
      readings.push({ candidate, record: 'none', run: { run: 'held' } });
      continue;
    }
    if (read.value === 'none') {
      readings.push({ candidate, record: 'none', run: null });
      continue;
    }
    const run = ticketPlanRun({
      record: read.value,
      now,
      live: read.value === 'unreadable' ? 'unknown' : livenessOf(read.value, probe),
    });
    if (run.run === 'held') {
      once(`record-held:${candidate.ticket}`, `the start record of ticket ${candidate.ticket} does not read; holding it`);
    }
    readings.push({ candidate, record: read.value === 'unreadable' ? 'none' : read.value, run });
  }

  const inFlight = readings.some((r) => r.run?.run === 'in-flight');
  const needsSearch = readings.some(
    (r) =>
      r.run === null ||
      r.run.run === 'lost' ||
      r.run.run === 'retry-allowed' ||
      (r.run.run === 'ended' && r.run.settled === null),
  );
  if (!needsSearch) return [];
  const search = await searchPlans(opts, world);
  if (search === null) {
    once('search-unread', 'a plan search read failed; settling and starting nothing this pass');
    return [];
  }
  logged.delete('search-unread');

  const trees = world.trees(opts);
  const iso = new Date(now).toISOString();
  const startable: Candidate[] = [];
  for (const { candidate, record, run } of readings) {
    const planned = search.planned(candidate.ticket);
    if (run === null || run.run === 'retry-allowed') {
      if (planned) {
        const base: TicketPlanRecord =
          record === 'none'
            ? { v: TICKET_PLAN_RECORD_VERSION, ticket: candidate.ticket, pr: candidate.pr, head: candidate.head, at: iso }
            : record;
        await store.write({ ...base, retry: undefined, ended: 'plan-written' });
      } else {
        startable.push(candidate);
      }
      continue;
    }
    if (record === 'none') continue;
    const ended = run.run === 'ended' && run.settled === null;
    if (!ended && run.run !== 'lost') continue;
    if (planned) {
      await store.write({ ...record, ended: 'plan-written' });
    } else if (await recordMissing(opts, search, record, now)) {
      await store.write(run.run === 'lost' ? { ...record, start: 'lost' } : { ...record, ended: 'no-plan' });
    } else {
      once(`nobody-unwritten:${record.ticket}`, `cannot write the nobody line for ticket ${record.ticket}; settling it later`);
      continue;
    }
    await trees.removeOnly(treeOf(opts.repoRoot, ticketPlanRecordStem(record.ticket) ?? record.ticket));
  }

  if (inFlight || startable.length === 0 || !world.autoAdmit(opts)) return [];

  const main = await world.refs(opts).defaultBranch();
  if (!main.ok || main.value === '') return [];
  for (const candidate of startable) {
    const verdict = world.readVerdictFile(reviewVerdictPath(opts.repoRoot, candidate.pr, candidate.head));
    const findings = verdict === null ? [] : findingsOf(verdict);
    if (findings.length === 0) {
      once(
        `verdict-unread:${candidate.ticket}:${candidate.head}`,
        `the finding of ticket ${candidate.ticket} (PR #${candidate.pr} at ${candidate.head.slice(0, 12)}) cannot be read; starting nothing for it`,
      );
      continue;
    }
    const stem = ticketPlanRecordStem(candidate.ticket) ?? candidate.ticket;
    let current: TicketPlanRecord = {
      v: TICKET_PLAN_RECORD_VERSION,
      ticket: candidate.ticket,
      pr: candidate.pr,
      head: candidate.head,
      at: iso,
    };
    const wrote = await store.write(current);
    if (!wrote.ok) {
      once(`record-unwritten:${candidate.ticket}`, `cannot write the start record of ticket ${candidate.ticket}; starting nothing`);
      return [];
    }
    const patch = async (fields: Partial<TicketPlanRecord>): Promise<void> => {
      current = { ...current, ...fields };
      const written = await store.write(current);
      if (!written.ok) console.log(`plot-fleetd: ticket-plan: cannot update the start record of ticket ${candidate.ticket}`);
    };
    // THE PID WRITE IS AWAITED before the pass returns or writes again, so no
    // later write of the same record races it through the store's one temp file.
    let started: Promise<void> = Promise.resolve();
    const refused = async (why: string): Promise<string[]> => {
      await started;
      await patch({ start: 'failed' });
      once(`start-failed:${candidate.ticket}`, `the plan run for ticket ${candidate.ticket} did not start: ${why}`);
      return [];
    };
    const tree = treeOf(opts.repoRoot, stem);
    await trees.removeOnly(tree);
    const added = await trees.add(tree, `origin/${main.value}`);
    if (!added.ok) return refused('its worktree could not be made');
    const promptPath = agentLogPath(opts.repoRoot, 'idea-issue', `ticket-${stem}`, 'prompt');
    try {
      world.writePrompt(
        promptPath,
        ideaPrompt({
          ticket: candidate.ticket,
          title: reviewIssueTitle(candidate.pr),
          pr: candidate.pr,
          head: candidate.head,
          findings,
        }),
      );
    } catch {
      await trees.removeOnly(tree);
      return refused('its prompt could not be written');
    }
    const answer = await world
      .start(opts, {
        role: 'idea',
        fragmentKey: 'Idea command',
        tree,
        prompt: `Read ${promptPath} and follow it.`,
        env: { PLOT_UNATTENDED: '1' },
        logFile: agentLogPath(opts.repoRoot, 'idea-issue', `ticket-${stem}`, 'log'),
        statePath: null,
        onStarted: (pid) => {
          started = patch({ pid, pidStartedAt: probe.startedAt(pid) ?? undefined });
        },
      })
      .catch(() => 'refused' as const);
    await started;
    if (answer === 'refused') {
      await trees.removeOnly(tree);
      return refused('the Idea command was refused');
    }
    return [candidate.ticket];
  }
  return [];
};
