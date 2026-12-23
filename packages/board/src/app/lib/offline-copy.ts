import { createContext } from 'react';
import { OFFLINE_COPY_HEADER } from '../../server/service-worker.ts';
import { BLOCKED_REASON } from '../components/UnreachableOverlay.tsx';

/**
 * Where an answer came from: the board itself, or the service worker's copy.
 *
 * `storedAt` is the copy's stored time in milliseconds, or `null` where the
 * header does not parse.
 */
export type AnswerSource = { copy: false } | { copy: true; storedAt: number | null };

/** The source of an answer that carries no copy header. */
export const LIVE: AnswerSource = { copy: false };

/**
 * Reads where an answer came from.
 *
 * @param headers - the response's headers.
 * @returns {@link LIVE} where the response carries no copy header; a copy with
 *   its stored time where the header parses as a date; a copy with `storedAt: null` otherwise.
 */
export const answerSourceOf = (headers: Pick<Headers, 'get'>): AnswerSource => {
  const value = headers.get(OFFLINE_COPY_HEADER);
  if (value === null) return LIVE;
  const at = Date.parse(value);
  return { copy: true, storedAt: Number.isNaN(at) ? null : at };
};

/**
 * Which copy the page is showing, if any.
 *
 * The board answer counts on every tab, because the board is polled on every
 * tab. The fleet answer counts only on the Delivery tab, the one tab that polls
 * it, so a fleet copy left from an earlier visit does not mark a live board.
 * The Delivery tab's own copy decides first, for its age.
 *
 * @param board - the source of the last `/api/board` answer.
 * @param fleet - the source of the last `/api/fleet` answer.
 * @param delivery - whether the Delivery tab is in front.
 * @returns the copy the page shows, or `null` where every answer it counts is live.
 */
export const offlineCopyOf = (
  board: AnswerSource,
  fleet: AnswerSource,
  delivery: boolean,
): { storedAt: number | null } | null => {
  if (delivery && fleet.copy) return { storedAt: fleet.storedAt };
  if (board.copy) return { storedAt: board.storedAt };
  return null;
};

/**
 * An age in words, rounded down to its largest unit.
 *
 * @param seconds - a non-negative age.
 * @returns `<n> s`, `<n> min`, `<n> h` or `<n> d`.
 */
export const ageWords = (seconds: number): string => {
  const s = Math.max(0, Math.floor(seconds));
  if (s < 60) return `${s} s`;
  if (s < 3_600) return `${Math.floor(s / 60)} min`;
  if (s < 86_400) return `${Math.floor(s / 3_600)} h`;
  return `${Math.floor(s / 86_400)} d`;
};

/**
 * The offline status line.
 *
 * @param storedAt - the copy's stored time in milliseconds, or `null` where it does not parse.
 * @param now - the current time in milliseconds.
 * @param what - what the copy shows; `the board` by default.
 * @returns `Offline: showing <what> as read <age> ago`, or
 *   `Offline: showing <what>, age unknown` where `storedAt` is `null`.
 */
export const offlineLine = (storedAt: number | null, now: number, what = 'the board'): string =>
  storedAt === null
    ? `Offline: showing ${what}, age unknown`
    : `Offline: showing ${what} as read ${ageWords((now - storedAt) / 1_000)} ago`;

/** The reason a write control carries while the page shows a copy. */
export const OFFLINE_REASON = "offline — the board's machine cannot be reached, and nothing is written while offline";

/**
 * Why the page's write controls are disabled, if they are.
 *
 * @param offline - whether the page shows a copy.
 * @param dimmed - whether the server has gone unanswered long enough to dim the page.
 * @returns {@link OFFLINE_REASON} while offline, `BLOCKED_REASON` while dimmed, `null` otherwise.
 */
export const writeBlockOf = (offline: boolean, dimmed: boolean): string | null =>
  offline ? OFFLINE_REASON : dimmed ? BLOCKED_REASON : null;

/**
 * The reason every write control carries while the page shows a copy, or
 * `null` where the page is live.
 *
 * The board's own `*Info` objects carry the reason to the controls that read
 * them. Every other write control reads this context, so no control posts to
 * the host on data from the copy.
 */
export const WriteBlock = createContext<string | null>(null);

/**
 * A control's verdict with the write block applied.
 *
 * @param control - the control's own verdict: whether it acts, and why not.
 * @param block - the reason from {@link WriteBlock}, or `null` for none.
 * @returns `control` where `block` is `null`; otherwise `control`, disabled with `block` as its reason.
 */
export const blockedControl = <C extends { enabled: boolean; reason?: string | null }>(control: C, block: string | null): C =>
  block === null ? control : ({ ...control, enabled: false, reason: block } as C);

/**
 * What a document modal says where its read failed.
 *
 * A `TypeError` is what `fetch` rejects with where no server answered, and a
 * document the worker holds no copy of fails that way offline.
 *
 * @param label - the document kind, such as `plan`.
 * @param error - what the read rejected with.
 * @returns an offline sentence for a `TypeError`; `Failed to load <label>: <message>` otherwise.
 */
export const docFailureText = (label: string, error: unknown): string =>
  error instanceof TypeError
    ? `Offline: the board's machine cannot be reached, and this ${label} was not read while it could be.`
    : `Failed to load ${label}: ${error instanceof Error ? error.message : String(error)}`;
