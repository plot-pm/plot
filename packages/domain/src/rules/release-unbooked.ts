import { normalizeVersion } from '../entities/release.ts';
import type { Finding } from '../entities/finding.ts';
import type { ReleaseChangeset } from './release-prepare.ts';
import {
  releaseOwed,
  releaseScope,
  sprintCloseHold,
  sprintClosed,
  sprintHoldNames,
  type ReleaseScopePlan,
  type ReleaseScopeSprint,
  type ReleaseTagSlices,
} from './release-scope.ts';

/** The newest release tag, as read; `'none'` where the repository holds no release tag. */
export type ReleaseTagReading = { readonly tag: string; readonly date: string } | 'none' | 'unaskable';

/** What {@link releaseUnbooked} reads. Each read is `'unaskable'` where it failed. */
export interface ReleaseUnbookedReadings {
  /** The newest `vN.N.N` tag and its date as `YYYY-MM-DD`. */
  readonly tag: ReleaseTagReading;
  /** Every sprint file, active or closed. */
  readonly sprints: readonly ReleaseScopeSprint[] | 'unaskable';
  /** Every plan file. */
  readonly plans: readonly ReleaseScopePlan[] | 'unaskable';
  /** The changesets the tag's merge removed, with the plan each names. */
  readonly shipped: readonly ReleaseChangeset[] | 'unaskable';
  /**
   * The slice merges of each plan, read locally for the tag arm. `'unaskable'`
   * leaves the answer to the sprint and changeset arms and does not make it `'unaskable'`.
   */
  readonly tagSlices: ReleaseTagSlices;
}

/** A release whose finish is still owed. */
export interface ReleaseUnbooked {
  /** The release version, canonically `vN.N.N`. */
  readonly version: string;
  /** The slugs of the plans that still owe their `Released:` record. */
  readonly plans: readonly string[];
  /** The slug of a sprint of the release that is not closed, or `null`. */
  readonly sprintOpen: string | null;
  /**
   * The open sprint and what holds it open, where an unfinished Must plan or an unticked Must item with no plan does; `null` otherwise.
   * A finish books the owed plans and leaves this sprint open.
   */
  readonly sprintHeld: SprintHeld | null;
}

/** An open sprint that unfinished Must plans or unticked Must items hold open. */
export interface SprintHeld {
  /** The sprint's slug. */
  readonly slug: string;
  /** The labels {@link sprintHoldNames} gives: each unfinished Must plan's slug in sprint order, then each unticked Must item with no plan as `[<text>]`. */
  readonly musts: readonly string[];
}

/** The answer of {@link releaseUnbooked}. */
export type ReleaseUnbookedAnswer = ReleaseUnbooked | 'none' | 'unaskable';

/**
 * Names what the newest release still owes.
 *
 * The scope is {@link releaseScope}: every sprint whose `Release:` names the
 * tag's version, active or closed, every plan a removed changeset names,
 * whatever the plan's type, and every Delivered plan whose slices first
 * shipped in the tag. A plan is owed as {@link releaseOwed} decides: a
 * Delivered sprint plan whose tag reading places a slice after the tag or
 * outside it is not owed, and a sprint plan with no reading, or any sprint
 * plan where `tagSlices` is `'unaskable'`, is owed on membership. The open
 * sprint is held where {@link sprintCloseHold} names an unfinished Must plan
 * or an unticked Must item with no plan from that sprint's own scope, and
 * `sprintHeld.musts` names them through {@link sprintHoldNames}.
 *
 * @param readings - the newest tag, the sprints, the plans and the removed changesets.
 * @returns the version, the owed plans, an open sprint of the release and the Must plans that hold it;
 *   `'none'` where no release tag exists, or where no plan is owed and every
 *   sprint of the release is closed; `'unaskable'` where the tag, sprint,
 *   plan or changeset read failed.
 */
export const releaseUnbooked = (readings: ReleaseUnbookedReadings): ReleaseUnbookedAnswer => {
  const { tag, sprints, plans, shipped, tagSlices } = readings;
  if (tag === 'unaskable' || sprints === 'unaskable' || plans === 'unaskable' || shipped === 'unaskable') {
    return 'unaskable';
  }
  if (tag === 'none') return 'none';
  const version = normalizeVersion(tag.tag);
  const scope = releaseScope(version, tag.date, sprints, shipped, tagSlices, plans);
  const owed = releaseOwed(scope, plans);
  const open = scope.sprints.find((s) => !sprintClosed(s));
  if (owed.length === 0 && open === undefined) return 'none';
  const musts = open === undefined ? [] : sprintHoldNames(sprintCloseHold(open, plans));
  return {
    version,
    plans: owed,
    sprintOpen: open?.slug ?? null,
    sprintHeld: open === undefined || musts.length === 0 ? null : { slug: open.slug, musts },
  };
};

/** The branch slot of every `release unbooked` finding: one per repository, whatever the version. */
export const RELEASE_UNBOOKED_BRANCH = 'release';

/** The publishes and retractions that bring the channel in line with one reading. */
export interface ReleaseUnbookedDiff {
  readonly publish: readonly Finding[];
  readonly clear: readonly Finding[];
}

/**
 * The finding that carries one `releaseUnbooked` answer, and the change the channel needs.
 *
 * An owed release publishes `release unbooked` under the `ReleaseMonitor`,
 * with the version, the plans and the open sprint as evidence; a held finding
 * with the same evidence is not published again. `'none'` retracts a held
 * finding. `'unaskable'` publishes and retracts nothing.
 *
 * @param held - the findings the channel holds.
 * @param answer - the rule's answer.
 * @param now - the current time, ISO-8601.
 * @returns the publishes and the retractions.
 */
export const releaseUnbookedDiff = (
  held: readonly Finding[],
  answer: ReleaseUnbookedAnswer,
  now: string,
): ReleaseUnbookedDiff => {
  if (answer === 'unaskable') return { publish: [], clear: [] };
  const current = held.find(
    (f) => f.monitor === 'ReleaseMonitor' && f.branch === RELEASE_UNBOOKED_BRANCH && f.finding !== 'clear',
  );
  if (answer === 'none') {
    return current === undefined
      ? { publish: [], clear: [] }
      : {
          publish: [],
          clear: [
            {
              monitor: 'ReleaseMonitor',
              branch: RELEASE_UNBOOKED_BRANCH,
              worktree: '',
              finding: 'clear',
              since: now,
              evidence: `${current.finding} no longer holds`,
              measuredAt: now,
            },
          ],
        };
  }
  const evidence = releaseUnbookedEvidence(answer);
  if (current?.evidence === evidence) return { publish: [], clear: [] };
  return {
    publish: [
      {
        monitor: 'ReleaseMonitor',
        branch: RELEASE_UNBOOKED_BRANCH,
        worktree: '',
        finding: 'release unbooked',
        since: current?.since ?? now,
        evidence,
        measuredAt: now,
      },
    ],
    clear: [],
  };
};

/**
 * The evidence line of a `release unbooked` finding.
 *
 * @param answer - an owed release.
 * @returns `<version>: <n> plan(s) unbooked (<slugs>)`, with `; sprint <slug> open` where a sprint is open,
 *   or `; sprint <slug> held open by unfinished Must: <slugs>` where Must plans hold it.
 */
export const releaseUnbookedEvidence = (answer: ReleaseUnbooked): string =>
  `${answer.version}: ${answer.plans.length} plan(s) unbooked${answer.plans.length === 0 ? '' : ` (${answer.plans.join(', ')})`}${sprintEvidence(answer)}`;

const sprintEvidence = (answer: ReleaseUnbooked): string => {
  if (answer.sprintOpen === null) return '';
  if (answer.sprintHeld === null) return `; sprint ${answer.sprintOpen} open`;
  return `; sprint ${answer.sprintOpen} held open by unfinished Must: ${answer.sprintHeld.musts.join(', ')}`;
};

const EVIDENCE =
  /^(v\d+\.\d+\.\d+): (\d+) plan\(s\) unbooked(?: \(([^)]*)\))?(?:; sprint (\S+) (?:open|held open by unfinished Must: (.+)))?$/;

/**
 * Splits the held-Must list of an evidence line into its labels.
 *
 * @param list - the labels joined by `, `: plan slugs, and items as `[<text>]`, whose text may hold `, `.
 * @returns the labels in order; `null` where a label is empty or a bracket does not close before `, ` or the end.
 */
const holdLabelsOf = (list: string): string[] | null => {
  const labels: string[] = [];
  let rest = list;
  while (rest !== '') {
    const m = rest.startsWith('[') ? /^\[.*?\](?=, |$)/.exec(rest) : /^[^\s,[\]]+(?=, |$)/.exec(rest);
    if (m === null) return null;
    labels.push(m[0]);
    rest = rest.slice(m[0].length);
    if (rest.startsWith(', ')) {
      rest = rest.slice(2);
      if (rest === '') return null;
    }
  }
  return labels;
};

/**
 * Reads an owed release back from the evidence line of a `release unbooked` finding.
 *
 * @param evidence - the finding's evidence, as {@link releaseUnbookedEvidence} wrote it.
 * @returns the owed release, with `sprintHeld` where the line names held Must plans; `null` where the line does
 *   not have that form or its count does not match its slugs.
 */
export const releaseUnbookedOfEvidence = (evidence: string): ReleaseUnbooked | null => {
  const m = EVIDENCE.exec(evidence);
  if (m === null) return null;
  const plans = m[3] === undefined ? [] : m[3].split(', ');
  if (plans.length !== Number(m[2])) return null;
  const sprintOpen = m[4] ?? null;
  const musts = m[5] === undefined ? null : holdLabelsOf(m[5]);
  if (m[5] !== undefined && musts === null) return null;
  const sprintHeld = sprintOpen === null || musts === null ? null : { slug: sprintOpen, musts };
  return { version: m[1], plans, sprintOpen, sprintHeld };
};

/** Which reading the board's `unbooked` row comes from. */
export type ReleaseUnbookedSource = 'fleetd' | 'board';

/** The answer the board shows, with the reading it came from. */
export interface ReleaseUnbookedShown {
  readonly answer: ReleaseUnbookedAnswer;
  readonly source: ReleaseUnbookedSource;
}

/**
 * The `releaseUnbooked` answer the board shows.
 *
 * Where fleetd's heartbeat is live and the board holds the channel's findings,
 * the answer is fleetd's `release unbooked` finding: an owed release where the
 * finding is held and its evidence reads, `'unaskable'` where the evidence
 * does not read, and `'none'` where no such finding is held. Otherwise the
 * answer is the board's own reading.
 *
 * @param fleetdFindings - the channel's current findings while fleetd's heartbeat is live; `null` otherwise.
 * @param own - reads the rule's answer from this checkout; called only where `fleetdFindings` is `null`.
 * @returns the answer and its source.
 */
export const releaseUnbookedShown = (
  fleetdFindings: readonly Finding[] | null,
  own: () => ReleaseUnbookedAnswer,
): ReleaseUnbookedShown => {
  if (fleetdFindings === null) return { answer: own(), source: 'board' };
  const held = fleetdFindings.find(
    (f) => f.monitor === 'ReleaseMonitor' && f.branch === RELEASE_UNBOOKED_BRANCH && f.finding === 'release unbooked',
  );
  if (held === undefined) return { answer: 'none', source: 'fleetd' };
  return { answer: releaseUnbookedOfEvidence(held.evidence) ?? 'unaskable', source: 'fleetd' };
};
