import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  boardBaseOf,
  boardScoped,
  boardScopedAt,
  boardUrl,
  boardUrlAt,
  canonicalBoardPath,
} from '../../src/app/lib/board-path.js';

/** A deterministic stream of path segments, so a failure names the same input on every run. */
const segments = (seed: number, count: number): string[] => {
  const alphabet = 'abcdefghijklmnopqrstuvwxyz0123456789-_.~%';
  let state = seed;
  const next = (): number => {
    state = (state * 1103515245 + 12345) % 2147483648;
    return state;
  };
  return Array.from({ length: count }, () => {
    const length = 1 + (next() % 12);
    return Array.from({ length }, () => alphabet[next() % alphabet.length]).join('');
  });
};

/** Prefixes of one to three segments, none of them the literal `index.html`. */
const prefixes = (): string[] =>
  Array.from({ length: 200 }, (_, i) => `/${segments(i + 1, 1 + (i % 3)).join('/')}`).filter(
    (prefix) => !prefix.endsWith('/index.html'),
  );

describe('boardBaseOf', () => {
  it('reads / at the root, with or without index.html', () => {
    expect(boardBaseOf('/')).toBe('/');
    expect(boardBaseOf('/index.html')).toBe('/');
    expect(boardBaseOf('')).toBe('/');
  });

  it('reads the prefix with one trailing slash, however the page was opened', () => {
    expect(boardBaseOf('/plot')).toBe('/plot/');
    expect(boardBaseOf('/plot/')).toBe('/plot/');
    expect(boardBaseOf('/plot/index.html')).toBe('/plot/');
    expect(boardBaseOf('/boards/plot')).toBe('/boards/plot/');
  });

  it('gives one base for the three addresses of a page under any prefix', () => {
    for (const prefix of prefixes()) {
      const base = `${prefix}/`;
      expect([boardBaseOf(prefix), boardBaseOf(base), boardBaseOf(`${base}index.html`)]).toEqual([base, base, base]);
    }
  });
});

describe('an address never leaves the page origin', () => {
  const ORIGIN = 'http://board.test';
  /** Paths a link can open the page at: the server answers `//host/` with the page too. */
  const HOSTILE = ['//evil.example/', '//evil.example', '///evil.example/', '/\\evil.example/', '//evil.example/index.html', '/plot//evil.example/'];
  const ROUTES = ['/api/board', '/api/events', '/api/passkey/challenge', '/plan/x.md', '/', '/?sprint=a'];

  it('collapses the leading slashes of a hostile path into a base on the page origin', () => {
    expect(boardBaseOf('//evil.example/')).toBe('/evil.example/');
    expect(boardBaseOf('/\\evil.example/')).toBe('/evil.example/');
    expect(canonicalBoardPath('//evil.example')).toBe('/evil.example/');
    expect(canonicalBoardPath('//evil.example/')).toBe('/evil.example/');
  });

  it('resolves every route on the page origin, whatever path the page was opened at', () => {
    for (const page of [...HOSTILE, ...prefixes(), '/', '/index.html']) {
      for (const route of ROUTES) {
        const url = new URL(boardUrlAt(boardBaseOf(page), route), `${ORIGIN}${page}`);
        expect(url.origin, `${page} + ${route}`).toBe(ORIGIN);
      }
      const canonical = canonicalBoardPath(page);
      if (canonical !== null) expect(new URL(canonical, `${ORIGIN}${page}`).origin, page).toBe(ORIGIN);
    }
  });
});

describe('boardUrlAt', () => {
  it('returns a root-relative address unchanged at the root', () => {
    for (const address of ['/', '/api/board', '/api/board?archived=1', '/plan/2026-01-01-x.md', '/?sprint=a', '/design/s%2Fd.md']) {
      expect(boardUrlAt('/', address)).toBe(address);
    }
  });

  it('puts the base in front of a root-relative address', () => {
    expect(boardUrlAt('/plot/', '/api/board')).toBe('/plot/api/board');
    expect(boardUrlAt('/plot/', '/')).toBe('/plot/');
    expect(boardUrlAt('/plot/', '/?sprint=a')).toBe('/plot/?sprint=a');
    expect(boardUrlAt('/a/b/', '/plan/x.md')).toBe('/a/b/plan/x.md');
  });

  it('leaves every address that is not root-relative alone', () => {
    for (const address of ['', '#row-3', 'https://github.com/o/r/pull/1', 'http://localhost:7777/', '//cdn.example/x', 'mailto:a@b.c', 'api/board']) {
      expect(boardUrlAt('/plot/', address)).toBe(address);
    }
  });

  it('keeps every board address inside the base, and the route after it, under any prefix', () => {
    const routes = segments(7, 50).map((segment) => `/api/${segment}`);
    for (const prefix of prefixes()) {
      const base = boardBaseOf(prefix);
      for (const route of routes) {
        const url = boardUrlAt(base, route);
        expect(url.startsWith(base)).toBe(true);
        expect(url.slice(base.length - 1)).toBe(route);
      }
    }
  });
});

describe('boardScopedAt', () => {
  it('keeps a name unchanged at the root, so stored settings survive', () => {
    expect(boardScopedAt('/', 'plot-board-events')).toBe('plot-board-events');
  });

  it('gives two boards behind one origin two names', () => {
    expect(boardScopedAt('/a/', 'plot-board-events')).toBe('plot-board-events:/a/');
    expect(boardScopedAt('/b/', 'plot-board-events')).not.toBe(boardScopedAt('/a/', 'plot-board-events'));
  });
});

describe('canonicalBoardPath', () => {
  it('leaves an address ending in / or /index.html', () => {
    expect(canonicalBoardPath('/')).toBeNull();
    expect(canonicalBoardPath('/index.html')).toBeNull();
    expect(canonicalBoardPath('/plot/')).toBeNull();
    expect(canonicalBoardPath('/plot/index.html')).toBeNull();
  });

  it('adds the slash a prefix opened without one is missing', () => {
    expect(canonicalBoardPath('/plot')).toBe('/plot/');
    expect(canonicalBoardPath('/boards/plot')).toBe('/boards/plot/');
  });
});

describe('the page this code runs in', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('reads / where there is no location', () => {
    expect(boardUrl('/api/board')).toBe('/api/board');
    expect(boardScoped('plot-board-events')).toBe('plot-board-events');
  });

  it('reads the base from location.pathname at the moment of the call', () => {
    vi.stubGlobal('location', { pathname: '/boards/plot/' });
    expect(boardUrl('/api/events')).toBe('/boards/plot/api/events');
    expect(boardScoped('plot-board-events')).toBe('plot-board-events:/boards/plot/');
    vi.stubGlobal('location', { pathname: '/' });
    expect(boardUrl('/api/events')).toBe('/api/events');
  });
});
