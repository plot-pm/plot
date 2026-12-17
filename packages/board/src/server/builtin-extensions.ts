import type http from 'node:http';

import type { BuildBoardOptions } from './board.ts';
import type { Estate } from './estate.ts';

/**
 * The server half of a board extension that ships inside the board bundle.
 *
 * A module of the extension registers its part here with
 * {@link registerBuiltinExtension}; the board entry activates a part only where
 * {@link activeParts} finds a loaded extension with the same id. A board with
 * no such extension loaded serves none of the part's routes and starts none of
 * its watchers.
 */

/** The options a write route receives: the board's options, the bound host and the bound port. */
export type WriteRouteOptions = BuildBoardOptions & { host: string; port: number };

/** One write route: a POST path, the verb its error log names, and its handler. */
export interface BuiltinWriteRoute {
  readonly path: string;
  readonly verb: string;
  readonly handle: (req: http.IncomingMessage, res: http.ServerResponse, opts: WriteRouteOptions) => Promise<unknown>;
}

/** What the board entry gives a part when it starts it. */
export interface BuiltinContext {
  readonly opts: BuildBoardOptions;
  readonly estate: Estate;
  /** The channel's socket path, or `null` where the board runs with no channel. */
  readonly channelAddress: string | null;
  /** Writes one line to the board's own log. */
  readonly log: (line: string) => void;
}

/** A started part: it answers the read requests it owns. */
export interface BuiltinServing {
  /**
   * Answers a GET request the part owns.
   *
   * @returns `true` once answered, `false` where the path is not the part's.
   */
  readonly read: (req: http.IncomingMessage, res: http.ServerResponse, url: URL) => Promise<boolean>;
}

/** The server half of one built-in extension. */
export interface BuiltinPart {
  readonly writeRoutes: readonly BuiltinWriteRoute[];
  /** Starts the part's watchers and returns its read handler; the entry calls it once. */
  readonly start: (ctx: BuiltinContext) => BuiltinServing;
}

const parts = new Map<string, BuiltinPart>();

/**
 * Records the server half of the extension `id`. A second registration for the same id replaces the first.
 *
 * @param id - the extension id the part belongs to, as its `board-extension.json` module names it.
 * @param part - the part's write routes and start hook.
 */
export const registerBuiltinExtension = (id: string, part: BuiltinPart): void => {
  parts.set(id, part);
};

/**
 * The part registered for `id`.
 *
 * @returns the part, or `undefined` where no module registered one.
 */
export const builtinPartFor = (id: string): BuiltinPart | undefined => parts.get(id);

/**
 * The parts the board activates: one per loaded extension id that has a registered part, in the order of `loadedIds`.
 *
 * @param loadedIds - the ids of the extensions the loader loaded.
 * @returns the active parts; empty where no loaded id has a part.
 */
export const activeParts = (loadedIds: readonly string[]): BuiltinPart[] =>
  loadedIds.flatMap((id) => {
    const part = parts.get(id);
    return part === undefined ? [] : [part];
  });

/** What `GET /api/issues/closed` answers. */
export interface IssuesClosedAnswer {
  readonly rows: readonly unknown[];
  readonly asked: boolean;
  readonly absence: string | null;
}

/** Reads the closed issues for `GET /api/issues/closed`. */
export type IssuesClosedReader = (opts: BuildBoardOptions) => Promise<IssuesClosedAnswer>;

let issuesClosed: IssuesClosedReader | null = null;

/**
 * Records the reader behind `GET /api/issues/closed`. It is a Discovery route,
 * so the board uses the reader whether or not an extension is loaded.
 *
 * @param reader - the closed-issue read.
 */
export const registerIssuesClosedReader = (reader: IssuesClosedReader): void => {
  issuesClosed = reader;
};

/** The answer where no module registered a closed-issue reader. */
export const NO_ISSUES_CLOSED_READER: IssuesClosedAnswer = {
  rows: [],
  asked: false,
  absence: 'Closed issues are not listed: this board has no closed-issue reader.',
};

/**
 * Reads the closed issues through the registered reader.
 *
 * @returns the reader's answer, or {@link NO_ISSUES_CLOSED_READER} where none is registered.
 */
export const readIssuesClosed = async (opts: BuildBoardOptions): Promise<IssuesClosedAnswer> =>
  issuesClosed === null ? NO_ISSUES_CLOSED_READER : issuesClosed(opts);
