import http from 'node:http';
import { readConfig, type BuildBoardOptions } from './board.ts';
import { isSameOrigin, readJsonBody } from './dispatch.ts';
import { lastCompletePulseFor, pulseCompleteFor, pulseFor } from './fleet.ts';
import type { FleetReading } from '../contract/schema.ts';
import type { DeskMonitors } from '@plot-pm/domain';
import { callerOf } from '@plot-pm/domain/workflows/decision';
import { amendSlice, type AmendReaders } from '@plot-pm/fleet/shared/amend-command';
import { ANSWER_MAX, BODY_LIMIT } from '@plot-pm/fleet/shared/continuation';

/** What the board listens on; the same shape `handleRestart` takes. */
export interface AmendOptions extends BuildBoardOptions {
  host: string;
  port: number;
}

/** The readings this route takes from outside itself; a test replaces each. */
export interface AmendDeps {
  /** The cached pulse the branch → worktree lookup comes from. */
  pulse?: (opts: BuildBoardOptions) => FleetReading | null;
  /** Whether the scan behind the cached pulse finished. */
  pulseComplete?: (opts: BuildBoardOptions) => boolean;
  /** The pulse of the last scan that finished. */
  lastComplete?: (opts: BuildBoardOptions) => FleetReading | null;
  /** The configured `Worker command`. */
  config?: (opts: BuildBoardOptions, key: string, fallback: string) => string;
  /** Starts the desk's monitor; the shell script under `scriptsDir` where absent. */
  monitors?: DeskMonitors;
  /** The pull-request, fixer, tree and edit-hold readings; the adapters where absent. */
  readers?: AmendReaders;
  /** The environment the caller is read from; `process.env` where absent. */
  env?: NodeJS.ProcessEnv;
  /** Spawns the worker start; the continuation engine's default where absent. */
  spawn?: Parameters<typeof amendSlice>[0]['spawn'];
}

/**
 * Handles `POST /api/amend {"branch":"<branch>","instruction":"<instruction>"}`.
 *
 * Refuses a cross-origin request with 403, and a missing or non-string
 * `branch` or `instruction`, an empty instruction or one longer than
 * `ANSWER_MAX` characters with 400. An unattended board answers 403 with
 * reason `unattended` before it reads anything else. Every other refusal is
 * the one `amendSlice` names, answered 409 as `{ ok: false, branch, reason,
 * detail }`. A failed start answers 500. An amendment that starts answers 200
 * with the new `pid`, the `previousPid` it replaces and the worker's `log`.
 */
export const handleAmend = async (
  req: http.IncomingMessage,
  res: http.ServerResponse,
  opts: AmendOptions,
  deps: AmendDeps = {},
): Promise<void> => {
  const json = (status: number, body: unknown) => {
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(body));
  };
  if (!isSameOrigin(req, opts.port)) {
    json(403, { error: 'cross-origin request refused' });
    return;
  }
  let body: unknown;
  try {
    body = await readJsonBody(req, BODY_LIMIT);
  } catch (err) {
    json(400, { error: err instanceof Error ? err.message : String(err) });
    return;
  }
  const { branch, instruction } = (body ?? {}) as { branch?: unknown; instruction?: unknown };
  if (typeof branch !== 'string' || branch === '') {
    json(400, { error: 'branch is required' });
    return;
  }
  if (typeof instruction !== 'string' || instruction.trim() === '') {
    json(400, { error: 'instruction is required' });
    return;
  }
  if (instruction.length > ANSWER_MAX) {
    json(400, { error: `instruction is longer than ${ANSWER_MAX} characters` });
    return;
  }
  const caller = callerOf({ unattended: (deps.env ?? process.env).PLOT_UNATTENDED === '1' });
  if (caller === 'unattended') {
    json(403, { ok: false, branch, reason: 'unattended', detail: `an unattended board does not amend ${branch}; an amendment is a person's instruction.` });
    return;
  }
  const started = await amendSlice({
    opts,
    readCfg: deps.config ?? readConfig,
    pulse: (deps.pulse ?? pulseFor)(opts),
    pulseComplete: (deps.pulseComplete ?? pulseCompleteFor)(opts),
    lastCompletePulse: (deps.lastComplete ?? lastCompletePulseFor)(opts),
    branch,
    instruction,
    caller,
    monitors: deps.monitors,
    readers: deps.readers,
    spawn: deps.spawn,
  });
  if (started.kind === 'refused') {
    json(409, { ok: false, branch, reason: started.reason, detail: started.detail });
    return;
  }
  if (started.kind === 'failed') {
    json(500, { error: started.error });
    return;
  }
  json(200, {
    ok: true,
    branch,
    pid: started.pid,
    previousPid: started.previousPid,
    log: started.log,
    warning: started.warning,
  });
};
