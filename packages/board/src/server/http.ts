import type http from 'node:http';
import { localCapability, type CallerAvailability } from './controllers/caller.ts';

/** The variable that names further origins the board's own page may be served from. */
export const ORIGINS_ENV = 'PLOT_BOARD_ORIGINS';

/**
 * The origins `PLOT_BOARD_ORIGINS` declares, comma-separated.
 *
 * An entry counts only where it is an exact origin, `scheme://host[:port]`, as
 * `new URL(entry).origin` prints it: a path, a trailing slash or an unparsable
 * entry is dropped. The intended entry is a `tailscale serve` address such as
 * `https://machine.tailnet.ts.net`, where the board stays bound to loopback and
 * the tailnet decides who reaches it.
 */
export const declaredOrigins = (env: NodeJS.ProcessEnv = process.env): string[] =>
  (env[ORIGINS_ENV] ?? '')
    .split(',')
    .map((entry) => entry.trim())
    .filter((entry) => {
      try {
        return entry !== '' && new URL(entry).origin === entry;
      } catch {
        return false;
      }
    });

/**
 * Whether a request came from the board's own page.
 *
 * The browser sets both headers, and page JavaScript cannot forge them. A
 * request with neither header passes: a non-browser caller (curl, a test)
 * sends neither.
 *
 * The page's origin is one of the three loopback origins on `port`, or an
 * origin `PLOT_BOARD_ORIGINS` declares (`declaredOrigins`).
 */
export const isSameOrigin = (
  req: http.IncomingMessage,
  port: number,
  env: NodeJS.ProcessEnv = process.env,
): boolean => {
  const site = req.headers['sec-fetch-site'];
  if (typeof site === 'string' && site !== 'same-origin') return false;
  const origin = req.headers.origin;
  if (typeof origin === 'string') {
    const allowed = [
      `http://localhost:${port}`,
      `http://127.0.0.1:${port}`,
      `http://[::1]:${port}`,
      ...declaredOrigins(env),
    ];
    if (!allowed.includes(origin)) return false;
  }
  return true;
};

/**
 * Reads a JSON request body of at most `limit` characters.
 *
 * @returns the parsed body, or `{}` for an empty body
 * @throws `body too large` past `limit`, `body is not JSON` on a parse failure
 */
export const readJsonBody = (req: http.IncomingMessage, limit = 4096): Promise<unknown> =>
  new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (chunk) => {
      data += chunk;
      if (data.length > limit) {
        reject(new Error('body too large'));
        req.destroy();
      }
    });
    req.on('end', () => {
      try {
        resolve(data ? JSON.parse(data) : {});
      } catch {
        reject(new Error('body is not JSON'));
      }
    });
    req.on('error', reject);
  });

/** A plan slug the board's write routes accept: the pattern `plot-dispatch.sh` and the fleet's `dispatch-command.ts` also hold. */
export const SLUG_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/;

/** Whether a write route acts at all, and the sentence that says why not. */
export type WriteAvailability = CallerAvailability;

/**
 * Whether the board acts on a write: only while it is bound to loopback.
 *
 * `0.0.0.0` is not loopback: the network reaches it.
 */
export const loopbackAvailability = (host: string): WriteAvailability =>
  localCapability(host, 'starting work', 'the worktrees');
