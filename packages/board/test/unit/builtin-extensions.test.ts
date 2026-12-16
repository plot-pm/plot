import { mkdtempSync, rmSync } from 'node:fs';
import type http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import {
  activeParts,
  builtinPartFor,
  registerBuiltinExtension,
  type BuiltinPart,
} from '../../src/server/builtin-extensions.ts';
import { extensionListing } from '../../src/server/extensions.ts';
import { mockEstate } from '../../src/server/mock-fleet.ts';
import { DELIVERY_WRITE_ROUTES } from '../../src/server/fleet-routes.ts';

/**
 * The board activates the server half of a built-in extension only where the
 * loader loaded an extension with the same id. `fleet-routes.ts` registers the
 * Delivery part under `delivery`, and importing it above runs that registration.
 */

const made: string[] = [];

afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const tempRepo = (): string => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'plot-builtin-ext-'));
  made.push(dir);
  return dir;
};

/** A response that records the status and the body it was given. */
const recorder = (): { res: http.ServerResponse; status: () => number | undefined; body: () => string } => {
  let status: number | undefined;
  let body = '';
  const res = {
    headersSent: false,
    writeHead: (code: number) => {
      status = code;
      return res;
    },
    end: (chunk?: string) => {
      body += chunk ?? '';
      return res;
    },
  };
  return { res: res as unknown as http.ServerResponse, status: () => status, body: () => body };
};

const MOVED_WRITE_PATHS = [
  '/api/amend',
  '/api/claim',
  '/api/continue',
  '/api/dispatch',
  '/api/edit-hold',
  '/api/edit-hold-lift',
  '/api/fleet-controls',
  '/api/loose-delete',
  '/api/registry/drop',
  '/api/release-claim',
  '/api/release-hold',
  '/api/release-hold-lift',
  '/api/reslice',
  '/api/restart',
  '/api/route-decide',
  '/api/ticket-plan-retry',
];

describe('activeParts', () => {
  const part: BuiltinPart = { writeRoutes: [], start: () => ({ read: async () => false }) };
  registerBuiltinExtension('fixture-part', part);

  it('activates a registered part whose id the loader loaded', () => {
    expect(activeParts(['fixture-part'])).toEqual([part]);
  });

  it('activates nothing where no extension is loaded', () => {
    expect(activeParts([])).toEqual([]);
  });

  it('activates nothing for a loaded id with no registered part', () => {
    expect(activeParts(['no-such-part'])).toEqual([]);
  });
});

describe('the Delivery part', () => {
  it('registers under the id delivery with the Delivery write routes', () => {
    const delivery = builtinPartFor('delivery');
    expect(delivery).toBeDefined();
    expect(delivery?.writeRoutes.map((r) => r.path).sort()).toEqual(MOVED_WRITE_PATHS);
    expect(DELIVERY_WRITE_ROUTES.map((r) => r.path).sort()).toEqual(MOVED_WRITE_PATHS);
  });

  it('serves /api/dispatch where the delivery extension is loaded', () => {
    const paths = activeParts(['delivery']).flatMap((p) => p.writeRoutes.map((r) => r.path));
    expect(paths).toContain('/api/dispatch');
  });

  it('serves no Delivery route and lists no extension where none is loaded', () => {
    expect(activeParts([]).flatMap((p) => p.writeRoutes)).toEqual([]);
    expect(extensionListing([])).toEqual([]);
  });

  it('answers its read routes once started, and leaves every other path', async () => {
    const [delivery] = activeParts(['delivery']);
    const opts = { repoRoot: tempRepo() };
    const serving = delivery.start({ opts, estate: mockEstate(), channelAddress: null, log: () => undefined });
    expect(opts).toHaveProperty('channelLink');

    const bad = recorder();
    const req = {} as http.IncomingMessage;
    expect(await serving.read(req, bad.res, new URL('http://localhost/api/dispatch-log?slug=../x'))).toBe(true);
    expect(bad.status()).toBe(400);

    const other = recorder();
    expect(await serving.read(req, other.res, new URL('http://localhost/api/board'))).toBe(false);
    expect(other.status()).toBeUndefined();
  });
});
