import fs from 'node:fs';
import path from 'node:path';

import type { PrIndexRow } from '@plot-pm/domain/entities/pr-index';
import type { Refs } from '@plot-pm/domain/ports/refs';
import type { ShapeRoundRecordStore } from '@plot-pm/domain/ports/shape-round-record';
import type { TicketPlanRecordStore } from '@plot-pm/domain/ports/ticket-plan-record';
import type { TicketRecordStore } from '@plot-pm/domain/ports/ticket-record';
import { admissionCandidates, type AdmissionCandidate, type AdmissionTicket } from '@plot-pm/domain/rules/admission-candidates';
import { admitRefusalKey, admitRefusalsOf, encodeAdmitOutcome } from '@plot-pm/domain/rules/admit-outcome';
import { encodeRouteOutcome } from '@plot-pm/domain/rules/route-outcome';
import { parseBranchPrefixes } from '@plot-pm/domain/rules/cross-repo-reference';
import { fleetdWroteKeys, fleetdWroteOf, fleetdWroteOver } from '@plot-pm/domain/rules/fleetd-wrote';
import { panelDir } from '@plot-pm/domain/rules/panel';
import { planIndexOf, planOfIssue } from '@plot-pm/domain/rules/plan-reference';
import { shapeGatesOf } from '@plot-pm/domain/rules/shape-gates';
import { shapeReadingAt } from '@plot-pm/domain/rules/shape-reading';
import {
  findingRouteSeverity,
  SHAPE_ROUTE_REASONS,
  shapeRoundEnded,
  shapeRouteCause,
  shapeRouteKey,
  shapeRoutesOf,
} from '@plot-pm/domain/rules/shape-route';
import type { SprintFile } from '@plot-pm/domain/rules/sprint-membership';
import { issuesOf, slugOf } from '@plot-pm/domain/rules/state-transition';
import { refsGit, shapeRoundRecordFile, ticketPlanRecordFile } from '@plot-pm/domain/adapters';
import { ticketRecordFile } from '@plot-pm/domain/adapters/ticket-record/ticket-record-file';
import { statusField } from '@plot-pm/domain/adapters/plan-store/plan-store-shell';

import { runLogOf, scriptsOf, type ActOptions } from './action-log.ts';
import { readConfig } from './config-reader.ts';
import { readSwitch } from './fleet-settings-store.ts';
import { panelFilesAt, planBlobs, planPrDrafts, readPrRows } from './auto-shape-round.ts';

/** The script the pass runs, relative to the scripts directory. */
export const ADMIT_SCRIPT = 'board/plot-sprint-member.mjs';

/** Seconds `admit` may spend outside the lock take: the fetch, the booking worktree cut, and the push. */
const ADMIT_WORK_MARGIN_S = 300;

/**
 * How long one `admit` run may take before it is cut short. `admit` fetches,
 * cuts a booking worktree, takes the push lock and pushes. The bound is the
 * lock take's outer bound — `PLOT_PUSH_LOCK_WAIT` (120 s) plus
 * `PLOT_PUSH_LOCK_STALE_S` (600 s) plus 60 s, as `lockTakeTimeoutMs` in the
 * board's `entry/ladder.ts` computes it — plus 300 s for the work around the
 * take. The lock helper's own exit 6 or stale break therefore always comes
 * first, and `admit` refuses with `push-locked` instead of being killed.
 *
 * @param env - the environment `admit` inherits.
 * @returns the timeout in milliseconds.
 */
export const admitTimeoutMs = (env: NodeJS.ProcessEnv = process.env): number => {
  const seconds = (name: string, fallback: number): number => {
    const value = Number(env[name] ?? fallback);
    return Number.isFinite(value) && value > 0 ? value : fallback;
  };
  return (seconds('PLOT_PUSH_LOCK_WAIT', 120) + seconds('PLOT_PUSH_LOCK_STALE_S', 600) + 60 + ADMIT_WORK_MARGIN_S) * 1000;
};

/** What one `admit` run answered. */
export interface AdmitRun {
  readonly stdout: string;
  readonly stderr: string;
  readonly code: number;
  readonly interrupted?: 'timeout' | 'signal';
}

/** What the admission pass reads and acts through; a test replaces each. */
export interface AdmitWorld {
  readonly autoAdmit: (opts: ActOptions) => boolean;
  /** The PR numbers that hold a ticket record; `null` where the directory cannot be read. */
  readonly ticketPrs: (opts: ActOptions) => Promise<readonly number[] | null>;
  readonly tickets: (opts: ActOptions) => Pick<TicketRecordStore, 'read'>;
  readonly refs: (opts: ActOptions) => Pick<Refs, 'defaultBranch' | 'listBlobs' | 'readBlobs'>;
  /** A `## Plot Config` value. */
  readonly config: (opts: ActOptions, key: string, fallback: string) => string;
  /** Runs `admit <sprint> <slug> --pr <pr>` under `PLOT_UNATTENDED=1`. */
  readonly admit: (opts: ActOptions, candidate: AdmissionCandidate) => Promise<AdmitRun>;
  /** The PR index's rows; `null` where the backend or the index cannot be read. */
  readonly prRows: (opts: ActOptions) => Promise<readonly PrIndexRow[] | null>;
  readonly ticketPlans: (opts: ActOptions) => Pick<TicketPlanRecordStore, 'read'>;
  readonly shapeRounds: (opts: ActOptions) => Pick<ShapeRoundRecordStore, 'read'>;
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

const defaultWorld: AdmitWorld = {
  autoAdmit: (opts) => readSwitch(opts, 'autoAdmit'),
  ticketPrs: readTicketPrs,
  tickets: (opts) => ticketRecordFile(opts.repoRoot),
  refs: (opts) => refsGit({ repoRoot: opts.repoRoot, scriptDir: opts.scriptsDir }),
  config: readConfig,
  admit: (opts, c) =>
    scriptsOf(opts).awaited(ADMIT_SCRIPT, ['admit', c.sprint, c.slug, '--pr', String(c.pr)], {
      env: { PLOT_UNATTENDED: '1' },
      timeoutMs: admitTimeoutMs(),
    }),
  prRows: readPrRows,
  ticketPlans: (opts) => ticketPlanRecordFile(opts.repoRoot),
  shapeRounds: (opts) => shapeRoundRecordFile(opts.repoRoot),
};

/**
 * Reads the `.md` files directly under a directory of `origin/<default>`,
 * skipping symlinks.
 *
 * @returns the files, or `null` where the listing or a blob could not be read.
 */
const readDir = async (
  refs: Pick<Refs, 'listBlobs' | 'readBlobs'>,
  ref: string,
  dir: string,
): Promise<{ file: string; text: string }[] | null> => {
  const listed = await refs.listBlobs(ref, dir);
  if (!listed.ok) return null;
  const blobs = listed.value.filter(
    (b) => b.mode !== '120000' && b.path.endsWith('.md') && b.path.startsWith(`${dir}/`) && !b.path.slice(dir.length + 1).includes('/'),
  );
  if (blobs.length === 0) return [];
  const texts = await refs.readBlobs(blobs.map((b) => b.sha));
  if (!texts.ok) return null;
  const files: { file: string; text: string }[] = [];
  for (const blob of blobs) {
    const text = texts.value.get(blob.sha);
    if (text === undefined) return null;
    files.push({ file: blob.path, text });
  }
  return files;
};

/** The refusal reason and detail `admit` printed on stderr as `<reason>\t<detail>`. */
const refusalOf = (run: AdmitRun): { reason: string; detail: string } => {
  if (run.interrupted !== undefined) return { reason: 'interrupted', detail: `admit was cut short by ${run.interrupted}` };
  const first = run.stderr.split('\n').find((line) => line.trim() !== '') ?? '';
  const tab = first.indexOf('\t');
  const reason = tab === -1 ? '' : first.slice(0, tab);
  if (/^[a-z][a-z0-9-]*$/.test(reason)) return { reason, detail: run.stderr.slice(run.stderr.indexOf('\t') + 1) };
  return { reason: 'failed', detail: run.stderr === '' ? `admit exited ${run.code}` : run.stderr };
};

/**
 * The shape route step: one `route` line for each Draft ticket plan that only
 * a person can approve.
 *
 * It reads the Draft plans that an open `idea/` PR's head adds and whose
 * `Issue:` names the ticket of an `opened` record, builds the shape reading at
 * that head, and asks {@link shapeRouteCause}. For a cause it appends one line,
 * `next-sprint <severity>: <reason>`, naming the plan, the plan PR, its branch
 * and its head, unless the run log already holds a shape route line for the
 * same PR, head and cause. The severity is the one of the finding's first
 * `same-sprint` route line on the ticket's first covered head; where none
 * exists the step writes nothing and logs once. `Shape gates: off` and an
 * unrecognised value write nothing.
 *
 * An unreadable ticket record, PR index, plan listing, panel listing or run
 * log is logged once through `once` and writes nothing for what it holds.
 *
 * @param opts - where the fleet acts.
 * @param tickets - the ticket records the admission pass read.
 * @param once - logs a note once per key.
 * @param now - epoch milliseconds.
 * @param world - what the step reads.
 * @returns the plans a line was written for.
 */
export const runShapeRouteStep = async (
  opts: ActOptions,
  tickets: readonly AdmissionTicket[],
  once: (key: string, line: string) => void,
  now: number,
  world: AdmitWorld,
): Promise<string[]> => {
  const shapeGates = shapeGatesOf(world.config(opts, 'Shape gates', ''));
  if (shapeGates.gates === 'off' || shapeGates.gates === 'unrecognised') return [];
  const gates = shapeGates.gates;

  const opened: Extract<AdmissionTicket['record'], { ticket: 'opened' }>[] = [];
  for (const ticket of tickets) {
    if (ticket.record === 'unreadable') once(`route:ticket-unread:${ticket.pr}`, `cannot read the ticket record of PR #${ticket.pr}; routing nothing for it`);
    else if (ticket.record.ticket === 'opened') opened.push(ticket.record);
  }
  if (opened.length === 0) return [];

  const rows = await world.prRows(opts);
  if (rows === null) {
    once('route:rows-unread', 'cannot read the PR index; routing no ticket plan');
    return [];
  }
  const planRows = rows.filter(
    (row) => row.state === 'OPEN' && row.head.startsWith('idea/') && row.headSha !== undefined && row.headSha !== '',
  );
  if (planRows.length === 0) return [];

  const refs = world.refs(opts);
  const main = await refs.defaultBranch();
  const dir = world.config(opts, 'Plan directory', 'docs/plans/').replace(/\/+$/, '');
  const onMain = main.ok && main.value !== '' ? await refs.listBlobs(`origin/${main.value}`, dir) : null;
  if (onMain === null || !onMain.ok) {
    once('route:main-unread', `cannot list ${dir} on the default branch; routing no ticket plan`);
    return [];
  }
  const mainPaths = new Set(planBlobs(onMain.value, dir).map((blob) => blob.path));
  const drafts = await planPrDrafts(refs, planRows, dir, mainPaths, (key, line) => once(`route:${key}`, `${line}; routing nothing for it`));

  const log = runLogOf(opts);
  let written: Set<string> | null = null;
  let lines: Awaited<ReturnType<typeof log.read>> | null = null;
  const ticketPlans = world.ticketPlans(opts);
  const rounds = world.shapeRounds(opts);
  const at = new Date(now).toISOString();
  const routed: string[] = [];
  for (const draft of drafts) {
    const issues = issuesOf(draft.text);
    const slug = slugOf('plan', draft.file);
    const index = planIndexOf({ fleetPlans: { [slug]: { file: draft.file, issues } } });
    const ticket = opened.find((record) => planOfIssue(record.id, index) !== null);
    if (ticket === undefined) continue;

    const files = await panelFilesAt(refs, draft.head, panelDir(draft.plan));
    if (files === null) {
      once(`route:panel-unread:${draft.plan}:${draft.head}`, `cannot read the panel files of plan ${draft.plan} at ${draft.head.slice(0, 12)}; routing nothing for it`);
      continue;
    }
    const answers = [];
    for (const key of fleetdWroteKeys(issues)) answers.push({ key, wrote: fleetdWroteOf(await ticketPlans.read(key)) });
    const wrote = fleetdWroteOver(answers);
    const reading = shapeReadingAt(draft.text, files);
    const round = await rounds.read(draft.plan);
    const cause = shapeRouteCause({
      slug,
      phase: 'draft',
      review: statusField(draft.text, 'Review'),
      branches: reading.slices.map((s) => s.branch),
      shape: { gates, reading, head: draft.head, ...wrote },
      roundEnded: shapeRoundEnded(round.ok ? round.value : 'unreadable', draft.head),
    });
    if (cause === null) continue;

    if (lines === null) lines = await log.read();
    if (!lines.ok) {
      once('route:log-unread', 'cannot read the run log; routing no ticket plan this pass');
      return routed;
    }
    written ??= shapeRoutesOf(lines.value);
    const key = shapeRouteKey(String(draft.pr), draft.head, cause);
    if (written.has(key)) continue;
    const firstHead = ticket.heads[0];
    const severity = firstHead === undefined ? null : findingRouteSeverity(lines.value, ticket.pr, firstHead);
    if (severity === null) {
      once(`route:severity-unread:${draft.plan}:${ticket.pr}`, `no same-sprint route line of PR #${ticket.pr} on its first covered head; routing plan ${draft.plan} nowhere`);
      continue;
    }
    const outcome = encodeRouteOutcome({ route: 'next-sprint', severity, source: 'reviewer', reason: SHAPE_ROUTE_REASONS[cause] });
    if (outcome.kind !== 'text') continue;
    const appended = await log.append({ plan: draft.plan, branch: draft.branch, pr: String(draft.pr), head: draft.head, step: 'route', outcome: outcome.text, at });
    if (!appended.ok) {
      once(`route:unwritten:${key}`, `cannot write the route line of plan ${draft.plan} (${cause})`);
      continue;
    }
    written.add(key);
    routed.push(draft.plan);
  }
  return routed;
};

/**
 * One admission pass: run `admit` for at most one plan that fleetd's own
 * ticket records connect to the running sprint.
 *
 * With the `Auto-admit` switch off the pass reads nothing and calls nothing.
 * With it on, it reads this machine's ticket records and, only where one
 * exists, the plan and sprint files on `origin/<default>`, and asks
 * {@link admissionCandidates}. A machine with no ticket record for a plan's
 * ticket calls nothing and logs nothing for it.
 *
 * It runs `admit` for one candidate per pass, the first in the rule's order
 * that has not had a turn this daemon life; once every candidate has had one,
 * the turns start again. A landed admission (exit 0) appends one `route` line,
 * `same-sprint HIGH: admitted <slug> to <sprint>`, naming the plan, the PR and
 * the ticket's newest head: a ticket carries a HIGH's findings, and the line
 * has no finding key. A refusal (non-zero exit) appends one `admit` line,
 * `refused <reason>: <detail>`, unless the run log already holds one for the
 * same plan and reason, so a restart with the same run log writes none.
 * The pass never writes a sprint file and never retries `admit` itself.
 *
 * An unreadable ticket directory, an unreadable ticket record, a failed read
 * of the plans or sprints, a plan with no Active sprint or two, and a run log
 * that cannot be read are each logged once per daemon life through `logged`,
 * and call nothing for what they hold.
 *
 * @param opts - where the fleet acts.
 * @param logged - the notes already printed and the turns already taken this daemon life.
 * @param now - epoch milliseconds.
 * @param world - what the pass reads and does.
 * @returns the slugs admitted: none or one.
 */
export const runAutoAdmitPass = async (
  opts: ActOptions,
  logged: Set<string>,
  now: number = Date.now(),
  world: AdmitWorld = defaultWorld,
): Promise<string[]> => {
  const once = (key: string, line: string): void => {
    if (logged.has(key)) return;
    logged.add(key);
    console.log(`plot-fleetd: admit: ${line}`);
  };

  if (!world.autoAdmit(opts)) return [];

  const prs = await world.ticketPrs(opts);
  if (prs === null) {
    once('tickets-unread', 'cannot read the ticket records; admitting nothing');
    return [];
  }
  const store = world.tickets(opts);
  const tickets: AdmissionTicket[] = [];
  for (const pr of prs) {
    const read = await store.read(pr);
    if (!read.ok || read.value === 'unreadable') tickets.push({ pr, record: 'unreadable' });
    else if (read.value !== 'none') tickets.push({ pr, record: read.value });
  }
  if (tickets.length === 0) return [];

  // THE SHAPE ROUTE STEP RUNS BEFORE THE ADMISSION READS, so a pass with no
  // admission candidate still writes a ticket plan's route line.
  await runShapeRouteStep(opts, tickets, once, now, world);

  const refs = world.refs(opts);
  const main = await refs.defaultBranch();
  const ref = main.ok && main.value !== '' ? `origin/${main.value}` : null;
  const planDir = world.config(opts, 'Plan directory', 'docs/plans/').replace(/\/+$/, '');
  const sprintDir = world.config(opts, 'Sprint directory', 'docs/sprints/').replace(/\/+$/, '');
  const plans = ref === null ? null : await readDir(refs, ref, planDir);
  const sprintFiles = ref === null || plans === null ? null : await readDir(refs, ref, sprintDir);
  if (plans === null || sprintFiles === null) {
    once('plans-unread', 'a read of the plans or sprints on the default branch failed; admitting nothing this pass');
    return [];
  }
  logged.delete('plans-unread');
  const sprints: SprintFile[] = sprintFiles.map((s) => ({ file: s.file, content: s.text }));

  const answer = admissionCandidates({
    plans,
    tickets,
    sprints,
    prefixes: parseBranchPrefixes(world.config(opts, 'Branch prefixes', '')),
  });
  for (const hold of answer.holds) {
    once(`hold:${hold.reason}:${hold.pr}:${hold.slug}`, `${hold.detail}; calling nothing (${hold.reason})`);
  }
  if (answer.candidates.length === 0) return [];

  const turn = (c: AdmissionCandidate): string => `turn:${c.slug}`;
  let candidate = answer.candidates.find((c) => !logged.has(turn(c)));
  if (candidate === undefined) {
    for (const c of answer.candidates) logged.delete(turn(c));
    candidate = answer.candidates[0]!;
  }
  logged.add(turn(candidate));

  const run = await world.admit(opts, candidate);
  const log = runLogOf(opts);
  const at = new Date(now).toISOString();
  const line = { plan: candidate.plan, branch: '', pr: String(candidate.pr), head: candidate.head, at };

  if (run.code === 0 && run.interrupted === undefined) {
    console.log(`plot-fleetd: admit: admitted '${candidate.slug}' to ${candidate.sprint} (finding on #${candidate.pr})`);
    const outcome = encodeRouteOutcome({
      route: 'same-sprint',
      severity: 'HIGH',
      source: 'reviewer',
      reason: `admitted ${candidate.slug} to ${candidate.sprint}`,
    });
    if (outcome.kind === 'text') {
      const appended = await log.append({ ...line, step: 'route', outcome: outcome.text });
      if (!appended.ok) once(`route-unwritten:${candidate.slug}`, `cannot write the route line for '${candidate.slug}'`);
    }
    return [candidate.slug];
  }

  const { reason, detail } = refusalOf(run);
  const outcome = encodeAdmitOutcome(reason, detail);
  if (outcome === null) return [];
  const read = await log.read();
  if (!read.ok) {
    once(`log-unread:${candidate.slug}:${reason}`, `admit refused '${candidate.slug}' (${reason}), and the run log cannot be read to record it`);
    return [];
  }
  if (admitRefusalsOf(read.value).has(admitRefusalKey(candidate.plan, reason))) return [];
  const appended = await log.append({ ...line, step: 'admit', outcome });
  if (!appended.ok) once(`refusal-unwritten:${candidate.slug}:${reason}`, `cannot write the refusal line for '${candidate.slug}' (${reason})`);
  return [];
};
