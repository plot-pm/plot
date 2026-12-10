import { editHoldFile } from '@plot-pm/domain/adapters';
import { processProbeSystem } from '@plot-pm/domain/adapters/process-probe/process-probe-system';
import type { StateHome } from '@plot-pm/domain/entities/state-home';
import type { EditHoldStore } from '@plot-pm/domain/ports/edit-hold';
import type { ProcessProbe } from '@plot-pm/domain/ports/process-probe';
import { editHoldPid, type EditHoldReading } from '@plot-pm/domain/rules/edit-hold';

/** Reads one branch's edit hold: `'unaskable'` where a read failed. */
export type EditHoldReader = (branch: string) => Promise<EditHoldReading | 'unaskable'>;

/**
 * Reads one branch's two edit-hold records and, where the amendment record
 * names a pid, that pid's liveness from the process table. Writes nothing.
 *
 * @param store - the edit-hold files.
 * @param probe - the process table.
 * @param branch - the branch name.
 * @returns the reading, or `'unaskable'` where either record's read failed.
 */
export const readEditHold = async (
  store: Pick<EditHoldStore, 'readPerson' | 'readAmend'>,
  probe: Pick<ProcessProbe, 'alive' | 'startedAt'>,
  branch: string,
): Promise<EditHoldReading | 'unaskable'> => {
  const [person, amend] = await Promise.all([store.readPerson(branch), store.readAmend(branch)]);
  if (!person.ok || !amend.ok) return 'unaskable';
  const record = amend.value.kind === 'record' ? amend.value.record : null;
  if (record === null || record.pid === undefined) return { person: person.value, amend: amend.value, pid: 'unread' };
  const alive = probe.alive(record.pid);
  const startedAt = alive === true ? probe.startedAt(record.pid) : null;
  return { person: person.value, amend: amend.value, pid: editHoldPid(record, alive, startedAt) };
};

/**
 * The edit-hold reader over a state home's files and the system process table.
 *
 * @param home - the state home; `null` where it is unread, which reads every branch as `'unaskable'`.
 * @param probe - the process table; the system's where absent.
 * @returns the reader.
 */
export const editHoldReader = (home: StateHome | null, probe: Pick<ProcessProbe, 'alive' | 'startedAt'> = processProbeSystem()): EditHoldReader => {
  if (home === null) return async () => 'unaskable';
  const store = editHoldFile(home);
  return (branch) => readEditHold(store, probe, branch);
};
