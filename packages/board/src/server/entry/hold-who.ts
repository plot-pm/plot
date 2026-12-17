import { userInfo } from 'node:os';

/**
 * The person's name a hold records as `by`.
 *
 * @param who - the name the caller gave; empty or absent reads the login name.
 * @returns the name.
 */
export const holdWho = (who: string | undefined): string => {
  const given = who?.trim() ?? '';
  if (given !== '') return given;
  try {
    return userInfo().username;
  } catch {
    return 'person';
  }
};
