import { z } from 'zod';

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

/**
 * The extension module's exports: a tab id, its label, its server routes, and
 * its client module as a path relative to the plugin root.
 *
 * An extension with no `client` renders nothing of its own; the board's
 * in-repo Delivery extension is the one that relies on this.
 */
export const BoardExtensionModuleSchema = z.object({
  id: z
    .string()
    .regex(/^[a-z][a-z0-9-]*$/, 'must be lower-case letters, digits and hyphens')
    .refine((id) => !RESERVED_IDS.includes(id), 'names a built-in tab'),
  label: z.string().trim().min(1),
  routes: z.array(ExtensionRouteSchema).default([]),
  client: insideRoot.optional(),
});
export type BoardExtensionModule = z.input<typeof BoardExtensionModuleSchema>;

/** One installed extension, as `GET /api/extensions` lists it. */
export const BoardExtensionListingSchema = z.object({
  id: z.string(),
  label: z.string(),
  /** Whether the board serves a client module at `/api/ext/<id>/client.js`. */
  client: z.boolean(),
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
}

/**
 * A client module's export: renders the tab into `element`, and may return a
 * function the board calls before it removes the element.
 */
export type BoardExtensionMount = (element: HTMLElement, context: BoardExtensionContext) => void | (() => void);
