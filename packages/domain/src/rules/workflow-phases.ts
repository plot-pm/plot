import type { StoryStatus } from '../entities/story.js';
import { StoryStatusSchema } from '../entities/story.js';
import type { WorkflowName } from '../entities/workflow.js';
import type { Phase } from '../entities/workflow.js';

/** A plan state a phase can hold. `rejected` and `superseded` are absent: no phase holds them. */
export type DeclarablePlanState = 'draft' | 'design' | 'approved' | 'delivered' | 'released';

const DECLARABLE_PLAN_STATES: readonly DeclarablePlanState[] = [
  'draft', 'design', 'approved', 'delivered', 'released',
];

/** The plan states that name the `withdrawn` terminal status, which no phase holds. */
const WITHDRAWN_STATES: readonly string[] = ['rejected', 'superseded'];

/** One declared phase: its name and the plan states and story statuses it holds. */
export interface PhaseEntry {
  name: string;
  plan: readonly DeclarablePlanState[];
  /** `story:*` is expanded to every status at parse time. */
  story: readonly StoryStatus[];
}

/** An ordered list of phases. The order is the declared order. */
export type PhaseMap = readonly PhaseEntry[];

/** Why a `Workflow phases` value was refused, and which entry. */
export interface PhaseMapRefusal {
  /** The offending entry as written, trimmed; empty when the whole value is at fault. */
  entry: string;
  reason: string;
}

export type PhaseMapResult =
  | { ok: true; map: PhaseMap }
  | { ok: false; refusal: PhaseMapRefusal };

/** The map a repository gets when it declares no `Workflow phases` key. Each name is a {@link Phase}. */
export const DEFAULT_PHASE_MAP: readonly (PhaseEntry & { name: Phase })[] = [
  { name: 'Discovery', plan: [], story: [...StoryStatusSchema.options] },
  { name: 'Design', plan: ['draft', 'design'], story: [] },
  { name: 'Development', plan: ['approved'], story: [] },
  { name: 'Testing', plan: ['delivered'], story: [] },
  { name: 'Released', plan: ['released'], story: [] },
];

const refuse = (entry: string, reason: string): PhaseMapResult => ({ ok: false, refusal: { entry, reason } });

/**
 * Reads the `Workflow phases` value.
 *
 * Entries are separated by `;` and each is `<name> = <member>, <member>, …`. A member is
 * `plan:<state>` or `story:<status>`; `story:*` stands for every status. Blank entries are
 * ignored. A phase name holding a comma is refused. Any other malformed entry is refused,
 * naming the entry and the reason.
 *
 * @param value - the config value.
 * @returns the phases in declared order, or the first refusal.
 */
export const parsePhaseMap = (value: string): PhaseMapResult => {
  const entries = value.split(';').map((raw) => raw.trim()).filter((raw) => raw !== '');
  if (entries.length === 0) return refuse('', 'no phase is declared');

  const planOwner = new Map<string, string>();
  const storyOwner = new Map<string, string>();
  const names = new Set<string>();
  const map: PhaseEntry[] = [];

  for (const raw of entries) {
    const at = raw.indexOf('=');
    if (at < 0) return refuse(raw, 'missing "=" between the phase name and its members');
    const name = raw.slice(0, at).trim();
    if (!name) return refuse(raw, 'the phase name is empty');
    if (name.includes(',')) return refuse(raw, `the phase name "${name}" holds a comma, which separates members`);
    if (names.has(name)) return refuse(raw, `the phase "${name}" is declared twice`);
    names.add(name);
    const members = raw.slice(at + 1).split(',').map((member) => member.trim());
    if (members.every((member) => member === '')) return refuse(raw, 'the phase holds no member');

    const plan: DeclarablePlanState[] = [];
    const story: StoryStatus[] = [];
    for (const member of members) {
      if (member === '') return refuse(raw, 'a member is empty');
      const colon = member.indexOf(':');
      const kind = colon < 0 ? '' : member.slice(0, colon).trim();
      const word = colon < 0 ? '' : member.slice(colon + 1).trim();
      if (kind !== 'plan' && kind !== 'story') {
        if (kind.toLowerCase() === 'plan' || kind.toLowerCase() === 'story') {
          return refuse(raw, `member "${member}" has the prefix "${kind}", which is case-sensitive; use "plan:" or "story:"`);
        }
        return refuse(raw, `member "${member}" lacks a "plan:" or "story:" prefix`);
      }
      if (word === '') return refuse(raw, `member "${member}" names nothing after the prefix`);

      if (kind === 'plan') {
        if (WITHDRAWN_STATES.includes(word)) {
          return refuse(raw, `plan:${word} cannot be declared: it is the withdrawn status, which no phase holds`);
        }
        if (!DECLARABLE_PLAN_STATES.includes(word as DeclarablePlanState)) {
          return refuse(raw, `"${word}" is not a plan state (${DECLARABLE_PLAN_STATES.join(', ')})`);
        }
        const state = word as DeclarablePlanState;
        const owner = planOwner.get(state);
        if (owner !== undefined) return refuse(raw, `plan:${state} is held by both "${owner}" and "${name}"`);
        planOwner.set(state, name);
        plan.push(state);
        continue;
      }

      let statuses: readonly StoryStatus[];
      if (word === '*') {
        statuses = StoryStatusSchema.options;
      } else if ((StoryStatusSchema.options as readonly string[]).includes(word)) {
        statuses = [word as StoryStatus];
      } else {
        return refuse(raw, `"${word}" is not a story status (${StoryStatusSchema.options.join(', ')}, or *)`);
      }
      for (const status of statuses) {
        const owner = storyOwner.get(status);
        if (owner !== undefined) return refuse(raw, `story:${status} is held by both "${owner}" and "${name}"`);
        storyOwner.set(status, name);
        story.push(status);
      }
    }
    map.push({ name, plan, story });
  }
  return { ok: true, map };
};

/** What was read of one plan: its state word and whether every branch has landed. */
export interface PlanPhaseReadings {
  /** The plan file's state word, lowercased. */
  state: string;
  /** Whether the plan is deliverable. */
  deliverable?: boolean;
  /** Whether the plan file carries `Tracer: yes`. */
  tracer?: boolean;
}

/**
 * The plan states in which a tracer plan reads in the phase holding `plan:design`.
 *
 * A tracer plan in any other state reads in the phase holding that state, or in no phase.
 */
export const TRACER_DESIGN_STATES = ['draft', 'design', 'approved', 'delivered'] as const;

/**
 * The phase a plan reads in.
 *
 * A tracer plan in one of {@link TRACER_DESIGN_STATES} reads in the phase holding `plan:design`,
 * and in its state's own phase when no phase holds that. A tracer plan in any other state reads
 * in the phase holding that state, or in none. A deliverable plan reads in the phase holding
 * `plan:delivered`, and in its state's own phase when no phase holds that.
 *
 * @param map - the declared phases.
 * @param readings - the plan's state and deliverability.
 * @returns the phase name, or `null` where no phase holds the state.
 */
export const phaseOfPlan = (map: PhaseMap, readings: PlanPhaseReadings): string | null => {
  const holding = (state: string): string | null =>
    map.find((entry) => (entry.plan as readonly string[]).includes(state))?.name ?? null;
  if (readings.tracer && (TRACER_DESIGN_STATES as readonly string[]).includes(readings.state)) {
    const design = holding('design');
    if (design !== null) return design;
  }
  if (readings.deliverable) {
    const delivered = holding('delivered');
    if (delivered !== null) return delivered;
  }
  return holding(readings.state);
};

/**
 * The phase a story status reads in.
 *
 * @param map - the declared phases.
 * @param status - the story's status, from its frontmatter.
 * @returns the phase name, or `null` where no phase holds the status.
 */
export const phaseOfStory = (map: PhaseMap, status: StoryStatus): string | null =>
  map.find((entry) => entry.story.includes(status))?.name ?? null;

/**
 * The phases that hold at least one plan state.
 *
 * @param map - the declared phases.
 * @returns their names, in declared order.
 */
export const planPhases = (map: PhaseMap): string[] =>
  map.filter((entry) => entry.plan.length > 0).map((entry) => entry.name);

/**
 * Who leads a phase: a symbol and a word.
 *
 * Carried as both, never as colour alone — roughly one man in twelve
 * distinguishes red from green poorly, and the same page turns up in greyscale
 * screenshots. Colour may only repeat what these say.
 */
export interface PhaseLeadership {
  /** The symbol, shown beside the word rather than instead of it. */
  icon: string;
  /** Who leads the phase, as a word. */
  who: string;
}

/**
 * Who leads each phase.
 *
 * A fact about how a team works, so it belongs beside the phases rather than in
 * the view that draws them.
 */
export const PHASE_LEADERSHIP: Record<Phase, PhaseLeadership> = {
  Discovery: { icon: '👤', who: 'human-led' },
  Design: { icon: '👤', who: 'human-led' },
  Development: { icon: '🤖', who: 'agent-led' },
  Testing: { icon: '👤', who: 'human-led' },
  Released: { icon: '✓', who: 'done' },
};

/** One column of the plans board, as the declared map draws it. */
export interface PhaseColumn {
  name: string;
  /** The default phase's leadership; `null` for a name outside the five defaults. */
  leadership: PhaseLeadership | null;
  /** The default phase's own name as its accent; `'neutral'` for a name outside the five defaults. */
  accent: string;
  /** Whether the column shows the delivery checklist: the phase holding `plan:delivered`. */
  checklist: boolean;
  /** Whether the phase holds `plan:released` and no other plan state; the Planning tab hides it unless asked. */
  releasedOnly: boolean;
}

const hasOwn = (record: object, key: string): boolean => Object.prototype.hasOwnProperty.call(record, key);

/**
 * The accent a phase's colour class keys on.
 *
 * @param name - a phase name.
 * @returns the name itself for a default phase, `neutral` for any other.
 */
export const phaseAccent = (name: string): string => (hasOwn(PHASE_LEADERSHIP, name) ? name : 'neutral');

/**
 * The columns of the plans board.
 *
 * One column per phase holding a plan state, in declared order.
 *
 * @param map - the declared phases.
 * @returns the columns with their leadership, accent and checklist flag.
 */
export const phaseColumns = (map: PhaseMap): PhaseColumn[] =>
  map.filter((entry) => entry.plan.length > 0).map((entry) => {
    const isDefault = hasOwn(PHASE_LEADERSHIP, entry.name);
    return {
      name: entry.name,
      leadership: isDefault ? PHASE_LEADERSHIP[entry.name as keyof typeof PHASE_LEADERSHIP] : null,
      accent: phaseAccent(entry.name),
      checklist: entry.plan.includes('delivered'),
      releasedOnly: entry.plan.every((state) => state === 'released'),
    };
  });

/**
 * The columns the Planning tab shows.
 *
 * @param columns - any column list; a column without `releasedOnly` stays.
 * @param showReleased - whether the reader asked for the released-only columns.
 * @returns the columns, minus released-only ones unless `showReleased`.
 */
export const planningColumns = <T extends { releasedOnly?: boolean }>(columns: T[], showReleased: boolean): T[] =>
  showReleased ? columns : columns.filter((column) => column.releasedOnly !== true);

/**
 * Whether arriving at a plan must turn on the released-only columns first.
 *
 * @param columns - the board's columns, each with its cards.
 * @param slug - the plan arrived at, from *Show in board* or `?plan=`.
 * @returns true when the plan's card sits in a released-only column, which `planningColumns` hides by default.
 */
export const revealsReleased = <T extends { releasedOnly?: boolean; cards: readonly { slug: string }[] }>(
  columns: readonly T[],
  slug: string,
): boolean =>
  slug !== '' && columns.some((column) => column.releasedOnly === true && column.cards.some((card) => card.slug === slug));

/** The lifecycle workflows and the plan states each acts on, in the order a phase performs them. */
const WORKFLOW_ACTS_ON: readonly (readonly [WorkflowName, readonly DeclarablePlanState[]])[] = [
  ['approve', ['draft', 'design']],
  ['dispatch', ['approved']],
  ['implement', ['approved']],
  ['deliver', ['approved']],
  ['release', ['delivered']],
];

/**
 * The workflows each declared phase performs.
 *
 * A workflow belongs to the first declared phase holding a state it acts on. A workflow whose
 * states no phase holds belongs to none. The fleet's workflows act on agents and desks and
 * appear in no phase.
 *
 * @param map - the declared phases.
 * @returns the workflows per phase name, every declared phase present.
 */
export const phaseWorkflows = <N extends string>(
  map: readonly (PhaseEntry & { name: N })[],
): Record<N, readonly WorkflowName[]> => {
  const result = Object.fromEntries(map.map((entry): [N, WorkflowName[]] => [entry.name, []])) as Record<N, WorkflowName[]>;
  for (const [workflow, states] of WORKFLOW_ACTS_ON) {
    const owner = map.find((entry) => entry.plan.some((state) => states.includes(state)));
    if (owner) result[owner.name]!.push(workflow);
  }
  return result;
};
