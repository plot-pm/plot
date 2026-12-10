import http from 'node:http';
import { runLogFile } from '@plot-pm/domain/adapters';
import type { RunLog } from '@plot-pm/domain/ports/run-log';
import { callerOf } from '@plot-pm/domain/workflows/decision';
import type { PrHoldPorts } from '@plot-pm/domain/workflows/pr-hold';
import type { BuildBoardOptions } from './board.js';
import { isSameOrigin, readJsonBody } from './dispatch.js';
import { appendPersonLine } from './entry/person-line.js';
import { holdWho } from './entry/release-hold.js';
import { prHoldAt, prHoldLiftAt, prHoldPortsFor, type PrHoldResult } from './entry/pr-hold.js';

/** What the two PR hold routes need of the server. */
export interface PrHoldOptions extends BuildBoardOptions {
  port: number;
  /** The hold's ports, whose caller the route reads from `env`; the real adapters over `repoRoot` where absent. */
  ports?: PrHoldPorts;
  /** The environment the caller is read from; `process.env` where absent. */
  env?: NodeJS.ProcessEnv;
  /** The run log a landed hold or lift appends its `person` line to; the repository's own where absent. */
  runLog?: RunLog;
}

/**
 * The HTTP status for a PR hold or lift refusal: 403 for an unattended caller,
 * 500 for a read or write that did not complete, and 409 otherwise.
 *
 * @param reason - the refusal's reason.
 * @returns the status code.
 */
export const prHoldStatus = (reason: string): number =>
  reason === 'unattended' ? 403 : reason === 'unaskable' ? 500 : 409;

const routeFor = (act: (ports: PrHoldPorts, pr: number, reason: string) => Promise<PrHoldResult>) =>
  async (req: http.IncomingMessage, res: http.ServerResponse, opts: PrHoldOptions): Promise<void> => {
    const json = (status: number, body: unknown): void => {
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(body));
    };
    if (!isSameOrigin(req, opts.port)) return json(403, { error: 'cross-origin request refused' });
    let body: unknown;
    try {
      body = await readJsonBody(req);
    } catch (err) {
      return json(400, { error: err instanceof Error ? err.message : String(err) });
    }
    const { pr, reason, who } = (body ?? {}) as { pr?: unknown; reason?: unknown; who?: unknown };
    if (typeof pr !== 'number' || !Number.isSafeInteger(pr) || pr < 1) {
      return json(400, { error: 'pr must be a positive integer' });
    }
    if (reason !== undefined && typeof reason !== 'string') return json(400, { error: 'reason must be a string' });
    const env = opts.env ?? process.env;
    const caller = callerOf({ unattended: env.PLOT_UNATTENDED === '1' });
    const ports = opts.ports === undefined
      ? prHoldPortsFor(opts, caller, holdWho(typeof who === 'string' ? who : undefined))
      : { ...opts.ports, caller };
    const result = await act(ports, pr, (reason ?? '').trim());
    if (result.ok && result.act === 'hold') {
      await appendPersonLine(opts.runLog ?? runLogFile({ cwd: opts.repoRoot }), { act: 'pr-hold', detail: `#${result.pr}`, pr: String(result.pr) });
    }
    if (result.ok && result.act === 'lift') {
      await appendPersonLine(opts.runLog ?? runLogFile({ cwd: opts.repoRoot }), { act: 'pr-hold-lift', detail: `#${result.pr}`, pr: String(result.pr) });
    }
    json(result.ok ? 200 : prHoldStatus(result.reason), result);
  };

/**
 * Handles `POST /api/pr-hold {"pr":<n>,"reason":"<text>"}`.
 *
 * Runs `prHoldAt` in this process and answers 200 with the record's fields, or
 * the refusal with the status from {@link prHoldStatus}. Answers 403 for a
 * cross-origin request, and 400 for a `pr` that is not a positive integer or a
 * `reason` that is not a string. A landed hold appends one `person` line,
 * `pr-hold: #<pr>`, to the run log; a failed append leaves the answer unchanged.
 */
export const handlePrHold = routeFor((ports, pr, reason) => prHoldAt(ports, pr, reason));

/**
 * Handles `POST /api/pr-hold-lift {"pr":<n>}`.
 *
 * Runs `prHoldLiftAt` in this process; answers as {@link handlePrHold}.
 * A landed lift appends one `person` line, `pr-hold-lift: #<pr>`, to the run
 * log; a failed append leaves the answer unchanged.
 * `reason` is ignored.
 */
export const handlePrHoldLift = routeFor((ports, pr) => prHoldLiftAt(ports, pr));
