import { normalizeVersion } from '../entities/release.ts';
import type { SprintState } from '../entities/sprint.ts';
import { isRefusal, setSprintState } from '../transitions/sprint.ts';
import {
  releaseOwed,
  releaseOwes,
  releaseScope,
  sprintClosed,
  sprintCloseHold,
  sprintHeld,
  sprintHoldNames,
  sprintPlanUnfinished,
  type ReleaseScopePlan,
  type ReleaseScopeSprint,
  type ReleaseTagSlices,
} from '../rules/release-scope.ts';
import type { ReleaseChangeset } from '../rules/release-prepare.ts';
import { type Caller, type Outcome, decide, refuse } from './decision.ts';

/**
 * Why `releaseFinish` refused. Each refusal writes nothing.
 *
 * `already-released` is the safe answer to a second run: no scope plan still
 * owes its `Released:` record and no sprint closes, either because every sprint
 * of the release is closed or because an unfinished Must plan or an unticked
 * Must item holds the open one.
 * `sprint-ambiguous` names every open sprint of the release when there is more
 * than one. `sprint-unclosable` carries the sprint transition's own refusal.
 * `shipped-unread` answers a release whose changesets could not be read while
 * no sprint is in scope, so nothing can say whether a plan is still owed.
 */
export type ReleaseFinishRefusal =
  | 'unattended'
  | 'tag-absent'
  | 'sprint-ambiguous'
  | 'sprint-unclosable'
  | 'shipped-unread'
  | 'already-released';

/** One plan file, as the finish reads it. */
export interface ScopePlan extends ReleaseScopePlan {
  /** The plan's type. Every type is booked, `docs` and `infra` included. */
  readonly type: string;
}

/** A sprint file, active or closed. */
export interface FinishSprint extends ReleaseScopeSprint {
  /** The sprint file's path, relative to the repository root. */
  readonly file: string;
  /** The active index entry that names the file, relative to the repository root; `''` where the active index names none. */
  readonly link: string;
}

/** What `releaseFinish` reads. */
export interface ReleaseFinishReadings {
  /** Who is asking; neither an unattended caller nor fleetd finishes a release. */
  readonly caller: Caller;
  /** The version read from the freshly fetched default branch's `package.json`. */
  readonly version: string;
  /** Whether the tag for that version exists after the bounded wait. */
  readonly tagExists: boolean;
  /** The tag's date as `YYYY-MM-DD`, or `''` where unread; see {@link releaseScope}. */
  readonly tagDate: string;
  /** Every plan file the entry could read; an unreadable one carries `file: ''`. */
  readonly plans: readonly ScopePlan[];
  /**
   * The changesets the release merge removed, with the plan each names. `'unaskable'` where
   * they could not be read; an empty list is an answer, not a failed read.
   */
  readonly shipped: readonly ReleaseChangeset[] | 'unaskable';
  /** Every sprint file, active or closed. */
  readonly sprints: readonly FinishSprint[];
  /** The slice merges of each plan, read locally for the tag arm, or `'unaskable'` where the read failed. */
  readonly tagSlices: ReleaseTagSlices;
}

/** What the finish was asked to record. */
export interface ReleaseFinishInput {
  /** The date to record, ISO-8601. */
  readonly on: string;
}

/** The close of a sprint, as the sprint transition decided it. */
export interface FinishSprintClose {
  /** The sprint's slug. */
  readonly slug: string;
  /** The sprint file to write `State: Closed` and `Actual End:` into. */
  readonly file: string;
  /** The active index entry the same commit removes; `''` where the active index names none. */
  readonly link: string;
  /** The date the transition records as `Actual End:`. */
  readonly actualEnd: string;
}

/** What a passing finish reports beyond its writes. */
export interface ReleaseFinishDetail {
  /** The version, canonically spelled. */
  readonly version: string;
  /** The slugs this run books as Released. */
  readonly booked: readonly string[];
  /** The sprint this run closes, or `null` where none closes. */
  readonly closeSprint: FinishSprintClose | null;
  /**
   * Lines naming each booked plan with its source (`sprint`, `sprint, unproven by the tag`,
   * `changeset`, `tag`), and what the finish did not book: unfinished sprint plans with their
   * tier and phase, Delivered sprint plans the tag holds back with their reason, named plans
   * that are not Delivered, tag candidates with their reason, Delivered plans outside every
   * source, an open sprint that names another version while no sprint is in scope, an open
   * sprint an unfinished Must plan or an unticked Must item holds, `shipped-unread` and `range-unread`.
   */
  readonly notes: readonly string[];
}

/**
 * Decides what finishing a merged release writes.
 *
 * The scope is {@link releaseScope} over every sprint file: each sprint whose
 * `Release:` names the version, active or closed, and each plan a shipped
 * changeset names, and each Delivered plan the tag arm places wholly in the
 * version's tag. Refuses `unattended` first, then `tag-absent`, then
 * `sprint-ambiguous` when more than one open sprint is in scope. A sprint plan
 * with no file, or in a phase other than `delivered`, `released`, `superseded`
 * or `rejected`, is unfinished: it is named in `notes` with its tier and phase
 * and is not booked. Each unticked sprint item that names no plan, of any tier,
 * is named in the same note as `[<text>] (<tier>, no plan, unticked)`. Where no sprint is in scope, the scope is
 * the plans the shipped changesets name, no sprint closes, and each open sprint
 * that names another `Release:` is named in `notes` and left open. A closed
 * sprint stays closed. The one open sprint in scope stays open where
 * {@link sprintCloseHold} names an unfinished Must plan or an unticked Must
 * item with no plan of its own, and a note names them through
 * {@link sprintHoldNames}; an unticked Should or Could item holds nothing; otherwise it goes through `setSprintState` to `Closed`, and that
 * refusal stops the finish as `sprint-unclosable`. The plans
 * booked are {@link releaseOwed}'s. A named plan that is not Delivered or has
 * no file, and a Delivered plan nothing in scope names, is named in `notes`;
 * none of them refuses. A Delivered sprint plan that {@link releaseScope}
 * holds back as `slice-after-tag` or `outside` is not booked and is named in
 * `notes` with its reason; one it names unproven is booked with the source
 * `sprint, unproven by the tag`. `shipped` of `'unaskable'` books the sprint scope only
 * and adds a `shipped-unread` note; `tagSlices` of `'unaskable'` books the
 * sprint and changeset scope and adds a `range-unread` note. When nothing remains to book and no sprint
 * closes, refuses `shipped-unread` where `shipped` is `'unaskable'` and no
 * sprint is in scope, and `already-released` otherwise, whose detail names each held Must plan as
 * `<slug> (phase <phase>)` and each held Must item as `[<text>] (no plan, unticked)`, or the held-back sprint plans where there are any. Otherwise one commit and one push book
 * every owed plan, and the commit names the sprint file and its active index
 * entry when the sprint closes in it.
 *
 * @param readings - the caller, the version, the tag, the plans, the changesets and the sprints.
 * @param input - the date to record.
 * @returns a decision naming every write, or the first refusal.
 */
export const releaseFinish = (
  readings: ReleaseFinishReadings,
  input: ReleaseFinishInput,
): Outcome<ReleaseFinishDetail, ReleaseFinishRefusal> => {
  const no = (reason: ReleaseFinishRefusal, detail: string) => refuse('release-finish', reason, detail);
  if (readings.caller === 'unattended' || readings.caller === 'fleetd') {
    return no('unattended', 'a release needs a person. An unattended caller does not finish one, and fleetd gets no exception here.');
  }
  const version = normalizeVersion(readings.version);
  if (!readings.tagExists) {
    return no('tag-absent', `tag ${version} does not exist yet. Nothing is written; run the finish again once publish has tagged it.`);
  }
  const scope = releaseScope(version, readings.tagDate, readings.sprints, readings.shipped, readings.tagSlices, readings.plans);
  const openInScope = scope.sprints.filter((s) => !sprintClosed(s));
  if (openInScope.length > 1) {
    const named = openInScope.map((s) => s.link || s.file).join(', ');
    return no('sprint-ambiguous', `${openInScope.length} open sprints name ${version}: ${named}. Close all but one with /plot-sprint, then run the finish again. Nothing is written.`);
  }
  const bySlug = new Map(readings.plans.map((p) => [p.slug, p]));
  const stateOf = (slug: string): string => {
    const p = bySlug.get(slug);
    return p === undefined || p.file === '' ? 'no plan file' : `phase ${p.phase}`;
  };
  const notes: string[] = [];
  for (const s of scope.sprints) {
    const unfinished = s.slugs
      .filter((slug) => sprintPlanUnfinished(bySlug.get(slug)))
      .map((slug) => `${slug} (${s.tiers[slug] ?? 'no tier'}, ${stateOf(slug)})`);
    const items = s.openItems.map((item) => `[${item.text}] (${item.tier}, no plan, unticked)`);
    if (unfinished.length + items.length === 0) continue;
    notes.push(`not booked, unfinished in sprint ${s.slug}: ${[...unfinished, ...items].join(', ')}`);
  }
  if (scope.sprints.length === 0) {
    for (const s of readings.sprints) {
      if (sprintClosed(s) || s.release.trim() === '') continue;
      notes.push(`open sprint ${s.slug} names ${s.release.trim()}; left open`);
    }
  }
  if (readings.shipped === 'unaskable') {
    notes.push('shipped-unread: the release merge\'s changesets could not be read, so only the sprint scope is booked.');
  } else {
    const skipped = scope.named
      .filter((slug) => !releaseOwes(bySlug.get(slug), false))
      .flatMap((slug) => {
        const p = bySlug.get(slug);
        if (p === undefined || p.file === '') return [`${slug} (no plan file)`];
        return p.phase === 'delivered' ? [] : [`${slug} (phase ${p.phase})`];
      });
    if (skipped.length > 0) notes.push(`named by a shipped changeset and not booked: ${skipped.join(', ')}.`);
  }
  if (readings.tagSlices === 'unaskable') {
    notes.push('range-unread: the tag\'s slice merges could not be read, so only the sprint and changeset scope is booked');
  } else if (scope.tagSkipped.length > 0) {
    notes.push(`in the tag and not booked: ${scope.tagSkipped.map((s) => `${s.slug} (${s.reason})`).join(', ')}.`);
  }
  const heldBack = scope.sprintHeldBack.map((h) => `${h.slug} (${h.reason})`).join(', ');
  if (heldBack !== '') notes.push(`in the sprint and not in the tag: ${heldBack}.`);
  const owed = releaseOwed(scope, readings.plans);
  const inScope = new Set([...scope.sprintSlugs, ...scope.named, ...scope.tagged, ...scope.tagSkipped.map((s) => s.slug)]);
  const unbooked = readings.plans
    .filter((p) => p.file !== '' && p.phase === 'delivered' && p.releasedRecord.trim() === '' && !inScope.has(p.slug))
    .map((p) => p.slug);
  if (unbooked.length > 0) notes.push(`Delivered outside the sprint, named by no shipped changeset, not in the tag, not booked: ${unbooked.join(', ')}.`);
  const sprintSet = new Set(scope.sprintSlugs);
  const namedSet = new Set(scope.named);
  const unprovenSet = new Set(scope.sprintUnproven);
  const source = (slug: string): string =>
    sprintSet.has(slug) ? (unprovenSet.has(slug) ? 'sprint, unproven by the tag' : 'sprint') : namedSet.has(slug) ? 'changeset' : 'tag';
  if (owed.length > 0) notes.unshift(`booked: ${owed.map((slug) => `${slug} (${source(slug)})`).join(', ')}.`);
  const pending = owed.map((slug) => bySlug.get(slug)!);
  const open = openInScope[0] ?? null;
  const hold = open === null ? null : sprintCloseHold(open, readings.plans);
  const holding = hold !== null && sprintHeld(hold);
  const holdCount = hold === null ? 0 : hold.plans.length + hold.items.length;
  if (open !== null && hold !== null && holding) {
    notes.push(`sprint ${open.slug} left open: ${holdCount} Must item(s) unfinished: ${sprintHoldNames(hold).join(', ')}; close it with /plot-sprint close`);
  }
  let closeSprint: FinishSprintClose | null = null;
  if (open !== null && !holding) {
    const closed = setSprintState(
      {
        slug: open.slug,
        title: open.slug,
        // The file's word, unparsed: `setSprintState` refuses one that is not a state.
        state: open.state.trim() as SprintState,
        start: open.start,
        // A move to `Closed` reads the state and the start date and nothing else.
        plannedEnd: '',
        actualEnd: null,
        release: '',
        goal: '',
        items: [],
      },
      { to: 'Closed', on: input.on },
    );
    if (isRefusal(closed)) {
      return no('sprint-unclosable', `${closed.reason}: ${closed.detail} Nothing is written.`);
    }
    closeSprint = { slug: open.slug, file: open.file, link: open.link, actualEnd: String(closed.actualEnd) };
  }
  if (pending.length === 0 && closeSprint === null) {
    if (readings.shipped === 'unaskable' && scope.sprints.length === 0) {
      return no('shipped-unread', `no sprint names ${version} and the release merge's changesets could not be read, so nothing says which plans ${version} owes. Nothing is written; run the finish again once the changesets can be read.`);
    }
    if (open !== null && hold !== null && holding) {
      const named = [
        ...hold.plans.map((slug) => `${slug} (${stateOf(slug)})`),
        ...hold.items.map((text) => `[${text}] (no plan, unticked)`),
      ].join(', ');
      return no('already-released', `nothing remains to book for ${version}; sprint ${open.slug} stays open: ${holdCount} Must item(s) unfinished: ${named}. Nothing is written.`);
    }
    if (heldBack !== '') {
      return no('already-released', `nothing remains to book for ${version}; in the sprint and not in the tag: ${heldBack}. Nothing is written.`);
    }
    return no('already-released', `every scope plan holds its Released record for ${version} and the sprint is closed. Nothing is written.`);
  }
  const writes = pending.flatMap((p) => [
    { kind: 'plan-phase' as const, file: p.file, phase: 'Released' as const },
    { kind: 'plan-record' as const, file: p.file, field: 'Released' as const, value: `${input.on}, ${version}` },
  ]);
  const paths = [...pending.map((p) => p.file), ...(closeSprint === null ? [] : [closeSprint.file, closeSprint.link])];
  return decide(
    'release-finish',
    [
      ...writes,
      { kind: 'commit', message: `plot: record ${version}`, paths },
      { kind: 'push', branch: `plot/release-${version}`, onto: 'default' },
    ],
    { version, booked: pending.map((p) => p.slug), closeSprint, notes },
  );
};
