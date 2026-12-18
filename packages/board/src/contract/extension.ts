import { z } from 'zod';

import type { Board } from './schema.ts';

/** The file a plugin root carries to add a board tab. */
export const BOARD_EXTENSION_FILE = 'board-extension.json';

/** A path relative to the plugin root that stays inside it. */
const insideRoot = z
  .string()
  .min(1)
  .refine((p) => !p.startsWith('/') && !p.split(/[\\/]/).includes('..'), 'must be a path inside the plugin root');

/**
 * `board-extension.json`: the one ES module that describes the extension, as a
 * path relative to the plugin root.
 */
export const BoardExtensionFileSchema = z.object({ module: insideRoot }).strict();
export type BoardExtensionFile = z.infer<typeof BoardExtensionFileSchema>;

/** What an extension route receives: the parsed query and, for a POST, the parsed JSON body. */
export interface ExtensionRequest {
  readonly query: Readonly<Record<string, string>>;
  readonly body: unknown;
}

/** What an extension route answers: an HTTP status and a JSON-serialisable body. */
export interface ExtensionResponse {
  readonly status: number;
  readonly body: unknown;
}

/**
 * One server route, mounted at `/api/ext/<id>/<path>`.
 *
 * A `GET` route only reads: the board applies no same-origin check and no
 * write gate to it, and any web page can send a cross-origin `GET` to a board
 * on the loopback address. A route that changes state must be a `POST`, which
 * the board answers only for a same-origin request that its write gate admits.
 */
export interface ExtensionRoute {
  readonly method: 'GET' | 'POST';
  readonly path: string;
  readonly handle: (request: ExtensionRequest) => ExtensionResponse | Promise<ExtensionResponse>;
}

const isFunction = (value: unknown): value is (...args: never[]) => unknown => typeof value === 'function';

const ExtensionRouteSchema = z.object({
  method: z.enum(['GET', 'POST']),
  path: z.string().regex(/^[a-z0-9][a-z0-9/_-]*$/, 'must be lower-case segments without a leading slash'),
  handle: z.custom<ExtensionRoute['handle']>(isFunction, 'must be a function'),
});

/**
 * The tab ids an extension may not take: the board's own tabs, and the legacy
 * names `?tab=` rewrites to another tab.
 */
const RESERVED_IDS = ['discovery', 'planning', 'stories', 'plans', 'board', 'agents'];

/** The readings an extension may answer for the board, each a function the board calls. */
export const EXTENSION_READINGS = ['pulse', 'pulseComplete', 'lastCompletePulse', 'boardInputs', 'fleetState'] as const;

const readingFunction = z.custom<(...args: never[]) => unknown>(isFunction, 'must be a function').optional();

/**
 * An extension's `readings` export: the agent runtime's pulse, board inputs
 * and fleet state. The board checks only that each one named is a function;
 * the signatures are those of the board's `DeliveryReadings`.
 */
export const ExtensionReadingsSchema = z
  .object(Object.fromEntries(EXTENSION_READINGS.map((name) => [name, readingFunction])) as Record<
    (typeof EXTENSION_READINGS)[number],
    typeof readingFunction
  >)
  .strict();

/** The readings an extension answers, each optional; {@link ExtensionReadingsSchema} checks them. */
export type ExtensionReadings = z.input<typeof ExtensionReadingsSchema>;

/**
 * The extension module's exports: a tab id, its label, its server routes, its
 * client module as a path relative to the plugin root, and the readings it
 * answers for the board.
 *
 * An extension with no `client` renders nothing of its own; the board's
 * in-repo Delivery extension is the one that relies on this.
 *
 * `replaces` optionally names the board views the extension's tab replaces, as
 * a list of strings. The board knows one view, `release`, matched exactly: where
 * a listed extension replaces it, the Planning tab shows one line pointing to
 * that extension's tab in place of its Release section, and where two do, the
 * first in listing order owns it. The board reads the value without a type, so
 * a malformed `replaces` never skips the extension: the loader drops a value
 * that is not a list, and each entry that is not a known view name, and logs
 * each drop.
 *
 * `start` optionally names a function the board calls once, after it loads
 * every extension and before it serves, with a {@link BoardExtensionServerContext}.
 */
export const BoardExtensionModuleSchema = z.object({
  id: z
    .string()
    .regex(/^[a-z][a-z0-9-]*$/, 'must be lower-case letters, digits and hyphens')
    .refine((id) => !RESERVED_IDS.includes(id), 'names a built-in tab'),
  label: z.string().trim().min(1),
  routes: z.array(ExtensionRouteSchema).default([]),
  client: insideRoot.optional(),
  readings: ExtensionReadingsSchema.optional(),
  replaces: z.unknown().optional(),
  start: z.custom<BoardExtensionStart>(isFunction, 'must be a function').optional(),
});
export type BoardExtensionModule = z.input<typeof BoardExtensionModuleSchema>;

/** One installed extension, as `GET /api/extensions` lists it. */
export const BoardExtensionListingSchema = z.object({
  id: z.string(),
  label: z.string(),
  /** Whether the board serves a client module at `/api/ext/<id>/client.js`. */
  client: z.boolean(),
  /** The board views the extension replaces, each a known view name. */
  replaces: z.array(z.string()),
});
export type BoardExtensionListing = z.infer<typeof BoardExtensionListingSchema>;

/** The body of `GET /api/extensions`. */
export const BoardExtensionsSchema = z.object({ extensions: z.array(BoardExtensionListingSchema) });
export type BoardExtensions = z.infer<typeof BoardExtensionsSchema>;

/**
 * What the board passes to a client module's `mount`. Besides
 * `@plot-pm/domain`, this is the only surface an extension sees.
 */
export interface BoardExtensionContext {
  /** The extension's tab id. */
  readonly id: string;
  /** The base path of the extension's routes, `/api/ext/<id>/`. */
  readonly apiBase: string;
  /**
   * Calls `listener` at once with the board payload as last read, `null` before
   * the first, and again with each new payload.
   *
   * @returns a function that stops the calls.
   */
  readonly onBoard: (listener: (board: Board | null) => void) => () => void;
  /**
   * Calls `listener` with the `data` of each message the board's own
   * `GET /api/events` stream delivers. The board opens no second stream for it.
   *
   * @returns a function that stops the calls.
   */
  readonly onEvent: (listener: (data: string) => void) => () => void;
  /**
   * Opens a plan file in the board's plan modal, or remembers the request until
   * the board's cards land.
   *
   * @returns whether the board opened the plan or will open it; `false` where
   *   the board holds no card for it.
   */
  readonly openPlanFile: (planFile: string) => boolean;
}

/**
 * What the board passes to a module's server `start`.
 *
 * An extension is bundled apart from the board, so a reading registry it
 * imports is its own copy and not the board's. `registerReadings` is the
 * board's own registry: readings registered through it replace the same
 * readings of the module's `readings` export and of earlier calls, and a
 * registered `pulse` replaces the board's host-direct merge answers.
 */
export interface BoardExtensionServerContext {
  /** The extension's tab id. */
  readonly id: string;
  /**
   * Registers `readings` with the board. Throws where a named reading is not a
   * function or a name is not one of {@link EXTENSION_READINGS}.
   */
  readonly registerReadings: (readings: ExtensionReadings) => void;
}

/**
 * A module's server `start` export. The board waits for a returned promise for
 * at most the module import bound, and logs a throw or a rejection and serves
 * on.
 */
export type BoardExtensionStart = (context: BoardExtensionServerContext) => void | Promise<void>;

/**
 * A client module's export: renders the tab into `element`, and may return a
 * function the board calls before it removes the element.
 */
export type BoardExtensionMount = (element: HTMLElement, context: BoardExtensionContext) => void | (() => void);
