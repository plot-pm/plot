import { type IssueWrite, IssueWriteSchema } from './issue-rows.ts';

/**
 * Parses one spool line, or null where it is not a write this Plot knows.
 *
 * @param line - one line of the spool.
 * @returns the write, or null for an empty, unparseable or unrecognised line.
 */
export const decodeIssueWrite = (line: string): IssueWrite | null => {
  if (line.trim() === '') return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(line);
  } catch {
    return null;
  }
  const result = IssueWriteSchema.safeParse(parsed);
  return result.success ? result.data : null;
};

/**
 * Renders one write as a spool line.
 *
 * @param write - the write.
 * @returns one line of JSON, newline-terminated.
 */
export const encodeIssueWrite = (write: IssueWrite): string => `${JSON.stringify(write)}\n`;

export { type IssueWrite, IssueWriteSchema } from './issue-rows.ts';
