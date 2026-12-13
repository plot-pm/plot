// The fields a test reads from what a `catch` caught.
//
// `execFileSync` and `execSync` throw an `Error` that carries the child's
// `status`, `signal`, `stdout` and `stderr`. The tests that read them pass
// `encoding: 'utf8'`, so the two streams are strings. Any other thrown value
// reads as an object with only `message`.

/** What a failed `execFileSync`/`execSync` call carries, every field optional. */
export interface ExecFailure {
  message?: string;
  code?: string;
  status?: number | null;
  signal?: NodeJS.Signals | null;
  stdout?: string;
  stderr?: string;
}

/**
 * Reads a caught value as an exec failure.
 *
 * @param e the value a `catch` clause caught.
 * @returns `e` itself where it is an object, else `{ message: String(e) }`.
 */
export const execFailure = (e: unknown): ExecFailure =>
  typeof e === 'object' && e !== null ? (e as ExecFailure) : { message: String(e) };

/**
 * The message of a caught value.
 *
 * @param e the value a `catch` clause caught.
 * @returns `e.message` for an `Error`, else `String(e)`.
 */
export const errorMessage = (e: unknown): string => (e instanceof Error ? e.message : String(e));
