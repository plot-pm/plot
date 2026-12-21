import type http from 'node:http';
import { readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import type { PluginRegistry } from '@plot-pm/domain/ports/plugin-registry';
import { applicablePlotInstall, type PluginInstallRecord } from '@plot-pm/domain/rules/plugin-install';
import { PLUGIN_SWITCH_FILES, pluginTurnedOffBy, type ProjectEnabledPlugins } from '@plot-pm/domain/rules/plugin-switch';

import {
  BOARD_EXTENSION_FILE,
  BoardExtensionFileSchema,
  BoardExtensionModuleSchema,
  ExtensionReadingsSchema,
  type BoardExtensionListing,
  type BoardExtensionStart,
  type ExtensionRoute,
} from '../contract/extension.ts';
import { isSameOrigin, readJsonBody } from './http.ts';
import { registerPlanningReadings, type RuntimeReadings } from './planning-readings.ts';
import { refuseIfGated } from './write-gate.ts';

/** An extension the loader loaded. */
export interface LoadedExtension {
  readonly id: string;
  readonly label: string;
  readonly routes: readonly ExtensionRoute[];
  /** The client module's absolute path, or `null` where the extension names none. */
  readonly clientPath: string | null;
  /** The plugin root the extension came from. */
  readonly root: string;
  /** The runtime readings the extension answers, or `null` where it exports none. */
  readonly readings: RuntimeReadings | null;
  /** The board views the extension replaces, each one of {@link KNOWN_REPLACEABLE}. */
  readonly replaces: readonly string[];
  /** The module's server `start` export, or `null` where it exports none. */
  readonly start: BoardExtensionStart | null;
}

/** The board views an extension may replace. */
export const KNOWN_REPLACEABLE: readonly string[] = ['release'];

/**
 * The known view names of a module's `replaces` export.
 *
 * @returns each entry that is a string in {@link KNOWN_REPLACEABLE}, matched
 *   exactly; an empty list for an absent value. Logs a value that is not an
 *   array, and each entry it drops.
 */
export const knownReplaces = (id: string, value: unknown, log: (line: string) => void): string[] => {
  if (value === undefined) return [];
  if (!Array.isArray(value)) {
    log(`[board] board extension '${id}' replaces is not a list; ignored`);
    return [];
  }
  return value.filter((entry: unknown): entry is string => {
    if (typeof entry === 'string' && KNOWN_REPLACEABLE.includes(entry)) return true;
    log(`[board] board extension '${id}' replaces unknown view '${String(entry)}'; ignored`);
    return false;
  });
};

/** What the loader reads. */
export interface ExtensionSources {
  /** The plugin registry. */
  readonly registry: PluginRegistry;
  /** The repository's main checkout root, which a `project` or `local` install names. */
  readonly repoRoot: string;
  /**
   * The root of the plugin that ships the running board, or `null` where the
   * board does not run from a plugin's `skills/plot/scripts/board/`.
   */
  readonly ownRoot: string | null;
  /** Where a skipped extension is named. */
  readonly log: (line: string) => void;
  /** How long one extension module may take to import, in ms; {@link EXTENSION_IMPORT_MS} where absent. */
  readonly importMs?: number;
  /**
   * The project's `enabledPlugins` objects ({@link projectEnabledPlugins}); where
   * absent, no plugin is turned off.
   */
  readonly enabledPlugins?: ProjectEnabledPlugins;
}

/** How long one extension module may take to import before the loader skips it, in ms. */
export const EXTENSION_IMPORT_MS = 10_000;

/** Answers `work`, or rejects with `late` once `ms` pass without an answer. */
const within = async <T>(work: Promise<T>, ms: number, late: string): Promise<T> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const expiry = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(late)), ms);
  });
  try {
    return await Promise.race([work, expiry]);
  } finally {
    clearTimeout(timer);
  }
};

/** Imports `href`, or rejects once `ms` pass without an answer. */
const importWithin = (href: string, ms: number): Promise<Record<string, unknown>> =>
  within(import(href) as Promise<Record<string, unknown>>, ms, `its module did not load within ${ms} ms`);

/**
 * The root that ships the running board, whose `board-extension.json` the
 * loader reads first.
 *
 * @param here - the directory that holds the running board artifact.
 * @returns the plugin root four levels up where `here` ends with
 *   `skills/plot/scripts/board`; the package root one level up where `here` is
 *   a directory named `dist`, as in the npm package `@plot-pm/board`; `null`
 *   for every other directory.
 */
export const ownRootOf = (here: string): string | null => {
  const dir = path.resolve(here);
  if (dir.endsWith(path.join('skills', 'plot', 'scripts', 'board'))) return path.resolve(dir, '../../../..');
  if (path.basename(dir) === 'dist') return path.dirname(dir);
  return null;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** A registry plugin's key, `<name>@<marketplace>`, and the root of its install that applies. */
export interface ApplicableRoot {
  readonly key: string;
  readonly root: string;
}

/**
 * The plugin key and install root of every plugin in a parsed registry whose
 * install applies to the repository, in registry order: `local`, then
 * `project`, then `user`, per plugin key.
 */
export const applicableRoots = (registry: unknown, repoRoot: string): ApplicableRoot[] => {
  if (!isRecord(registry) || !isRecord(registry.plugins)) return [];
  return Object.entries(registry.plugins).flatMap(([key, records]) => {
    const list = Array.isArray(records) ? (records.filter(isRecord) as PluginInstallRecord[]) : [];
    const install = applicablePlotInstall(list, repoRoot);
    return install === null ? [] : [{ key, root: install.installPath }];
  });
};

/**
 * Reads `enabledPlugins` from the project's `.claude/settings.local.json` and
 * `.claude/settings.json` under `repoRoot`.
 *
 * @param repoRoot - the repository's main checkout root.
 * @param log - where a file that exists and does not parse is named.
 * @returns each file's `enabledPlugins` value; `undefined` for a file that is
 *   absent, unreadable or does not parse, and for a file without the key.
 */
export const projectEnabledPlugins = (repoRoot: string, log: (line: string) => void): ProjectEnabledPlugins => {
  const read = (relative: string): unknown => {
    const file = path.join(repoRoot, relative);
    let text: string;
    try {
      text = readFileSync(file, 'utf8');
    } catch {
      return undefined;
    }
    try {
      const parsed: unknown = JSON.parse(text);
      return isRecord(parsed) ? parsed.enabledPlugins : undefined;
    } catch (err) {
      log(`[board] project settings unreadable: ${file}: ${message(err)}; its enabledPlugins excludes no plugin`);
      return undefined;
    }
  };
  return { local: read(PLUGIN_SWITCH_FILES.local), project: read(PLUGIN_SWITCH_FILES.project) };
};

const realOrSelf = (p: string): string => {
  try {
    return realpathSync(p);
  } catch {
    return p;
  }
};

const message = (err: unknown): string => {
  if (isRecord(err) && Array.isArray(err.issues)) {
    return (err.issues as { path?: unknown[]; message?: string }[])
      .map((i) => `${(i.path ?? []).join('.') || '(root)'}: ${i.message ?? ''}`)
      .join('; ');
  }
  return err instanceof Error ? err.message : String(err);
};

/**
 * Loads one plugin root's extension.
 *
 * @returns the extension, `null` where the root carries no `board-extension.json`,
 *   or a string naming why the file or its module was skipped.
 */
const loadRoot = async (root: string, importMs: number, log: (line: string) => void): Promise<LoadedExtension | null | string> => {
  const file = path.join(root, BOARD_EXTENSION_FILE);
  let text: string;
  try {
    text = readFileSync(file, 'utf8');
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === 'ENOENT' ? null : `${file}: ${message(err)}`;
  }
  try {
    const declared = BoardExtensionFileSchema.parse(JSON.parse(text));
    const modulePath = path.join(root, declared.module);
    const namespace = await importWithin(pathToFileURL(modulePath).href, importMs);
    const parsed = BoardExtensionModuleSchema.parse({ ...namespace });
    return {
      id: parsed.id,
      label: parsed.label,
      routes: parsed.routes,
      clientPath: parsed.client === undefined ? null : path.join(root, parsed.client),
      root,
      // The schema checks that each reading is a function; its signature is the extension's to keep.
      readings: parsed.readings === undefined ? null : (parsed.readings as RuntimeReadings),
      replaces: knownReplaces(parsed.id, parsed.replaces, log),
      start: parsed.start ?? null,
    };
  } catch (err) {
    return `${file}: ${message(err)}`;
  }
};

/**
 * Whether `next` replaces `held`, an extension loaded earlier with the same id:
 * only where `held` names no client module and `next` names one.
 */
export const takesOver = (held: LoadedExtension, next: LoadedExtension): boolean =>
  held.clientPath === null && next.clientPath !== null;

/**
 * Loads the board extensions of every plugin root that applies.
 *
 * The roots are the running board's own plugin root, then the root of every
 * install the plugin registry names for this repository. A registry that is
 * absent or does not parse adds no root. A registry plugin whose key the
 * project's `enabledPlugins` turns off ({@link pluginTurnedOffBy}) adds no root
 * and is named in the log; the running board's own root is never turned off. A root without `board-extension.json`
 * adds nothing; a malformed file, a module that does not load or does not
 * match the contract, and a module whose import takes longer than `importMs`
 * are each named in the log and skipped. A second extension with an id already
 * loaded replaces the loaded one at its position where {@link takesOver}
 * answers true, and is otherwise named in the log and skipped. A `replaces`
 * export keeps its known view names ({@link knownReplaces}) and never skips
 * the extension; a second loaded extension replacing the same view is named
 * in the log, and the first owns the view.
 *
 * @returns the loaded extensions, in root order.
 */
export const loadBoardExtensions = async (sources: ExtensionSources): Promise<LoadedExtension[]> => {
  const reading = sources.registry.read();
  const registryRoots = (reading.ok ? applicableRoots(reading.value, sources.repoRoot) : []).flatMap(({ key, root }) => {
    const off = sources.enabledPlugins === undefined ? null : pluginTurnedOffBy(key, sources.enabledPlugins);
    if (off === null) return [root];
    sources.log(`[board] board extension skipped: plugin '${key}' turned off in ${PLUGIN_SWITCH_FILES[off]}`);
    return [];
  });
  const seen = new Set<string>();
  const roots = [...(sources.ownRoot === null ? [] : [sources.ownRoot]), ...registryRoots].filter((root) => {
    const key = realOrSelf(root);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const loaded: LoadedExtension[] = [];
  for (const root of roots) {
    const answer = await loadRoot(root, sources.importMs ?? EXTENSION_IMPORT_MS, sources.log);
    if (answer === null) continue;
    if (typeof answer === 'string') {
      sources.log(`[board] board extension skipped: ${answer}`);
      continue;
    }
    const held = loaded.findIndex((e) => e.id === answer.id);
    if (held < 0) {
      loaded.push(answer);
      continue;
    }
    if (takesOver(loaded[held]!, answer)) {
      loaded[held] = answer;
      continue;
    }
    sources.log(`[board] board extension skipped: ${path.join(root, BOARD_EXTENSION_FILE)}: id '${answer.id}' is already loaded`);
  }
  for (const view of KNOWN_REPLACEABLE) {
    const owners = loaded.filter((e) => e.replaces.includes(view));
    for (const other of owners.slice(1)) {
      sources.log(`[board] board extension '${other.id}' also replaces '${view}'; '${owners[0]!.id}' owns it`);
    }
  }
  return loaded;
};

/**
 * The runtime readings the loaded extensions answer, merged in load order: a
 * later extension's reading replaces an earlier one's of the same name.
 *
 * @returns the merged readings, or `null` where no extension answers one.
 */
export const extensionReadings = (extensions: readonly LoadedExtension[]): RuntimeReadings | null => {
  const answering = extensions.flatMap((e) => (e.readings === null ? [] : [e.readings]));
  return answering.length === 0 ? null : Object.assign({}, ...answering);
};

/**
 * Registers the loaded extensions' readings with the board, then calls each
 * extension's server `start`, in load order, with a `registerReadings` bound to
 * `register`.
 *
 * Each `registerReadings` call merges its readings over every reading held so
 * far and registers the merge, so a later reading replaces an earlier one of
 * the same name. A call whose readings do not match `ExtensionReadingsSchema`
 * throws and registers nothing. A `start` that throws, rejects or takes longer
 * than `ms` is named in `log`, and the next extension starts.
 *
 * @param register - the board's registry; {@link registerPlanningReadings} where absent.
 */
export const startBoardExtensions = async (
  extensions: readonly LoadedExtension[],
  log: (line: string) => void,
  ms: number = EXTENSION_IMPORT_MS,
  register: (readings: RuntimeReadings) => void = registerPlanningReadings,
): Promise<void> => {
  let held: RuntimeReadings = extensionReadings(extensions) ?? {};
  if (Object.keys(held).length > 0) register(held);
  for (const extension of extensions) {
    if (extension.start === null) continue;
    const registerReadings = (readings: unknown): void => {
      // The schema checks that each reading is a function; its signature is the extension's to keep.
      held = { ...held, ...(ExtensionReadingsSchema.parse(readings) as RuntimeReadings) };
      register(held);
    };
    try {
      await within(
        Promise.resolve().then(() => extension.start!({ id: extension.id, registerReadings })),
        ms,
        `its start did not end within ${ms} ms`,
      );
    } catch (err) {
      log(`[board] board extension '${extension.id}' start failed: ${message(err)}`);
    }
  }
};

/** The listing `GET /api/extensions` answers. */
export const extensionListing = (extensions: readonly LoadedExtension[]): BoardExtensionListing[] =>
  extensions.map((e) => ({ id: e.id, label: e.label, client: e.clientPath !== null, replaces: [...e.replaces] }));

/** The prefix every extension path lies under. */
export const EXTENSION_PREFIX = '/api/ext/';

const json = (res: http.ServerResponse, status: number, body: unknown): void => {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
};

/** The server values an extension request needs. */
export interface ExtensionServe {
  readonly host: string;
  readonly port: number;
}

/**
 * Answers a request under `/api/ext/<id>/`.
 *
 * `GET /api/ext/<id>/client.js` serves the client module. Any other path goes
 * to the extension route with the same method and path. A POST passes the
 * board's write gate and same-origin check and reads a bounded JSON body
 * first, as every board write route does.
 *
 * @returns `false` where the path lies outside `/api/ext/`, else `true` once answered.
 */
export const handleExtensionRequest = async (
  req: http.IncomingMessage,
  res: http.ServerResponse,
  url: URL,
  extensions: readonly LoadedExtension[],
  serve: ExtensionServe,
): Promise<boolean> => {
  if (!url.pathname.startsWith(EXTENSION_PREFIX)) return false;
  const rest = url.pathname.slice(EXTENSION_PREFIX.length);
  const slash = rest.indexOf('/');
  const id = slash < 0 ? rest : rest.slice(0, slash);
  const sub = slash < 0 ? '' : rest.slice(slash + 1);
  const extension = extensions.find((e) => e.id === id);
  if (extension === undefined) {
    json(res, 404, { error: `no board extension '${id}'` });
    return true;
  }
  if (sub === 'client.js' && req.method === 'GET') {
    if (extension.clientPath === null) {
      json(res, 404, { error: `board extension '${id}' has no client module` });
      return true;
    }
    try {
      const source = readFileSync(extension.clientPath);
      res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(source);
    } catch (err) {
      json(res, 500, { error: `board extension '${id}': client module unreadable: ${message(err)}` });
    }
    return true;
  }
  const route = extension.routes.find((r) => r.path === sub && r.method === req.method);
  if (route === undefined) {
    json(res, extension.routes.some((r) => r.path === sub) ? 405 : 404, { error: `no route ${req.method} ${url.pathname}` });
    return true;
  }
  let body: unknown = undefined;
  if (route.method === 'POST') {
    if (refuseIfGated(res, serve.host)) return true;
    if (!isSameOrigin(req, serve.port)) {
      json(res, 403, { error: 'cross-origin request refused' });
      return true;
    }
    try {
      body = await readJsonBody(req);
    } catch (err) {
      json(res, 400, { error: message(err) });
      return true;
    }
  }
  try {
    const answer = await route.handle({ query: Object.fromEntries(url.searchParams), body });
    json(res, answer.status, answer.body);
  } catch (err) {
    console.error(`Error in board extension '${id}' ${route.method} ${sub}:`, err);
    json(res, 500, { error: message(err) });
  }
  return true;
};
