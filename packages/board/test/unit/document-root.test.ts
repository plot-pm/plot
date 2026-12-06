import { describe, expect, it } from 'vitest';
import { documentRootOf } from '../../src/server/board.js';

/** Where `root` + `route` lands for a page at `page`, as a browser resolves it. */
const landsAt = (page: string, root: string, route: string): string =>
  new URL(`${root}${route.slice(1)}`, `http://host${page}`).pathname;

const PAGES = ['/plan/2026-01-01-x.md', '/story/raised-beds', '/design/raised-beds%2FDESIGN-soil.md', '/design/raised-beds/DESIGN-soil.md'];

describe('documentRootOf', () => {
  it('climbs one segment per level below the route prefix', () => {
    expect(documentRootOf('/plan/2026-01-01-x.md', false)).toBe('../');
    expect(documentRootOf('/story/raised-beds', false)).toBe('../');
    expect(documentRootOf('/design/raised-beds%2FDESIGN-soil.md', false)).toBe('../');
    expect(documentRootOf('/design/raised-beds/DESIGN-soil.md', false)).toBe('../../');
  });

  it('starts an embedded copy at the board page, which its srcdoc resolves against', () => {
    for (const page of PAGES) expect(documentRootOf(page, true)).toBe('./');
  });

  it('resolves to the addresses of today at /', () => {
    for (const page of PAGES) {
      const root = documentRootOf(page, false);
      expect(landsAt(page, root, '/')).toBe('/');
      expect(landsAt(page, root, '/plan/y.md')).toBe('/plan/y.md');
      expect(landsAt(page, root, '/story/s')).toBe('/story/s');
    }
    expect(landsAt('/', documentRootOf('/plan/x.md', true), '/plan/y.md')).toBe('/plan/y.md');
  });

  it('stays under the prefix a proxy stripped', () => {
    for (const prefix of ['/plot', '/boards/plot']) {
      for (const page of PAGES) {
        const root = documentRootOf(page, false);
        expect(landsAt(`${prefix}${page}`, root, '/')).toBe(`${prefix}/`);
        expect(landsAt(`${prefix}${page}`, root, '/plan/y.md')).toBe(`${prefix}/plan/y.md`);
      }
      expect(landsAt(`${prefix}/`, documentRootOf('/plan/x.md', true), '/plan/y.md')).toBe(`${prefix}/plan/y.md`);
    }
  });
});
