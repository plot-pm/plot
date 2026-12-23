import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import type http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { afterEach, describe, expect, it } from 'vitest';

import type { PluginRegistry } from '@plot-pm/domain/ports/plugin-registry';
import type { ProjectEnabledPlugins } from '@plot-pm/domain/rules/plugin-switch';

import { deliveryReadings } from '../../src/server/delivery-readings.ts';
import {
  extensionListing,
  extensionReadings,
  handleExtensionRequest,
  loadBoardExtensions,
  ownRootOf,
  projectEnabledPlugins,
  type LoadedExtension,
} from '../../src/server/extensions.ts';
import { registerPlanningReadings } from '../../src/server/planning-readings.ts';

/**
 * A plugin root's `board-extension.json` adds a tab: the loader reads it, the
 * board mounts its routes under `/api/ext/<id>/` and serves its client module.
 * A root without the file adds nothing, and a malformed file is named in the
 * log and skipped.
 */

const made: string[] = [];

afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const tempDir = (): string => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'plot-board-ext-'));
  made.push(dir);
  return dir;
};

const MODULE = `
export const id = 'release';
export const label = 'Release';
export const client = 'client.mjs';
export const routes = [
  { method: 'GET', path: 'status', handle: ({ query }) => ({ status: 200, body: { ok: true, query } }) },
  { method: 'POST', path: 'echo', handle: ({ body }) => ({ status: 201, body: { echoed: body } }) },
];
`;

const CLIENT = 'export const mount = (element) => { element.textContent = "release tab"; };\n';

/** A plugin root holding `files`, relative path → content. */
const pluginRoot = (files: Record<string, string>): string => {
  const root = tempDir();
  for (const [name, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
    writeFileSync(path.join(root, name), content);
  }
  return root;
};

const registryOf = (roots: readonly string[]): PluginRegistry => ({
  read: () => ({
    ok: true,
    value: {
      version: 2,
      plugins: Object.fromEntries(roots.map((root, i) => [`fixture-${i}@market`, [{ scope: 'user', installPath: root }]])),
    },
  }),
});

const UNREAD: PluginRegistry = { read: () => ({ ok: false, why: 'unaskable', reason: 'unread' }) };

const load = async (registry: PluginRegistry, ownRoot: string | null = null, importMs?: number) => {
  const lines: string[] = [];
  const extensions = await loadBoardExtensions({
    registry,
    repoRoot: '/repo',
    ownRoot,
    log: (line) => lines.push(line),
    ...(importMs === undefined ? {} : { importMs }),
  });
  return { extensions, lines };
};

interface Answer {
  status: number;
  headers: Record<string, string>;
  body: string;
}

/** Sends one request to `handleExtensionRequest` and collects its answer. */
const ask = async (
  extensions: readonly LoadedExtension[],
  method: string,
  pathname: string,
  init: { body?: string; headers?: Record<string, string> } = {},
): Promise<{ handled: boolean; answer: Answer }> => {
  const req = Readable.from(init.body === undefined ? [] : [init.body]) as unknown as http.IncomingMessage;
  Object.assign(req, { method, url: pathname, headers: init.headers ?? {} });
  const answer: Answer = { status: 0, headers: {}, body: '' };
  const res = {
    writeHead: (status: number, headers: Record<string, string> = {}) => {
      answer.status = status;
      answer.headers = headers;
      return res;
    },
    setHeader: (name: string, value: string) => {
      answer.headers[name] = value;
    },
    end: (chunk?: string | Buffer) => {
      if (chunk !== undefined) answer.body += chunk.toString();
    },
  } as unknown as http.ServerResponse;
  const handled = await handleExtensionRequest(req, res, new URL(pathname, 'http://127.0.0.1:7777'), extensions, {
    host: '127.0.0.1',
    port: 7777,
  });
  return { handled, answer };
};

describe('ownRootOf', () => {
  it('answers the plugin root for a board under skills/plot/scripts/board', () => {
    expect(ownRootOf(path.join('/plugins', 'plot', 'skills', 'plot', 'scripts', 'board'))).toBe(path.join('/plugins', 'plot'));
  });

  it('answers the package root for a board under the npm package dist directory', () => {
    expect(ownRootOf(path.join('/app', 'node_modules', '@plot-pm', 'board', 'dist'))).toBe(path.join('/app', 'node_modules', '@plot-pm', 'board'));
  });

  it('answers null for any other directory', () => {
    expect(ownRootOf(path.join('/tmp', 'boards'))).toBeNull();
  });
});

describe('board extension loader', () => {
  it('loads the extension a registered plugin root declares', async () => {
    const root = pluginRoot({ 'board-extension.json': '{"module":"ext/index.ts"}', 'ext/index.ts': MODULE, 'client.mjs': CLIENT });
    const { extensions, lines } = await load(registryOf([root]));
    expect(lines).toEqual([]);
    expect(extensionListing(extensions)).toEqual([{ id: 'release', label: 'Release', client: true, replaces: [] }]);
  });

  it('mounts the routes under /api/ext/<id>/ and serves the client module', async () => {
    const root = pluginRoot({ 'board-extension.json': '{"module":"ext/index.ts"}', 'ext/index.ts': MODULE, 'client.mjs': CLIENT });
    const { extensions } = await load(registryOf([root]));

    const status = await ask(extensions, 'GET', '/api/ext/release/status?x=1');
    expect(status.handled).toBe(true);
    expect(status.answer.status).toBe(200);
    expect(JSON.parse(status.answer.body)).toEqual({ ok: true, query: { x: '1' } });

    const client = await ask(extensions, 'GET', '/api/ext/release/client.js');
    expect(client.answer.status).toBe(200);
    expect(client.answer.headers['Content-Type']).toMatch(/^text\/javascript/);
    expect(client.answer.body).toBe(CLIENT);

    const echo = await ask(extensions, 'POST', '/api/ext/release/echo', {
      body: '{"a":1}',
      headers: { origin: 'http://127.0.0.1:7777', 'sec-fetch-site': 'same-origin' },
    });
    expect(echo.answer.status).toBe(201);
    expect(JSON.parse(echo.answer.body)).toEqual({ echoed: { a: 1 } });
  });

  it('refuses a cross-origin POST, a wrong method, an unknown route and an unknown id', async () => {
    const root = pluginRoot({ 'board-extension.json': '{"module":"ext/index.ts"}', 'ext/index.ts': MODULE, 'client.mjs': CLIENT });
    const { extensions } = await load(registryOf([root]));

    const cross = await ask(extensions, 'POST', '/api/ext/release/echo', { body: '{}', headers: { origin: 'http://evil.example' } });
    expect(cross.answer.status).toBe(403);
    expect((await ask(extensions, 'POST', '/api/ext/release/status')).answer.status).toBe(405);
    expect((await ask(extensions, 'GET', '/api/ext/release/missing')).answer.status).toBe(404);
    expect((await ask(extensions, 'GET', '/api/ext/other/status')).answer.status).toBe(404);
  });

  it('leaves a path outside /api/ext/ to the board', async () => {
    expect((await ask([], 'GET', '/api/board')).handled).toBe(false);
  });

  it('adds nothing for a plugin root without board-extension.json', async () => {
    const root = pluginRoot({ 'README.md': 'a plugin with no board tab\n' });
    const { extensions, lines } = await load(registryOf([root]));
    expect(extensions).toEqual([]);
    expect(lines).toEqual([]);
  });

  it('adds nothing where the registry is unread', async () => {
    const { extensions, lines } = await load(UNREAD);
    expect(extensions).toEqual([]);
    expect(lines).toEqual([]);
  });

  it('names a malformed board-extension.json in the log and skips it', async () => {
    const broken = pluginRoot({ 'board-extension.json': '{"module": ' });
    const escaping = pluginRoot({ 'board-extension.json': '{"module":"../elsewhere.ts"}' });
    const noId = pluginRoot({ 'board-extension.json': '{"module":"ext.ts"}', 'ext.ts': "export const label = 'No id';\n" });
    const good = pluginRoot({ 'board-extension.json': '{"module":"ext/index.ts"}', 'ext/index.ts': MODULE, 'client.mjs': CLIENT });

    const { extensions, lines } = await load(registryOf([broken, escaping, noId, good]));

    expect(extensionListing(extensions).map((e) => e.id)).toEqual(['release']);
    expect(lines).toHaveLength(3);
    for (const [i, root] of [broken, escaping, noId].entries()) {
      expect(lines[i]).toContain(`board extension skipped: ${path.join(root, 'board-extension.json')}`);
    }
  });

  it('refuses a module whose id is a built-in tab or a legacy tab name', async () => {
    for (const id of ['discovery', 'planning', 'stories', 'plans', 'board', 'agents']) {
      const root = pluginRoot({ 'board-extension.json': '{"module":"ext.ts"}', 'ext.ts': `export const id = '${id}';\nexport const label = 'Taken';\n` });
      const { extensions, lines } = await load(registryOf([root]));
      expect(extensions, id).toEqual([]);
      expect(lines, id).toEqual([expect.stringContaining('names a built-in tab')]);
    }
  });

  it('accepts the id delivery, which no built-in tab or legacy name takes', async () => {
    const root = pluginRoot({ 'board-extension.json': '{"module":"ext.ts"}', 'ext.ts': "export const id = 'delivery';\nexport const label = 'Delivery';\n" });
    const { extensions, lines } = await load(registryOf([root]));
    expect(lines).toEqual([]);
    expect(extensions.map((e) => e.id)).toEqual(['delivery']);
  });

  it('names a module whose import does not settle in time and loads the next root', async () => {
    const hanging = pluginRoot({ 'board-extension.json': '{"module":"ext.ts"}', 'ext.ts': 'await new Promise(() => {});\nexport const id = "hang";\n' });
    const good = pluginRoot({ 'board-extension.json': '{"module":"ext/index.ts"}', 'ext/index.ts': MODULE, 'client.mjs': CLIENT });
    const { extensions, lines } = await load(registryOf([hanging, good]), null, 50);
    expect(extensions.map((e) => e.id)).toEqual(['release']);
    expect(lines).toEqual([expect.stringContaining('its module did not load within 50 ms')]);
    expect(lines[0]).toContain(path.join(hanging, 'board-extension.json'));
  });

  it('loads the running board own plugin root first and skips a second extension with the same id', async () => {
    const own = pluginRoot({ 'board-extension.json': '{"module":"ext/index.ts"}', 'ext/index.ts': MODULE, 'client.mjs': CLIENT });
    const other = pluginRoot({ 'board-extension.json': '{"module":"ext/index.ts"}', 'ext/index.ts': MODULE, 'client.mjs': CLIENT });
    const { extensions, lines } = await load(registryOf([other]), own);
    expect(extensions.map((e) => e.root)).toEqual([own]);
    expect(lines).toEqual([expect.stringContaining("id 'release' is already loaded")]);
  });
});

describe('a same-id extension with a client takes over one without', () => {
  const NO_CLIENT = "export const id = 'delivery';\nexport const label = 'Delivery';\n";
  const WITH_CLIENT = "export const id = 'delivery';\nexport const label = 'Outside delivery';\nexport const client = 'client.mjs';\n";
  const LATER = "export const id = 'later';\nexport const label = 'Later';\n";

  it('replaces the loaded extension in place where it names no client and the new one names one', async () => {
    const own = pluginRoot({ 'board-extension.json': '{"module":"ext.ts"}', 'ext.ts': NO_CLIENT });
    const later = pluginRoot({ 'board-extension.json': '{"module":"ext.ts"}', 'ext.ts': LATER });
    const outside = pluginRoot({ 'board-extension.json': '{"module":"ext.ts"}', 'ext.ts': WITH_CLIENT, 'client.mjs': CLIENT });
    const { extensions, lines } = await load(registryOf([later, outside]), own);
    expect(lines).toEqual([]);
    expect(extensions.map((e) => [e.id, e.root])).toEqual([
      ['delivery', outside],
      ['later', later],
    ]);
    expect(extensionListing(extensions)).toEqual([
      { id: 'delivery', label: 'Outside delivery', client: true, replaces: [] },
      { id: 'later', label: 'Later', client: false, replaces: [] },
    ]);
  });

  it('skips a same-id extension with no client and names it in the log', async () => {
    const own = pluginRoot({ 'board-extension.json': '{"module":"ext.ts"}', 'ext.ts': NO_CLIENT });
    const second = pluginRoot({ 'board-extension.json': '{"module":"ext.ts"}', 'ext.ts': NO_CLIENT });
    const { extensions, lines } = await load(registryOf([second]), own);
    expect(extensions.map((e) => e.root)).toEqual([own]);
    expect(lines).toEqual([`[board] board extension skipped: ${path.join(second, 'board-extension.json')}: id 'delivery' is already loaded`]);
  });

  it('does not replace a loaded extension that already names a client', async () => {
    const first = pluginRoot({ 'board-extension.json': '{"module":"ext.ts"}', 'ext.ts': WITH_CLIENT, 'client.mjs': CLIENT });
    const second = pluginRoot({ 'board-extension.json': '{"module":"ext.ts"}', 'ext.ts': WITH_CLIENT, 'client.mjs': CLIENT });
    const { extensions, lines } = await load(registryOf([second]), first);
    expect(extensions.map((e) => e.root)).toEqual([first]);
    expect(lines).toEqual([`[board] board extension skipped: ${path.join(second, 'board-extension.json')}: id 'delivery' is already loaded`]);
  });

  it('keeps a client-bearing extension loaded first when a no-client one follows', async () => {
    const first = pluginRoot({ 'board-extension.json': '{"module":"ext.ts"}', 'ext.ts': WITH_CLIENT, 'client.mjs': CLIENT });
    const second = pluginRoot({ 'board-extension.json': '{"module":"ext.ts"}', 'ext.ts': NO_CLIENT });
    const { extensions, lines } = await load(registryOf([second]), first);
    expect(extensions.map((e) => e.root)).toEqual([first]);
    expect(lines).toEqual([expect.stringContaining("id 'delivery' is already loaded")]);
  });
});

describe('an extension answers the agent runtime readings', () => {
  const READINGS = `
export const id = 'runtime';
export const label = 'Runtime';
export const readings = {
  pulseComplete: () => true,
  boardInputs: async (opts) => ({ key: 'from ' + opts.repoRoot, inputs: { marker: 'extension' } }),
};
`;

  afterEach(() => registerPlanningReadings());

  it('loads the readings a module exports', async () => {
    const root = pluginRoot({ 'board-extension.json': '{"module":"ext.ts"}', 'ext.ts': READINGS });
    const { extensions, lines } = await load(registryOf([root]));
    expect(lines).toEqual([]);
    expect(Object.keys(extensions[0]!.readings ?? {}).sort()).toEqual(['boardInputs', 'pulseComplete']);
  });

  it('names a module whose reading is not a function in the log and skips it', async () => {
    const root = pluginRoot({
      'board-extension.json': '{"module":"ext.ts"}',
      'ext.ts': "export const id = 'runtime';\nexport const label = 'Runtime';\nexport const readings = { pulse: 3 };\n",
    });
    const { extensions, lines } = await load(registryOf([root]));
    expect(extensions).toEqual([]);
    expect(lines).toEqual([expect.stringContaining('must be a function')]);
  });

  it('names a module whose readings name an unknown reading in the log and skips it', async () => {
    const root = pluginRoot({
      'board-extension.json': '{"module":"ext.ts"}',
      'ext.ts': "export const id = 'runtime';\nexport const label = 'Runtime';\nexport const readings = { prsByNumber: () => null };\n",
    });
    const { extensions, lines } = await load(registryOf([root]));
    expect(extensions).toEqual([]);
    expect(lines).toEqual([expect.stringContaining('prsByNumber')]);
  });

  it('answers null where no loaded extension exports readings', async () => {
    const root = pluginRoot({ 'board-extension.json': '{"module":"ext.ts"}', 'ext.ts': "export const id = 'plain';\nexport const label = 'Plain';\n" });
    const { extensions } = await load(registryOf([root]));
    expect(extensionReadings(extensions)).toBeNull();
  });

  it('merges the readings in load order, a later extension replacing an earlier one', async () => {
    const first = pluginRoot({
      'board-extension.json': '{"module":"ext.ts"}',
      'ext.ts': "export const id = 'first';\nexport const label = 'First';\nexport const readings = { pulseComplete: () => false, pulse: () => null };\n",
    });
    const second = pluginRoot({
      'board-extension.json': '{"module":"ext.ts"}',
      'ext.ts': "export const id = 'second';\nexport const label = 'Second';\nexport const readings = { pulseComplete: () => true };\n",
    });
    const { extensions } = await load(registryOf([first, second]));
    const merged = extensionReadings(extensions);
    expect(Object.keys(merged ?? {}).sort()).toEqual(['pulse', 'pulseComplete']);
    expect(merged?.pulseComplete?.({} as never)).toBe(true);
  });

  it('makes the board answer its board inputs from the extension once registered', async () => {
    const root = pluginRoot({ 'board-extension.json': '{"module":"ext.ts"}', 'ext.ts': READINGS });
    const { extensions } = await load(registryOf([root]));
    const opts = { repoRoot: '/repo' } as never;
    expect(await deliveryReadings().boardInputs(opts)).toBeNull();
    registerPlanningReadings(extensionReadings(extensions) ?? {});
    expect(await deliveryReadings().boardInputs(opts)).toEqual({ key: 'from /repo', inputs: { marker: 'extension' } });
    expect(deliveryReadings().pulseComplete(opts)).toBe(true);
  });
});

describe('an extension declares the views it replaces', () => {
  const moduleOf = (id: string, replaces: string): string =>
    `export const id = '${id}';\nexport const label = '${id}';\nexport const replaces = ${replaces};\n`;
  const rootOf = (id: string, replaces: string): string =>
    pluginRoot({ 'board-extension.json': '{"module":"ext.ts"}', 'ext.ts': moduleOf(id, replaces) });

  it('lists a known view name', async () => {
    const { extensions, lines } = await load(registryOf([rootOf('owner', "['release']")]));
    expect(lines).toEqual([]);
    expect(extensionListing(extensions)).toEqual([{ id: 'owner', label: 'owner', client: false, replaces: ['release'] }]);
  });

  it.each([
    ['an unknown name', "['backlog', 'release']", ["[board] board extension 'owner' replaces unknown view 'backlog'; ignored"], ['release']],
    ['a name in another case', "['Release']", ["[board] board extension 'owner' replaces unknown view 'Release'; ignored"], []],
    ['a non-string entry', "[42, 'release']", ["[board] board extension 'owner' replaces unknown view '42'; ignored"], ['release']],
    ['a value that is not a list', "'release'", ["[board] board extension 'owner' replaces is not a list; ignored"], []],
  ])('drops %s, logs it, and still loads the extension', async (_, value, logged, kept) => {
    const { extensions, lines } = await load(registryOf([rootOf('owner', value)]));
    expect(lines).toEqual(logged);
    expect(extensions.map((e) => e.id)).toEqual(['owner']);
    expect(extensionListing(extensions)[0]?.replaces).toEqual(kept);
  });

  it('logs a second extension that also replaces release and names the first as owner', async () => {
    const { extensions, lines } = await load(registryOf([rootOf('first', "['release']"), rootOf('second', "['release']")]));
    expect(extensions.map((e) => e.id)).toEqual(['first', 'second']);
    expect(lines).toEqual(["[board] board extension 'second' also replaces 'release'; 'first' owns it"]);
  });

  it('lists the replaces of the extension that takes over a same-id one', async () => {
    const own = pluginRoot({ 'board-extension.json': '{"module":"ext.ts"}', 'ext.ts': "export const id = 'delivery';\nexport const label = 'Delivery';\n" });
    const outside = pluginRoot({
      'board-extension.json': '{"module":"ext.ts"}',
      'ext.ts': "export const id = 'delivery';\nexport const label = 'Outside';\nexport const client = 'client.mjs';\nexport const replaces = ['release'];\n",
      'client.mjs': CLIENT,
    });
    const { extensions, lines } = await load(registryOf([outside]), own);
    expect(lines).toEqual([]);
    expect(extensionListing(extensions)).toEqual([{ id: 'delivery', label: 'Outside', client: true, replaces: ['release'] }]);
  });
});

describe("the project's enabledPlugins turns a plugin's extension off", () => {
  /** An extension module with the id `id` and no client. */
  const moduleOf = (id: string): string => `export const id = '${id}';\nexport const label = '${id}';\nexport const routes = [];\n`;

  /** A plugin root whose extension has the id `id`. */
  const extensionRoot = (id: string): string => pluginRoot({ 'board-extension.json': '{"module":"ext.ts"}', 'ext.ts': moduleOf(id) });

  /** A registry naming each root under `fixture-<i>@market`, installed at `scope` for `/repo`. */
  const scopedRegistryOf = (roots: readonly string[], scope: 'user' | 'project' | 'local'): PluginRegistry => ({
    read: () => ({
      ok: true,
      value: {
        version: 2,
        plugins: Object.fromEntries(
          roots.map((root, i) => [`fixture-${i}@market`, [{ scope, installPath: root, ...(scope === 'user' ? {} : { projectPath: '/repo' }) }]]),
        ),
      },
    }),
  });

  const loadWith = async (registry: PluginRegistry, enabledPlugins: ProjectEnabledPlugins, ownRoot: string | null = null) => {
    const lines: string[] = [];
    const extensions = await loadBoardExtensions({ registry, repoRoot: '/repo', ownRoot, log: (line) => lines.push(line), enabledPlugins });
    return { ids: extensions.map((e) => e.id), lines };
  };

  it('does not load a user-scope extension set to false in the local settings, and loads its neighbour', async () => {
    const registry = registryOf([extensionRoot('off'), extensionRoot('on')]);
    const { ids, lines } = await loadWith(registry, { local: { 'fixture-0@market': false } });
    expect(ids).toEqual(['on']);
    expect(lines).toEqual(["[board] board extension skipped: plugin 'fixture-0@market' turned off in .claude/settings.local.json"]);
  });

  it('loads the same extension where no settings name it', async () => {
    const registry = registryOf([extensionRoot('off'), extensionRoot('on')]);
    expect((await loadWith(registry, {})).ids).toEqual(['off', 'on']);
    expect((await load(registry)).extensions.map((e) => e.id)).toEqual(['off', 'on']);
  });

  it('names the project settings file where it turns the plugin off', async () => {
    const { ids, lines } = await loadWith(registryOf([extensionRoot('off')]), { project: { 'fixture-0@market': false } });
    expect(ids).toEqual([]);
    expect(lines).toEqual(["[board] board extension skipped: plugin 'fixture-0@market' turned off in .claude/settings.json"]);
  });

  it('lets the local settings decide over the project settings', async () => {
    const registry = registryOf([extensionRoot('one')]);
    expect((await loadWith(registry, { local: { 'fixture-0@market': true }, project: { 'fixture-0@market': false } })).ids).toEqual(['one']);
    expect((await loadWith(registry, { local: { 'fixture-0@market': false }, project: { 'fixture-0@market': true } })).ids).toEqual([]);
  });

  it('excludes a project- or local-scope install the same way', async () => {
    for (const scope of ['project', 'local'] as const) {
      const registry = scopedRegistryOf([extensionRoot('off'), extensionRoot('on')], scope);
      expect((await loadWith(registry, {})).ids).toEqual(['off', 'on']);
      expect((await loadWith(registry, { local: { 'fixture-0@market': false } })).ids).toEqual(['on']);
    }
  });

  it("does not filter the running board's own root", async () => {
    const own = extensionRoot('own');
    const { ids } = await loadWith(registryOf([extensionRoot('other')]), { local: { 'fixture-0@market': false } }, own);
    expect(ids).toEqual(['own']);
  });
});

describe("projectEnabledPlugins reads the project's two settings files", () => {
  const read = (files: Record<string, string>) => {
    const repo = pluginRoot(files);
    const lines: string[] = [];
    return { repo, reading: projectEnabledPlugins(repo, (line) => lines.push(line)), lines };
  };

  it('reads enabledPlugins of both files', () => {
    const { reading, lines } = read({
      '.claude/settings.local.json': JSON.stringify({ enabledPlugins: { 'a@m': false } }),
      '.claude/settings.json': JSON.stringify({ enabledPlugins: { 'b@m': true } }),
    });
    expect(reading).toEqual({ local: { 'a@m': false }, project: { 'b@m': true } });
    expect(lines).toEqual([]);
  });

  it('reads nothing and logs nothing where both files are absent', () => {
    const { reading, lines } = read({ 'README.md': 'no settings\n' });
    expect(reading).toEqual({ local: undefined, project: undefined });
    expect(lines).toEqual([]);
  });

  it('names an unparseable file once in the log and reads nothing from it', () => {
    const { repo, reading, lines } = read({
      '.claude/settings.local.json': '{"enabledPlugins": ',
      '.claude/settings.json': JSON.stringify({ enabledPlugins: { 'a@m': false } }),
    });
    expect(reading).toEqual({ local: undefined, project: { 'a@m': false } });
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain(path.join(repo, '.claude', 'settings.local.json'));
    expect(lines[0]).toContain('excludes no plugin');
  });

  it('loads an extension whose local settings file does not parse', async () => {
    const { reading } = read({ '.claude/settings.local.json': '{' });
    const root = pluginRoot({ 'board-extension.json': '{"module":"ext/index.ts"}', 'ext/index.ts': MODULE, 'client.mjs': CLIENT });
    const extensions = await loadBoardExtensions({ registry: registryOf([root]), repoRoot: '/repo', ownRoot: null, log: () => {}, enabledPlugins: reading });
    expect(extensions.map((e) => e.id)).toEqual(['release']);
  });
});
