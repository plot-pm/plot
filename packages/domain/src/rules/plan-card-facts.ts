import { PlanStateSchema } from '../entities/card-facts.js';
import type {
  Action,
  ActionKind,
  CardFacts,
  CardPrFact,
  CostReading,
  Known,
  Reason,
  Ref,
  SuccessorFact,
  VerificationReading,
} from '../entities/card-facts.js';
import { resolvePerson, type PersonDirectory } from '../entities/person.js';
import { declaredPerson } from './plan-owner.js';
import type { SprintState } from '../entities/sprint.js';
import type { StoryStatus } from '../entities/story.js';
import { approvalArm } from './approval-arm.js';
import type { CardControls } from './card-controls.js';
import { personCause } from './person-cause.js';
import { shapeRefusal, type ApproveShape } from './shape-refusal.js';
import { PlanTypeSchema, type PlanStatus } from './phase.js';
import { successorName, successorReference } from './supersede-successor.js';
import { refutedBadgeKind } from './verification-record.js';
import type { UnrecordedSlicePr } from './unrecorded-slice-prs.js';

/** A branch of the plan, and the pull request the host reports for it. */
export interface PlanSliceBranch {
  /** The branch name. */
  branch: string;
  /** The PR number for the branch, or `null` where none is known. */
  pr: number | null;
}

/** What `planCardFacts` reads of the plan's slices. */
export interface PlanSlicesReading {
  /** How many slices the plan names. */
  total: number;
  /** How many slices the pulse reports complete; `null` where no pulse covers the plan or none was counted. */
  complete: number | null;
  /** How many open branches sit in an eligible slice; `null` where no pulse covers the plan. */
  eligible: number | null;
  /** The unmerged branches of the earliest incomplete slice, in plan order. */
  waitsOn: readonly PlanSliceBranch[];
}

/** A story the plan names, as the board read it. */
export interface PlanStoryReading {
  slug: string;
  /** The story's title; its slug where no story file exists. */
  title: string;
  /** The story's status; `null` where no story file exists. */
  status: StoryStatus | null;
  archived: boolean;
}

/** A sprint the plan names, as the board read it. */
export interface PlanSprintReading {
  slug: string;
  /** The sprint's title; its slug where no sprint file exists. */
  title: string;
  /** The sprint's state; `null` where no sprint file exists. */
  state: SprintState | null;
  /** The sprint's `Release:`, verbatim; `null` where it names none. */
  release: string | null;
}

/** The plan's dated records, verbatim; `''` where the plan has none. */
export interface PlanRecordsReading {
  designRaw: string;
  approvedRaw: string;
  startedRaw: string;
  deliveredRaw: string;
  releasedRaw: string;
  supersededRaw: string;
}

/** What `planCardFacts` reads of a plan's shape, from the tree the plan was read from. */
export interface PlanShapeGateReading {
  /** The `Shape gates` level and, where the gates are on, the plan's shape reading. */
  shape: ApproveShape;
  /** The plan's declared review channel; `NONE` for a plan that recorded none. */
  review: string;
  /** Every branch the plan names, in the parser's order. */
  branches: readonly string[];
}

/** What `planCardFacts` reads of one plan. */
export interface PlanCardFactsReadings {
  /** The plan's slug. */
  slug: string;
  /** The plan's title, verbatim. */
  title: string;
  /** The plan file's repository-relative path. */
  path: string;
  /** The plan's `Type:` word as the parser reports it; `''` where none is stated. */
  type: string;
  /** The plan's `Assignee:` value, comma-separated where it names several; `''` where none is stated. */
  assignee: string;
  /** The plan's `State:` as the file writes it, lowercased; `''` where it could not be read. */
  state: string;
  /** The tracker keys the plan answers, without `#`. */
  issues: readonly string[];
  /** The plan's dated records. */
  records: PlanRecordsReading;
  /** The plan's measured status. */
  status: PlanStatus;
  /** The plan's capability set from `cardControls`. */
  controls: CardControls;
  /** Whether the plan's status is `deliverable` or `proven`. */
  deliverable: boolean;
  /** The recorded interrogation rounds; `null` where none is recorded. */
  rounds: number | null;
  /** The plan's slices; `null` where the plan names none. */
  slices: PlanSlicesReading | null;
  /** The spike branch; `null` where the plan names no spike. */
  spike: PlanSliceBranch | null;
  /** The plan's pull requests with their build readings. */
  prs: Known<readonly CardPrFact[]>;
  /**
   * Each slice's pull request from `unrecordedSlicePrs`; absent or `null` where
   * the board read no PR rows, which leaves `progress.slicePrs` off the facts.
   * The facts keep the branch, number and `recorded`, and drop the url.
   */
  slicePrs?: readonly UnrecordedSlicePr[] | null;
  /** The verification of a Delivered plan; `null` for any other plan. */
  verification: VerificationReading | null;
  /** What the plan's slices cost; `null` where the plan names no branch. */
  cost: Known<CostReading> | null;
  /** The plan's story; `null` where the plan names none. */
  story: Known<PlanStoryReading> | null;
  /** The plan's sprint; `null` where the plan names none. */
  sprint: Known<PlanSprintReading> | null;
  /** Whether the plan exists only in the board's working tree. */
  notPushed: boolean;
  /**
   * The `owner/repo` of the `Plan source` config key's repository, where the
   * board read this plan from that clone; absent for a plan of this repository.
   * It names where the plan lives, not the board's read provenance.
   */
  planningRepo?: string;
  /**
   * The plan's shape reading; absent or `null` where the board took none: a
   * plan outside Draft and Design, or a failed read. Either leaves Approve as
   * the controls set it.
   */
  shapeGate?: PlanShapeGateReading | null;
  /**
   * The git author of the commit that added the plan file; `{ value: '' }`
   * where no commit added it, `{ unknown: 'failed' }` where the author read
   * failed, and absent where the board took no reading, which reads as `''`.
   */
  gitAuthor?: Known<string>;
}

/** The plan states whose card falls back to the plan's declared git author. */
const AUTHORED: ReadonlySet<string> = new Set(['draft', 'design', 'approved', 'delivered']);

const DATE = /\b\d{4}-\d{2}-\d{2}\b/g;

/** The newest `YYYY-MM-DD` in any of the records, or `''`. */
const newestDate = (raws: readonly string[]): string =>
  raws.flatMap((raw) => raw.match(DATE) ?? []).reduce((a, b) => (b > a ? b : a), '');

/** A `Started:` record's value: its ISO date, then the person who took the work up. */
const STARTED = /^\s*(\d{4}-\d{2}-\d{2})\s*,\s*`?([^,`]+)`?/;

/**
 * The person and date on the newest `Started:` record; on equal dates the
 * later line wins.
 *
 * @param startedRaw - the plan's `Started:` values, one per line.
 * @returns the person as the record spells them and the record's date, or
 *   `null` where no record names both.
 */
const newestStart = (startedRaw: string): { who: string; at: string } | null =>
  startedRaw.split('\n').reduce<{ who: string; at: string } | null>((newest, line) => {
    const match = line.match(STARTED);
    if (match === null) return newest;
    const start = { at: match[1] as string, who: (match[2] as string).trim() };
    return newest === null || start.at >= newest.at ? start : newest;
  }, null);

/** The successor a `Superseded:` record names between backticks after `by`. */
const SUPERSEDED_BY = /\bby\s+`([^`]*)`/;

/**
 * The successor a plan's `Superseded:` record names.
 *
 * The record reads `<date>, by \`<name>\``, with ` (unverified)` after a
 * successor in another repository. The name is read through
 * `successorReference`; a record whose name does not parse is shown verbatim.
 *
 * @param supersededRaw - the plan's `Superseded:` value, verbatim.
 * @returns the successor, or `null` where the plan has no `Superseded:` record.
 */
const successorOf = (supersededRaw: string): SuccessorFact | null => {
  const record = supersededRaw.trim();
  if (record === '') return null;
  const named = SUPERSEDED_BY.exec(record);
  const reference = named === null ? 'unparsed' : successorReference(named[1] as string);
  return {
    id: reference === 'unparsed' ? record : successorName(reference),
    unverified: /\(unverified\)/.test(record.slice(named === null ? 0 : named.index + named[0].length)),
  };
};

const enabled = (action: ActionKind): Action => ({ action, enabled: true, reason: null });
const disabled = (action: ActionKind, reason: Reason): Action => ({ action, enabled: false, reason });

const sliceRef = (plan: string, branch: PlanSliceBranch): Ref => ({
  kind: 'slice', plan, branch: branch.branch, pr: branch.pr,
});

/** Lifts a known single reading into a known list of refs. */
const knownList = <T>(reading: Known<T> | null, toRef: (value: T) => Ref): Known<Ref[]> => {
  if (reading === null) return { value: [] };
  if ('unknown' in reading) return { unknown: reading.unknown };
  return { value: [toRef(reading.value)] };
};

/**
 * The plan's Start work action, or `null` where the plan cannot be dispatched.
 *
 * Enabled where the plan names no slices (the dispatcher decides those) or the
 * pulse reports an eligible branch; disabled with `awaiting-fleet-scan` where no
 * pulse covers the plan, and with `nothing-eligible` where none is eligible.
 */
const startWork = (readings: PlanCardFactsReadings): Action | null => {
  if (!readings.controls.dispatch) return null;
  const slices = readings.slices;
  if (slices === null) return enabled('start-work');
  if (slices.eligible === null) return disabled('start-work', { kind: 'awaiting-fleet-scan' });
  if (slices.eligible === 0) {
    return disabled('start-work', {
      kind: 'nothing-eligible', waitsOn: slices.waitsOn.map((b) => sliceRef(readings.slug, b)),
    });
  }
  return enabled('start-work');
};

/** The plan states the shape gates read. */
const SHAPE_READ: ReadonlySet<string> = new Set(['draft', 'design']);

/**
 * Why the plan's shape stops an approval, asked as `approve` asks it.
 *
 * `shapeRefusal` answers first, so a refusal wins over a person. Otherwise
 * `shape-person` holds where `approvalArm` answers `person` and `personCause`
 * answers `shape-disagree` or `shape-o`.
 *
 * @param readings - the plan's readings; `shapeGate` carries the shape.
 * @returns `shape-refused` with `approve`'s refusal, the slug and the
 *   unrecognised `Shape gates` word;
 *   `shape-person` with the cause, both letters and the slug; `null` for a
 *   plan outside Draft and Design, for no shape reading, and for a shape that
 *   stops nothing.
 */
export const shapeApproveReason = (readings: PlanCardFactsReadings): Reason | null => {
  const gate = readings.shapeGate;
  const phase = readings.state.trim().toLowerCase();
  if (gate === undefined || gate === null || !SHAPE_READ.has(phase)) return null;
  const refused = shapeRefusal(readings.slug, gate.shape, gate.branches);
  if (refused !== undefined) {
    const value = gate.shape.gates === 'unrecognised' ? gate.shape.word : null;
    return { kind: 'shape-refused', refusal: refused.reason, slug: readings.slug, value };
  }
  const shape = gate.shape;
  if (shape.gates === 'off' || shape.gates === 'unrecognised') return null;
  const plan = { phase, review: gate.review };
  if (approvalArm(plan, shape) !== 'person') return null;
  const cause = personCause(plan, shape);
  if (cause !== 'shape-disagree' && cause !== 'shape-o') return null;
  const { author, juror } = shape.reading;
  return {
    kind: 'shape-person',
    cause,
    author: author === 'NONE' || author === 'UNKNOWN' ? null : author,
    juror: juror.juror === 'letter' ? juror.letter : null,
    slug: readings.slug,
  };
};

/** The plan states a supersession can leave. */
const SUPERSEDABLE: ReadonlySet<string> = new Set(['draft', 'design', 'approved']);

/**
 * The plan's Supersede action.
 *
 * Enabled for a Draft, Design or Approved plan. Disabled for every other state
 * with the `plan-state` reason, which names the state, or `null` where the
 * state is not one `PlanStateSchema` holds.
 *
 * @param state - the plan's `State:` as the parser reports it.
 * @returns the action, which a card always shows.
 */
export const supersedeAction = (state: string): Action => {
  const word = state.trim().toLowerCase();
  if (SUPERSEDABLE.has(word)) return enabled('supersede');
  const known = PlanStateSchema.safeParse(word);
  return disabled('supersede', { kind: 'plan-state', state: known.success ? known.data : null });
};

/**
 * Whether a disabled secondary stays on the card. One the plan's own state
 * disables (`nothing-eligible`) is left out; one the board cannot answer yet
 * (`awaiting-fleet-scan`) stays, disabled, with its reason.
 */
const keepsSecondary = (action: Action): boolean =>
  action.reason === null || action.reason.kind === 'awaiting-fleet-scan';

/**
 * The plan's actions: at most one primary, then the secondaries in the order
 * Start work, Deliver, Interrogate, Supersede. A secondary the plan's own state
 * disables is left out, except Supersede, which every plan card shows, disabled
 * with its reason outside Draft, Design and Approved. One the board cannot
 * answer yet stays disabled with its reason;
 * `withActionAvailability` later marks one the board refuses.
 *
 * The primary is the first that holds of: Approve spike; Approve (or Confirm
 * slices) while the plan is under review, disabled with the reason from
 * {@link shapeApproveReason} where the plan's shape stops the approval; Approve disabled with `awaits-spike`
 * while a Design plan waits on its spike; Start work while the plan is ready to
 * start; Deliver while the plan is deliverable.
 */
const nextOf = (readings: PlanCardFactsReadings): CardFacts['next'] => {
  const { controls } = readings;
  const start = startWork(readings);
  const shapeReason = controls.approve ? shapeApproveReason(readings) : null;
  const approveAs = (action: ActionKind): Action =>
    shapeReason === null ? enabled(action) : disabled(action, shapeReason);
  let primary: Action | null = null;
  const secondary: Action[] = [];
  if (controls.approveSpike) {
    primary = enabled('approve-spike');
    // A merged spike with no `Spike approved:` record offers both: approve the
    // spike alone, or confirm the slices and approve the plan.
    if (controls.approve) secondary.push(approveAs(controls.confirmSlices ? 'confirm-slices' : 'approve'));
  } else if (controls.approve) primary = approveAs(controls.confirmSlices ? 'confirm-slices' : 'approve');
  else if (controls.interrogate && controls.spikeState !== null && readings.spike !== null) {
    primary = disabled('approve', { kind: 'awaits-spike', spike: sliceRef(readings.slug, readings.spike) });
  } else if (start !== null && controls.readyToStart) primary = start;

  if (start !== null && start !== primary && keepsSecondary(start)) secondary.push(start);
  if (readings.deliverable) {
    if (primary === null) primary = enabled('deliver');
    else secondary.push(enabled('deliver'));
  }
  if (controls.interrogate) secondary.push(enabled('interrogate'));
  secondary.push(supersedeAction(readings.state));
  return { primary, secondary };
};

/**
 * What is true about one plan, as its card shows it.
 *
 * The assignees are the plan's `Assignee:` names, resolved through `People`;
 * where it names none, the person on its newest `Started:` record; where
 * neither exists and the plan is Draft, Design, Approved or Delivered, the
 * `gitAuthor` where {@link declaredPerson} declares it, with `assignedFrom`
 * `authored`. That fallback reads `{ unknown: 'failed' }` where the author
 * read failed. A Released, Rejected or Superseded plan, a plan whose state
 * could not be read, and an undeclared author name nobody. The approver is
 * never an assignee: approval grants no ownership. `progress.state` is the plan's `State:`,
 * `unknown` where it could not be read. `ownership.since` is the
 * newest dated record (`transitioned`), else the plan file's date prefix
 * (`opened`). `identity.key` is the plan's first issue key, and `lineage.tickets`
 * holds every key the plan names, each a ticket ref with no lane: the plan card
 * reads the plan's `Issue:` field, not the tickets. `progress.successor` is the
 * plan the `Superseded:` record names, `unverified` where the record says so,
 * and `null` where the plan has no such record.
 *
 * @param readings - the plan's fields, controls and readings, as the board build holds them.
 * @param directory - the declared `People` spellings; `{}` where none is declared.
 * @returns the plan's card facts.
 */
export const planCardFacts = (readings: PlanCardFactsReadings, directory: PersonDirectory = {}): CardFacts => {
  const type = PlanTypeSchema.safeParse(readings.type.trim().toLowerCase());
  const { records } = readings;
  const assigned = readings.assignee.split(',').map((name) => name.trim()).filter((name) => name !== '')
    .map((name) => resolvePerson(name, directory).handle);
  // No `Assignee:` line: whoever took the work up on the newest `Started:` record.
  const started = assigned.length === 0 ? newestStart(records.startedRaw) : null;
  const state = PlanStateSchema.safeParse(readings.state.trim().toLowerCase());
  const gitAuthor = readings.gitAuthor ?? { value: '' };
  const authorFallback = assigned.length === 0 && started === null && state.success && AUTHORED.has(state.data);
  const author = authorFallback && 'value' in gitAuthor ? declaredPerson(gitAuthor.value, directory) : '';
  const assignees: CardFacts['ownership']['assignees'] = authorFallback && 'unknown' in gitAuthor
    ? { unknown: gitAuthor.unknown }
    : { value: started !== null ? [resolvePerson(started.who, directory).handle] : author !== '' ? [author] : assigned };
  const assignedFrom: CardFacts['ownership']['assignedFrom'] = assigned.length > 0
    ? { source: 'assigned' }
    : started !== null ? { source: 'started', at: started.at } : author !== '' ? { source: 'authored' } : null;
  const transitioned = newestDate([
    records.designRaw, records.approvedRaw, records.startedRaw, records.deliveredRaw, records.releasedRaw,
    records.supersededRaw,
  ]);
  const opened = readings.path.slice(readings.path.lastIndexOf('/') + 1).match(/^\d{4}-\d{2}-\d{2}/)?.[0] ?? '';
  const since: CardFacts['ownership']['since'] = transitioned !== ''
    ? { at: transitioned, event: 'transitioned' }
    : opened !== '' ? { at: opened, event: 'opened' } : null;
  const underReview = readings.controls.roundsBadge;
  return {
    identity: {
      kind: 'plan',
      id: readings.slug,
      key: readings.issues[0] ?? null,
      title: readings.title,
      summary: null,
      type: type.success ? type.data : null,
      opens: { kind: 'plan', slug: readings.slug, key: readings.issues[0] ?? null, title: readings.title, status: readings.status },
      alerts: readings.notPushed ? [{ kind: 'not-pushed', commits: null }] : [],
    },
    lineage: {
      tickets: { value: readings.issues.map((key): Ref => ({ kind: 'ticket', key, title: key, lane: null })) },
      stories: knownList(readings.story, (s) => ({ kind: 'story', ...s })),
      plans: { value: [] },
      sprints: knownList(readings.sprint, (s) => ({ kind: 'sprint', ...s })),
    },
    progress: {
      state: state.success ? { value: { kind: 'plan', state: state.data } } : { unknown: 'failed' },
      work: readings.slices === null
        ? null
        : {
          unit: 'slices',
          done: readings.slices.complete === null ? { unknown: 'unasked' } : { value: readings.slices.complete },
          total: readings.slices.total,
        },
      prs: 'unknown' in readings.prs ? { unknown: readings.prs.unknown } : { value: [...readings.prs.value] },
      ...(readings.slicePrs === undefined || readings.slicePrs === null ? {} : { slicePrs: readings.slicePrs.map(({ branch, number, recorded }) => ({ branch, number, recorded })) }),
      design: underReview || readings.controls.spikeState !== null
        ? {
          rounds: underReview ? readings.rounds : null,
          spike: readings.controls.spikeState,
          spikeUnlicensed: readings.controls.spikeUnlicensed,
        }
        : null,
      verification: readings.verification === null
        ? null
        : { ...readings.verification, badge: refutedBadgeKind(readings.verification.state, readings.verification.refuted) },
      successor: successorOf(records.supersededRaw),
      cost: readings.cost ?? { value: { tokens: null, measured: 0, absent: 0, unreadable: 0, fromRuns: 0, slices: 0 } },
    },
    next: nextOf(readings),
    ownership: {
      assignees,
      assignedFrom,
      since,
      source: { path: readings.path },
      ...(typeof readings.planningRepo === 'string' && readings.planningRepo !== '' ? { planningRepo: readings.planningRepo } : {}),
    },
  };
};

/** Which board-wide capability each action needs. */
export type ActionAvailability = Partial<Record<ActionKind, boolean>>;

/**
 * The facts with every action this board will not run marked so.
 *
 * An enabled action, primary or secondary, whose capability reads `false`
 * becomes disabled with `action-unavailable` and stays on the card: the board's
 * configuration refuses it, and the card says so. An action already disabled
 * keeps its own reason, and an action the map does not name is left as it is.
 *
 * @param facts - a card's facts.
 * @param available - whether this board runs each action.
 * @returns the facts with `next` adjusted; the input is not changed.
 */
export const withActionAvailability = (facts: CardFacts, available: ActionAvailability): CardFacts => {
  const mark = (a: Action): Action =>
    a.enabled && available[a.action] === false
      ? disabled(a.action, { kind: 'action-unavailable', action: a.action })
      : a;
  return {
    ...facts,
    next: {
      primary: facts.next.primary === null ? null : mark(facts.next.primary),
      secondary: facts.next.secondary.map(mark),
    },
  };
};
