import {
  agentActsOnBranch,
  boundSecondsOf,
  conflictActionOf,
  deliveryRowForms,
  groupHeader,
  identityWasDeclared,
  type AgentRowFacts,
  type ConflictAction,
  type DeliveryPlacement,
  type DeliveryRowForms,
  type DeliverySwitches,
  type ItemPlacement,
  type ItemAgentFacts,
  type ItemRowFacts,
} from '@plot-pm/domain';
import { resolvePerson } from '@plot-pm/domain/entities/person';
import { unnamedDeskLabel } from '@plot-pm/domain/rules/desk-manifest';
import { releaseWaitingOf } from '@plot-pm/domain/rules/release-hold-person';
import { isLiveState, type AgentRow } from '../../../contract/schema.ts';
import { agentLabel, ciOf, itemIdOfRow, reviewOf, type DeliveryMapping } from './delivery-readings.ts';
import { shortSessionId, worktreeName } from '../tuple-row.ts';
import { activityPace } from './activity.ts';

const youngest = (values: readonly (number | null | undefined)[]): number | undefined => {
  const known = values.filter((v): v is number => typeof v === 'number');
  return known.length === 0 ? undefined : Math.min(...known);
};

const openPr = (rows: readonly AgentRow[]): AgentRow | undefined =>
  rows.find((r) => r.pr !== null && r.state !== 'merged' && r.pr.state !== 'closed' && r.pr.open !== false);

/**
 * What the fleet does about a row's merge conflict, from what the row carries.
 *
 * The board reads no fixer step and no supervisor reading per row, so both are
 * `unread`; a row whose `fixerInFlight` is `true` passes the `fixer-in-flight`
 * hold, a row whose `nobody.cause` is `conflict-attempts-spent` passes that
 * hold, and a `running` worker names the agent on the branch.
 *
 * @param row - the payload row of the conflicting branch or PR.
 * @returns the wording `conflictActionOf` gives.
 */
export const rowConflictAction = (row: Pick<AgentRow, 'worker' | 'fixerInFlight' | 'nobody'>): ConflictAction =>
  conflictActionOf({
    fixer: row.fixerInFlight === true
      ? { step: 'hold', reason: 'fixer-in-flight' }
      : row.nobody?.cause === 'conflict-attempts-spent' ? { step: 'hold', reason: 'conflict-attempts-spent' } : 'unread',
    fleet: 'unread',
    liveWorker: row.worker === 'running',
  });

const conflicts = (row: AgentRow): boolean => row.stuck?.state === 'conflict' || row.pr?.state === 'conflicts';

/**
 * The highest PR number the plan's slice lines record for one of the rows' branches, read from the plan card's
 * `slicePrs`; `undefined` where the card records none or carries no reading.
 */
const recordedPrOf = (mapping: DeliveryMapping, rows: readonly AgentRow[]): number | undefined => {
  const branches = new Set(rows.map((r) => r.branch));
  const numbers = [...new Set(rows.map((r) => r.planFile).filter((f) => f !== ''))]
    .flatMap((file) => mapping.slicePrsOf(file) ?? [])
    .filter((pr) => pr.recorded && branches.has(pr.branch))
    .map((pr) => pr.number);
  return numbers.length === 0 ? undefined : Math.max(...numbers);
};

/** The person a plan or row names, as written: the assignee, else the approver, else the author. */
const ownerOf = (rows: readonly AgentRow[], draft: { assignee: string; approver: string; author: string } | undefined): string => {
  for (const source of [...rows, ...(draft === undefined ? [] : [draft])]) {
    const name = source.assignee || source.approver || source.author;
    if (name) return name;
  }
  return '';
};

/**
 * The names and numbers one work item's links point at, read from the payload rows.
 *
 * A field the payload does not state stays absent: the cell it feeds is then
 * `null`, never a default word.
 *
 * @param mapping - the readings and the payload rows each item id stands for.
 * @param id - the work item's id.
 * @returns the item's row facts.
 */
export const itemRowFactsOf = (mapping: DeliveryMapping, id: string): ItemRowFacts => {
  const rows = mapping.rowsByItem[id] ?? [];
  const first = rows[0];
  const reading = mapping.readings.items.find((i) => i.id === id);
  const draft = mapping.draftsByItem[id];
  const open = openPr(rows);
  const facts: ItemRowFacts = {};
  const plan = first?.plan || draft?.plan;
  if (plan) facts.plan = plan;
  if (first !== undefined && first.wave !== '') facts.slice = first.wave;
  const branch = open?.branch || first?.branch;
  if (branch) facts.branch = branch;
  if (open?.pr) facts.pr = open.pr.number;
  else {
    const recorded = recordedPrOf(mapping, rows);
    if (recorded !== undefined) facts.recordedPr = recorded;
  }
  const waiting = releaseWaitingOf(mapping.releaseHold, open?.pr?.number);
  if (waiting !== undefined) facts.releaseWaiting = waiting;
  const planRow = rows.find((r) => r.kind === 'plan' && r.pr !== null);
  if (planRow?.pr) facts.planPr = planRow.pr.number;
  if (reading?.pr !== undefined) facts.prReading = reading.pr;
  const blockedBy = rows.find((r) => r.blockedBy !== null && r.blockedBy !== undefined)?.blockedBy;
  if (blockedBy !== undefined && blockedBy !== null) facts.waitsOn = blockedBy;
  else if (reading?.waitsOn !== undefined) facts.waitsOn = reading.waitsOn;
  if (reading?.needsBrief === true) facts.needsBrief = true;
  if (reading?.phase === 'draft' || reading?.phase === 'design') facts.phase = reading.phase;
  if (reading?.approvalOwed !== undefined) facts.approvalOwed = reading.approvalOwed;
  if (draft?.rounds !== undefined) facts.rounds = draft.rounds;
  const owner = ownerOf(rows, draft);
  if (owner !== '') {
    const person = resolvePerson(owner, mapping.directory ?? {});
    facts.person = person.handle;
    if (person.displayName !== '') facts.personName = person.displayName;
  }
  const aheads = rows.map((r) => r.localAhead).filter((n): n is number => typeof n === 'number' && n > 0);
  if (aheads.length > 0) facts.unpushed = Math.max(...aheads);
  const asked = rows.find((r) => r.question !== null && r.question !== undefined);
  if (asked !== undefined) facts.question = asked.branch;
  const age = youngest(rows.map((r) => r.ageMinutes));
  if (age !== undefined) facts.ageMinutes = age;
  const merged = rows.filter((r) => r.state === 'merged' && r.pr !== null).map((r) => r.pr!.number);
  if (merged.length > 0) facts.mergedPrs = merged;
  const claim = rows.find((r) => r.quietKind === 'orphaned-claim');
  if (claim !== undefined) facts.claim = { elsewhere: claim.worker === 'elsewhere' };
  const agents = mapping.readings.agents.filter((a) => a.actsOn === id).map((a): ItemAgentFacts => {
    const attempt = mapping.runsById[a.id]?.attempt;
    return {
      id: a.id,
      role: a.role,
      name: agentLabel(a.id, mapping.agentsById[a.id] ?? null),
      ...(attempt === undefined ? {} : { attempt }),
    };
  });
  if (agents.length > 0) facts.agents = agents;
  const conflicting = rows.find(conflicts);
  if (conflicting !== undefined) facts.conflictAction = rowConflictAction(conflicting);
  const nobody = open?.nobody?.cause;
  if (nobody !== undefined) facts.nobody = nobody;
  return facts;
};

/** The item row of an item id, for the name an agent's Acting on cell shows. */
const itemNameOf = (mapping: DeliveryMapping, itemId: string | null): string | undefined => {
  if (itemId === null) return undefined;
  const first = (mapping.rowsByItem[itemId] ?? [])[0];
  return first === undefined ? undefined : first.wave !== '' ? first.wave : first.branch || undefined;
};

/** What a Fleet row reads beyond the mapping: the placed item ids, and the sprint mark of a payload row. */
export interface AgentRowContext {
  /** The ids of the placed work items; absent reads every item as placed. */
  placed?: ReadonlySet<string>;
  /** `rowSprintMembership`'s answer for a row; absent marks no row `no sprint`. */
  sprintOf?: (row: { kind: string; plan: string }) => 'no sprint' | null;
}

/**
 * The names and readings one agent's Fleet row is built from, read from its
 * registry entry or state-file run and the payload row of its branch or PR.
 *
 * The branch is `agentActsOnBranch`'s answer for a registry entry and the run's
 * `branch` for a state-file run. The payload row of that branch gives the plan,
 * the slice, the sprint mark and, where the placement names no item, the
 * `actsOnItem` the Acting on cell links. A reading the payload does not carry
 * stays absent: the cell it feeds is then `null` or shorter, never a default
 * word, and a branch with no payload row gives no plan and no sprint mark.
 *
 * @param mapping - the readings and the registry entries by agent id.
 * @param id - the agent's id.
 * @param now - epoch milliseconds the Time left cell is measured at.
 * @param context - the placed item ids and the sprint mark rule.
 */
export const agentRowFactsOf = (mapping: DeliveryMapping, id: string, now?: number, context: AgentRowContext = {}): AgentRowFacts => {
  const entry = mapping.agentsById[id];
  const run = mapping.runsById[id];
  const facts: AgentRowFacts = { rateLimit: mapping.rateLimit };
  if (run?.attempt !== undefined) facts.fixerAttempt = run.attempt;
  if (run?.finding !== undefined) facts.fixerFinding = run.finding;
  if (entry !== undefined && !identityWasDeclared(entry)) {
    facts.unnamedDesk = unnamedDeskLabel({ checkout: entry.checkout ?? '', live: isLiveState(entry.state) });
  }
  if (entry !== undefined) {
    const desk = entry.worktree ? worktreeName(entry.worktree) : '';
    if (entry.session) {
      facts.name = shortSessionId(entry.session);
      if (desk !== '') facts.desk = desk;
    } else if (desk !== '') {
      facts.name = desk;
    }
    if (entry.contextTokens !== undefined) facts.contextTokens = entry.contextTokens;
    if (entry.contextSpend !== undefined) facts.contextSpend = entry.contextSpend;
    const last = entry.lastActivity ? Date.parse(entry.lastActivity) : Number.NaN;
    if (now !== undefined && Number.isFinite(last)) facts.idleMinutes = Math.max(0, Math.floor((now - last) / 60_000));
  }
  const reading = mapping.readings.agents.find((a) => a.id === id);
  if (reading !== undefined) {
    if (reading.process !== undefined) facts.running = reading.process === 'running';
    facts.startedAt = reading.startedAt ?? null;
    facts.boundSeconds = boundSecondsOf(reading.role, mapping.bounds);
    if (now !== undefined) facts.now = now;
  }
  if (entry?.lastRun !== undefined) facts.lastRun = entry.lastRun;
  const itemName = itemNameOf(mapping, reading?.actsOn ?? null);
  if (itemName !== undefined) facts.itemName = itemName;
  const all = Object.values(mapping.rowsByItem).flat();
  const branch = entry !== undefined ? agentActsOnBranch(entry) : run?.branch || null;
  const row = branch !== null
    ? all.find((r) => r.branch === branch)
    : entry === undefined && run?.pr !== undefined ? all.find((r) => r.pr?.number === run.pr) : undefined;
  if (branch !== null) facts.branch = branch;
  if (row === undefined) return facts;
  if (row.branch !== '') facts.branch = row.branch;
  if (row.plan !== '') facts.plan = row.plan;
  if (row.wave !== '') facts.slice = row.wave;
  if (context.sprintOf?.({ kind: row.kind, plan: row.plan }) === 'no sprint') facts.noSprint = true;
  else if (row.sprint !== '') facts.sprint = row.sprint;
  if (reading?.actsOn === null) {
    const item = itemIdOfRow(row);
    if (context.placed === undefined || context.placed.has(item)) {
      facts.actsOnItem = item;
      const name = itemNameOf(mapping, item);
      if (name !== undefined) facts.itemName = name;
    }
  }
  facts.pace = activityPace(row);
  if (row.question !== null && row.question !== undefined) facts.question = row.branch;
  if (row.localAhead > 0) facts.commits = row.localAhead;
  if (row.pr !== null) {
    facts.pr = { ci: ciOf(row.pr), review: reviewOf(row.pr) };
    const checks = mapping.checksUrlOf(row.planFile, row.pr.number);
    if (checks !== '') facts.pr.checksUrl = checks;
    if (row.pr.url) facts.pr.url = row.pr.url;
    if (row.pr.headSha) facts.reviewHead = row.pr.headSha.slice(0, 7);
    // An older server sends no `finding`; only then is it inferred from the PR.
    if (run?.finding === undefined) {
      if (facts.pr.ci === 'failed') facts.fixerFinding = 'ci';
      else if (facts.pr.review === 'high') facts.fixerFinding = 'high';
    }
  }
  return facts;
};

/**
 * Every row's cells for one placement: the work-item and agent forms the tab renders.
 *
 * @param mapping - the readings and the payload rows each subject id stands for.
 * @param placement - what `placeDelivery` returned for `mapping`.
 * @param now - epoch milliseconds the Time left cell is measured at.
 * @param sprintOf - `rowSprintMembership` for a Fleet row's payload row; absent marks no row `no sprint`.
 */
export const rowFormsOf = (
  mapping: DeliveryMapping,
  placement: DeliveryPlacement,
  now: number,
  sprintOf?: (row: { kind: string; plan: string }) => 'no sprint' | null,
): DeliveryRowForms => {
  const placed = new Set(placement.items.map((p) => p.id));
  return deliveryRowForms(
    placement,
    (id) => itemRowFactsOf(mapping, id),
    (id) => agentRowFactsOf(mapping, id, now, sprintOf === undefined ? { placed } : { placed, sprintOf }),
  );
};

/** The four switches as the fleet payload carried them; a switch the payload did not state reads on, so no group claims to be held by it. */
export const switchesOf = (fleet: {
  autoReview?: boolean | undefined;
  fleetControls?: { autoDispatch?: boolean | undefined; autoReview?: boolean | undefined; autoVerify?: boolean | undefined; autoDesign?: boolean | undefined } | undefined;
}): DeliverySwitches => ({
  autoDispatch: fleet.fleetControls?.autoDispatch ?? true,
  autoReview: fleet.fleetControls?.autoReview ?? fleet.autoReview ?? true,
  autoVerify: fleet.fleetControls?.autoVerify ?? true,
  autoDesign: fleet.fleetControls?.autoDesign ?? true,
});

/** The header text of one group, with the switches that hold it back named. */
export const headerOf = (
  label: string,
  section: Parameters<typeof groupHeader>[1],
  group: string,
  placements: readonly (ItemPlacement | null)[],
  switches: DeliverySwitches,
) => groupHeader(label, section, group, placements.filter((p): p is ItemPlacement => p !== null), switches);
