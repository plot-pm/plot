import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { endedDeskPlacement, endingStopNote, readEnding } from '@plot-pm/domain';
import { isBrokenState, type AgentEntry, type AgentRow } from '../contract/schema.ts';

const readDeskFile = (worktree: string, name: string): string | null => {
  try {
    return readFileSync(join(worktree, name), 'utf8');
  } catch {
    return null;
  }
};

/** The registry entries and the branch rows once each broken desk's ending record is joined. */
export interface EndedDeskView {
  /** The entries, each with `ended` set only where an ending record was read. */
  agents: AgentEntry[];
  /** The rows, each `failed` row whose desk's ending names a stop carrying the stop wording as its note. */
  rows: AgentRow[];
}

/**
 * Reads each broken desk's ending record once and joins it to the registry
 * entry and to the entry's branch row.
 *
 * Each entry that reads as a broken agent and names a desk with an ending
 * record gets `endedDeskPlacement`'s answer as `ended`. Where that answer has
 * no note, the entry reads `failed` and the ending names a stop, `ended.note`
 * is `endingStopNote`'s wording; the section is the placement's. A row whose `worker` reads `failed`
 * and whose joined desk's ending names a stop gets that wording, followed by
 * `where(desk)`, as its note; its group is unchanged. A live entry, an entry
 * with no desk, and an entry whose desk holds no ending record change nothing.
 * A row whose `worker` reads `elsewhere` was not observed from this checkout,
 * so its tree, commit and question readings pass as `null`; an entry no row
 * joins passes every reading as `null`.
 *
 * @param agents - the registry's entries.
 * @param rows - the placed branch rows, joined to an entry by branch or checkout.
 * @param boundSeconds - the `Worker bound` in seconds, or `null` where it is not known.
 * @param read - returns one desk file's text, or `null` where absent.
 * @param where - the text appended to a row's stop wording for the desk's worktree path.
 * @returns the joined entries and rows; the inputs are not mutated.
 */
export const endedDeskView = (
  agents: readonly AgentEntry[],
  rows: readonly AgentRow[],
  boundSeconds: number | null = null,
  read: (worktree: string, name: string) => string | null = readDeskFile,
  where: (worktree: string) => string = () => '',
): EndedDeskView => {
  const byBranch = new Map(rows.map((row) => [row.branch, row] as const));
  const stops = new Map<string, string>();
  const joined = agents.map((agent) => {
    if (agent.worktree === '' || !isBrokenState(agent.state)) return agent;
    const ending = readEnding(read(agent.worktree, '.plot-worker.ending.json'));
    if (ending.read === 'absent') return agent;
    const key = agent.branch !== '' ? agent.branch : agent.checkout;
    const row = byBranch.get(key) ?? null;
    const local = row !== null && row.worker !== 'elsewhere' ? row : null;
    const placement = endedDeskPlacement({
      ending,
      exit: read(agent.worktree, '.plot-worker.exit'),
      merged: row ? row.state === 'merged' || row.quietKind === 'merged' : null,
      dirty: local ? local.localDirty : null,
      unlanded: local ? local.localAhead > 0 : null,
      blockedQuestion: local ? local.question !== null && local.question !== undefined : null,
      boundSeconds,
    });
    const stop = agent.state === 'failed' ? endingStopNote(ending) : null;
    if (stop === null) return { ...agent, ended: placement };
    if (key !== '' && !stops.has(key)) stops.set(key, `${stop}${where(agent.worktree)}`);
    return { ...agent, ended: placement.note === '' ? { ...placement, note: stop } : placement };
  });
  return {
    agents: joined,
    rows: rows.map((row) => {
      const stop = row.worker === 'failed' ? stops.get(row.branch) : undefined;
      return stop === undefined ? row : { ...row, note: stop };
    }),
  };
};

/**
 * Attaches `endedDeskPlacement`'s answer to each registry entry that reads as a
 * broken agent and names a desk with an ending record: the `agents` half of
 * {@link endedDeskView}.
 *
 * @param agents - the registry's entries.
 * @param rows - the placed branch rows, joined to an entry by branch or checkout.
 * @param boundSeconds - the `Worker bound` in seconds, or `null` where it is not known.
 * @param read - returns one desk file's text, or `null` where absent.
 * @returns the entries, each with `ended` set only where the rule answered.
 */
export const withEndedDesks = (
  agents: readonly AgentEntry[],
  rows: readonly AgentRow[],
  boundSeconds: number | null = null,
  read: (worktree: string, name: string) => string | null = readDeskFile,
): AgentEntry[] => endedDeskView(agents, rows, boundSeconds, read).agents;
