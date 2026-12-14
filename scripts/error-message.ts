/**
 * The message of a caught value: an `Error`'s `message`, else the value as a string.
 *
 * @param e - the value a `catch` clause bound.
 * @returns the text to print.
 */
export const errorMessage = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/**
 * The `code` property of a caught value, as Node's system errors carry it.
 *
 * @param e - the value a `catch` clause bound.
 * @returns the code, or `undefined` where the value carries none.
 */
export const errorCode = (e: unknown): unknown => (typeof e === 'object' && e !== null && 'code' in e ? e.code : undefined);
