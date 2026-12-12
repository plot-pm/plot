import http from 'node:http';
import { runLogFile } from '@plot-pm/domain/adapters';
import type { RunLog } from '@plot-pm/domain/ports/run-log';
import { callerOf } from '@plot-pm/domain/workflows/decision';
import type { RouteDecidePorts } from '@plot-pm/domain/workflows/route-decide';
import type { BuildBoardOptions } from './board.ts';
import { isSameOrigin, readJsonBody } from './dispatch.ts';
import { appendPersonLine } from './entry/person-line.ts';
import { holdWho } from './entry/release-hold.ts';
import { routeDecide, routeDecidePortsFor } from './entry/route-decide.ts';

/** What the route decision route needs of the server. */
export interface RouteDecideOptions extends BuildBoardOptions {
  port: number;
  /** The decision's ports, whose caller the route reads from `env`; the real adapters over `repoRoot` where absent. */
  ports?: RouteDecidePorts;
  /** The environment the caller is read from; `process.env` where absent. */
  env?: NodeJS.ProcessEnv;
  /** The run log a landed decision appends its `person` line to; the repository's own where absent. */
  runLog?: RunLog;
}

/**
 * The HTTP status for a route decision refusal: 403 for an unattended caller,
 * 500 for a read or write that did not complete, and 409 otherwise.
 *
 * @param reason - the refusal's reason.
 * @returns the status code.
 */
export const routeDecideStatus = (reason: string): number =>
  reason === 'unattended' ? 403 : reason === 'unaskable' ? 500 : 409;

/**
 * Handles `POST /api/route-decide {"pr":<n>,"sha":"<sha>","decision":"accept|fixer"}`.
 *
 * Runs `routeDecide` in this process and answers 200 with the decision, or the
 * refusal with the status from {@link routeDecideStatus}. Answers 403 for a
 * cross-origin request, and 400 for a `pr` that is not a positive integer, an
 * empty or missing `sha`, or a `decision` other than `accept` or `fixer`. A
 * landed decision appends one `person` line, `route-decide: #<pr> <decision>`,
 * to the run log; a failed append leaves the answer unchanged.
 *
 * @param req - the request.
 * @param res - the response.
 * @param opts - the server's options.
 * @returns once the answer is written.
 */
export const handleRouteDecide = async (req: http.IncomingMessage, res: http.ServerResponse, opts: RouteDecideOptions): Promise<void> => {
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
  const { pr, sha, decision, who } = (body ?? {}) as { pr?: unknown; sha?: unknown; decision?: unknown; who?: unknown };
  if (typeof pr !== 'number' || !Number.isSafeInteger(pr) || pr < 1) return json(400, { error: 'pr must be a positive integer' });
  if (typeof sha !== 'string' || sha.trim() === '') return json(400, { error: 'sha must be a non-empty string' });
  if (decision !== 'accept' && decision !== 'fixer') return json(400, { error: 'decision must be accept or fixer' });
  const env = opts.env ?? process.env;
  const caller = callerOf({ unattended: env.PLOT_UNATTENDED === '1' });
  const ports = opts.ports === undefined
    ? routeDecidePortsFor(opts, caller, holdWho(typeof who === 'string' ? who : undefined))
    : { ...opts.ports, caller };
  const result = await routeDecide(ports, pr, sha.trim(), decision);
  if (result.ok) {
    await appendPersonLine(opts.runLog ?? runLogFile({ cwd: opts.repoRoot }), {
      act: 'route-decide',
      detail: `#${result.pr} ${result.decision}`,
      pr: String(result.pr),
      head: result.head,
    });
  }
  json(result.ok ? 200 : routeDecideStatus(result.reason), result);
};
