import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { compareField, describingAs, type Disagreement, type Sides } from './compare.ts';
import { listSprintSlugs, readSprintRelease, type Estate, type SprintRow } from './production.ts';

/**
 * DO THE THREE READERS AGREE ABOUT WHICH LINES ARE ITEMS, AND AT WHICH TIER?
 *
 * One sprint file format, three parsers. `sprint-score.corpus.test.ts` compares
 * the reading one level DOWN — what status an item has once it is an item. This
 * asks the question before it: is this line an item at all?
 *
 * | Reader | File | A bare `- [ ] task` |
 * |---|---|---|
 * | `emit_tier` | `plot-sprint-release.sh:230` | an item |
 * | `itemsFrom` | `entry/sprint-transition.ts` | an item, since 2026-09-25 |
 * | `parseSprintMembers` | `server/board.ts` | an item, since 2026-09-25 |
 *
 * Until 2026-09-25 the two TypeScript readers required a `[slug]` link after
 * the checkbox, so a bare item was two open Musts to the release gate and no
 * Must at all to the commit gate — one file, opposite answers, and no test
 * pairing them. `docs/shell-and-domain.md` is the contract: duplication is
 * allowed and UNDECLARED duplication is not, and *"what makes it safe is not
 * that one side is authoritative, it is that a test says they agree."*
 *
 * NEITHER SIDE IS AUTHORITATIVE HERE EITHER. On a disagreement the branch
 * stops, the finding names the population and its lines, and a person decides
 * which reader is wrong. Adjusting either side to make this pass is the one
 * move the contract forbids.
 *
 * WHAT IS COMPARED, AND WHY THE TEXT IS NOT. The question is *which lines are
 * items, at which tier* — so the comparison is the item SEQUENCE per sprint:
 * position, tier and checkbox, before any dedup. The item's text is excluded
 * because the shell's copy of it is lossy, which this file measured rather than
 * assumed; the slug is compared separately, so the one population that parts on
 * it is reported rather than hidden. All three limits are documented with their
 * counts at the foot of this file, so each is a stated limit and not a silence.
 */

const ROOT = new URL('../../..', import.meta.url).pathname.replace(/\/$/, '');
const estate: Estate = { root: ROOT };

/** The pair: two implementations of one reading, so neither is "production". */
const SIDES: Sides = { left: 'shell', right: 'typescript' };
const report = describingAs(SIDES);

/** The tiers `plot-sprint-release.sh` reports. `### Deferred` is not among them. */
const TIERS = ['must', 'should', 'could'] as const;
type Tier = (typeof TIERS)[number];

/**
 * One line a reader called an item.
 *
 * IDENTIFIED BY POSITION, not by text or slug. Both of those are things the
 * readers can legitimately differ on — and do, in the two populations named at
 * the foot of this file — so keying on either would fold a disagreement about a
 * FIELD into a disagreement about the row's IDENTITY, and the report would say
 * a line is missing from one side when both sides read it.
 */
interface ItemLine {
  /** The sprint's slug. */
  sprint: string;
  /** Its 0-based position among that sprint's items, in file order. */
  ordinal: number;
  /** The tier the reader assigned it. */
  tier: Tier;
  /** Whether the checkbox is ticked. */
  checked: boolean;
  /** The `[slug]` reference, or `''` where the line names none. */
  slug: string;
  /** The item's wording, for the report. Lossy on the shell side — see below. */
  text: string;
}

/**
 * The TypeScript readers' rule, replicated here from their own source.
 *
 * A DELIBERATE THIRD COPY, and the layering rule is why. `@plot-pm/domain` must
 * not import `@plot-pm/board` — the dependency points inward, and the board
 * depends on the domain. So the board-side regex is restated, and
 * `packages/board/test/unit/sprint-item-readers.test.ts` asserts the two
 * shipped readers still answer what this copy answers, which is what keeps it
 * honest. A copy nothing checks would let the pair part silently, which is the
 * very failure this file exists to catch.
 *
 * **A REFERENCE IS A PLAN SLUG, STRUCK OR NOT**, since 2026-09-29: the bracket
 * was `[^\]]+` and now matches the shell's own shape. Editing THIS COPY ALONE
 * turns the file green and leaves the board's reading unchanged, which is why
 * the fixture test below drives the shipped readers instead.
 */
const MEMBER_LINE = /^- \[( |x)\] (?:(?:~~)?\[([a-z0-9][a-z0-9-]*)\]\s*)?(.*)$/;

const TIER_HEADINGS: ReadonlyArray<readonly [RegExp, Tier]> = [
  [/^### Must Have\b/, 'must'],
  [/^### Should Have\b/, 'should'],
  [/^### Could Have\b/, 'could'],
];

/**
 * Every line the TypeScript readers call an item, in file order.
 *
 * BEFORE DEDUP. Both readers dedupe by slug and the shell does not, so a
 * deduped comparison would disagree on the two files that list a slug twice —
 * a disagreement about membership, not about what an item is.
 */
const tsItems = (sprint: string, content: string): ItemLine[] => {
  const out: ItemLine[] = [];
  let tier: Tier | null = null;
  for (const line of content.split('\n')) {
    if (line.startsWith('### ') || line.startsWith('## ')) {
      tier = TIER_HEADINGS.find(([re]) => re.test(line))?.[1] ?? null;
      continue;
    }
    if (!tier) continue;
    const m = line.match(MEMBER_LINE);
    if (!m) continue;
    out.push({
      sprint,
      ordinal: out.length,
      tier,
      checked: m[1] === 'x',
      slug: (m[2] ?? '').trim(),
      text: (m[3] ?? '').trim(),
    });
  }
  return out;
};

/**
 * Every item the shell reported, in the order it reported them.
 *
 * THE TIER ORDER IS THE FILE ORDER. `emit_tier` is asked Must, then Should,
 * then Could, and a sprint file is written in that order — so concatenating the
 * three arrays reproduces the sequence `tsItems` reads top-down. A sprint whose
 * sections ran out of order would part here, and that would itself be a finding
 * worth having.
 */
const shellItems = (row: SprintRow): ItemLine[] => {
  const out: ItemLine[] = [];
  for (const tier of TIERS) {
    for (const item of row[tier]) {
      out.push({
        sprint: row.sprint,
        ordinal: out.length,
        tier,
        checked: item.checked,
        slug: item.slug,
        text: item.text,
      });
    }
  }
  return out;
};

/** The subject a disagreement names: one item, findable by a person. */
const subjectOf = (it: ItemLine): string =>
  `${it.sprint} :: item ${it.ordinal} (${it.tier}) ${it.slug !== '' ? `[${it.slug}]` : it.text.slice(0, 60)}`;

const shellSide: ItemLine[] = [];
const tsSide: ItemLine[] = [];
let sprints: string[] = [];

beforeAll(() => {
  sprints = listSprintSlugs(estate);
  for (const slug of sprints) {
    const row = readSprintRelease(estate, slug);
    if (!row) continue;
    shellSide.push(...shellItems(row));
    tsSide.push(...tsItems(row.sprint, readFileSync(join(ROOT, row.file), 'utf8')));
  }
});

describe('the three sprint-item readers agree about what an item is', () => {
  it('reads a corpus worth comparing', () => {
    // A GUARD, NOT A MEASUREMENT. If the estate ever reads as empty this file
    // would pass by comparing nothing — the failure mode every corpus test has
    // to close, because silence and agreement look identical. Measured
    // 2026-09-25: 14 sprints, 197 items.
    expect(sprints.length).toBeGreaterThan(0);
    expect(shellSide.length).toBeGreaterThan(20);
  });

  it('counts the same items in each sprint', () => {
    // THE HEADLINE. This is the number the bug moved: a sprint of bare Musts
    // read as 2 items to the shell and 0 to both TypeScript readers.
    const countBy = (rows: ItemLine[]): Map<string, number> => {
      const m = new Map<string, number>();
      for (const it of rows) m.set(it.sprint, (m.get(it.sprint) ?? 0) + 1);
      return m;
    };
    const shellCounts = countBy(shellSide);
    const tsCounts = countBy(tsSide);
    const found: Disagreement[] = [];
    for (const sprint of new Set([...shellCounts.keys(), ...tsCounts.keys()])) {
      compareField(found, sprint, 'item-count', shellCounts.get(sprint) ?? 0, tsCounts.get(sprint) ?? 0);
    }
    expect(found.map(report)).toEqual([]);
  });

  it('reads the same item at each position, at the same tier and checkbox', () => {
    // THE SEQUENCE. A reader that dropped one line and kept the next would
    // still agree on the count only by accident; comparing position by position
    // is what makes the count meaningful.
    //
    // ONE EMPTY-ARRAY COMPARISON, never an assertion per item: a disagreement
    // stops the branch, and the report has to name every item that parted, not
    // only the first. One item disagreeing and all 197 are different findings.
    const key = (it: ItemLine) => `${it.sprint}#${it.ordinal}`;
    const byKey = new Map(tsSide.map((it) => [key(it), it]));
    const found: Disagreement[] = [];
    for (const it of shellSide) {
      const other = byKey.get(key(it));
      if (!other) {
        found.push({
          subject: subjectOf(it),
          field: 'is-item',
          adapter: `item(${it.tier})`,
          production: 'not-an-item',
        });
        continue;
      }
      compareField(found, subjectOf(it), 'tier', it.tier, other.tier);
      compareField(found, subjectOf(it), 'checked', it.checked, other.checked);
    }
    const shellKeys = new Set(shellSide.map(key));
    for (const it of tsSide) {
      if (shellKeys.has(key(it))) continue;
      found.push({
        subject: subjectOf(it),
        field: 'is-item',
        adapter: 'not-an-item',
        production: `item(${it.tier})`,
      });
    }
    expect(found.map(report)).toEqual([]);
  });

  it('reads the same slug for every item, struck through or not', () => {
    // THE STRIKE IS NO LONGER AN EXCLUSION. Until 2026-09-29 this test skipped
    // `~~[slug]~~` lines by name and pinned the count at 5, because the shell
    // read the slug through the strike (`plot-sprint-release.sh:249`) and both
    // TypeScript readers saw only text. That difference was not cosmetic: it
    // made the board count W40's withdrawn Should `open` while the release gate
    // counted it `withdrawn`, on the ACTIVE sprint.
    //
    // The readers learned the shell's rule, so the population needs no carve-out
    // and every item's slug is compared. A struck line that parts now FAILS, in
    // the same breath as any other slug disagreement — which is what removing an
    // exclusion buys over widening one.
    const key = (it: ItemLine) => `${it.sprint}#${it.ordinal}`;
    const byKey = new Map(tsSide.map((it) => [key(it), it]));
    const found: Disagreement[] = [];
    for (const it of shellSide) {
      const other = byKey.get(key(it));
      if (!other) continue; // the previous test's subject
      compareField(found, subjectOf(it), 'slug', it.slug, other.slug);
    }
    expect(found.map(report)).toEqual([]);
  });

  it('resolves the struck-through population on BOTH sides', () => {
    // THE PIN THE EXCLUSION LEFT BEHIND. Removing a carve-out can hide a
    // population as easily as reconcile it: if both readers stopped seeing the
    // strike, the slug test above would pass by comparing `''` against `''`.
    // So this asserts the strike RESOLVES — a real slug on each side — rather
    // than that the two merely agree.
    //
    // The line is identified from the shell's text, which keeps the whole
    // `~~[slug]…` string; the TypeScript side consumes the reference, so its
    // own text no longer carries the marker.
    //
    // A FLOOR AND A RESOLUTION, NEVER A COUNT. The live estate asserts at
    // least one struck line and a real slug on each side of every one; the
    // exact count lives on the fixture below. Each sprint scope change that
    // strikes a line moves the live count with no code change, so a pin here
    // fails on bookkeeping rather than on a reader. The floor still fails when
    // the estate reads as zero strikes, which means both readers stopped
    // seeing `~~`.
    const byKey = new Map(tsSide.map((it) => [`${it.sprint}#${it.ordinal}`, it]));
    const struck = shellSide.filter((it) => it.text.startsWith('~~'));
    expect(struck.length).toBeGreaterThan(0);
    for (const it of struck) {
      const other = byKey.get(`${it.sprint}#${it.ordinal}`);
      expect(other, subjectOf(it)).toBeDefined();
      expect(it.slug, `${subjectOf(it)} :: shell`).not.toBe('');
      expect(other!.slug, `${subjectOf(it)} :: typescript`).not.toBe('');
    }
  });
});

/**
 * The checked-in sprint files of the fixture estate.
 *
 * `fixtures/sprint-item-struck/docs/sprints/` holds two sprints: one with
 * four struck lines across Must, Should and Could plus one under `### Deferred`,
 * which no reader reports, and one with none.
 */
const FIXTURE_SPRINTS = join(ROOT, 'packages/domain/corpus/fixtures/sprint-item-struck/docs/sprints');

/** The struck lines the fixture holds, in the order both readers report them. */
const FIXTURE_STRUCK = [
  'the-fixture-strikes-three-tiers#1 must fixture-must-struck',
  'the-fixture-strikes-three-tiers#3 should fixture-should-struck-open',
  'the-fixture-strikes-three-tiers#4 should fixture-should-struck-done',
  'the-fixture-strikes-three-tiers#6 could fixture-could-struck',
];

/**
 * Builds the fixture estate: a git repository of its own in a temp directory.
 *
 * `plot-sprint-release.sh` `cd`s to `git rev-parse --show-toplevel`, so a
 * fixture directory inside this repository would read the live sprints. The
 * scripts are reached through a symlink, because `readSprintRelease` runs them
 * from `${estate.root}/skills/plot/scripts/`.
 *
 * @returns the estate's root, which the caller removes by this exact name.
 */
const buildFixtureEstate = (): string => {
  const root = mkdtempSync(join(tmpdir(), 'plot-sprint-item-struck-'));
  execFileSync('git', ['init', '-q'], { cwd: root, stdio: 'ignore' });
  mkdirSync(join(root, 'skills/plot'), { recursive: true });
  symlinkSync(join(ROOT, 'skills/plot/scripts'), join(root, 'skills/plot/scripts'));
  mkdirSync(join(root, 'docs'), { recursive: true });
  cpSync(FIXTURE_SPRINTS, join(root, 'docs/sprints'), { recursive: true });
  return root;
};

describe('the sprint-item readers on a fixture estate with a known strike count', () => {
  let fixtureRoot = '';
  const fixtureShell: ItemLine[] = [];
  const fixtureTs: ItemLine[] = [];

  beforeAll(() => {
    fixtureRoot = buildFixtureEstate();
    const fixture: Estate = { root: fixtureRoot };
    for (const slug of listSprintSlugs(fixture)) {
      const row = readSprintRelease(fixture, slug);
      if (!row) continue;
      fixtureShell.push(...shellItems(row));
      fixtureTs.push(...tsItems(row.sprint, readFileSync(join(fixtureRoot, row.file), 'utf8')));
    }
  });

  afterAll(() => {
    if (fixtureRoot !== '') rmSync(fixtureRoot, { recursive: true, force: true });
  });

  it('reads both fixture sprints', () => {
    // A GUARD: an estate that read as empty would pass the count below as zero.
    expect(new Set(fixtureShell.map((it) => it.sprint))).toEqual(
      new Set(['the-fixture-strikes-three-tiers', 'the-fixture-strikes-nothing']),
    );
    expect(fixtureShell).toHaveLength(9);
    expect(fixtureTs).toHaveLength(9);
  });

  it('resolves exactly the struck lines the fixture holds, with their slugs, on BOTH sides', () => {
    // THE EXACT COUNT LIVES HERE. A reader that stops matching `~~` loses the
    // slug of every struck line; the live floor still passes while the other
    // reader sees strikes, and this list does not.
    const byKey = new Map(fixtureTs.map((it) => [`${it.sprint}#${it.ordinal}`, it]));
    const struck = fixtureShell.filter((it) => it.text.startsWith('~~'));
    const name = (it: ItemLine) => `${it.sprint}#${it.ordinal} ${it.tier} ${it.slug}`;
    expect(struck.map(name)).toEqual(FIXTURE_STRUCK);
    expect(
      struck.map((it) => {
        const other = byKey.get(`${it.sprint}#${it.ordinal}`);
        return other === undefined ? `${it.sprint}#${it.ordinal} missing` : name(other);
      }),
    ).toEqual(FIXTURE_STRUCK);
    for (const it of struck) {
      const other = byKey.get(`${it.sprint}#${it.ordinal}`);
      expect(it.slug, `${subjectOf(it)} :: shell`).not.toBe('');
      expect(other?.slug, `${subjectOf(it)} :: typescript`).not.toBe('');
    }
  });
});

/**
 * THREE LIMITS, EACH MEASURED RATHER THAN ASSUMED.
 *
 * Every one is a real difference between the readers, and each is about a
 * neighbouring question rather than about which lines are items. Widening this
 * file to cover them would make it fail for reasons this plan did not set out
 * to settle, and adjusting a reader to silence one is the forbidden move. They
 * are named here with their counts, so each is a stated limit and not a
 * silence. Measured 2026-09-24, re-measured on the full estate 2026-09-25:
 * 14 sprints, 197 items.
 *
 * 1. STRUCK-THROUGH REFERENCES — 5 lines, and the slug test excludes them BY
 * NAME. `- [x] ~~[slug]~~ ...` is how this estate marks an item that left the
 * sprint. The shell reads the slug through an optional `~~`
 * (`plot-sprint-release.sh:249`); both TypeScript readers see `~~[slug]~~ ...`
 * as text and report the item with NO slug. They agree it is an item, at the
 * same tier, with the same checkbox — only the slug parts. The five:
 *   - `a-half-landed-workflow-says-so`, item 3 — `the-board-watches-instead-of-re-asking`
 *   - `the-domain-is-one-implementation`, item 5 — `the-board-suite-fits-its-budget`
 *   - `a-declared-agent-costs-what-it-costs`, items 7 and 9 —
 *     `a-connector-declares-its-ceiling`, `a-complete-page-is-not-truncated`
 *   - `plot-observes-and-recovers-its-own-fleet` (W40), item 4 —
 *     `the-persisted-pulse-holds-the-bought-answer`, withdrawn 2026-09-28 when
 *     a panel rejected the plan
 *
 * **THE FIFTH IS WHY THE PIN EXISTS.** It was added 2026-09-28 by a master
 * agent withdrawing a rejected plan, and it turned this test red on the next
 * commit — the pin caught a population change on the day it happened, which is
 * the finding it was written to produce. The count is updated deliberately,
 * with the new line named; neither reader was touched.
 *
 * The live count is history, not a pin. Measured 2026-09-29: 5 lines. The
 * sixth, `pr-and-issue-reads-still-use` in `2026-W45-ship-2-32-0.md`, was
 * struck on 2026-11-09 by 82b8b73ec. Measured 2026-12-10: 15 lines, nine of
 * them the plans moved from `bitbucket-costs-what-it-reads` to
 * `the-review-findings-close`. Measured 2026-12-11: 18 lines, the three new
 * ones the Musts of `bitbucket-costs-what-it-reads` moved the same way. Each
 * move failed every PR that selected the corpus tier with no code change, so
 * the live test asserts a floor of one and the fixture estate holds the exact
 * count.
 *
 * Whether the TypeScript readers should learn the strike-through is a follow-up
 * decision; it changes what a slug MEANS, not what an item is.
 *
 * 2. DUPLICATE SLUGS — 2 files, and this file compares before dedup because of
 * them. `2026-W34-working-shows-the-agent.md` and
 * `2026-W35-the-board-tells-the-truth-in-every-section.md` each list a slug
 * more than once, which is how a plan sliced across slices is written. The
 * shell reports every line; both TypeScript readers keep the first. That is a
 * disagreement about MEMBERSHIP versus LINES — both answers are right for their
 * own question, which is exactly the shape `refs-git.ts` and the scan's §22
 * already have.
 *
 * 3. THE ITEM'S TEXT IS NOT COMPARED, because the shell's copy of it is lossy —
 * and this is a DEFECT found by writing this file, not a property to design
 * around. `plot-sprint-release.sh:241` strips trailing whitespace with
 * `sed -E 's/[ \t]+$//'`. In a BSD `sed` bracket expression `\t` is not a tab:
 * the class is space, backslash and the letter **t**, so every item whose text
 * ends in `t` loses that character — `Plot` reported as `Plo`, `must` as `mus`,
 * `not-draft` as `not-draf`. Measured 2026-09-25: **16 items across 7 sprint
 * files.** `[[:space:]]` is the portable class and the one-word fix, but
 * `plot-sprint-release.sh` belongs to no slice of this plan, so this branch
 * reports it rather than reaching into a file it does not own. The comparison
 * above therefore keys on position and compares tier, checkbox and slug — every
 * field the defect does not touch.
 */
