import http from 'node:http';
import { runLogFile } from '@plot-pm/domain/adapters';
import type { RunLog } from '@plot-pm/domain/ports/run-log';
import { callerOf } from '@plot-pm/domain/workflows/decision';
import type { EditHoldPorts } from '@plot-pm/domain/workflows/edit-hold';
import type { BuildBoardOptions } from './board.ts';
import { isSameOrigin, readJsonBody } from './dispatch.ts';
import { holdWho } from './entry/release-hold.ts';
import { editHoldAt, editHoldLiftAt, editHoldPortsFor, type EditHoldResult } from './entry/edit-hold.ts';
import { appendPersonLine } from './entry/person-line.ts';
import { prHoldStatus } from './pr-hold-route.ts';

/** What the two edit hold routes need of the server. */
export interface EditHoldOptions extends BuildBoardOptions {
  port: number;
  /** The hold's ports, whose caller the route reads from `env`; the real adapters over the state home where absent. */
  ports?: EditHoldPorts;
  /** The environment the caller is read from; `process.env` where absent. */
  env?: NodeJS.ProcessEnv;
  /** The run log a landed hold or lift appends its `person` line to; the repository's own where absent. */
  runLog?: RunLog;
}

const routeFor = (act: (ports: EditHoldPorts, branch: string, reason: string) => Promise<EditHoldResult>) =>
  async (req: http.IncomingMessage, res: http.ServerResponse, opts: EditHoldOptions): Promise<void> => {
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
    const { branch, reason, who } = (body ?? {}) as { branch?: unknown; reason?: unknown; who?: unknown };
    if (typeof branch !== 'string' || branch.trim() === '') return json(400, { error: 'branch is required' });
    if (reason !== undefined && typeof reason !== 'string') return json(400, { error: 'reason must be a string' });
    const env = opts.env ?? process.env;
    const caller = callerOf({ unattended: env.PLOT_UNATTENDED === '1' });
    const ports = opts.ports === undefined
      ? editHoldPortsFor(opts, caller, holdWho(typeof who === 'string' ? who : undefined))
      : { ...opts.ports, caller };
    const result = await act(ports, branch.trim(), (reason ?? '').trim());
    if (result.ok && result.act === 'hold') {
      await appendPersonLine(opts.runLog ?? runLogFile({ cwd: opts.repoRoot }), { act: 'edit-hold', detail: result.branch, branch: result.branch });
    }
    if (result.ok && result.act === 'lift') {
      await appendPersonLine(opts.runLog ?? runLogFile({ cwd: opts.repoRoot }), { act: 'edit-hold-lift', detail: result.branch, branch: result.branch });
    }
    json(result.ok ? 200 : prHoldStatus(result.reason), result);
  };

/**
 * Handles `POST /api/edit-hold {"branch":"<branch>","reason":"<text>"}`.
 *
 * Runs `editHoldAt` in this process and answers 200 with the record's fields,
 * or the refusal with 403 for `unattended`, 500 for `unaskable` and 409
 * otherwise. Answers 403 for a cross-origin request, and 400 for a missing
 * `branch` or a `reason` that is not a string. A landed hold appends one
 * `person` line, `edit-hold: <branch>`, to the run log; a failed append leaves
 * the answer unchanged.
 */
export const handleEditHold = routeFor((ports, branch, reason) => editHoldAt(ports, branch, reason));

/**
 * Handles `POST /api/edit-hold-lift {"branch":"<branch>"}`.
 *
 * Runs `editHoldLiftAt` in this process; answers as {@link handleEditHold}.
 * A landed lift appends one `person` line, `edit-hold-lift: <branch>`, to the
 * run log; a failed append leaves the answer unchanged.
 * `reason` is ignored.
 */
export const handleEditHoldLift = routeFor((ports, branch) => editHoldLiftAt(ports, branch));
