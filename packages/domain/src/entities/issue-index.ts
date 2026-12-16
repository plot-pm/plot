import { type IssueIndex, IssueIndexSchema } from './issue-rows.ts';

/**
 * Rows in one page of a Jira issue read, as `plot-host.sh` names it
 * (`ISSUE_PAGE_ROWS`): Jira's `maxResults` on a paged read. A Jira read of N
 * rows spends at least `ceil(N / ISSUE_PAGE_ROWS)` requests.
 */
export const ISSUE_PAGE_ROWS = 100;

/** How many open issues the index folds: the cap of the open read, above which `complete` is false. */
export const ISSUE_INDEX_OPEN_LIMIT = 1000;

/** How far back the index keeps closed issues, in days. */
export const ISSUE_INDEX_CLOSED_DAYS = 14;

/**
 * Parses a store file's text, or null where it is not one this Plot knows.
 *
 * **EVERY FAILURE IS `null`, AND THAT IS THE CONTRACT.** Unparseable JSON, an
 * unrecognised `v`, a row whose shape changed, an empty file — each means one
 * full read, exactly the behaviour of a cold store. The store is an
 * optimisation; its absence may cost a tracker call and nothing else.
 *
 * @param text - the file's contents.
 * @returns the parsed store, or null where it cannot be read as one.
 */
export const decodeIssueIndex = (text: string): IssueIndex | null => {
  if (text.trim() === '') return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  const result = IssueIndexSchema.safeParse(parsed);
  return result.success ? result.data : null;
};

/**
 * Renders a store as the text written to disk.
 *
 * Pretty-printed with two spaces: the file is read by operators diagnosing a
 * gate that asked too much or too little.
 *
 * @param index - the store to render.
 * @returns the file's contents, newline-terminated.
 */
export const encodeIssueIndex = (index: IssueIndex): string =>
  `${JSON.stringify(index, null, 2)}\n`;

export { type IssueIndex, IssueIndexSchema, type IssueIndexClosed, IssueIndexClosedSchema, IssueIndexAnswerSchema, IssueIndexSourceSchema, type InboxAnswer, InboxAnswerSchema, type IssueIndexRow, IssueIndexRowSchema, ISSUE_INDEX_VERSION } from './issue-rows.ts';
