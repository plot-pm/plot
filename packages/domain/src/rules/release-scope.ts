import { normalizeVersion } from '../entities/release.ts';
import { itemsFrom } from '../entities/sprint.ts';
import { groupChangesets, type ReleaseChangeset } from './release-prepare.ts';
import { releasePr, releaseTag, type ReleasePrRow, type ReleaseTagPrRow } from './release-tag.ts';

/**
 * The plan slug `plot-dispatch.sh` will use to find the plan file — the basename
 * with its `YYYY-MM-DD-` prefix and `.md` suffix stripped, the exact spelling
 * the `/api/dispatch` route already sends and `deriveSlices` writes into a row's
 * `plan`.
 */
export const planSlug = (file: string): string => {
  return file.replace(/^.*\//, '').replace(/^\d{4}-\d{2}-\d{2}-/, '').replace(/\.md$/, '');
};

/** The MoSCoW tier a sprint file lists a plan under. */
export type ScopeTier = 'must' | 'should' | 'could';

export const TIER_STRENGTH: Readonly<Record<ScopeTier, number>> = { must: 3, should: 2, could: 1 };

/**
 * The unstruck plan slugs under the Must, Should and Could headings of a sprint file, with each one's tier.
 *
 * @param content - the whole sprint file.
 * @returns each slug once, in file order, and a tier for every slug; a slug under two headings keeps the stronger tier.
 */
export const scopeItems = (content: string): { slugs: string[]; tiers: Record<string, ScopeTier> } => {
  const slugs: string[] = [];
  const tiers: Record<string, ScopeTier> = {};
  let tier: ScopeTier | null = null;
  for (const line of content.split('\n')) {
    if (/^#{2,3} /.test(line)) {
      const heading = line.match(/^#{2,3} (Must|Should|Could)\b/i)?.[1];
      tier = heading === undefined ? null : (heading.toLowerCase() as ScopeTier);
      continue;
    }
    if (tier === null) continue;
    const slug = line.match(/^- \[[ x]\] \[([a-z0-9][a-z0-9-]*)\]/)?.[1];
    if (slug === undefined) continue;
    if (!slugs.includes(slug)) slugs.push(slug);
    const held = tiers[slug];
    if (held === undefined || TIER_STRENGTH[tier] > TIER_STRENGTH[held]) tiers[slug] = tier;
  }
  return { slugs, tiers };
};

/**
 * The unstruck plan slugs under the Must, Should and Could headings of a sprint file.
 *
 * @param content - the whole sprint file.
 * @returns each slug once, in file order.
 */
export const scopeSlugs = (content: string): string[] => scopeItems(content).slugs;

/**
 * The plan slugs that shipped changesets name outside the sprint's scope.
 *
 * Splits through {@link groupChangesets}, so the sprint/outside decision has one home.
 *
 * @param shipped - the changesets the release merge removed.
 * @param slugs - the sprint scope's plan slugs.
 * @returns each named slug once, in changeset order; changesets naming no plan add none.
 */
export const namedOutsideScope = (shipped: readonly ReleaseChangeset[], slugs: readonly string[]): string[] => {
  const outside = new Set(groupChangesets(shipped, slugs).outside);
  const named: string[] = [];
  for (const c of shipped) {
    if (c.plan === '' || !outside.has(c.file)) continue;
    const slug = planSlug(c.plan);
    if (!named.includes(slug)) named.push(slug);
  }
  return named;
};

/** A sprint file as the release scope reads it, active or closed. */
export interface ReleaseScopeSprint {
  /** The sprint's slug. */
  readonly slug: string;
  /** The `State:` (or legacy `Phase:`) value as the file spells it. */
  readonly state: string;
  /** The `Start:` date as the file states it, or `''`. */
  readonly start: string;
  /** The `Release:` field as the file spells it, or `''`. */
  readonly release: string;
  /** The unstruck plan slugs of the sprint, as {@link scopeItems} reads them. */
  readonly slugs: readonly string[];
  /** The tier of each slug in `slugs`, as {@link scopeItems} reads it. */
  readonly tiers: Readonly<Record<string, ScopeTier>>;
  /**
   * The unticked items under Must, Should and Could that name no plan, in file
   * order, as {@link scopeOpenItems} reads them; empty where the sprint has none.
   */
  readonly openItems: readonly ScopeOpenItem[];
}

/** An unticked sprint item that names no plan. */
export interface ScopeOpenItem {
  /** The tier the item sits under. */
  readonly tier: ScopeTier;
  /** The sprint's wording of the item, without a trailing `<!-- … -->` comment. */
  readonly text: string;
}

/**
 * The unticked items under the Must, Should and Could headings of a sprint file that name no plan.
 *
 * Reads the file through `itemsFrom`, so a line with no plan has one parser.
 *
 * @param content - the whole sprint file.
 * @returns each item with its tier and its text, in file order; a ticked item and a Deferred item are left out.
 */
export const scopeOpenItems = (content: string): ScopeOpenItem[] =>
  itemsFrom(content).flatMap((item) =>
    item.plan !== '' || item.checked || item.tier === 'deferred'
      ? []
      : [{ tier: item.tier, text: item.text.replace(/\s*<!--.*-->\s*$/, '').trim() }],
  );

/** A plan file as the release scope reads it. */
export interface ReleaseScopePlan {
  /** The plan's slug. */
  readonly slug: string;
  /** The plan file's path, relative to the repository root; `''` where the file is absent or unreadable. */
  readonly file: string;
  /** The plan's `State:`, lower case. */
  readonly phase: string;
  /** The `Released:` record as written, or `''`. */
  readonly releasedRecord: string;
}

/** One plan's slice merges, as the tag arm reads them. */
export interface ReleaseTagPlanReading {
  /**
   * One row per PR reference the plan's slice lines name, read through
   * `branchClaims` and joined with the branch's deferral; a branch whose lines
   * name neither a PR nor a commit has one `reference: null` row, and a branch
   * that names a commit and no PR has none.
   */
  readonly references: readonly ReleasePrRow[];
  /**
   * One row per non-deferred local PR and per non-deferred commit the slice
   * lines name in this repository. A PR's `mergeCommit` and `mergedAt` come
   * from its merge subject and are `''` where no merge subject names it; a
   * commit row carries `number: 0` and the commit itself.
   */
  readonly merges: readonly ReleaseTagPrRow[];
  /** Whether a non-deferred slice line names a commit in another repository. */
  readonly foreignCommit: boolean;
}

/**
 * The tag reading: per plan slug, the slice merges the tag arm reads.
 * `'unaskable'` where the read failed; a plan absent from the map has no
 * reading and the tag arm neither books it nor names it.
 */
export type ReleaseTagSlices = ReadonlyMap<string, ReleaseTagPlanReading> | 'unaskable';

/** Why the tag arm did not book a plan with a slice in the tag. */
export type ReleaseTagSkip = 'not-delivered' | 'slice-after-tag' | 'no-merge-subject' | 'slice-foreign' | 'already-released';

/** A plan the tag arm considered and did not book. */
export interface ReleaseTagSkipped {
  readonly slug: string;
  readonly reason: ReleaseTagSkip;
}

/** Why the sprint arm holds back a Delivered sprint plan: a slice of it did not first ship in this tag. */
export type ReleaseSprintHold = 'slice-after-tag' | 'outside';

/** A Delivered sprint plan the sprint arm holds back. */
export interface ReleaseSprintHeld {
  readonly slug: string;
  readonly reason: ReleaseSprintHold;
}

/** The plans and sprints one release owes. */
export interface ReleaseScope<S extends ReleaseScopeSprint> {
  /** The sprints of the release, in the order given. */
  readonly sprints: readonly S[];
  /** The unstruck plan slugs of those sprints, each once, in sprint order. */
  readonly sprintSlugs: readonly string[];
  /** The plan slugs a removed changeset names outside {@link sprintSlugs}, each once; empty where `shipped` is `'unaskable'`. */
  readonly named: readonly string[];
  /**
   * The Delivered plans with no `Released:` record whose every non-deferred
   * slice first shipped in this version's tag, outside {@link sprintSlugs}
   * and {@link named}, in plan order; empty where the tag reading is `'unaskable'`.
   */
  readonly tagged: readonly string[];
  /** The plans the tag arm considered and did not book, outside {@link sprintSlugs} and {@link named}, in plan order. */
  readonly tagSkipped: readonly ReleaseTagSkipped[];
  /**
   * The Delivered sprint plans with no `Released:` record whose tag reading
   * is `slice-after-tag` or `outside`, in sprint order; {@link releaseOwed}
   * leaves them out. Empty where the tag reading is `'unaskable'`.
   */
  readonly sprintHeldBack: readonly ReleaseSprintHeld[];
  /**
   * The Delivered sprint plans with no `Released:` record whose tag reading is
   * `no-merge-subject` or `slice-foreign`, or holds no non-deferred slice row,
   * in sprint order; they are owed on sprint membership.
   */
  readonly sprintUnproven: readonly string[];
}

/** What the tag arm reads from one plan's slice merges alone. */
type TagVerdict = 'in-tag' | 'slice-after-tag' | 'no-merge-subject' | 'slice-foreign' | 'outside';

/**
 * What one plan's slice merges say about one tag.
 *
 * `in-tag` where {@link releasePr} names local PRs or the plan names local
 * commits only, every row has a merge commit, {@link releaseTag} resolves to
 * `wanted` and every row's tags contain `wanted`. `no-merge-subject` where a
 * non-deferred branch names no PR or commit, or a PR has no merge subject.
 * `slice-foreign` where a non-deferred slice names a PR or commit in another
 * repository. `outside` where no row first shipped in `wanted` and no other
 * answer holds; `slice-after-tag` where one did and the plan is not `in-tag`.
 *
 * @param reading - the plan's slice merges.
 * @param wanted - the release tag, `vN.N.N`.
 * @returns the verdict, and whether a row first shipped in `wanted`.
 */
export const tagVerdict = (reading: ReleaseTagPlanReading, wanted: string): { verdict: TagVerdict; touches: boolean } => {
  const touches = reading.merges.some((row) => row.mergeCommit !== '' && row.containingTags[0] === wanted);
  const shipped = reading.references.filter((row) => !row.deferred);
  if (shipped.some((row) => row.reference === null)) return { verdict: 'no-merge-subject', touches };
  if (reading.foreignCommit || releasePr(reading.references).outcome === 'all-foreign' || shipped.some((row) => row.reference!.repo !== '')) {
    return { verdict: 'slice-foreign', touches };
  }
  if (reading.merges.some((row) => row.mergeCommit === '')) return { verdict: 'no-merge-subject', touches };
  if (!touches) return { verdict: 'outside', touches };
  const resolved = releaseTag({ prs: reading.merges, wantedVersion: wanted });
  const all = reading.merges.every((row) => row.containingTags.includes(wanted));
  return { verdict: resolved.outcome === 'resolved' && all ? 'in-tag' : 'slice-after-tag', touches };
};

/**
 * The tag arm: the plans the tag reading books, and the candidates it does not.
 *
 * A plan is a candidate where a row first shipped in `version`'s tag, or where
 * it reads Delivered with no `Released:` record and its verdict is
 * `no-merge-subject` or `slice-foreign`. A candidate is booked where it reads
 * Delivered with no record and its verdict is `in-tag`; otherwise it carries
 * `already-released`, `not-delivered` or its verdict, in that order. Plans in
 * `taken` are left out.
 *
 * @param version - the release version, `vN.N.N`.
 * @param slices - the tag reading.
 * @param plans - every plan file read, in plan order.
 * @param taken - the slugs the sprint and changeset arms already hold.
 * @returns the booked slugs and the skipped candidates.
 */
const tagArm = (
  version: string,
  slices: ReleaseTagSlices,
  plans: readonly ReleaseScopePlan[],
  taken: ReadonlySet<string>,
): Pick<ReleaseScope<ReleaseScopeSprint>, 'tagged' | 'tagSkipped'> => {
  if (slices === 'unaskable') return { tagged: [], tagSkipped: [] };
  const tagged: string[] = [];
  const tagSkipped: ReleaseTagSkipped[] = [];
  for (const plan of plans) {
    const reading = slices.get(plan.slug);
    if (reading === undefined || plan.file === '' || taken.has(plan.slug) || tagged.includes(plan.slug)) continue;
    const { verdict, touches } = tagVerdict(reading, version);
    const owed = plan.phase === 'delivered' && plan.releasedRecord.trim() === '';
    const unproven = verdict === 'no-merge-subject' || verdict === 'slice-foreign';
    if (!touches && !(owed && unproven)) continue;
    if (owed && verdict === 'in-tag') {
      tagged.push(plan.slug);
      continue;
    }
    // An owed plan reaches this line only with a verdict other than `in-tag`
    // (booked above) and `outside` (`outside` means no touch, and an untouched
    // owed plan passes the candidate test only with an unproven verdict).
    const reason: ReleaseTagSkip =
      plan.releasedRecord.trim() !== '' || plan.phase === 'released'
        ? 'already-released'
        : plan.phase !== 'delivered'
          ? 'not-delivered'
          : (verdict as Exclude<TagVerdict, 'in-tag' | 'outside'>);
    tagSkipped.push({ slug: plan.slug, reason });
  }
  return { tagged, tagSkipped };
};

/**
 * Whether a tag reading holds no non-deferred slice: no non-deferred PR
 * reference, no merge or commit row, and no commit in another repository.
 *
 * @param reading - the plan's slice merges.
 * @returns true where the reading has nothing for {@link tagVerdict} to place.
 */
const noShippedSlice = (reading: ReleaseTagPlanReading): boolean =>
  !reading.foreignCommit && reading.merges.length === 0 && reading.references.every((row) => row.deferred);

/**
 * The sprint arm's tag check: which Delivered sprint plans the tag holds back,
 * and which it books unproven.
 *
 * Reads each sprint slug whose plan has a file, reads Delivered and holds no
 * `Released:` record, and has a reading in `slices`. A reading with no
 * non-deferred slice is unproven. Otherwise {@link tagVerdict} decides:
 * `in-tag` books, `no-merge-subject` and `slice-foreign` are unproven, and
 * `slice-after-tag` and `outside` are held back. A slug with no plan, no
 * reading, or another phase or a record is in neither list.
 *
 * @param version - the release version, `vN.N.N`.
 * @param slices - the tag reading; `'unaskable'` answers two empty lists.
 * @param plans - every plan file read.
 * @param sprintSlugs - the sprint scope's plan slugs.
 * @returns the held-back plans with their reason and the unproven slugs, both in sprint order.
 */
const sprintArm = (
  version: string,
  slices: ReleaseTagSlices,
  plans: readonly ReleaseScopePlan[],
  sprintSlugs: readonly string[],
): Pick<ReleaseScope<ReleaseScopeSprint>, 'sprintHeldBack' | 'sprintUnproven'> => {
  if (slices === 'unaskable') return { sprintHeldBack: [], sprintUnproven: [] };
  const bySlug = new Map(plans.map((p) => [p.slug, p]));
  const sprintHeldBack: ReleaseSprintHeld[] = [];
  const sprintUnproven: string[] = [];
  for (const slug of sprintSlugs) {
    const plan = bySlug.get(slug);
    const reading = slices.get(slug);
    if (plan === undefined || reading === undefined || plan.file === '') continue;
    if (plan.phase !== 'delivered' || plan.releasedRecord.trim() !== '') continue;
    if (noShippedSlice(reading)) {
      sprintUnproven.push(slug);
      continue;
    }
    const { verdict } = tagVerdict(reading, version);
    if (verdict === 'no-merge-subject' || verdict === 'slice-foreign') sprintUnproven.push(slug);
    else if (verdict !== 'in-tag') sprintHeldBack.push({ slug, reason: verdict });
  }
  return { sprintHeldBack, sprintUnproven };
};

/**
 * Whether a sprint's `State:` reads closed.
 *
 * @param sprint - the sprint.
 * @returns true for `Closed` in any case.
 */
export const sprintClosed = (sprint: Pick<ReleaseScopeSprint, 'state'>): boolean =>
  sprint.state.trim().toLowerCase() === 'closed';

/**
 * The sprints and plans one release names.
 *
 * The sprints are every sprint whose `Release:` names `version`, active or
 * closed, each with its scope slugs and their tiers. Where no sprint names it, an open sprint with an empty `Release:`
 * whose `Start:` is empty or no later than `tagDate` is the release's sprint.
 * The named plans are the plans a removed changeset names outside those
 * sprints, through {@link namedOutsideScope}. The tagged plans are the
 * Delivered plans the tag reading places wholly in `version`'s tag, outside
 * both: see {@link tagVerdict}. Each Delivered sprint plan with no
 * `Released:` record and a reading in `slices` goes through the sprint arm:
 * `slice-after-tag` and `outside` hold it back in `sprintHeldBack`;
 * `no-merge-subject`, `slice-foreign` and a reading with no non-deferred slice
 * name it in `sprintUnproven`; `in-tag` names it in neither. A sprint plan
 * with no reading, and every sprint plan where `slices` is `'unaskable'`, is
 * in neither list.
 *
 * @param version - the release version, canonically `vN.N.N`.
 * @param tagDate - the tag's date as `YYYY-MM-DD`, or `''` where unknown; an unknown date admits every open unnamed sprint.
 * @param sprints - every sprint file, active or closed.
 * @param shipped - the changesets the release merge removed, or `'unaskable'`.
 * @param slices - the tag reading, or `'unaskable'`.
 * @param plans - every plan file read, in plan order.
 * @returns the scope.
 */
export const releaseScope = <S extends ReleaseScopeSprint>(
  version: string,
  tagDate: string,
  sprints: readonly S[],
  shipped: readonly ReleaseChangeset[] | 'unaskable',
  slices: ReleaseTagSlices,
  plans: readonly ReleaseScopePlan[],
): ReleaseScope<S> => {
  const naming = sprints.filter((s) => s.release.trim() !== '' && normalizeVersion(s.release) === version);
  const day = tagDate.slice(0, 10);
  const inScope =
    naming.length > 0
      ? naming
      : sprints.filter(
          (s) => s.release.trim() === '' && !sprintClosed(s) && (day === '' || s.start.trim() === '' || s.start.trim() <= day),
        );
  const sprintSlugs: string[] = [];
  for (const s of inScope) for (const slug of s.slugs) if (!sprintSlugs.includes(slug)) sprintSlugs.push(slug);
  const named = shipped === 'unaskable' ? [] : namedOutsideScope(shipped, sprintSlugs);
  return {
    sprints: inScope,
    sprintSlugs,
    named,
    ...tagArm(version, slices, plans, new Set([...sprintSlugs, ...named])),
    ...sprintArm(version, slices, plans, sprintSlugs),
  };
};

/**
 * Whether the release still owes a plan its `Released:` record.
 *
 * A sprint plan is owed where it reads Delivered or Released and holds no
 * record. A plan only a changeset or the tag arm names is owed where it reads
 * Delivered and holds no record. A plan with no file is never owed, and a
 * sprint plan in any other phase is not owed; {@link sprintCloseHold} reads the
 * unfinished Must ones. This answer does not read the tag: {@link releaseOwed}
 * also leaves out a Delivered sprint plan the scope's `sprintHeldBack` names.
 *
 * @param plan - the plan, or `undefined` where no plan file has its slug.
 * @param inSprint - whether a sprint of the release names it.
 * @returns true where booking it is still owed.
 */
export const releaseOwes = (plan: ReleaseScopePlan | undefined, inSprint: boolean): boolean =>
  plan !== undefined &&
  plan.file !== '' &&
  plan.releasedRecord.trim() === '' &&
  (plan.phase === 'delivered' || (inSprint && plan.phase === 'released'));

/**
 * Whether a plan's `Released:` record names a version.
 *
 * Reads the record's `<date>, <version>` shape: the version is the first token
 * after the first comma, and the two spellings compare through
 * `normalizeVersion`, so `1.2.3` and `v1.2.3` name the same version.
 *
 * @param record - the `Released:` record as written, or `''`.
 * @param version - the version, with or without its `v` prefix.
 * @returns true where the record's version is `version`; false for an empty record, a record with no version, or an empty `version`.
 */
export const releasedRecordNames = (record: string, version: string): boolean => {
  const recorded = record.match(/^[^,]*,\s*([^\s,;]+)/)?.[1] ?? '';
  return recorded !== '' && normalizeVersion(recorded) === normalizeVersion(version);
};

/**
 * The slugs of the plans a release still owes, in scope order.
 *
 * A sprint plan is owed where {@link releaseOwes} owes it and `sprintHeldBack`
 * does not name it.
 *
 * @param scope - the release's scope.
 * @param plans - every plan file read.
 * @returns the owed slugs, sprint plans first, then changeset plans, then tagged plans, each once.
 */
export const releaseOwed = (
  scope: Pick<ReleaseScope<ReleaseScopeSprint>, 'sprintSlugs' | 'named' | 'tagged' | 'sprintHeldBack'>,
  plans: readonly ReleaseScopePlan[],
): string[] => {
  const bySlug = new Map(plans.map((p) => [p.slug, p]));
  const heldBack = new Set(scope.sprintHeldBack.map((h) => h.slug));
  return [
    ...scope.sprintSlugs.filter((slug) => !heldBack.has(slug) && releaseOwes(bySlug.get(slug), true)),
    ...scope.named.filter((slug) => releaseOwes(bySlug.get(slug), false)),
    ...scope.tagged.filter((slug) => releaseOwes(bySlug.get(slug), false)),
  ];
};

/**
 * Whether a sprint plan is unfinished: it has no plan file, or its phase is not
 * `delivered`, `released`, `superseded` or `rejected`.
 *
 * @param plan - the plan, or `undefined` where no plan file has its slug.
 * @returns true where the plan is unfinished.
 */
export const sprintPlanUnfinished = (plan: ReleaseScopePlan | undefined): boolean =>
  plan === undefined ||
  plan.file === '' ||
  !['delivered', 'released', 'superseded', 'rejected'].includes(plan.phase);

/** What keeps an open sprint from closing at a release finish. */
export interface SprintCloseHold {
  /** The slugs of the sprint's unfinished Must plans, in sprint order. */
  readonly plans: readonly string[];
  /** The text of each unticked Must item that names no plan, in file order. */
  readonly items: readonly string[];
}

/**
 * The Must plans and Must items that keep an open sprint from closing at a release finish.
 *
 * Reads the sprint's own `slugs`, `tiers` and `openItems` only, never another sprint's.
 * An unticked Should or Could item holds nothing, and a ticked item is not in `openItems`.
 *
 * @param open - the open sprint the finish would close.
 * @param plans - every plan file read.
 * @returns the slugs of the sprint's unfinished Must plans and the text of its unticked Must items with no plan;
 *   the sprint is held where either list is non-empty.
 */
export const sprintCloseHold = (
  open: Pick<ReleaseScopeSprint, 'slugs' | 'tiers' | 'openItems'>,
  plans: readonly ReleaseScopePlan[],
): SprintCloseHold => {
  const bySlug = new Map(plans.map((p) => [p.slug, p]));
  return {
    plans: open.slugs.filter((slug) => open.tiers[slug] === 'must' && sprintPlanUnfinished(bySlug.get(slug))),
    items: open.openItems.filter((item) => item.tier === 'must').map((item) => item.text),
  };
};

/**
 * Whether a {@link SprintCloseHold} holds the sprint open.
 *
 * @param hold - the hold.
 * @returns true where it names a Must plan or a Must item.
 */
export const sprintHeld = (hold: SprintCloseHold): boolean => hold.plans.length > 0 || hold.items.length > 0;

/**
 * The labels of what holds a sprint open.
 *
 * @param hold - the hold.
 * @returns each plan slug, then each item as `[<text>]`, the label the release gate gives an item with no plan.
 */
export const sprintHoldNames = (hold: SprintCloseHold): string[] => [
  ...hold.plans,
  ...hold.items.map((text) => `[${text}]`),
];

/**
 * A field of a sprint file's `## Status` section, as the file spells it.
 *
 * @param content - the whole sprint file.
 * @param names - the field's names; the first one the section holds answers.
 * @returns the trimmed value, or `''` where the section holds none of them.
 */
export const sprintStatusField = (content: string, names: readonly string[]): string => {
  const body = content.match(/## Status\s*\n([\s\S]*?)(?=\n## |$)/)?.[1] ?? '';
  for (const name of names) {
    const value = body.match(new RegExp(`^- \\*\\*${name}:\\*\\*\\s*(.*)$`, 'm'))?.[1];
    if (value !== undefined) return value.trim();
  }
  return '';
};

/**
 * Reads one sprint file for the release scope.
 *
 * @param file - the sprint file's path; its slug is the file name without `.md` and without a leading `YYYY-Www-`.
 * @param content - the whole sprint file.
 * @returns the slug, the `State:` (or legacy `Phase:`), the `Start:`, the `Release:`, the scope slugs and their tiers,
 *   and the unticked items with no plan through {@link scopeOpenItems}.
 */
export const releaseScopeSprintOf = (file: string, content: string): ReleaseScopeSprint => ({
  slug: file.slice(file.lastIndexOf('/') + 1).replace(/\.md$/, '').replace(/^\d{4}-W\d{2}-/, ''),
  state: sprintStatusField(content, ['State', 'Phase']),
  start: sprintStatusField(content, ['Start']),
  release: sprintStatusField(content, ['Release']),
  ...scopeItems(content),
  openItems: scopeOpenItems(content),
});
