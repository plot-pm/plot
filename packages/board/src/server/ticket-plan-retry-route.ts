import http from 'node:http';
import { ticketPlanRecordStem } from '@plot-pm/domain/adapters';
import { callerOf } from '@plot-pm/domain/workflows/decision';
import type { TicketPlanRetryPorts } from '@plot-pm/domain/workflows/ticket-plan-retry';
import type { BuildBoardOptions } from './board.ts';
import { isSameOrigin, readJsonBody } from './dispatch.ts';
import { holdWho } from './entry/release-hold.ts';
import { ticketPlanRetryAt, ticketPlanRetryPortsFor } from './entry/ticket-plan-retry.ts';

/** What the ticket-plan retry route needs of the server. */
export interface TicketPlanRetryOptions extends BuildBoardOptions {
  port: number;
  /** The retry's ports, whose caller the route reads from `env`; the real adapters over `repoRoot` where absent. */
  ports?: TicketPlanRetryPorts;
  /** The environment the caller is read from; `process.env` where absent. */
  env?: NodeJS.ProcessEnv;
}

/**
 * The HTTP status for a ticket-plan retry refusal: 403 for an unattended
 * caller, 500 for a read or write that did not complete, and 409 otherwise.
 *
 * @param reason - the refusal's reason.
 * @returns the status code.
 */
export const ticketPlanRetryStatus = (reason: string): number =>
  reason === 'unattended' ? 403 : reason === 'unaskable' ? 500 : 409;

/**
 * Handles `POST /api/ticket-plan-retry {"key":"<key>"}`.
 *
 * Runs `ticketPlanRetryAt` in this process and answers 200 with the mark, or
 * the refusal with the status from {@link ticketPlanRetryStatus}. Answers 403
 * for a cross-origin request, and 400 for a `key` that is not a string naming
 * one file.
 *
 * @param req - the request.
 * @param res - the response.
 * @param opts - the server's options.
 * @returns once the answer is written.
 */
export const handleTicketPlanRetry = async (
  req: http.IncomingMessage,
  res: http.ServerResponse,
  opts: TicketPlanRetryOptions,
): Promise<void> => {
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
  const { key, who } = (body ?? {}) as { key?: unknown; who?: unknown };
  if (typeof key !== 'string' || ticketPlanRecordStem(key) === null) return json(400, { error: 'key must name one ticket' });
  const env = opts.env ?? process.env;
  const caller = callerOf({ unattended: env.PLOT_UNATTENDED === '1' });
  const ports = opts.ports === undefined
    ? ticketPlanRetryPortsFor(opts, caller, holdWho(typeof who === 'string' ? who : undefined))
    : { ...opts.ports, caller };
  const result = await ticketPlanRetryAt(ports, key.trim());
  json(result.ok ? 200 : ticketPlanRetryStatus(result.reason), result);
};
