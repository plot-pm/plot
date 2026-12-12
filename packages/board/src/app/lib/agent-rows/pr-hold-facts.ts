import type { PrHoldRowFacts } from '@plot-pm/domain/rules/pr-hold-person';
import type { AgentRow } from '../../../contract/schema.ts';

/**
 * The facts `prHoldAction` and `prHoldRowLine` read of a row's PR, or `null` for a row with no PR.
 *
 * A row whose own state is `merged` reads `merged`; a PR whose state is `closed`, or whose `open` is `false`, reads `closed`; every other PR reads `open`.
 */
export const prHoldFactsOf = (row: AgentRow): PrHoldRowFacts | null => {
  if (row.pr === null) return null;
  const state = row.state === 'merged' ? 'merged' : row.pr.state === 'closed' || row.pr.open === false ? 'closed' : 'open';
  return { state, draft: row.pr.draft };
};
