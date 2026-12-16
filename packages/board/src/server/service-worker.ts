/**
 * The response header that marks an answer the service worker served from its
 * copy. Its value is the time the copy was stored, as ISO-8601. A live answer
 * never carries it.
 */
export const OFFLINE_COPY_HEADER = 'X-Plot-Offline-Copy';

/** The path, relative to the page, that serves the worker. */
export const SERVICE_WORKER_FILE = 'sw.js';

/** A read the worker keeps a copy of. */
export type KeptRead = 'page' | 'board' | 'fleet' | 'extensions' | 'plan';

/**
 * Which kept read a request is, decided by method and path alone.
 *
 * Only a `GET` under `scope` is kept: the page, `api/board`, `api/fleet`,
 * `api/extensions` and an embedded plan page (`plan/<file>?embed=1`). Every other request, including
 * every `POST`, `api/events`, a log read and every passkey route, answers
 * `null` and goes to the network untouched.
 *
 * The function body references no module binding: it is serialised into the
 * worker's source.
 *
 * @param method - the request method.
 * @param url - the request's absolute URL.
 * @param scope - the worker registration's scope, an absolute URL ending in `/`.
 * @returns the kind of read, or `null` where the worker must not answer.
 */
export const keptReadOf = (method: string, url: string, scope: string): KeptRead | null => {
  if (method !== 'GET') return null;
  const asked = new URL(url);
  const base = new URL(scope);
  if (asked.origin !== base.origin || !asked.pathname.startsWith(base.pathname)) return null;
  const rest = asked.pathname.slice(base.pathname.length);
  if (rest === '' || rest === 'index.html') return 'page';
  if (rest === 'api/board') return 'board';
  if (rest === 'api/fleet') return 'fleet';
  if (rest === 'api/extensions') return 'extensions';
  if (/^plan\/[^/]+$/.test(rest) && asked.searchParams.get('embed') === '1') return 'plan';
  return null;
};

/**
 * The prefix every cache name of the board at `scope` starts with. Another
 * board under another path of the same origin has another prefix.
 *
 * @param scope - the worker registration's scope.
 * @returns `plot-board <scope> `.
 */
export const cachePrefixOf = (scope: string): string => `plot-board ${scope} `;

/**
 * The name of the cache that holds one board's copy.
 *
 * @param scope - the worker registration's scope.
 * @param version - the served board's version.
 * @param repo - the served repository, `server.repo` of `/api/board`.
 * @returns the prefix of `scope`, then the version and the repository.
 */
export const cacheNameOf = (scope: string, version: string, repo: string): string =>
  `plot-board ${scope} ${version} ${repo}`;

/** What the server writes into the worker's source. */
export interface WorkerConfig {
  /** The served board's version: a hash of the page and the worker. */
  version: string;
  /** The served repository, as `server.repo` of `/api/board` names it. */
  repo: string;
}

/** The parts of an event the worker reads. */
interface WorkerEvent {
  waitUntil: (work: Promise<unknown>) => void;
}

/** A `fetch` event, as far as the worker reads it. */
interface WorkerFetchEvent extends WorkerEvent {
  request: Request;
  respondWith: (answer: Promise<Response>) => void;
}

/** The parts of `ServiceWorkerGlobalScope` the worker uses. */
export interface WorkerScope {
  registration: { scope: string };
  caches: CacheStorage;
  clients: { claim: () => Promise<void> };
  skipWaiting: () => Promise<void>;
  fetch: (request: Request | string) => Promise<Response>;
  addEventListener: {
    (type: 'install' | 'activate', listener: (event: WorkerEvent) => void): void;
    (type: 'fetch', listener: (event: WorkerFetchEvent) => void): void;
  };
}

/** The helpers {@link workerMain} receives, serialised beside it. */
export interface WorkerHelpers {
  keptReadOf: typeof keptReadOf;
  cachePrefixOf: typeof cachePrefixOf;
  cacheNameOf: typeof cacheNameOf;
  header: string;
}

/**
 * The service worker: network first, the copy only where `fetch` rejects.
 *
 * - `install` stores the page and activates at once.
 * - `activate` deletes every cache of this scope whose name is not this
 *   board's, then takes control of the open pages.
 * - `fetch` answers a kept read from the network and stores a successful answer
 *   with its stored time in {@link OFFLINE_COPY_HEADER}. Where the network
 *   rejects, it answers the stored copy, which carries that header. A
 *   `/api/board` answer that names another repository than {@link WorkerConfig.repo}
 *   deletes the copy and is not stored.
 *
 * The function body references no module binding: it is serialised into the
 * worker's source with its helpers.
 *
 * @param sw - the worker's global scope.
 * @param config - the board's version and repository.
 * @param helpers - {@link keptReadOf}, {@link cachePrefixOf}, {@link cacheNameOf} and the header name.
 */
export const workerMain = (sw: WorkerScope, config: WorkerConfig, helpers: WorkerHelpers): void => {
  const scope = sw.registration.scope;
  const name = helpers.cacheNameOf(scope, config.version, config.repo);
  const keyOf = (request: Request, kind: string): Request | string => (kind === 'page' ? scope : request);

  const store = async (key: Request | string, kind: string, response: Response): Promise<void> => {
    if (!response.ok) return;
    const body = await response.arrayBuffer();
    if (kind === 'board') {
      let answer: { error?: unknown; server?: { repo?: unknown } } | null = null;
      try {
        answer = JSON.parse(new TextDecoder().decode(body));
      } catch {
        return;
      }
      if (answer === null || typeof answer !== 'object' || 'error' in answer) return;
      const repo = answer.server?.repo;
      if (typeof repo === 'string' && repo !== '' && config.repo !== '' && repo !== config.repo) {
        await sw.caches.delete(name);
        return;
      }
    }
    const headers = new Headers(response.headers);
    headers.set(helpers.header, new Date().toISOString());
    const cache = await sw.caches.open(name);
    await cache.put(key, new Response(body, { status: response.status, statusText: response.statusText, headers }));
  };

  sw.addEventListener('install', (event) => {
    event.waitUntil(
      (async () => {
        try {
          await store(scope, 'page', await sw.fetch(scope));
        } catch {
          // A page that cannot be read now is stored by the next read that succeeds.
        }
        await sw.skipWaiting();
      })(),
    );
  });

  sw.addEventListener('activate', (event) => {
    event.waitUntil(
      (async () => {
        const prefix = helpers.cachePrefixOf(scope);
        const names = await sw.caches.keys();
        await Promise.all(names.filter((n) => n.startsWith(prefix) && n !== name).map((n) => sw.caches.delete(n)));
        await sw.clients.claim();
      })(),
    );
  });

  sw.addEventListener('fetch', (event) => {
    const kind = helpers.keptReadOf(event.request.method, event.request.url, scope);
    if (kind === null) return;
    const request = event.request;
    event.respondWith(
      (async () => {
        let response: Response;
        try {
          response = await sw.fetch(request);
        } catch (error) {
          const cache = await sw.caches.open(name);
          const copy = await cache.match(keyOf(request, kind));
          if (copy) return copy;
          throw error;
        }
        event.waitUntil(store(keyOf(request, kind), kind, response.clone()).catch(() => undefined));
        return response;
      })(),
    );
  });
};

/**
 * The worker's source: {@link workerMain} and its helpers, called on the
 * worker's own global scope with `config`.
 *
 * @param config - the board's version and repository.
 * @returns JavaScript for `sw.js`.
 */
export const serviceWorkerSource = (config: WorkerConfig): string =>
  `"use strict";\n(${workerMain.toString()})(self, ${JSON.stringify(config)}, {` +
  `keptReadOf: (${keptReadOf.toString()}), ` +
  `cachePrefixOf: (${cachePrefixOf.toString()}), ` +
  `cacheNameOf: (${cacheNameOf.toString()}), ` +
  `header: ${JSON.stringify(OFFLINE_COPY_HEADER)}});\n`;

/**
 * The answer to a GET of `pathname`, or `undefined` where it names no worker.
 *
 * @param pathname - the request's path.
 * @param config - the board's version and repository.
 * @returns the worker's source with `Cache-Control: no-cache`, so the browser
 *   asks the server for the worker on every update check.
 */
export const serviceWorkerAt = (
  pathname: string,
  config: WorkerConfig,
): { type: string; cacheControl: string; body: string } | undefined =>
  pathname === `/${SERVICE_WORKER_FILE}`
    ? { type: 'text/javascript; charset=utf-8', cacheControl: 'no-cache', body: serviceWorkerSource(config) }
    : undefined;
