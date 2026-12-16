import { z } from 'zod';

/**
 * The four counters as they are written to the record.
 *
 * **FOUR KEYS, AND THE KEY SET IS THE CONTRACT.** No summed fifth field is
 * written, and a test asserts the key set rather than the values — prose cannot
 * catch a total appearing beside them, which is a two-line change no review
 * would flag. See `rules/slice-tokens.ts` for the measurement that forbids it:
 * cache reads are 99.36% of a naive total, so a four-field sum is a cache-read
 * count wearing a cost's name.
 */
export const TokenCountsSchema = z
  .object({
    inputTokens: z.number().nonnegative(),
    outputTokens: z.number().nonnegative(),
    cacheCreationTokens: z.number().nonnegative(),
    cacheReadTokens: z.number().nonnegative(),
  })
  .strict();

/** One record's four counters. */
export type TokenCountsRecord = z.infer<typeof TokenCountsSchema>;
