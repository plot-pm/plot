import fs from 'node:fs';
import path from 'node:path';

import type { Refs } from '@plot-pm/domain/ports/refs';
import type { TicketRecordStore } from '@plot-pm/domain/ports/ticket-record';
import { admissionCandidates, type AdmissionCandidate, type AdmissionTicket } from '@plot-pm/domain/rules/admission-candidates';
import { admitRefusalKey, admitRefusalsOf, encodeAdmitOutcome } from '@plot-pm/domain/rules/admit-outcome';
import { encodeRouteOutcome } from '@plot-pm/domain/rules/route-outcome';
import { parseBranchPrefixes } from '@plot-pm/domain/rules/cross-repo-reference';
import type { SprintFile } from '@plot-pm/domain/rules/sprint-membership';
import { refsGit, ticketRecordFile } from '@plot-pm/domain/adapters';

import { runLogOf, scriptsOf, type ActOptions } from './action-log.js';
import { readConfig } from './config-reader.js';
import { readSwitch } from './fleet-settings-store.js';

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
