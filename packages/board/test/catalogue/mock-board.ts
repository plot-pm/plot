import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { scenario, type Scenario, type ScenarioName } from './states.ts';
import type { Board } from '../../src/contract/schema.ts';
import type { BoardExtensions } from '../../src/contract/extension.ts';
import { columnsWithAvailability } from '../../src/server/plan-facts.ts';

/**
 * THE MOCK BOARD — it serves a named state, and it is NOT the board.
 *
 * ## What it is
 *
 * An `http.createServer` of a few dozen lines that answers four things:
 *
 *   GET /               → `dist/client/index.html`, the real built client
 *   GET /api/board      → the named scenario's board payload
 *   GET /api/fleet      → the named scenario's fleet payload
 *   GET /api/extensions → the in-repo Delivery extension, as the board lists it
 *
 * and 404s everything else. No refresh timer, no estate scan, no git, no
 * `board-server.mjs`.
 *
 * ## The three endpoints it deliberately does NOT serve
 *
 * The Survey names `/api/dispatch-log`, `/api/fleet-controls` and
 * `/api/agent-panel` as endpoints the catalogue does not answer, and asks
 * whether it should. It should not, and the reason is what each of them IS.
 *
 * All three are ON-DEMAND: a click fetches them, and every test that needs one
 * already states its answer with `page.route`, because the answer is the thing
 * being asserted. Serving a default here would give those tests a payload they
 * did not choose, and the first symptom would be a panel rendering the mock's
 * opinion rather than the test's.
 *
 * `/api/fleet-controls` is the clearest case: its READ state travels in the
 * pulse (`fleet.fleetControls`), which this mock does serve, and the endpoint
 * itself is a WRITE. A mock that accepted the POST would assert nothing — the
 * plan's own words about why `approve.browser.test.ts` stays real.
 *
 * So the layering is: the catalogue serves the STATE, and a test that exercises
 * an on-demand endpoint layers its own answer over it. That is the same
 * `page.route`-over-a-served-baseline pattern `unreachable-overlay` demonstrates
 * for a board that cannot answer, and it needs no hook here to work.
 *
 * The 404 stays LOUD for the test that forgets: a silent empty 200 would render
 * half a panel and time out on a locator, which is the failure mode this whole
 * catalogue exists to stop being ambiguous.
 *
 * ## Why it is a SERVER at all, when the precedent is not
 *
 * `tuple-row.browser.test.ts` is the only test in this suite that already starts
 * no server: it bundles a component with `esbuild`, calls
 * `page.setContent('<div id="root"></div>')` and mounts it. That is the cheaper
 * shape and it was read first, because a migration with a working example beside
 * it should start from the example.
 *
 * It does not carry this subject, and the reason is a difference in what is
 * under test rather than a preference:
 *
 *   - `tuple-row` mounts ONE COMPONENT and hands it its data as props. It never
 *     fetches, so it needs no origin and `setContent` costs it nothing.
 *   - The board's client FETCHES. `App.tsx` polls `/api/board` and `/api/fleet`
 *     on relative URLs and reads `location.search` for `?tab=agents`. Under
 *     `setContent` the page's origin is `about:blank`: a relative fetch has no
 *     base to resolve against, `page.route('**\/api/*')` has no request to
 *     intercept, and the query string the tab selection reads cannot be set.
 *
 * So the departure is that the subject here IS a fetching, routing application,
 * and stubbing that away would test the renderer while leaving untested the
 * three behaviours — relative resolution, same-origin, query routing — that only
 * a real origin exercises. The plan says the same in one line ("the mock keeps
 * the transport honest"); this is the comparison behind it.
 *
 * What the two shapes share is the thing that matters: neither starts the board.
 *
 * ## What it must never become
 *
 * It must never import `board-server.mjs`, and "reuse the artifact, pointed at a
 * fixture" is the shortcut it exists to refuse — that reintroduces the refresh
 * timer and the 115 git processes per scan the whole plan is about. The
 * constraint is asserted by grep in `mock-board.test.ts` rather than left to
 * this comment.
 */

const here = path.dirname(fileURLToPath(import.meta.url));

/**
 * The real built client, read from disk once per process.
 *
 * The BUILT artifact rather than the source, because the thing under test is
 * what the board actually serves: `vite-plugin-singlefile` inlines every script
 * and style into this one file, and a bug in that inlining is a bug a test
 * against source could not see. It is the same file `src/server/index.ts`
 * imports and `res.end()`s.
 */
const CLIENT_HTML = path.resolve(here, '../../dist/client/index.html');

let cachedHtml: string | null = null;

const clientHtml = (): string => {
  if (cachedHtml !== null) return cachedHtml;
  if (!fs.existsSync(CLIENT_HTML)) {
    throw new Error(
      `Missing ${CLIENT_HTML} — run \`pnpm build:board\` before the browser tests. `
      + 'The mock serves the BUILT client, so a stale or absent artifact fails here '
      + 'rather than in a locator timeout thirty seconds later.',
    );
  }
  cachedHtml = fs.readFileSync(CLIENT_HTML, 'utf8');
  return cachedHtml;
};

/** What a started mock hands back — the shape `startServer` returns, so a test swaps one line. */
export interface MockBoard {
  /** The OS-assigned port this mock is listening on. */
  port: number;
  /** `http://localhost:<port>/` — what a test navigates to. */
  baseURL: string;
  /** Serve a different state from now on, without restarting. */
  serve: (name: ScenarioName, over?: Partial<Scenario>) => void;
  /**
   * How many times each payload has been served since the mock started.
   *
   * A test that swaps state with `serve()` has to know the client picked it up,
   * and the only honest signal is that the endpoint answered again. Waiting a
   * duration instead asserts the poll interval, which is not the subject and is
   * the slower of the two by however much margin the wait carries.
   */
  served: () => { board: number; fleet: number };
  /**
   * Refuse the API from now on, as a dead server would.
   *
   * Set `true` and `/api/board` and `/api/fleet` destroy the socket without
   * answering, which is what the client sees when the board is gone; `/` keeps
   * serving so a reload still reaches a page. A switch on the SERVER rather
   * than a route in the page, because a poll already in flight when a test
   * installs a route slips through the unrouted window — the failure this
   * replaces.
   */
  fail: (on: boolean) => void;
  /**
   * Serve a rendered document at `/plan/<file>` or `/story/<slug>`, for a test
   * whose subject is the modal that embeds one.
   *
   * `DocModal` fetches `<href>?embed=1` and injects the response as the
   * iframe's `srcDoc`, so a document is a ROUTE and not a file — the mock needs
   * no fixture on disk, only an answer. A path this map does not name 404s like
   * anything else, which is what makes *no story file* a state a scenario can
   * state rather than a fixture it has to lack.
   *
   * Keyed by the path WITHOUT the query, since `?embed=1` is the component's
   * business and every caller would otherwise have to spell it.
   */
  serveDoc: (path: string, html: string) => void;
  /** Stop listening. Resolves once the server is closed. */
  stop: () => Promise<void>;
  /** Synchronous stop, for an `afterAll` that does not await. */
  kill: () => void;
}

/** The board's `/api/extensions` answer with the in-repo Delivery extension registered. */
const MOCK_EXTENSIONS: BoardExtensions = { extensions: [{ id: 'delivery', label: 'Delivery', client: false, replaces: [] }] };

const json = (res: http.ServerResponse, body: unknown): void => {
  const payload = JSON.stringify(body);
  res.writeHead(200, {
    'Content-Type': 'application/json',
    'Content-Length': Buffer.byteLength(payload),
    // The board is a local tool and the client polls; a cached payload would
    // make `serve()` silently ineffective for the rest of a test.
    'Cache-Control': 'no-store',
  });
  res.end(payload);
};

/**
 * Start a mock board serving one named state.
 *
 * `PORT: 0` in spirit — `listen(0)` lets the OS assign during the bind itself,
 * so there is no window in which a port is known-free but unbound. The helper
 * this mirrors (`startServer`) documents the race that motivated it; binding
 * zero directly is the same fix with no readiness line to parse.
 */
export const startMockBoard = async (
  name: ScenarioName,
  over: Partial<Scenario> = {},
): Promise<MockBoard> => {
  let current = scenario(name, over);
  let failing = false;
  const counts = { board: 0, fleet: 0 };
  const docs = new Map<string, string>();
  // Read the client BEFORE listening, so a missing artifact fails with the
  // message above rather than as a blank page in a browser.
  const html = clientHtml();

  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    if (url.pathname === '/api/board' || url.pathname === '/api/fleet') {
      // Destroyed, not 500ed: a `fetch` against a refusing server rejects, and
      // a status code is an answer the client would render as an error state.
      if (failing) return res.socket?.destroy();
      const which = url.pathname === '/api/board' ? 'board' : 'fleet';
      counts[which] += 1;
      // The board answer marks each card's actions against the capabilities it
      // carries, as the server's `boardAnswer` does, so a test reads what the
      // server would actually send.
      return json(res, which === 'board' ? servedBoard(current.board) : current.fleet);
    }
    if (url.pathname === '/api/extensions') return json(res, MOCK_EXTENSIONS);
    // A DOCUMENT, if one was registered for this path. Checked before the
    // page, and only for the two viewer prefixes, so a mock with no documents
    // behaves exactly as it did.
    if (url.pathname.startsWith('/plan/') || url.pathname.startsWith('/story/')) {
      const html = docs.get(url.pathname);
      if (html !== undefined) {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        return res.end(html);
      }
      // FALLS THROUGH to the 404 below, deliberately: a plan whose file does
      // not exist is a state these tests are about, and the board's own answer
      // to it is a failed fetch.
    }
    if (url.pathname === '/' || url.pathname === '/index.html') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      return res.end(html);
    }
    // Everything else 404s, LOUDLY rather than with an empty 200. A test whose
    // subject needs an endpoint this mock does not serve should fail saying so,
    // not render half a page and time out on a locator.
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end(`mock board serves / and /api/{board,fleet,extensions} only — not ${url.pathname}`);
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });

  const address = server.address();
  if (address === null || typeof address === 'string') {
    throw new Error('mock board did not bind a TCP port');
  }
  const { port } = address;

  return {
    port,
    baseURL: `http://localhost:${port}/`,
    serve: (next, nextOver) => { current = scenario(next, nextOver); },
    served: () => ({ ...counts }),
    serveDoc: (docPath, html) => { docs.set(docPath, html); },
    fail: (on) => { failing = on; },
    stop: () => new Promise<void>((resolve) => { server.close(() => resolve()); }),
    kill: () => { server.close(); },
  };
};

/** A board payload with its cards' actions marked against its own capability answers. */
const servedBoard = (board: Board): Board => {
  if (!Array.isArray(board?.columns)) return board;
  return { ...board, columns: columnsWithAvailability(board.columns, board) };
};
