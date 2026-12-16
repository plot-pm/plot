import type { DeliveryMine, DeliveryScopeKind, DeliverySection } from '@plot-pm/domain';
import type { MachineHeadroom } from '@plot-pm/domain/rules/machine-health';
import type { Supervisor } from '../../../contract/schema.ts';
import type { DeliveryView, SectionHiddenCounts } from './delivery-view.ts';
import { hiddenOf, notRead, scoped, ticketsEmptyKind, type EmptyScope, type SectionEmpty, type TicketsEmptyInput } from '../section-empty-kind.ts';
import type { MachineHealth } from './machine-health.ts';

export { EMPTY_MARK, hiddenByMineWords, SCOPE_OFF_WORDS, type EmptyKind, type EmptyScope, type SectionEmpty } from '../section-empty-kind.ts';

/** The input of one section, discriminated by `section`. */
export type SectionEmptyInput =
  | {
    section: 'release-delivery';
    count: number;
    scope: EmptyScope;
    /** The «Mine» mode; absent reads as `off`. */
    mine?: DeliveryMine;
    /** The plans Mine hides from the section; absent reads as 0. */
    hidden?: number;
  }
  | {
    section: 'you';
    count: number;
    /** The items `view.notPlaced` holds with reason `unread`. */
    unread: number;
    issueAnswer: 'answered' | 'failed' | 'unsupported' | null;
    /** `issueNote` of the fleet: the failure and the age of the last good rows. */
    issueNote: string | null;
    scope: EmptyScope;
    mine: DeliveryMine;
    hidden: number;
  }
  | { section: 'work-items'; count: number; unread: number; scope: EmptyScope; mine: DeliveryMine; hidden: number }
  | {
    section: 'fleet';
    count: number;
    /** The agents `view.notPlaced` holds with reason `unread`. */
    unread: number;
    /** The payload's `fleet.supervisor`; `null` where the payload carries none. */
    supervisor: Supervisor | null;
    mine: DeliveryMine;
    hidden: number;
  }
  | { section: 'machine'; headroom: MachineHeadroom; health: MachineHealth }
  | TicketsEmptyInput;

/**
 * The empty kind of one Delivery section.
 *
 * An unread reading wins over clear: a section whose subjects sit in Not placed
 * with reason `unread`, a You section whose tracker read failed, and a Fleet
 * whose supervisor reading is shown never answer clear. A Fleet whose
 * supervisor is not `up`, or that has no supervisor reading, answers stopped;
 * an `up` supervisor with a stale tick answers unread. Every Fleet answer from
 * a supervisor reading carries the reading's `detail` as its note. Machine is empty only where its headroom is
 * unmeasured and no resource limits the fleet; a measured Machine shows its
 * meters. Fleet and Machine never name the scope. A Tickets section whose repository has no tracker and no scope row
 * answers `none`, with no warning mark: no list exists to read, and nothing failed.
 *
 * @param input - the section's counts and readings.
 * @returns `null` for a section with rows; otherwise the kind, the sentence, the note and the Mine-hidden count.
 */
export const sectionEmptyKind = (input: SectionEmptyInput): SectionEmpty | null => {
  switch (input.section) {
    case 'release-delivery':
      return input.count > 0 ? null
        : {
          kind: 'clear', sentence: scoped('No approved plan belongs to a release or sprint yet', input.scope), note: null,
          hidden: hiddenOf(input.mine ?? 'off', input.hidden ?? 0),
        };
    case 'you': {
      if (input.count > 0) return null;
      const hidden = hiddenOf(input.mine, input.hidden);
      if (input.unread > 0) return { kind: 'unread', sentence: notRead(input.unread), note: input.issueAnswer === 'failed' ? input.issueNote : null, hidden };
      if (input.issueAnswer === 'failed') return { kind: 'unread', sentence: scoped('The tracker gave no answer', input.scope), note: input.issueNote, hidden };
      return { kind: 'clear', sentence: scoped('Nothing waits on you', input.scope), note: null, hidden };
    }
    case 'work-items': {
      if (input.count > 0) return null;
      const hidden = hiddenOf(input.mine, input.hidden);
      return input.unread > 0
        ? { kind: 'unread', sentence: notRead(input.unread), note: null, hidden }
        : { kind: 'clear', sentence: scoped('No work item is at a gate, being built or queued', input.scope), note: null, hidden };
    }
    case 'fleet': {
      if (input.count > 0) return null;
      const hidden = hiddenOf(input.mine, input.hidden);
      const verdict = input.supervisor;
      if (verdict === null) return { kind: 'stopped', sentence: 'The fleet status is unknown.', note: null, hidden };
      if (verdict.state === 'down') return { kind: 'stopped', sentence: 'The fleet is not running.', note: verdict.detail, hidden };
      if (verdict.state === 'died') return { kind: 'stopped', sentence: 'The fleet stopped unexpectedly.', note: verdict.detail, hidden };
      if (verdict.state === 'unknown') return { kind: 'stopped', sentence: 'The fleet status is unknown.', note: verdict.detail, hidden };
      if (verdict.shown) return { kind: 'unread', sentence: 'The fleet runs but has not ticked recently.', note: verdict.detail, hidden };
      if (input.unread > 0) return { kind: 'unread', sentence: notRead(input.unread), note: null, hidden };
      return { kind: 'clear', sentence: 'No agent runs.', note: null, hidden };
    }
    case 'machine':
      return input.headroom === 'unmeasured' && input.health.rows.length === 0
        ? { kind: 'stopped', sentence: `The machine is ${input.health.word}.`, note: input.health.line === '' ? null : input.health.line, hidden: null }
        : null;
    case 'tickets':
      return ticketsEmptyKind(input);
  }
};

/**
 * Whether the frame of a section offers the scope button.
 *
 * @param section - the section.
 * @param scope - the Delivery scope's kind.
 * @returns true for Release delivery, You, Work items and Tickets under `my-sprint`; Fleet and Machine never read the scope.
 */
export const offersScopeOff = (section: SectionEmptyInput['section'], scope: DeliveryScopeKind): boolean =>
  scope === 'my-sprint' && section !== 'fleet' && section !== 'machine';

/** What `deliveryEmpties` reads beyond the view: the filters, the tracker answer, the supervisor and the machine. */
export interface DeliveryEmptyContext {
  hidden: SectionHiddenCounts;
  scope: EmptyScope;
  mine: DeliveryMine;
  issueAnswer: 'answered' | 'failed' | 'unsupported' | null;
  issueNote: string | null;
  supervisor: Supervisor | null;
  headroom: MachineHeadroom;
  health: MachineHealth;
}

/**
 * The empty kind of each of the five Delivery sections.
 *
 * The unread count of You and Work items is the items `view.notPlaced` holds
 * with reason `unread`; the unread count of Fleet is its agents.
 *
 * @param view - the shown view.
 * @param context - the filters and readings the sentences name.
 * @returns `sectionEmptyKind` of each section.
 */
export const deliveryEmpties = (
  view: Pick<DeliveryView, 'sections' | 'notPlaced' | 'releasePlanCount'>,
  context: DeliveryEmptyContext,
): Record<DeliverySection, SectionEmpty | null> => {
  const unread = (subject: 'item' | 'agent'): number => view.notPlaced.filter((u) => u.reason === 'unread' && u.subject === subject).length;
  const count = (key: DeliverySection): number => view.sections.find((s) => s.key === key)?.count ?? 0;
  const { hidden, scope, mine } = context;
  return {
    'release-delivery': sectionEmptyKind({ section: 'release-delivery', count: view.releasePlanCount, scope, mine, hidden: hidden['release-delivery'] }),
    you: sectionEmptyKind({
      section: 'you', count: count('you'), unread: unread('item'), issueAnswer: context.issueAnswer, issueNote: context.issueNote,
      scope, mine, hidden: hidden.you,
    }),
    'work-items': sectionEmptyKind({ section: 'work-items', count: count('work-items'), unread: unread('item'), scope, mine, hidden: hidden['work-items'] }),
    fleet: sectionEmptyKind({ section: 'fleet', count: count('fleet'), unread: unread('agent'), supervisor: context.supervisor, mine, hidden: hidden.fleet }),
    machine: sectionEmptyKind({ section: 'machine', headroom: context.headroom, health: context.health }),
  };
};
