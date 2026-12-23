import { describe, expect, it } from 'vitest';

import {
  LIVE,
  OFFLINE_REASON,
  ageWords,
  answerSourceOf,
  docFailureText,
  offlineCopyOf,
  offlineLine,
  writeBlockOf,
} from '../../src/app/lib/offline-copy.ts';
import { BLOCKED_REASON } from '../../src/app/components/UnreachableOverlay.tsx';
import {
  OFFLINE_COPY_HEADER,
  cacheNameOf,
  cachePrefixOf,
  keptReadOf,
  serviceWorkerAt,
  serviceWorkerSource,
  workerMain,
  type WorkerScope,
} from '../../src/server/service-worker.ts';

const ROOT = 'http://localhost:7777/';
const UNDER = 'https://zio.example/boards/garden/';

describe('keptReadOf', () => {
  it('keeps the page, the board, the fleet, the extension list and an embedded plan at the root', () => {
    expect(keptReadOf('GET', ROOT, ROOT)).toBe('page');
    expect(keptReadOf('GET', `${ROOT}index.html`, ROOT)).toBe('page');
    expect(keptReadOf('GET', `${ROOT}api/board`, ROOT)).toBe('board');
    expect(keptReadOf('GET', `${ROOT}api/fleet`, ROOT)).toBe('fleet');
    expect(keptReadOf('GET', `${ROOT}api/extensions`, ROOT)).toBe('extensions');
    expect(keptReadOf('GET', `${ROOT}plan/2026-12-01-x.md?embed=1`, ROOT)).toBe('plan');
  });

  it('keeps the same reads under a path', () => {
    expect(keptReadOf('GET', UNDER, UNDER)).toBe('page');
    expect(keptReadOf('GET', `${UNDER}api/board`, UNDER)).toBe('board');
    expect(keptReadOf('GET', `${UNDER}plan/a.md?embed=1`, UNDER)).toBe('plan');
  });

  it('never keeps a write, the event stream, a log read or a passkey route', () => {
    expect(keptReadOf('POST', `${ROOT}api/board`, ROOT)).toBeNull();
    expect(keptReadOf('POST', `${ROOT}api/approve`, ROOT)).toBeNull();
    expect(keptReadOf('GET', `${ROOT}api/events`, ROOT)).toBeNull();
    expect(keptReadOf('GET', `${ROOT}api/logs/feature/x`, ROOT)).toBeNull();
    expect(keptReadOf('GET', `${ROOT}api/passkey/challenge`, ROOT)).toBeNull();
    expect(keptReadOf('GET', `${ROOT}api/release-approve`, ROOT)).toBeNull();
  });

  it('keeps a plan only as an embed', () => {
    expect(keptReadOf('GET', `${ROOT}plan/a.md`, ROOT)).toBeNull();
    expect(keptReadOf('GET', `${ROOT}plan/a/b.md?embed=1`, ROOT)).toBeNull();
  });

  it('keeps nothing outside the scope or on another origin', () => {
    expect(keptReadOf('GET', 'https://zio.example/api/board', UNDER)).toBeNull();
    expect(keptReadOf('GET', 'http://other:7777/api/board', ROOT)).toBeNull();
  });
});

describe('cache names', () => {
  it('a cache name starts with its scope prefix and carries version and repository', () => {
    const name = cacheNameOf(ROOT, 'abc123', '/repo/a');
    expect(name.startsWith(cachePrefixOf(ROOT))).toBe(true);
    expect(name).toContain('abc123');
    expect(name).toContain('/repo/a');
  });

  it('another version or repository names another cache', () => {
    expect(cacheNameOf(ROOT, 'v1', '/a')).not.toBe(cacheNameOf(ROOT, 'v2', '/a'));
    expect(cacheNameOf(ROOT, 'v1', '/a')).not.toBe(cacheNameOf(ROOT, 'v1', '/b'));
  });

  it('a board under another path has another prefix', () => {
    expect(cacheNameOf(UNDER, 'v', '/a').startsWith(cachePrefixOf(ROOT))).toBe(false);
  });
});

describe('serviceWorkerAt', () => {
  it('answers /sw.js with no-cache and JavaScript', () => {
    const answer = serviceWorkerAt('/sw.js', { version: 'v', repo: '/r' });
    expect(answer?.cacheControl).toBe('no-cache');
    expect(answer?.type).toMatch(/^text\/javascript/);
    expect(answer?.body).toContain('"/r"');
  });

  it('answers nothing for another path', () => {
    expect(serviceWorkerAt('/sw.jsx', { version: 'v', repo: '/r' })).toBeUndefined();
    expect(serviceWorkerAt('/api/sw.js', { version: 'v', repo: '/r' })).toBeUndefined();
  });

  it('the source parses as a script', () => {
    expect(() => new Function(serviceWorkerSource({ version: 'v', repo: '/r' }))).not.toThrow();
  });
});

describe('answerSourceOf', () => {
  it('a missing header is a live answer', () => {
    expect(answerSourceOf(new Headers())).toEqual(LIVE);
  });

  it('a header that parses gives its stored time', () => {
    const at = '2026-12-12T10:00:00.000Z';
    expect(answerSourceOf(new Headers({ [OFFLINE_COPY_HEADER]: at }))).toEqual({ copy: true, storedAt: Date.parse(at) });
  });

  it('a header that does not parse is a copy of unknown age', () => {
    expect(answerSourceOf(new Headers({ [OFFLINE_COPY_HEADER]: 'yesterday-ish' }))).toEqual({
      copy: true,
      storedAt: null,
    });
  });
});

describe('offlineCopyOf', () => {
  const copy = (storedAt: number | null) => ({ copy: true as const, storedAt });

  it('two live answers show no copy', () => {
    expect(offlineCopyOf(LIVE, LIVE, true)).toBeNull();
  });

  it('a board copy shows on every tab', () => {
    expect(offlineCopyOf(copy(5), LIVE, false)).toEqual({ storedAt: 5 });
    expect(offlineCopyOf(copy(5), LIVE, true)).toEqual({ storedAt: 5 });
  });

  it('a fleet copy counts on the Delivery tab only, and decides there first', () => {
    expect(offlineCopyOf(LIVE, copy(7), false)).toBeNull();
    expect(offlineCopyOf(LIVE, copy(7), true)).toEqual({ storedAt: 7 });
    expect(offlineCopyOf(copy(5), copy(7), true)).toEqual({ storedAt: 7 });
  });
});

describe('the offline line', () => {
  it('ageWords rounds down to the largest unit', () => {
    expect(ageWords(0)).toBe('0 s');
    expect(ageWords(59.9)).toBe('59 s');
    expect(ageWords(60)).toBe('1 min');
    expect(ageWords(3_599)).toBe('59 min');
    expect(ageWords(7_200)).toBe('2 h');
    expect(ageWords(3 * 86_400)).toBe('3 d');
    expect(ageWords(-5)).toBe('0 s');
  });

  it('names the age of a copy', () => {
    expect(offlineLine(0, 120_000)).toBe('Offline: showing the board as read 2 min ago');
    expect(offlineLine(0, 3_000, 'this plan')).toBe('Offline: showing this plan as read 3 s ago');
  });

  it('a copy of unknown age says so and never shows zero', () => {
    expect(offlineLine(null, 1_000)).toBe('Offline: showing the board, age unknown');
  });
});

describe('writeBlockOf', () => {
  it('offline wins over dimmed', () => {
    expect(writeBlockOf(true, true)).toBe(OFFLINE_REASON);
    expect(writeBlockOf(true, false)).toBe(OFFLINE_REASON);
  });

  it('a dimmed live page keeps its reason, and a live page has none', () => {
    expect(writeBlockOf(false, true)).toBe(BLOCKED_REASON);
    expect(writeBlockOf(false, false)).toBeNull();
  });
});

describe('docFailureText', () => {
  it('a rejected fetch says offline', () => {
    expect(docFailureText('plan', new TypeError('Load failed'))).toBe(
      "Offline: the board's machine cannot be reached, and this plan was not read while it could be.",
    );
  });

  it('any other failure keeps its message', () => {
    expect(docFailureText('plan', new Error('HTTP 404'))).toBe('Failed to load plan: HTTP 404');
  });
});

/** A fake worker scope with an in-memory Cache Storage and a switchable network. */
const fakeScope = (scope: string) => {
  const stores = new Map<string, Map<string, Response>>();
  const listeners: Record<string, (event: never) => void> = {};
  const net: { answer: ((url: string) => Response) | null } = { answer: null };
  const keyOf = (key: Request | string) => (typeof key === 'string' ? key : key.url);
  const cacheOf = (name: string): Cache => {
    const entries = stores.get(name) ?? new Map<string, Response>();
    stores.set(name, entries);
    return {
      put: async (key: Request | string, response: Response) => {
        entries.set(keyOf(key), response);
      },
      match: async (key: Request | string) => entries.get(keyOf(key))?.clone(),
    } as unknown as Cache;
  };
  const sw: WorkerScope = {
    registration: { scope },
    caches: {
      open: async (name: string) => cacheOf(name),
      keys: async () => [...stores.keys()],
      delete: async (name: string) => stores.delete(name),
    } as unknown as CacheStorage,
    clients: { claim: async () => undefined },
    skipWaiting: async () => undefined,
    fetch: async (request: Request | string) => {
      if (net.answer === null) throw new TypeError('Failed to fetch');
      return net.answer(keyOf(request));
    },
    addEventListener: ((type: string, listener: (event: never) => void) => {
      listeners[type] = listener;
    }) as WorkerScope['addEventListener'],
  };
  const run = async (type: string, extra: object = {}): Promise<Response | undefined> => {
    const work: Promise<unknown>[] = [];
    let answer: Promise<Response> | undefined;
    listeners[type]?.({
      ...extra,
      waitUntil: (p: Promise<unknown>) => work.push(p),
      respondWith: (p: Promise<Response>) => {
        answer = p;
      },
    } as never);
    const response = answer ? await answer : undefined;
    await Promise.all(work);
    return response;
  };
  const get = (url: string, method = 'GET') => run('fetch', { request: new Request(url, { method }) });
  return { sw, stores, net, run, get };
};

describe('workerMain', () => {
  const config = { version: 'v1', repo: '/repo/a' };
  const helpers = { keptReadOf, cachePrefixOf, cacheNameOf, header: OFFLINE_COPY_HEADER };
  const boardAnswer = (repo: string) => new Response(JSON.stringify({ server: { repo } }), { status: 200 });

  it('answers from the network while it answers, and from the copy once it rejects', async () => {
    const f = fakeScope(ROOT);
    workerMain(f.sw, config, helpers);
    f.net.answer = () => boardAnswer('/repo/a');
    const live = await f.get(`${ROOT}api/board`);
    expect(live?.headers.get(OFFLINE_COPY_HEADER)).toBeNull();
    f.net.answer = null;
    const copy = await f.get(`${ROOT}api/board`);
    expect(Number.isNaN(Date.parse(copy?.headers.get(OFFLINE_COPY_HEADER) ?? ''))).toBe(false);
    expect(await copy?.json()).toEqual({ server: { repo: '/repo/a' } });
  });

  it('answers the extension list from the copy once the network rejects', async () => {
    const f = fakeScope(ROOT);
    workerMain(f.sw, config, helpers);
    const listing = { extensions: [{ id: 'delivery', label: 'Delivery', client: false }] };
    f.net.answer = () => new Response(JSON.stringify(listing), { status: 200 });
    await f.get(`${ROOT}api/extensions`);
    f.net.answer = null;
    const copy = await f.get(`${ROOT}api/extensions`);
    expect(copy?.headers.get(OFFLINE_COPY_HEADER)).not.toBeNull();
    expect(await copy?.json()).toEqual(listing);
  });

  it('rejects where the network rejects and no copy exists', async () => {
    const f = fakeScope(ROOT);
    workerMain(f.sw, config, helpers);
    await expect(f.get(`${ROOT}api/fleet`)).rejects.toThrow(TypeError);
  });

  it('leaves a write and the event stream to the network', async () => {
    const f = fakeScope(ROOT);
    workerMain(f.sw, config, helpers);
    expect(await f.get(`${ROOT}api/approve`, 'POST')).toBeUndefined();
    expect(await f.get(`${ROOT}api/events`)).toBeUndefined();
  });

  it('stores no failed answer and no board error', async () => {
    const f = fakeScope(ROOT);
    workerMain(f.sw, config, helpers);
    f.net.answer = () => new Response('{}', { status: 500 });
    await f.get(`${ROOT}api/board`);
    f.net.answer = () => new Response(JSON.stringify({ error: 'x' }), { status: 200 });
    await f.get(`${ROOT}api/board`);
    f.net.answer = null;
    await expect(f.get(`${ROOT}api/board`)).rejects.toThrow(TypeError);
  });

  it('a board answer naming another repository drops the copy', async () => {
    const f = fakeScope(ROOT);
    workerMain(f.sw, config, helpers);
    f.net.answer = () => boardAnswer('/repo/a');
    await f.get(`${ROOT}api/board`);
    f.net.answer = () => boardAnswer('/repo/b');
    await f.get(`${ROOT}api/board`);
    expect(f.stores.has(cacheNameOf(ROOT, 'v1', '/repo/a'))).toBe(false);
  });

  it('install stores the page under the scope, and activate keeps only this board of this scope', async () => {
    const f = fakeScope(ROOT);
    await f.sw.caches.open(cacheNameOf(ROOT, 'v0', '/repo/a'));
    await f.sw.caches.open(cacheNameOf(UNDER, 'v0', '/repo/z'));
    await f.sw.caches.open('someone-else');
    workerMain(f.sw, config, helpers);
    f.net.answer = () => new Response('<html></html>', { status: 200 });
    await f.run('install');
    await f.run('activate');
    expect([...f.stores.keys()].sort()).toEqual(
      [cacheNameOf(ROOT, 'v1', '/repo/a'), cacheNameOf(UNDER, 'v0', '/repo/z'), 'someone-else'].sort(),
    );
    f.net.answer = null;
    const page = await f.get(`${ROOT}index.html`);
    expect(await page?.text()).toBe('<html></html>');
  });
});
