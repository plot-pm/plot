import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  STARTS_A_BOARD,
  drivesAPage,
  judge,
  stripComments,
} from '../gate/needs-real-board.ts';

/**
 * ONLY A CLASSIFIED EXCEPTION STARTS A BOARD — the gate, not the claim.
 *
 * `Done when` item 1 of `2026-08-28-a-ui-test-needs-data-not-a-board.md`, and
 * the reason it is a gate rather than a line in a README: the migration it
 * guards is mechanical, so a later test written from the shape of its
 * neighbours would reintroduce the spawn without anyone reading a rule.
 *
 * ## What it refuses, and why it names the artifact
 *
 * The failure mode is NOT "forgot to mock". It is **"reused the real server,
 * pointed at a fixture"** — which passes a check for `startServer` alone,
 * because three files in this directory already spawn `board-server.mjs` by
 * hand rather than through the helper (`agent-panel-links`, `command-copy`,
 * `worker-log`, measured 2026-08-31). So all three spellings are named:
 * `startServer`, a bare `spawn(`, and the artifact path itself.
 *
 * ## Why the population is DERIVED and not listed
 *
 * A hard-coded list of file names is a second place to update, and it fails
 * open: a new stubbed test simply is not on it. The population is computed
 * from the property that defines it — a file that stubs `/api/board` or
 * `/api/fleet` is a file whose board state is its own, so it has nothing to
 * start a board for. The plan's count has already moved twice (35 → 39 → 38),
 * which is precisely why the number is not written down here.
 *
 * ## The vacuous pass this closes
 *
 * The grep above passes trivially if the migration DELETES tests instead of
 * moving them. `assertions are unchanged` (item 3) cannot be asserted from
 * inside the suite — a diff is not a runtime value — but its cheapest proxy
 * can: the number of test FILES and the number of `it(` in them. Both are
 * asserted below, so "mock everything by deleting it" fails here rather than
 * in a review that has to notice an absence.
 *
 * ## What the Deciding slice added, and where the decision lives
 *
 * `2026-08-31-a-browser-test-serves-its-own-state.md` adds declare-then-verify:
 * a file that legitimately starts a board carries
 * `// @needs-real-board: <reason>` **and** must match a structural entitlement,
 * so a test cannot join the exceptions by asserting that it belongs there.
 *
 * That decision is `test/gate/needs-real-board.ts` and not this file, because
 * both of its failure directions need a test and only one of them can be proved
 * from the live suite: demonstrating *"a declaration the structure does not
 * support fails"* needs a file somebody left broken on purpose. The predicate is
 * therefore a function of source TEXT, `test/unit/needs-real-board.test.ts`
 * hands it invented sources, and this file applies it to real ones. One
 * implementation, so the two cannot drift.
 *
 * ## What the Closing slice changed: a population, not a rule
 *
 * The Deciding slice could apply declare-then-verify to the migrated files
 * only — 28 files started a board then, and the intervening slices were what
 * migrated them. They have, so the same rule now reads the whole suite. Measured
 * 2026-09-01: **44 browser files, 461 tests, six starting a board**, each with a
 * declaration its structure supports.
 *
 * The file's original subject survives underneath it. *A fully-stubbed file
 * starts no board* is still asserted and is still not redundant: it refuses the
 * START, where the mandate refuses an UNDECLARED start, and a file that dropped
 * one stub would leave the first population while keeping its server.
 */
const here = path.dirname(fileURLToPath(import.meta.url));

/**
 * THE BROWSER SUITE, FOUND BY WALKING AND NOT BY NAMING A DIRECTORY.
 *
 * The plan's third Open Question: the counts below used to read
 * `test/integration/` only, so a test moved to `test/unit/` read as a deletion —
 * and seven slices are about to move files. The plan's stated preference and the
 * Survey's recommendation agree: key on what a file DOES, not on where it sits.
 *
 * So the root is `test/` and the walk is recursive, narrowed by `drivesAPage` —
 * the measured form of *"launches Chromium"*, which the Survey reached from the
 * three `tiny-garden.{data,plan,story}` files that spawn the artifact, speak
 * HTTP, and are server-route tests sitting in the browser directory.
 *
 * `test/unit/count-survives-a-move.test.ts` proves it by moving a file.
 */
const TEST_ROOT = path.resolve(here, '..');

const walk = (dir: string): string[] =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory()
      ? walk(path.join(dir, entry.name))
      : [path.join(dir, entry.name)],
  );

interface BrowserTest {
  /** Relative to `test/`, so a move between directories is visible in a failure. */
  readonly file: string;
  /** Raw source — `judge` strips internally, because the declaration IS a comment. */
  readonly source: string;
  readonly code: string;
}

const browserTests: readonly BrowserTest[] = walk(TEST_ROOT)
  .filter((f) => f.endsWith('.test.ts'))
  .map((f) => {
    const source = fs.readFileSync(f, 'utf8');
    return { file: path.relative(TEST_ROOT, f), source, code: stripComments(source) };
  })
  // RAW source, not `t.code`: `drivesAPage` strips template literals for
  // itself, and comment-stripping first unbalances the backticks so the
  // literals stop being found. See the note in `parallel-project-takes-no-resource.test.ts`.
  .filter((t) => drivesAPage(t.source))
  .sort((a, b) => a.file.localeCompare(b.file));

/**
 * A file is FULLY STUBBED when it supplies both payloads the board renders
 * from. Either alone leaves the other half coming from a live scan, which is
 * a different subject and a different slice.
 *
 * SUPPLYING IS NOT MERELY ROUTING, and the difference is not academic. A route
 * that calls `route.abort()` registers a handler and supplies NOTHING — the
 * page gets a failed request, which is the opposite of a stubbed payload.
 *
 * Measured 2026-08-31: `agents-tab.browser.test.ts` routes `/api/fleet` 13
 * times and `/api/board` exactly once, as
 * `route.abort('connectionrefused')` — a deliberate transport-failure test.
 * It reads the REAL board payload everywhere else, which is why its assertions
 * name a real tiny-garden card and why its own comment says *"real repo
 * /api/board takes seconds, so this is the ordinary case"*.
 *
 * Under the previous predicate that file counted as fully stubbed and the gate
 * demanded a migration that would have replaced a real dependency with a
 * fixture — 3999 lines and 114 tests, to satisfy a false positive.
 */
/**
 * Does this file SUPPLY a payload for `endpoint`?
 *
 * Splits on the route call and reads the handler that follows, so `abort` is
 * told from `fulfill`. Six lines of lookahead covers every handler shape in
 * this directory — the fulfills that fit on one line and the ones that spread
 * a JSON.stringify over several.
 */
const suppliesPayload = (code: string, endpoint: string): boolean =>
  code
    .split(new RegExp(`page\\.route\\(\\s*['"\`][^'"\`]*\\/api\\/${endpoint}`))
    .slice(1)
    .some((after) => !/^[^\n]*(\n[^\n]*){0,5}/.exec(after)?.[0]?.includes('route.abort'));

const isFullyStubbed = (code: string): boolean =>
  suppliesPayload(code, 'board') && suppliesPayload(code, 'fleet');

describe('a browser test that stubs its own state starts no board', () => {
  it('finds the population it is meant to gate', () => {
    // A gate over an empty set passes and proves nothing. This is the guard
    // against a rename or a moved directory silently retiring the check.
    const stubbed = browserTests.filter((t) => isFullyStubbed(t.code));
    expect(stubbed.length, 'no fully-stubbed browser tests found — has the suite moved?')
      .toBeGreaterThan(0);
  });

  it('starts no board — the artifact least of all', () => {
    const offences: string[] = [];
    for (const t of browserTests) {
      if (!isFullyStubbed(t.code)) continue;
      for (const [pattern, what] of STARTS_A_BOARD) {
        if (pattern.test(t.code)) offences.push(`${t.file} ${what}`);
      }
    }
    expect(
      offences,
      'a test that supplies both payloads has nothing to start a board FOR — '
      + 'use `openCatalogue()` from test/catalogue and serve the state by name',
    ).toEqual([]);
  });

  /**
   * THE VERIFICATION ARM, applied to the live suite in the one direction it
   * can be.
   *
   * A file declaring `@needs-real-board` whose structure supports no
   * entitlement has claimed something measurable, and this refuses it. The
   * message names the arms rather than saying *invalid*, because a gate that
   * refuses without saying what would satisfy it is one the next author works
   * around instead of reading.
   *
   * **The other direction — a board-starting file that declares nothing — is
   * NOT applied to the whole suite here, and the reason is the plan's own
   * ordering.** 28 files start a board today; they are what the later slices
   * migrate, and the plan's Closing slice is where that ratchet turns. Turning
   * it now would redden 28 files this slice is explicitly forbidden to touch.
   * The rule itself is real and tested — `judge` returns `undeclared` for
   * exactly that shape, asserted in `test/unit/needs-real-board.test.ts` — and
   * it is applied below to the population that has already migrated.
   */
  it('refuses a declaration the file\'s structure does not support', () => {
    const unsupported = browserTests
      .filter((t) => judge(t.source).verdict === 'unsupported')
      .map((t) => t.file);
    expect(
      unsupported,
      'these files declare `@needs-real-board` and match no entitlement. A '
      + 'declaration is the REASON, not the permission — the file must also '
      + 'either reach a script through an un-intercepted write route, or accept '
      + 'a route and never answer it. If neither is true the state can be '
      + 'served: use `openCatalogue()` from test/catalogue',
    ).toEqual([]);
  });

  /**
   * THE MANDATE, AND THE LINE THIS SLICE MOVED.
   *
   * `2026-08-31-a-browser-test-serves-its-own-state.md`, the Closing slice: the
   * population is now **every** browser test, not the fully-stubbed ones. The
   * Deciding slice could only apply this to the migrated set, and said so — 28
   * files started a board at the time and the later slices were what migrated
   * them. They have. Measured 2026-09-01: 44 browser files, 461 tests, and
   * **six** files start a board, each one declaring a reason its structure
   * supports.
   *
   * So the rule did not change and the population did, which is exactly the
   * shape the Deciding slice built for. The ratchet above still refuses a START
   * from a file that serves its own state; this refuses an UNDECLARED start from
   * anything, and the two are not redundant: a file could drop one stub, leave
   * the gate above's population, and keep its server.
   *
   * **The exception population is DERIVED and never listed.** The list version
   * fails open — a new test simply is not on it — which is the reasoning this
   * file's own docblock already carries and which the mandate must not undo. The
   * only way onto this list is to write a declaration the structure supports,
   * and the only way off it is to stop starting a board.
   */
  it('lets any browser test start a board only with a declaration it can support', () => {
    const undeclared = browserTests
      .filter((t) => judge(t.source).verdict === 'undeclared')
      .map((t) => t.file);
    expect(
      undeclared,
      'these files start a board and declare nothing. Either serve the state — '
      + '`openCatalogue()` from test/catalogue — or say why with '
      + '`// @needs-real-board: <reason>`, which the gate then verifies '
      + 'structurally, so the comment alone will not do it',
    ).toEqual([]);
  });

  /**
   * THE EXCEPTIONS, COUNTED AND NOT NAMED.
   *
   * A count rather than a list of files, for the reason the population is
   * derived: naming them here would make this the list the gate exists to avoid,
   * and every legitimate migration would have to edit it. A count fails the
   * right way — it moves when the exception population moves, whichever
   * direction, and the diff that moves it says why.
   *
   * Six on 2026-09-01, each with a structural entitlement:
   *
   * | file | entitled by |
   * |---|---|
   * | `approve` | a write reaches the configured `Approve command` |
   * | `dead-fetch` | a transport it accepts and abandons |
   * | `double-click` | a non-localhost binding |
   * | `stuck-rows` | a non-localhost binding |
   * | `tiny-garden` | `/plan/<file>` markdown rendered from a repo |
   * | `story-overlay` | `/story/<slug>` markdown rendered from a repo |
   *
   * Lowering it is the interesting direction: a mock that could bind, or one
   * that could render a document, would retire two arms and four files.
   */
  it('keeps the exception population small — and asserts the number, not the names', () => {
    const entitled = browserTests.filter((t) => judge(t.source).verdict === 'entitled');
    expect(
      entitled.length,
      'the number of browser tests entitled to a real board changed. That is a '
      + 'decision about the suite, so it costs a line here: raise it with the '
      + 'entitlement the new file holds, or lower it when a file stops needing one',
    ).toBe(EXPECTED_EXCEPTIONS);
  });

  /**
   * THE COUNTS, which is what stops the gate above passing by subtraction.
   *
   * Both numbers are written down deliberately, and that is the opposite of
   * the reasoning that left the population derived: this pair exists to fail
   * when it changes. Raising either is a decision about the suite's coverage,
   * and it should cost a line in a diff that says so.
   *
   * **The scope is the browser SUITE, not a directory** — the plan's third Open
   * Question, settled in the Deciding slice and proved by
   * `test/unit/count-survives-a-move.test.ts`, which moves a file between
   * directories and asserts both figures hold. Before that, a slice moving a
   * test out of `test/integration/` read as a deletion here.
   */
  /**
   * What counts as a declared test, INCLUDING one carrying a modifier.
   *
   * The lookbehind rejects a preceding word character or dot, so `describe.it(`
   * and `unit(` do not count. The optional group is what admits `it.skipIf(…)(`
   * and its siblings: a guarded test still exists, still runs wherever its
   * guard allows, and must not read to this gate as a deletion.
   *
   * Measured 2026-08-31: adding one `it.skipIf(!!process.env.CI)(` dropped this
   * count from 479 to 478 and failed the gate — correctly, by its own rule,
   * since a bare `it(` had disappeared. But nothing was removed, and lowering
   * the constant would have recorded a deletion that did not happen. The
   * counter learns the spelling instead.
   */
  const IT_DECLARATION = /(?<![\w.])it\s*(?:\.\s*\w+\s*\([^)]*\)\s*)?\(/g;

  it('keeps every test it moved — a migration is not a deletion', () => {
    const its = browserTests.reduce(
      (total, t) => total + (t.code.match(IT_DECLARATION)?.length ?? 0),
      0,
    );
    expect(
      browserTests.length,
      'browser test FILES changed — a migration adds and removes none',
    ).toBe(EXPECTED_FILES);
    expect(its, 'browser test COUNT changed — assertions move, they do not disappear')
      .toBe(EXPECTED_TESTS);
  });
});

/**
 * The two counts, named so a diff that changes them says which one moved.
 *
 * `EXPECTED_FILES` counts the files under `test/` that drive a browser page;
 * `EXPECTED_TESTS` counts `it(` across them. Neither is a target — they are a
 * tripwire, and a legitimate new test updates them in the same commit that
 * adds it.
 *
 * **48 → 44 and 479 → 454 on 2026-08-31, and NOT because anything was deleted.**
 * The scope changed from `test/integration/*.test.ts` to *the files that drive a
 * page, wherever they sit*, which drops four files the old scope counted and
 * should not have: the three `tiny-garden.{data,plan,story}` server-route tests
 * (22 `it(` — they spawn the artifact and speak HTTP, so *"serve your own
 * state"* is not a thing they could do, per the Survey) and this gate file
 * itself (3 `it(`, now 5).
 *
 * Stated as the subtraction it was — 479 − 22 − 3 = 454 — so the change reads as
 * a re-scoping rather than as a loss. The tests this slice adds are all in files
 * the new scope does not count, which is why `EXPECTED_TESTS` moves by exactly
 * the 25 that left it.
 *
 * IT WENT 454 → 453 → 454 WHILE THIS SLICE WAS IN FLIGHT, and the round trip is
 * worth recording because neither move came from this branch. `0981d52a`
 * skipped the 375px wrap assertion as a flake, taking main 479 → 478; then
 * `91a89d95` taught the counter to read `it.skipIf(…)(` as a declaration, which
 * put it back. A guarded test is still a test, so the second fix is the right
 * one and this file now shares its `IT_DECLARATION`.
 *
 * The lesson the number itself teaches: this constant tracks a MEASUREMENT, so
 * it is re-derived against the main the branch sits on and never adjusted by
 * arithmetic on a stale one. Both times the tripwire fired it was correct to.
 */
/**
 * 44 → 45 ON 2026-09-04: `quiet-kinds-render.browser.test.ts`, one file for the
 * four kinds `quiet-is-not-one-state` split QUIET into.
 *
 * Raised in the commit that adds it, which is the mechanism. It serves its own
 * state through the catalogue and starts no board, so it satisfies the rule
 * this gate exists to hold rather than merely being admitted past it.
 */
/**
 * 45 → 46 ON 2026-09-07: `supervisor-badge.browser.test.ts`, one file for the
 * three supervisor states the board did not carry at all.
 *
 * It stubs `/api/fleet` at the network boundary and starts no board, so it
 * satisfies this gate's rule rather than being admitted past it.
 */
// 46 → 47 on 2026-09-07: `pr-checks-not-asked.browser.test.ts`, five `it(`.
// A PLAIN ADDITION, not a migration — the one thing a rendered page can settle
// about a PR's checks is that `none` and `unknown` arrive as different things,
// and no unit test can make a claim about two rows on a screen.
// 47 → 48 on 2026-09-13: `claimed-slice-says-someone-is-on-it.browser.test.ts`,
// five `it(`. A PLAIN ADDITION, and a rendered page is what settles it: the
// defect was a note and a status CONTRADICTING EACH OTHER on one line, which is
// a claim about two cells of one row and nothing a unit test can make. The note
// is computed in `Row` from the row's own `startability`, so the assertion has
// to read what the two cells actually rendered side by side.
// It serves its own state through the catalogue and starts no board.
// 48 → 49 ON 2026-09-16: `plan-cost-badge.browser.test.ts`, four `it(`.
// A PLAIN ADDITION and nothing moved. What only a rendered page can settle is
// that the cost badge's text contains NO COUNTER VALUE — the counters span five
// orders of magnitude, so a card that "technically shows the cost" by printing
// 40,690,450 passes every unit test about the data and defeats the design. The
// badge's words are pure functions pinned in `test/unit/plan-cost.test.ts`;
// this asserts what the CARD renders, and that the four counters stay reachable
// on the badge's tooltip. It serves its own state through the catalogue and
// starts no board.
// 49 → 50 ON 2026-09-24: `a-plan-less-row-is-not-a-plan.browser.test.ts`, three
// `it(`. A PLAIN ADDITION and nothing moved. What only a rendered page can
// settle is that NOT STARTED draws no nameless plan head over rows no plan
// names, and that its header counts the lines it shows. The tally is pinned in
// `test/unit/agent-list.test.ts`; this asserts the render. It serves its own
// state through the catalogue and starts no board.
// 50 → 51 on 2026-09-26: `mine-filter.browser.test.ts`, six `it(`, for the
// "only my work" checkbox the board had no control for.
//
// A PLAIN ADDITION: nothing moved and no file lost an `it(`. Raised in the
// commit that adds it, which is the mechanism this gate describes — it fails on
// a migration that silently drops coverage, and a feature adding coverage says
// so here. It serves its own state through the catalogue and starts no board,
// so it satisfies this gate's rule rather than being admitted past it.
//
// What only a rendered page can settle is that the control hides the rows
// `ownership` answered `theirs` for and restores every one of them when
// unticked — both arms over a MIXED-ownership fixture, since a filter that
// hides nothing looks identical to one that works on a single-contributor
// estate.
// 51 → 52 on 2026-09-26: `interrogate-card.browser.test.ts`, six `it(`, for the
// Draft card's Interrogate button. A PLAIN ADDITION: nothing moved. What only a
// rendered page settles is that the button sits on Draft cards and on no
// approved one, that a running panel removes it, and that Approve stays enabled
// at every round count. It serves its own state through the catalogue and
// starts no board.
// 52 → 53 on 2026-09-27: `draft-plan-row.browser.test.ts`, one `it(`, for the
// WAITING ON YOU row a Draft plan with no branch had no way to produce.
//
// A PLAIN ADDITION: nothing moved and no file lost an `it(`. Raised in the
// commit that adds it, which is the mechanism this gate describes — it fails on
// a migration that silently drops coverage, and a feature adding coverage says
// so here. The new test serves its own state through the catalogue and starts
// no board, so it satisfies this gate's rule rather than being admitted past it.
//
// What only a rendered page can settle is that a plan with no branch reaches
// the section at all — the row is synthesized from the plan rather than joined
// from a branch, and no unit test can show it arriving in WAITING ON YOU.
//
// 53 → 54 on 2026-09-29: `sprint-exempt.browser.test.ts`, for the row mark and
// the counts «Sprint only» reports. A plain addition; it serves its own state
// through the catalogue and starts no board.
//
// 54 → 55 on 2026-09-30: `plan-row-names-its-ticket.browser.test.ts`, for the
// tracker keys a plan row prints before its slug. A plain addition; it serves
// its own state through the catalogue and starts no board.
//
// 55 → 56 on 2026-09-30: `plan-row-verdict-once.browser.test.ts`, for the
// section in which a one-slice plan's verdict appears. A plain addition; it
// serves its own state through the catalogue and starts no board.
// 56 → 57 on 2026-10-01: `sprint-switch.browser.test.ts` (#1145). It swaps the
// served payload under an open page with `mock.serve()` and waits on
// `mock.served()`, and starts no board of its own.
// 57 → 58 on 2026-10-02: `a-handed-slice-reads-as-taken.browser.test.ts`
// (#1150), for the hand-over note in a handed agent's own row. It serves its
// state through the catalogue and starts no board.
// 58 → 59 on 2026-10-03: `an-unnamed-desk-says-so.browser.test.ts` (#1101),
// for the row of a desk no manifest names. It serves its state through the
// catalogue and starts no board.
// 59 → 60 on 2026-10-05: `question-renders-waiting-on-you.browser.test.ts`
// (#1287), for a desk's question in the WAITING ON YOU row. It serves its
// state through the catalogue and starts no board.
// 60 → 61 on 2026-10-10: `page-hears-channel.browser.test.ts`, for the page's
// refetch on a channel event. It serves its state through the catalogue and
// starts no board.
// 61 → 62 on 2026-10-12: `refuted-badge.browser.test.ts`, for the refuted badge
// on a Delivered card. A plain addition; it serves its state through the
// catalogue and starts no board.
// 63 → 64 on 2026-10-14: `spec-run-rows.browser.test.ts`, for the fleet's spec
// runs as plan-level rows in *Waiting on you* and *Working*, alongside the
// verify-run rows. A plain addition; it serves its state through the
// catalogue and starts no board.
// 64 → 65 on 2026-10-14: `discovery-ticket-card.browser.test.ts`, for the
// Discovery ticket card's state icon, shorthand-prefixed title, reference and
// age, and its Create plan / Create story actions on Open and In progress
// tickets. A plain addition; it serves its state through the catalogue and
// starts no board.
// 65 → 66 on 2026-10-14: `discovery-lanes-by-topic.browser.test.ts`, for the
// Discovery tab's story and ticket lanes narrowing under a selected topic. A
// plain addition; it serves its state through the catalogue and starts no
// board.
// 66 → 67 on 2026-10-14: `discovery-groups-toggle.browser.test.ts`, for the
// Discovery tab's group headings, `?show=` control and its survival beside
// `?archived=1`. A plain addition; it serves its state through the catalogue
// and starts no board.
// 67 → 68 on 2026-10-15: `a-draft-plans-slices-nest-under-its-plan-row.browser.test.ts`,
// for a Draft plan's slices nesting under its plan row in Waiting on you. A
// plain addition; it serves its state through the catalogue and starts no
// board.
// 68 → 69 on 2026-10-15: `discovery-mine-filter.browser.test.ts`, for the
// Only-my-work checkbox widened from the Planning tab onto Discovery's story
// and ticket lanes. A plain addition; it serves its state through the
// catalogue and starts no board.
// 69 → 70 on 2026-10-16: `row-placement-quiet-and-ended-desk.browser.test.ts`,
// for a quiet-kind row landing in Quiet and a clean ended desk leaving
// Waiting on you. A plain addition; it serves its state through the
// catalogue and starts no board.
// 70 → 71 on 2026-10-17: `long-ticket-title-keeps-plan-name.browser.test.ts`,
// for a ticket row keeping its plan name beside a long title (#1960). A plain
// addition; it serves its state through the catalogue and starts no board.
// 71 → 72 on 2026-10-19: `plan-link-click.browser.test.ts`, for a click on
// every board link that opens a modal ending in the modal or in navigation,
// never in nothing (#2084). A plain addition; it serves its state through the
// catalogue and starts no board.
// 72 → 73 on 2026-10-20: `delivery-filters.browser.test.ts`, for the Delivery
// tab's one chip row at desktop width and at 375px (#2080). A plain addition;
// it serves its state through the catalogue and starts no board.
// 73 → 74 on 2026-10-22: `green-draft-slice-render.browser.test.ts`, for a green
// draft slice PR showing in Waiting on you with its mark-ready action. A plain
// addition; it serves its state through the catalogue and starts no board.
// 74 → 75 on 2026-10-23: `story-filter-reduced-slug.test.ts`, which imports
// the catalogue builders (`drivesAPage` counts it) to prove the story filter
// and lane grouping match a `Story:` Markdown link once reduced to its slug
// (#2411). It renders no page and starts no board.
// 75 → 76 on 2026-10-27: `restart-control.browser.test.ts`, for the Restart
// button on a dead worker's row — which worker states offer it is the
// domain's answer, and this file proves the button shows and posts the
// branch to `/api/restart` (#2784). A plain addition; it serves its state
// through the catalogue and starts no board.
// 76 → 78 on 2026-10-29: `fleet-read-ref-age.browser.test.ts` and
// `sprint-item-destination.browser.test.ts`, for the Planning tab's plan-
// source age reading from `/api/board` instead of a stale `/api/fleet`
// payload, and the sprint modal's "open this plan" link checking the
// board's own card set. Both are plain additions; they serve their state
// through the catalogue and start no board.
// 78 → 80 on 2026-11-01: `every-plan-reference-shows-its-issue.browser.test.ts`,
// for the tracker key on every element that names a plan in the Planning tab,
// and `test/unit/panels-show-the-prefix.test.ts`, which imports the catalogue
// builders (`drivesAPage` counts it) to prove PlanCard, PlanModal, StoryModal
// and SprintModal print the prefix. Neither starts a board.
// 80 → 81 on 2026-11-06: `plan-card-grammar.browser.test.ts`, for the plan
// card's rows, tab order and expander through the shared `<Card>`
// (one-card-grammar). A plain addition; it serves its state through the
// catalogue and starts no board.
// 81 → 82 on 2026-11-06: `test/unit/plan-card-renders-safely.test.ts`, which
// imports the catalogue builders (`drivesAPage` counts it) to prove a plan card
// with no facts and an action row with no control render safely. It renders
// static markup and starts no board.
// 82 → 83 on 2026-11-07: `story-card-grammar.browser.test.ts`, for the story
// card's sections, its collapsed relations, *Add plan* and the ticket a story
// answers (one-card-grammar, Stories slice). It serves its state through the
// catalogue and starts no board.
// 83 → 84 on 2026-11-07: `settings-view.browser.test.ts`, for the header gear's
// marker and Settings closing back to the tab it left. It serves its state
// through the catalogue and starts no board.
// 85 → 86 on 2026-11-08: `record-lag.browser.test.ts`, for the records line and the
// removed-key row (state-branch Read slice). It serves its state through the
// catalogue and starts no board.
// 86 → 87 on 2026-11-10: `delivery-tab-sections.browser.test.ts`, for the five
// Delivery sections in layout order. It serves its state through the catalogue
// and starts no board.
// 87 → 88 on 2026-11-10: `ticket-input-to-the-fleet.browser.test.ts`, for an assigned
// unplanned ticket in You › Input to the fleet. It serves its state through the
// catalogue and starts no board.
// 88 → 89 on 2026-11-12: `delivery-rows.browser.test.ts`, for the seven columns, the details popover, a
// link marking its target and no sideways scroll at 320 px. It serves its state through the catalogue and
// starts no board.
// 89 → 90 on 2026-11-12: `loose-ends-show-under-unblock.browser.test.ts`, for a loose branch row and its actions.
// 90 → 91 on 2026-11-17: `a-fleet-row-shows-its-role-chip.browser.test.ts`, for the role chip on a Fleet row. It serves its state
// through the catalogue and starts no board.
// 91 → 92 on 2026-11-18: `person-comment-under-blocks-delivery.browser.test.ts`, for a person's unanswered comment under Blocks delivery.
// It serves its state through the catalogue and starts no board.
// 93 → 94 on 2026-11-19: `delivery-tab-screenshots.browser.test.ts`, for every Delivery section in both themes and at 320 px and
// the screenshot harness. It serves its state through the catalogue and starts no board.
// 94 → 95 on 2026-11-19: `delivery-fleet-look.browser.test.ts`, for the Fleet row dots, the Time left bar fills, the read-only
// fleet card switches and the header wrap at 320 px. It serves its state through the catalogue and starts no board.
// 95 → 96 on 2026-11-19: `delivery-work-items.browser.test.ts`, for the gate-mark colours in both themes and the branch beneath
// the PR link in the Where cell. It serves its state through the catalogue and starts no board.
// 96 → 97 on 2026-11-19: `delivery-tab-header.browser.test.ts`, for the tab header's two columns, its stacking at 767 px and the
// to-do verb hues. It serves its state through the catalogue and starts no board.
// 97 → 98 on 2026-11-19: `release-delivery-visual.browser.test.ts`, for the Release section's colours and its table at 1280, 639
// and 320 px. It serves its state through the catalogue and starts no board.
// 98 → 99 on 2026-11-19: `release-delivery-fold.browser.test.ts`, for the Release delivery section folding to its header line, its
// count links and its one stored fold under the My sprint chip. It serves its state through the catalogue and starts no board.
// 99 → 100 on 2026-11-20: `delivery-tuples.browser.test.ts`, for a section header, a Tickets row, the release card and a release
// delivery plan row drawn as bordered link tuples, and no horizontal scroll at 320 px. It serves its state through the catalogue
// and starts no board.
// 100 → 101 on 2026-11-21: `row-menu-column.browser.test.ts`, for every Delivery row's Do cell sitting last at one x in every
// section, light and dark, and no horizontal scroll at 320 px. It serves its state through the catalogue and starts no board.
// 101 → 102 on 2026-11-28: `release-hold.browser.test.ts`, for the release row's person-hold line, the disabled Hold with its
// reason and the enabled Lift. It serves its state through the catalogue and starts no board.
// 102 → 103 on 2026-11-29: `a-stale-reading-names-its-age.browser.test.ts`, for the `as of <time> UTC` line on a Release delivery
// slice line whose merged answer came from a store. It serves its state through the catalogue and starts no board.
// 103 → 104 on 2026-12-02: `test/unit/a-card-names-its-planning-repository.test.ts`, which imports the catalogue's `card` builder
// (`drivesAPage` counts it) to prove a clone plan's card names its repository, an own plan's card names none, and facts without the
// field render. It renders static markup and starts no board.
// 104 → 105 on 2026-12-06: `the-board-fits-a-phone.browser.test.ts`, for the app header's tab bar at 320 px with a 20 px root
// font and the Planning tab's card edges at 375 px. It serves its state through the catalogue and starts no board.
// 105 → 106 on 2026-12-08: `amend-controls.browser.test.ts`, for the fleet agent row menu's Amend and Hold for edit items at 375 px
// and the agent panel's Amend controls, hold line, Lift and armed instruction field inside the panel. It serves its state through the
// catalogue and starts no board.
// 106 → 107 on 2026-12-08: `no-actor-under-blocks-delivery.browser.test.ts`, for a PR no fleet actor moves under You › Blocks delivery
// with its verb and consequence at 375 px and no content past its card. It serves its state through the catalogue and starts no board.
// 107 → 108 on 2026-12-09: `delivery-ticket-plan-retry.browser.test.ts`, for a `ticket-plan-missing` row's Retry control under You ›
// Blocks delivery at 375 px with no content past its card. It serves its state through the catalogue and starts no board.
// 108 → 109 on 2026-12-10: `board-load-follow-up.browser.test.ts`, for a board load that arrives during a held board request and runs
// once after it, and a tab return that makes one board request. It routes its state at the network boundary and starts no board.
// 109 → 110 on 2026-12-10: `the-board-serves-under-a-path.browser.test.ts`, for a board behind a proxy that strips its path. It
// starts a real board for the event stream and the server's plan page under the path, and two mock boards behind one origin.
// 110 → 111 on 2026-12-11: `main-run-blocked.browser.test.ts`, for the run main waits behind as a row under You › Unblock at 375 px
// with its age, its Open run link and no content past its card. It serves its state through the catalogue and starts no board.
// 111 → 112 on 2026-12-11: `a-proven-tracer-card-says-so.browser.test.ts`, for the word `proven` and Deliver on a proven tracer card in Design,
// and the spike badge on a slice that holds an annotated branch under another name. It serves its state through the catalogue and starts no board.
// 112 → 113 on 2026-12-12: `the-board-opens-offline.browser.test.ts`, for a board opened from the service worker's copy while the server
// does not answer: the offline line with its age, every write control disabled with the reason, and the plan modal. It starts a real board.
// 113 → 114 on 2026-12-14: `a-base-hold-disables-dispatch.browser.test.ts`, for a slice whose plan's `Base:` reads `base-unreadable`:
// its Start work is disabled with the note as the reason. It serves its state through the catalogue and starts no board.
// 114 → 116 on 2026-12-15: `board-tabs.browser.test.ts`, for the board's tabs following the registered board extensions and the redirect of `?tab=delivery` and `?tab=agents` to Planning when no extension answers; it serves its state through the catalogue and starts no board. And `extension-outside-repo.test.ts`, for an extension in a plugin root outside the repository whose tab mounts and unmounts; it starts a real board.
// 116 → 117 on 2026-12-16: `release-section.browser.test.ts`, for the Planning tab's Release section approving with a stubbed passkey and booking as released with fleetd absent, on a GitHub and a Bitbucket reading, and fitting at 375 px; it serves its state through the catalogue and starts no board.
// 117 → 118 on 2026-12-17: `delivery-takeover-outside-repo.test.ts`, for an extension outside the repository with the id `delivery` and a client that takes over the in-repo Delivery tab; it starts a real board.
// 118 → 43 on 2026-12-17: `remove-the-delivery-tab` removes the Delivery extension, and the 75 browser test files that drive only the Delivery or agents tab leave with it, among them `master-agent-branch`, `stuck-rows`, `button-claims`, `main-run-blocked` and `a-base-hold-disables-dispatch`. Removed, not moved.
// 43 → 44 on 2026-12-18: `release-pointer.browser.test.ts`, which main added beside this change (118 → 119 there), for the Planning tab's pointer line in place of the Release section where a listed extension replaces `release`; it serves its state through the catalogue and starts no board.
const EXPECTED_FILES = 44;
/**
 * 454 → 457 → 461 ON 2026-09-01, and both raises added tests to the CATALOGUE.
 *
 * The Naming slice took the catalogue from 3 named scenarios to 8, and
 * `mock-board.browser.test.ts` gained one test per new shape it serves — which
 * is the deliverable rather than a side effect: a scenario nothing asserts
 * against is a payload nobody has shown the board can render.
 *
 * 457 → 461 is the same argument one layer down. The mock gained `served()` and
 * `fail()`, the two behaviours `agents-tab.browser.test.ts` needs that a static
 * payload cannot express, and four tests assert them: the count advances, a
 * swap lands on the next request, a refusal rejects while `/` still serves, and
 * a refused request is not counted. A capability the migration is about to
 * depend on across 111 tests is worth four of its own first.
 *
 * 461 → 462 is `serveDoc`, one test for one capability: a registered document
 * serves, an unregistered one 404s, and the page is untouched. The 404 is the
 * point — a plan with no file is a state `story-overlay` asserts on, and the
 * mock answering it means that file needs no fixture on disk.
 *
 * 462 → 464 is the count that guards the `data-wave-*` → `data-slice-*` rename.
 * A renamed attribute with an un-renamed selector matches nothing, and matching
 * nothing is not an error — every negative assertion in the suite stays green
 * while the rename goes unchecked. So the guard has to be a POSITIVE count, and
 * `data-slice-row` is written at two render sites: one test binds the agent-row
 * hook through `one-row-per-kind`, the other binds `SliceRow` itself through
 * `a-plan-in-waves`. One site each, because breaking either alone leaves the
 * other assertion green.
 *
 * Raised deliberately, in the commit that adds them, which is the whole
 * mechanism this pair exists for.
 */
/**
 * 464 → 470 ON 2026-09-04. Six tests, one file: the four kinds of quiet, plus
 * the two claims the interrogation of `quiet-is-not-one-state` settled — that a
 * declined PR stays ON the board, and that QUIET keeps the record it still
 * means.
 *
 * The deciding is unit-tested in `packages/domain/test/quiet.test.ts` with no
 * browser at all. These six assert only that the badge shows what the rule
 * decided, which is the split the Layering Rule draws: *"a view state that
 * cannot be asserted without a browser is a domain property that has not been
 * extracted yet."*
 */
/**
 * 470 → 475 ON 2026-09-07. Five tests, one file: the supervisor badge is silent
 * when a supervisor is loaded, silent again when the server sent no field at
 * all, amber on the WORKING header when nothing supervises live agents, quiet
 * when nothing supervises and nothing runs, and visible-but-not-amber for
 * `unknown`.
 *
 * The deciding is unit-tested in
 * `packages/domain/test/supervisor-reading.test.ts` with no browser. These five
 * assert only that the badge shows what the rule decided — the split the
 * Layering Rule draws.
 *
 * 480 → 482 ON 2026-09-10. Two tests, one already-counted file: a Jira ticket
 * renders the tracker's own word rather than the literal `open`, and a row
 * whose status the tracker never gave renders an empty cell and keeps the row.
 * `EXPECTED_FILES` is unchanged — both sit in `unplanned-issues.browser.test.ts`.
 *
 * The projection is unit-tested in `test/unit/tuple-row.test.ts` with no
 * browser. These two assert only that the cell shows what the projection
 * carried — the split the Layering Rule draws, the same one the five above cite.
 *
 * 482 → 485 ON 2026-09-10. Three tests, one already-counted file: a plan row
 * the SERVER emits leads with its phase where it used to lead with its PR's CI
 * state, the CI state and draft flag stay beside it, and the phase comes first
 * in the cell. `EXPECTED_FILES` is unchanged — all three sit in a second
 * one-tuple harness inside `tuple-row.browser.test.ts`, which that file's own
 * rule requires: its `TUPLES` map is keyed by kind and holds exactly one row
 * per kind, and `plan` is already taken by the CLIENT arm.
 *
 * The projection is unit-tested with no browser, by the split above. What
 * these add is the part a projection cannot state: `TupleRow.status` is a
 * `string`, so *the phase is first* is a claim about two elements in one
 * rendered cell. Measured discriminating — with the fix reverted the cell
 * reads `greengreendraft` and two of the three fail.
 */
/**
 * 485 → 488 ON 2026-09-10: the three properties `the-working-header-separates-
 * doing-from-reading` needs a rendered page for, two files, `EXPECTED_FILES`
 * unchanged.
 *
 * All three are claims no unit test can make. The geometry one is the clearest:
 * *both controls are right-aligned in the same column* is an assertion about
 * two boxes' coordinates, and the two readings behind it — a checkbox sitting
 * 85 px left of its own column, an `<h2>` whose border box ends 12 px past its
 * content edge — are facts only a layout engine produces. The other two are a
 * row COUNT across two fixtures and an attribute on one row among several.
 *
 * Raised in the commit that adds them, which is the mechanism this gate names.
 * Each serves its own state through a stubbed `/api/fleet` and starts no board.
 *
 * 488 → 493 ON 2026-09-13: the five in
 * `claimed-slice-says-someone-is-on-it.browser.test.ts`, and they split two
 * ways. TWO are the defect — a `claimed` branch and a `wip` one, the two states
 * `startabilityVerdict` answers `someone-is-on-it` for on one line, each
 * asserting the sentence is gone AND the status word survives. THREE are
 * controls, and they are what stops the fix over-firing: an unclaimed eligible
 * branch keeping its sentence word for word, a null startability falling
 * through to today's behaviour, and the two claimed states agreeing with each
 * other.
 *
 * Re-derived against the main this branch sits on, per this file's own rule,
 * rather than by arithmetic: the gate reported 48 files and 493 `it(`.
 */
// 493 → 497 ON 2026-09-16: the four in `plan-cost-badge.browser.test.ts`
// named above. Added, not moved — no file lost an `it(` for these to appear.
//
// 497 → 498 ON 2026-09-18: one in `supervisor-badge.browser.test.ts`, for the
// fourth supervisor state `died`. Added, not moved — `EXPECTED_FILES` is
// unchanged, since it joins a file that already drove a browser page.
//
// It is a browser assertion rather than a domain one because the client CASTS
// its payload instead of parsing it: a state the renderer does not know fails
// no type check anywhere, it reaches the DOM as an attribute nothing draws. So
// the claim is *the fourth word arrives in `data-fleet-supervisor-state` and
// its sentence is on the page* — and the sentence half is the discriminating
// one, because `quiet` renders no detail element at all, so a state given the
// wrong prominence would show its label and silently drop the only text
// explaining what died.
//
// Re-derived by running this gate rather than by arithmetic, per this file's
// own rule: it reported 498.
//
// 498 → 499 ON 2026-09-22: one in `working-shows-every-agent.browser.test.ts`,
// for the agent BETWEEN SLICES — live, holding no branch. Added, not moved:
// `EXPECTED_FILES` is unchanged, since it joins a file that already drove a
// browser page, and no file lost an `it(` for it to appear.
//
// It is a browser assertion because that section had NO fixture for an agent
// without a branch — every agent in the suite carried one — which is why a
// whole day of three live agents rendering nothing looked plausible. The
// derivation is pinned in `test/unit/registry.test.ts`; this pins the page.
//
// Re-derived by running this gate rather than by arithmetic, per this file's
// own rule: it reported 499.
// 499 → 503 ON 2026-09-24, from two branches that each added to the same base:
//   +3  `a-plan-less-row-is-not-a-plan.browser.test.ts` (main)
//   +1  `supervisor-badge.browser.test.ts` — a running fleet that stopped
//       ticking, `state: 'up'` at `warn`; a browser assertion because `up`
//       rendered nothing before, and the claim is that the banner now appears
//       with its detail
// Added, not moved: `EXPECTED_FILES` counts the new file and nothing lost an
// `it(`. THE SUM IS THE RESOLUTION — each side read 502 and 500 against a base
// of 499, so taking either would drop the other's tests and fail this gate.
// 503 → 509 on 2026-09-26: the six `it(` in `mine-filter.browser.test.ts`.
// Added, not moved — `EXPECTED_FILES` counts the new file and nothing lost an
// `it(`. Re-derived against the main this branch sits on rather than by
// arithmetic on a stale one, which is the lesson the 454 round trip above
// records.
// 509 → 515 on 2026-09-26: the six `it(` in `interrogate-card.browser.test.ts`.
// Added, not moved. `plan-rounds-badge.browser.test.ts` rewrote one `it(` in
// place (absent rounds now render), so its count is unchanged.
// 515 → 516 on 2026-09-27: the single `it(` in `draft-plan-row.browser.test.ts`.
// Added, not moved — `EXPECTED_FILES` counts the new file and nothing lost an
// `it(`. Re-derived against the main this branch sits on rather than by
// arithmetic on a stale one.
// 516 → 518 on 2026-09-29: two `it(` added to `mine-filter.browser.test.ts`
// for the Plans tab's filter. Added, not moved; no file was added.
// 518 → 524 on 2026-09-29: the six `it(` in `sprint-exempt.browser.test.ts`.
// Added, not moved — `EXPECTED_FILES` counts the new file.
// 524 → 527 on 2026-09-30: the three `it(` in
// `plan-row-names-its-ticket.browser.test.ts`. Added, not moved —
// `EXPECTED_FILES` counts the new file.
// 527 → 533 on 2026-09-30: the six `it(` in
// `plan-row-verdict-once.browser.test.ts`. Added, not moved —
// `EXPECTED_FILES` counts the new file, and no file lost an `it(`.
// 533 → 535 on 2026-10-01: `plan-row-verdict-once.browser.test.ts` became
// `plan-row-shows-plan-status-only.browser.test.ts` and went from six `it(` to
// eight — a page-wide no-verdict case and a `pending` fold case. Renamed, not
// moved; `EXPECTED_FILES` is unchanged.
// 535 → 536 on 2026-10-01: one `it(` added to
// `unplanned-issues.browser.test.ts` for the unaskable issue list's absence
// row (#1131). Added, not moved; no file was added.
// 536 → 538 on 2026-10-01: two `it(` in the new
// `sprint-switch.browser.test.ts`, for a selected sprint that closes (#1145) —
// one that it stops filtering and forgets the slug, one that a second selected
// sprint keeps filtering. A file was added, so `EXPECTED_FILES` moves too.
// 538 → 540 on 2026-10-02: two `it(` in the new
// `a-handed-slice-reads-as-taken.browser.test.ts` (#1150) — one that the handed
// agent's own row carries the note, one that NOT STARTED holds no row for the
// branch. A file was added, so `EXPECTED_FILES` moves too.
// 540 → 544 on 2026-10-03: four `it(` in the new
// `an-unnamed-desk-says-so.browser.test.ts` (#1101), for the row of a desk no
// manifest names. A file was added, so `EXPECTED_FILES` moves too.
// 544 → 546 on 2026-10-05: two `it(` in `agents-tab.browser.test.ts`, for the
// "brief asked" and "brief failed" notes on a single-branch slice row. They
// join a file that already drove a page, so `EXPECTED_FILES` is unchanged.
// 546 → 548 on 2026-10-05: two `it(` in the new
// `question-renders-waiting-on-you.browser.test.ts` (#1287). A file was added,
// so `EXPECTED_FILES` moves too.
// 548 → 549 on 2026-10-07: one `it(` in `agents-tab.browser.test.ts`, for a PR
// with running checks and unknown mergeability landing in WAITING ON A MACHINE
// (#1164). It joins a file that already drove a page, so `EXPECTED_FILES` is
// unchanged.
// 549 → 550 on 2026-10-09: one `it(` in `agents-tab.browser.test.ts`, for a
// merged slice whose stored checks are still `pending` showing no CI state
// (#1418). It joins a file that already drove a page, so `EXPECTED_FILES` is
// unchanged.
// 550 → 551 on 2026-10-09: one `it(` in `agents-tab.browser.test.ts`, for the
// brief writer's working indicator on a NOT STARTED row, absent on a sibling
// slice (#1417). It joins a file that already drove a page, so
// `EXPECTED_FILES` is unchanged.
// 551 → 554 on 2026-10-10: the three `it(` of `page-hears-channel.browser.test.ts`,
// a new file counted in `EXPECTED_FILES` above.
// 554 → 557 on 2026-10-10: two `it(` in `agents-tab.browser.test.ts`, for the
// default-branch status in the panel (red shows, green shows nothing), and one
// in `pr-checks-not-asked.browser.test.ts`, for the commit the checks ran on.
// Both files already drove a page, so `EXPECTED_FILES` is unchanged.
// 557 → 558 on 2026-10-11: one `it(` in `page-hears-channel.browser.test.ts`,
// proving two pages of one browser open one stream. The file already drove a
// page, so `EXPECTED_FILES` is unchanged.
// 558 → 560 on 2026-10-12: the two `it(` of `refuted-badge.browser.test.ts`,
// a new file counted in `EXPECTED_FILES` above.
// 579 → 581 on 2026-10-14: the two `it(` of
// `discovery-lanes-by-topic.browser.test.ts`, a new file counted in
// `EXPECTED_FILES` above.
// 581 → 587 on 2026-10-14: the six `it(` of
// `discovery-groups-toggle.browser.test.ts`, a new file counted in
// `EXPECTED_FILES` above.
// 587 → 588 on 2026-10-15: the one `it(` of
// `a-draft-plans-slices-nest-under-its-plan-row.browser.test.ts`, a new file
// counted in `EXPECTED_FILES` above.
// 588 → 590 on 2026-10-15: the two `it(` of
// `discovery-mine-filter.browser.test.ts`, a new file counted in
// `EXPECTED_FILES` above — the Only-my-work checkbox widened onto Discovery's
// story and ticket lanes, hiding a colleague's row of each while keeping the
// unowned ones.
// 590 → 592 on 2026-10-16: two `it(` in `unplanned-issues.browser.test.ts`,
// for the `Assigned to you · N` sub-header and a ticket row's type/owner
// badge rendering together, and for a ticket with neither field showing no
// badge at all. The file already drove a page, so `EXPECTED_FILES` is
// unchanged.
// 592 → 595 on 2026-10-16: the three `it(` of
// `row-placement-quiet-and-ended-desk.browser.test.ts`, a new file counted in
// `EXPECTED_FILES` above.
// 595 → 597 on 2026-10-17: one `it(` in `agents-tab.browser.test.ts`, for the
// plan head showing its own PR link and a tally scoped to what it heads
// (#1760/#1742), and one in `mine-filter.browser.test.ts`, for the "Only my
// work" empty-lane message (#1793). Both files already drove a page, so
// `EXPECTED_FILES` is unchanged.
// 597 → 599 on 2026-10-17: the two `it(` of
// `long-ticket-title-keeps-plan-name.browser.test.ts`, a new file counted in
// `EXPECTED_FILES` above.
// 599 → 600 on 2026-10-18: one `it(` in
// `row-placement-quiet-and-ended-desk.browser.test.ts`, for a released ended
// desk landing as an agent row in Quiet with its note. The file already
// drove a page, so `EXPECTED_FILES` is unchanged.
// 600 → 601 on 2026-10-19: one `it(` in `mine-filter.browser.test.ts`, proving
// the "no identity configured" hint stays hidden while `/api/board` has not
// yet answered, even though `/api/fleet` already mounted the control (#2079).
// The file already drove a page, so `EXPECTED_FILES` is unchanged.
// 601 → 608 on 2026-10-19: the seven `it(` of `plan-link-click.browser.test.ts`,
// a new file counted in `EXPECTED_FILES` above.
// 608 → 607 on 2026-10-20: `the-delivery-tab-renders-one-chip-row` replaced the
// per-sprint checkboxes and the sprint card's tab-wide hidden/exempt total with
// one chip row (#2080). `sprint-switch.browser.test.ts` lost the one `it(` that
// tested selecting a SUBSET of Active sprints — the chip is all-or-nothing, so
// no subset exists to test. `sprint-exempt.browser.test.ts` lost the two `it(`
// that asserted the removed tab-wide `data-sprint-report`/`data-sprint-hidden`/
// `data-sprint-exempt-count` totals, which have no replacement: the new control
// reports per ACTIVE SPRINT, never for the whole tab. `delivery-filters.browser.test.ts`
// adds its own two `it(`, a new file counted in `EXPECTED_FILES` above. Net:
// −1 − 2 + 2 = −1.
// 607 → 608 on 2026-10-22: the one `it(` of `green-draft-slice-render.browser.test.ts`,
// a new file counted in `EXPECTED_FILES` above.
// 608 → 610 on 2026-10-23: the two `it(` of `story-filter-reduced-slug.test.ts`,
// a new file counted in `EXPECTED_FILES` above.
// 610 → 611 on 2026-10-23: one `it(` in `unplanned-issues.browser.test.ts`,
// for a Jira-keyed issue a plan references not showing in the inbox. The file
// already drove a page, so `EXPECTED_FILES` is unchanged.
// 611 → 616 on 2026-10-23: five `it(` in `agents-tab.browser.test.ts`, one per
// PR status level/case (info absent, warning-stale, error, 429-with-backoff,
// notices-in-disclosure) for bug/the-board-shows-the-pr-level-and-diagnostics.
// The file already drove a page, so `EXPECTED_FILES` is unchanged.
// 616 → 621 on 2026-10-24: five `it(` in `agents-tab.browser.test.ts`, the
// subset-selection coverage #2137 removed (one Active sprint renders no
// per-sprint chips, a per-sprint chip narrows to that sprint, a row in the
// one selected sprint shows no slug, a reload restores the selection, a
// stale slug reads as "all") for bug/this-sprint-selects-a-sprint-subset-ui.
// The file already drove a page, so `EXPECTED_FILES` is unchanged.
// 621 → 622 on 2026-10-24: one `it(` in `story-filter-reduced-slug.test.ts`,
// proving the parser reduces a Markdown-link `Story:` field to its text
// (bug/story-lint-reduces-link-form-story). The file already drove a page via
// its `../catalogue/build.js` import, so `EXPECTED_FILES` is unchanged.
// 622 → 623 on 2026-10-24: one `it(` in `plan-link-click.browser.test.ts`,
// for a remembered click whose board later lands without the card, proving
// the new board-unreachable signal resolves it early (bug/board-client-fetch-
// bound-and-click). The file already drove a page, so `EXPECTED_FILES` is
// unchanged.
// 623 → 624 on 2026-10-25: one `it(` restored in `sprint-switch.browser.
// test.ts`, for a stale `?deliverySprint=` slug on load reading as "all
// Active sprints" rather than "zero rows" (bug/chip-and-inbox-tests-can-
// fail). The file already drove a page, so `EXPECTED_FILES` is unchanged.
// 624 → 626 on 2026-10-27: two `it(` in `restart-control.browser.test.ts`,
// a new file counted in `EXPECTED_FILES` above.
// 626 → 627 on 2026-10-28: one `it(` in `discovery-ticket-card.browser.
// test.ts`, proving a fresh `?tab=discovery` load leaves Create plan and
// Create story enabled rather than reading the Delivery-tab-only fleet poll
// as refused (bug/discovery-tab-disables-create-plan-story). The file already
// drove a page, so `EXPECTED_FILES` is unchanged.
// 627 → 630 on 2026-10-28: three `it(` in `mine-filter.browser.test.ts`, for
// the hide/show-unknown control gated on the unknown count (plot-mine-mode-
// control). The file already drove a page, so `EXPECTED_FILES` is unchanged.
// 630 → 631 on 2026-10-28: one `it(` in `agents-tab.browser.test.ts`, for a
// blocked-by mark that reaches a WORKING blocker of the second plan
// (bug/a-blocked-slice-links-to-its-blocker). The file already drove a page,
// so `EXPECTED_FILES` is unchanged.
// 631 → 638 on 2026-10-29: two `it(` in the new `fleet-read-ref-age.browser
// .test.ts`, four in the new `sprint-item-destination.browser.test.ts`, and
// one more in the already-counted `plan-source.browser.test.ts`, for the
// frozen-age state once `/api/board` goes unreachable. `EXPECTED_FILES`
// moves by 2, matching the two new files.
// 638 → 644 on 2026-11-01: one `it(` in the new `every-plan-reference-shows-
// its-issue.browser.test.ts` and five in the new `panels-show-the-prefix.test
// .ts`. `EXPECTED_FILES` moves by 2, matching the two new files.
// 645 → 649 on 2026-11-06: four `it(` in the new `plan-card-grammar.browser
// .test.ts` (one-card-grammar). `EXPECTED_FILES` moves by 1, matching the file.
// 649 → 652 on 2026-11-06: three `it(` in the new `plan-card-renders-safely
// .test.ts`. `EXPECTED_FILES` moves by 1, matching the file.
// 652 → 657 on 2026-11-06: in `plan-card-grammar.browser.test.ts` the
// on-card reason test became the tooltip test and two more `it(` were added
// (kind icon, action band); two `it(` in `plan-card-renders-safely.test.ts`
// (kind icon, disabled control); one in `unreachable-overlay.browser.test.ts`
// (Deliver dims on a frozen page). The files already drove a page, so
// `EXPECTED_FILES` is unchanged.
// 657 → 658 on 2026-11-06: one `it(` in `plan-card-grammar.browser.test.ts`
// for the Octicon kind icons drawn at the text's size. The file already drove
// a page, so `EXPECTED_FILES` is unchanged.
// 658 → 659 on 2026-11-06: in `plan-card-grammar.browser.test.ts` the
// expand-in-place PR test became the PR popover test, and one `it(` was added
// for the sprint link and the link style. `EXPECTED_FILES` is unchanged.
// 659 → 661 on 2026-11-06: two `it(` in `plan-card-grammar.browser.test.ts`,
// for the footer's action group wrapping whole at 320 px and for the `⋯` More
// actions menu. `EXPECTED_FILES` is unchanged.
// 661 → 662 on 2026-11-06: one `it(` in `plan-card-grammar.browser.test.ts`
// for a long action refusal wrapping in its own row inside a 320 px card.
// 662 → 665 on 2026-11-06: two `it(` in `plan-card-grammar.browser.test.ts`,
// for the sprint link's `/?sprint=<slug>` route and for a running action
// keeping its state in the closed More actions menu, and one in
// `button-claims.browser.test.ts` for the dispatched notice outliving Start
// work. The files already drove a page, so `EXPECTED_FILES` is unchanged.
// 665 → 667 on 2026-11-06: one `it(` in `button-claims.browser.test.ts` for the
// notice returning once the wait runs out, and one in
// `plan-moves-through-sections.browser.test.ts` for the notice beside Start
// work in an agent row's menu. `EXPECTED_FILES` is unchanged.
// 667 → 671 AND 82 → 83 FILES on 2026-11-07: four `it(` in the new
// `story-card-grammar.browser.test.ts`. Added, not moved.
// 671 → 673 on 2026-11-07: two `it(` in the new `settings-view.browser.test.ts`.
// `EXPECTED_FILES` moves by 1.
// 675 → 678 on 2026-11-08: the three tests of `record-lag.browser.test.ts`.
// 679 → 676 on 2026-11-10: `delivery-tab-sections` removed three tests that asserted tallies the Delivery tab no longer
// shows (`sprint-exempt` x2, `unplanned-issues` x1).
// 677 → 678 on 2026-11-12: the one `it(` in the new `loose-ends-show-under-unblock.browser.test.ts`. Added, not moved.
// 678 → 682 on 2026-11-12: the four tests of the new `delivery-rows.browser.test.ts`. Added, not moved.
// 683 → 684 on 2026-11-17: the one `it(` the fleet card adds to `fleet-settings.browser.test.ts`. Added, not moved.
// 684 → 677 on 2026-11-17: the Tickets section replaced the old ticket block (nine tests of its row gone, three of the section new, 675), and the two `it(` of `a-fleet-row-shows-its-role-chip.browser.test.ts` were added.
// 677 → 678 on 2026-11-17: the one `it(` that marks the three You groups, added to `loose-ends-show-under-unblock.browser.test.ts`. Added, not moved.
// 678 → 679 on 2026-11-17: the one `it(` that keeps a loose branch of unknown owner under Unblock in strict Mine, added to `loose-ends-show-under-unblock.browser.test.ts`. Added, not moved.
// 679 → 675 on 2026-11-17: a design or verify run is a Fleet row, so the Plan runs rows are gone. `plan-link-click.browser.test.ts`
// lost the five tests that clicked a plan name in that section (the plan row's link keeps its two in the same file), and
// `spec-run-rows.browser.test.ts` gains one for the empty case.
// 675 → 676 on 2026-11-17: the one `it(` that checks the Work items header counts and group column names, added to `delivery-tab-sections.browser.test.ts`. Added, not moved.
// 676 → 677 on 2026-11-18: the one `it(` that checks each At a gate item shows one linked mark per gate, added to `delivery-tab-sections.browser.test.ts`. Added, not moved.
// 677 → 678 on 2026-11-18: the one `it(` that checks the Progress and Waits on cells, added to `delivery-tab-sections.browser.test.ts`. Added, not moved.
// 678 → 679 on 2026-11-17: the one `it(` that shows Delete and no Release on a closed PR, added to `loose-ends-show-under-unblock.browser.test.ts`. Added, not moved.
// 679 → 681 on 2026-11-18: the two `it(` that place the Fleet switches in the heading and show today's output tokens, added to `fleet-settings.browser.test.ts`. Added, not moved.
// 681 → 682 on 2026-11-18: the one `it(` that shows a Draft plan in You as one row with chips and five column headers, added to `draft-plan-row.browser.test.ts`. Added, not moved.
// 683 → 684 on 2026-11-18: the one `it(` in `person-comment-under-blocks-delivery.browser.test.ts`. Added, not moved.
// 684 → 685 on 2026-11-18: the one `it(` that shows the to-do list above the cards, added to `delivery-tab-sections.browser.test.ts`. Added, not moved.
// 685 → 686 on 2026-11-18: the one `it(` that shows the release card above Work items and anchors its to-do line, added to `release-approve.browser.test.ts`. Added, not moved.
// 686 → 688 on 2026-11-18: the one `it(` that checks the My sprint toggle switches the status card and the rows, added to `delivery-filters.browser.test.ts`, and the one that checks the My sprint chip is disabled while the reader owns no Active sprint, added to `agents-tab.browser.test.ts`. Added, not moved.
// 688 → 689 on 2026-11-18: the one `it(` the Delivery tab footer adds to `fleet-read-ref-age.browser.test.ts`, for the line without a path and the details button. Added, not moved.
// 689 → 690 on 2026-11-19: the one `it(` that shows the My sprint chip renaming and narrowing the Delivery section, in the new `sprint-delivery-scope.browser.test.ts` (92 → 93 files). Added, not moved.
// 690 → 695 on 2026-11-19: the five `it(` in the new `delivery-tab-screenshots.browser.test.ts` (93 → 94 files). Added, not moved.
// 695 → 699 on 2026-11-19: the four `it(` in the new `delivery-fleet-look.browser.test.ts` (94 → 95 files). Added, not moved.
// 699 → 701 on 2026-11-19: the two `it(` in the new `delivery-work-items.browser.test.ts` (95 → 96 files). Added, not moved.
// 701 → 704 on 2026-11-19: the three `it(` in the new `delivery-tab-header.browser.test.ts` (96 → 97 files). Added, not moved.
// 704 → 708 on 2026-11-19: the four `it(` in the new `release-delivery-visual.browser.test.ts` (97 → 98 files). Added, not moved.
// 708 → 712 on 2026-11-19: the four `it(` that check the Tickets card and the footer line from `delivery-bottom.css`, added to `tickets-section.browser.test.ts`. Added, not moved.
// 712 → 714 on 2026-11-19: the one `it(` that colours the You groups from the hue tokens, added to `delivery-tab-screenshots.browser.test.ts`, and the one that colours the open-questions chip by the domain tone, added to `draft-plan-row.browser.test.ts`. Added, not moved.
// 714 → 718 on 2026-11-19: the two `it(` that check a clean-up row's one menu holds Release on a claim-only branch and that the group deletes its quiet branches one by one, added to `loose-ends-show-under-unblock.browser.test.ts` beside the rewritten menu test; the one that checks one Fleet row per agent and the not-working list, added to `delivery-fleet-look.browser.test.ts`; and the one that checks the to-do lines share one grid, added to `delivery-tab-header.browser.test.ts`. Added, not moved.
// 718 → 722 on 2026-11-19: the four `it(` in the new `release-delivery-fold.browser.test.ts` (98 → 99 files). Added, not moved.
// 722 → 719 on 2026-11-20: the activity mark became a braille spinner in the Status cell, so the travelling dot, its track and its glow are gone. `activity-mark.browser.test.ts` lost four `it(` that asserted only those: the travel returning to its start, the dot resting at one end under reduced motion, one track carrying one dot, and the unpushed mark set apart by glow. Two `it(` merged into others in the same file: the pace ratio into the exact 80 ms and 220 ms durations, and the local-signals-not-group check into the same test, whose fixture differs only in `localDirty`; `activityPace` is pinned in `test/unit/agent-list.test.ts`. `group-activity.browser.test.ts` gains one, for an open section showing no heading spinner.
// 719 → 721 on 2026-11-20: the two `it(` that check a slice's PR and branch draw as one bordered link tuple with the branch named in full in its title, and that a ticket segment takes the `--hue-violet` colour, added to `tuple-row.browser.test.ts`. Added, not moved.
// 721 → 724 on 2026-11-20: the three `it(` added to `delivery-tab-sections.browser.test.ts` for the section folds: a click on a header count or switch leaves the fold unchanged, a folded Machine section renders no machine line, and a You count link opens its folded section and marks the target. Added, not moved.
// 724 → 725 on 2026-11-20: the `it(` added to `delivery-fleet-look.browser.test.ts` for a header whose only not-working entries are unread: the amber unread sentence shows, with no registry fact and no not-working toggle. Added, not moved.
// 725 → 730 on 2026-11-20: the five `it(` in the new `delivery-tuples.browser.test.ts` (99 → 100 files): four surfaces drawn as link tuples, and one 320 px check run in light and dark. Added, not moved.
// 730 → 731 on 2026-11-21: the one `it(` that checks an empty Fleet section shows its stopped frame and an empty Work items group shows "— none", added to `unplanned-issues.browser.test.ts`. Added, not moved.
// 731 → 732 on 2026-11-21: `delivery-tab-header.browser.test.ts` checks the one Delivery header in five `it(` where it checked the two-column header and the to-do list in four: the reading groups side by side with a rule at 1280 px, stacked at 320 px, a non-zero blocks-delivery number in --hue-red, no fold in the header, and `open ›` opening a folded section. The to-do-line and fleet-card assertions in `release-approve`, `delivery-tab-sections`, `delivery-fleet-look` and `fleet-settings` moved to the header's groups and the Fleet section's switches, one `it(` for one. Added, not moved.
// 732 → 734 on 2026-11-21: the two `it.each(` in the new `row-menu-column.browser.test.ts` (100 → 101 files): the Do cell last at one x in every section, and no horizontal scroll at 320 px, each run in light and dark. Added, not moved.
// 734 → 737 on 2026-11-21: the three `it(` added to `release-approve.browser.test.ts` for the Release group's slot: a disabled button draws a dashed border and an enabled one a solid border, the slot keeps its place under a short and a long status line, and the page scrolls no wider than 320 px. Added, not moved.
// 737 → 739 on 2026-11-21: the two `it(` added to `delivery-tab-sections.browser.test.ts`: a folded summary chip opens its section, and a folded Fleet heading keeps its spinner. Added, not moved.
// 739 → 740 on 2026-11-21: the one `it(` that checks a conflict fixer's row names its finding on a green, review-clean PR, added to `a-fleet-row-shows-its-role-chip.browser.test.ts`. Added, not moved.
// 740 → 742 on 2026-11-22: the two `it(` added to `delivery-tab-sections.browser.test.ts`: a blocker mark opens the folded Queued group that holds its slice, and an `← agents:` link opens the folded Fleet section that holds its agent. Added, not moved.
// 742 → 744 on 2026-11-22: `loose-ends-show-under-unblock.browser.test.ts` replaces the `it(` that bulk-deleted the quiet branches with one that groups a claimed and a deletable branch into one Unblock row, each with its own reason and no bulk control on the heading; `delivery-rows.browser.test.ts` gains two, for the triage link and the unread notice under the You rows. Two added, one replaced.
// 744 → 746 on 2026-11-22: the two `it(` that check the Delivered by the sprint and Found during the sprint groups render folded with their label and "— none", and open on their rows, added to `tickets-section.browser.test.ts`. Added, not moved.
// 746 → 754 on 2026-11-22: two `it(` added to `delivery-work-items.browser.test.ts`, one for a long status pill kept whole beside a long branch ellipsised with its full name on hover, and one for an empty group's "— none" row inside the grid. Six counted again in `agents-tab.browser.test.ts`: its line comment naming `changeset-release/*` opened a block comment for `stripComments`, which hid the six `it(` up to the next `*/`, and the rewrite of that test removed the comment. Two added, six existing ones counted, none removed.
// 754 → 756 on 2026-11-22: the two `it(` for the activity signals' layout: an idle row's reserved spinner slot is as wide as an active row's and its status text starts at the same x, added to `activity-mark.browser.test.ts`; and a working Fleet agent's Doing now spinner and the header's Fleet label spinner are seen, with a blocked agent's empty slot as wide, added to `delivery-fleet-look.browser.test.ts`. The fade's length, `activitySignal`, `doingPace` and the Mine-free header pace are unit properties in `test/unit/agent-list.test.ts`, `test/unit/delivery-header-of.test.ts` and the domain suite. Added, not moved.
// 756 → 758 on 2026-11-22: the two `it(` added to `release-delivery-fold.browser.test.ts` for an opened plan row's slice lines: each line's ⋯ cell starts at the plan row's ⋯ cell, the merged line's empty cell included, and Start work in a line's ⋯ posts that line's branch. Added, not moved.
// 758 → 762 on 2026-11-23: `fleet-settings.browser.test.ts` replaces the two `it(` that held the switches in the Fleet heading with two that hold them in the switch row at the top of the open section, and gains three: no switch outside `[data-section="fleet"]`, the switch row above a stopped fleet's empty frame, and a folded Fleet section that shows no switch and opens from a held group's link with `#fleet-controls` in view. `a-fleet-row-shows-its-role-chip.browser.test.ts` gains one, for one state pill after the spinner slot in each agent row's Doing now cell. Four added, two replaced.
// 762 → 763 on 2026-11-27: one `it(` added to `plan-card-grammar.browser.test.ts`: the Supersede dialog posts a trimmed `owner/repo:slug`, holds its submit for `owner/repo:`, and a superseded card shows `superseded by owner/repo:next · unverified`. Added, not moved.
// 763 → 764 on 2026-11-28: the one `it(` in the new `release-hold.browser.test.ts` (101 → 102 files): the release row shows the hold line, the disabled Hold with its reason and the enabled Lift. Added, not moved.
// 764 → 765 on 2026-11-29: the one `it(` in the new `a-stale-reading-names-its-age.browser.test.ts` (102 → 103 files): a stored slice line shows `as of 2026-11-28 10:05 UTC` and a fresh one shows none. Added, not moved.
// 765 → 766 on 2026-11-29: one `it(` added to `release-approve.browser.test.ts`: off `http://localhost:<port>` the Approve release button is disabled with the origin reason, naming the local board and an SSH tunnel, as its title. Added, not moved.
// 766 → 767 on 2026-12-01: one `it(` added to `release-approve.browser.test.ts`: at 1280 px the release cell shows the version unclipped and the disabled button's reason in at most two lines. The test that held the slot at the group's top right is rewritten to hold it under the title. One added, one rewritten.
// 767 → 770 on 2026-12-02: the three `it(` in the new `test/unit/a-card-names-its-planning-repository.test.ts` (103 → 104 files): a clone plan's card shows the clone's `owner/repo`, an own plan's card shows none, and facts with no `planningRepo` render without throwing. Added, not moved.
// 770 → 771 on 2026-12-05: one `it(` added to `mine-filter.browser.test.ts`: with Mine on, the Release delivery section hides the plan row another person owns and keeps the reader's own, and Mine off shows both again. Added, not moved.
// 771 → 772 on 2026-12-06: `discovery-mine-filter.browser.test.ts` splits its Mine-checked test in two: with Mine on and no strict key, Discovery hides the unassigned ticket and story and the control reads «show 2 unknown»; one press of «show N unknown» shows them again. One rewritten, one added.
// 772 → 774 on 2026-12-06: the two `it(` in the new `the-board-fits-a-phone.browser.test.ts` (104 → 105 files): every view tab stays inside a 320 px viewport at a 20 px root font and takes a click, and the Planning tab at 375 px has no page scroll, no card content past its card and a full `title` on a clamped card title. Added, not moved.
// 774 → 775 on 2026-12-06: one `it(` added to `the-board-fits-a-phone.browser.test.ts`: the Delivery tab at 375 and 320 px has no page scroll, no content past its card, and every Work items status pill shows its whole words inside its cell. Added, not moved.
// 775 → 776 on 2026-12-06: one `it(` added to `a-draft-plans-slices-nest-under-its-plan-row.browser.test.ts`: a Draft plan block of four slices says "still in review" and "slices wait" once, on the plan head, and every slice row keeps its `Interrogate` verb and its own note. Added, not moved.
// 776 → 777 on 2026-12-06: one `it(` added to `the-board-fits-a-phone.browser.test.ts`: the Discovery tab at 375 px stacks its three story lanes at least 300 px wide, with no page scroll, no card content past its card and a full `title` on a clamped card title. Added, not moved.
// 777 → 778 on 2026-12-07: one `it(` added to `folded-plan-pr-fold.browser.test.ts`: a click on the caret folds a plan group with an `unsliced-wave` row, and its head still names the exception. Added, not moved.
// 778 → 781 on 2026-12-08: the three `it(` in the new `amend-controls.browser.test.ts` (105 → 106 files): at 375 px the fleet agent row menu lists Amend and Hold for edit inside the menu, and the agent panel keeps its disabled reason, hold line, Lift and armed instruction field inside the panel. Added, not moved.
// 781 → 782 on 2026-12-08: the one `it(` added to `the-board-fits-a-phone.browser.test.ts`: with one sprint selected, a Work items row shows its tier label at 1280 px, and at 375 px the Must heading shows and no row content passes its card. Added, not moved.
// 782 → 783 on 2026-12-08: the one `it(` in the new `no-actor-under-blocks-delivery.browser.test.ts` (106 → 107 files): at 375 px a PR whose run log names `ci-red-attempts-spent` on its head sits under Blocks delivery with Fix CI and its consequence, and no content passes its card. Added, not moved.
// 783 → 785 on 2026-12-09: the two `it(` added to `fleet-settings.browser.test.ts`: the auto-admit switch sits beside auto-design and a click writes it, and at 375 px and 1280 px no switch label passes the Fleet card. Added, not moved.
// 785 → 786 on 2026-12-09: one `it(` added to `no-actor-under-blocks-delivery.browser.test.ts`: at 375 px a `route-next-sprint` row shows Accept disabled with `ticket-not-covering` and Send to fixer enabled, and no content passes its card. Added, not moved.
// 786 → 788 on 2026-12-09: the two `it(` in the new `delivery-ticket-plan-retry.browser.test.ts` (107 → 108 files): a `ticket-plan-missing` row shows its consequence and Retry disabled with `run-in-flight` at 375 px with no content past its card, and Retry enabled where the controller would retry. Added, not moved.
// 788 → 789 on 2026-12-09: the one `it(` added to `release-delivery-visual.browser.test.ts`, inside a loop over 1280 px and 375 px: a 20-slice plan of the catalogue scene `a-plan-with-twenty-slices` keeps every element inside its Slices cell, its caption's left edge on the bar's, and the page without horizontal scroll. Added, not moved.
// 789 → 790 on 2026-12-09: one `it(` added to `approve.browser.test.ts`: at 375 px a Draft plan whose author letter V and juror letter O disagree under `Shape gates: disagree` shows Approve disabled with both letters and `/plot-approve <slug> --who <handle>`, and the reason stays inside its card. Added, not moved.
// 790 → 792 on 2026-12-10: the two `it(` in the new `board-load-follow-up.browser.test.ts` (108 → 109 files): the Archived toggle during a held board request makes one follow-up carrying `archived=1` with one board request in flight, and a hidden tab that shows again makes one board request. Added, not moved.
// 792 → 798 on 2026-12-10: the six `it(` in the new `the-board-serves-under-a-path.browser.test.ts` (109 → 110 files): opened at the path without its slash, the page shows it with one and asks only under it; the plan modal and the plan page link under the path; a write reaches the board under the path; the same board at `/` asks and links the addresses of today; opened at `//evil.example/`, the page asks only its own origin; two boards behind one origin open a stream each. Added, not moved.
// 798 → 799 on 2026-12-11: the one `it(` in the new `main-run-blocked.browser.test.ts` (110 → 111 files): at 375 px the run main waits behind sits under You › Unblock with its age `1h`, its Open run link to the run's address, no page scroll and no content past its card. Added, not moved.
// 799 → 801 on 2026-12-11: the two `it(` added to `release-delivery-visual.browser.test.ts`: with the release split over two sprints a plan row shows `<sprint slug> · <Tier>` beside its plan name at 1280 px, and at 375 px no plan row's content passes its right edge, the plan name stays visible and the tier label hides. Added, not moved.
// 801 → 803 on 2026-12-11: the two `it(` in the new `a-proven-tracer-card-says-so.browser.test.ts` (111 → 112 files): a proven tracer card in Design shows `proven` and offers Deliver, and a slice named Setup that holds a `<!-- spike -->` branch shows the spike badge while its sibling shows none. Added, not moved.
// 803 → 804 on 2026-12-12: the one `it(` added to `the-board-serves-under-a-path.browser.test.ts`: behind the stripping proxy, the page's manifest link resolves under the path, the manifest, the touch icon and every manifest icon load through it, and `start_url` and `scope` resolve to it. Added, not moved.
// 804 → 810 on 2026-12-12: the six `it(` in the new `the-board-opens-offline.browser.test.ts` (112 → 113 files): online, no offline line and a write reaches the board; offline, the page opens from the copy with its age and every write control disabled with the reason; offline, a write goes to the network and fails; a plan read online shows from the copy, and a plan never read says offline; the copy opens under a path; and a second board on the same origin replaces the first board's copy. Added, not moved.
// 810 → 811 on 2026-12-14: the one `it(` in the new `a-base-hold-disables-dispatch.browser.test.ts` (113 → 114 files): a slice whose plan's base reads `base-unreadable` shows Start work disabled with that note, and its sibling slice with no hold shows Start work enabled. Added, not moved.
// 811 → 820 on 2026-12-15: the four `it(` in the new `board-tabs.browser.test.ts` and the five in the new `extension-outside-repo.test.ts` (114 → 116 files): three tabs with Delivery registered and two without; `?tab=delivery` and `?tab=agents` open Planning and rewrite the address when no extension answers; `?tab=agents` opens Delivery when it is registered; an extension outside the repository is listed, answers its route, serves its client module, and mounts its tab and runs its cleanup on leaving it. Added, not moved.
// 820 → 823 on 2026-12-16: the two `it(` added to `board-tabs.browser.test.ts` and the one added to `the-board-opens-offline.browser.test.ts`: `?tab=delivery` stays in the address while `/api/extensions` does not answer and opens Delivery once a later read answers; a client module whose mount throws is named in its tab; offline, `?tab=delivery` opens Delivery from the extension list the service worker kept and keeps the tab in the address. Added, not moved.
// 823 → 824 on 2026-12-16: the one `it(` added to `board-tabs.browser.test.ts`: a read of `/api/extensions` that never settles is given up, and a later read opens Delivery with `?tab=delivery` kept in the address. Added, not moved.
// 824 → 826 on 2026-12-16: the two `it(` in the new `release-section.browser.test.ts` (116 → 117 files): the Release section approves with the passkey and books as released with fleetd absent, once per backend from one declaration; and every control stays inside the section at 375 px. Added, not moved.
// 826 → 823 on 2026-12-16: the plan card no longer renders an enabled Start work, so the four `it(` in `button-claims.browser.test.ts` about its reassurance note become one asserting the card carries no Start work and no note, and the Start work spinner test in `spinner.browser.test.ts` goes, because its Approve sibling holds the same claim; the ref-latch test there moves from Start work to the armed Approve button. Removed with their subject, not moved.
// 823 → 827 on 2026-12-17: the four `it(` in the new `delivery-takeover-outside-repo.test.ts` (117 → 118 files): the fixture lies outside the repository; the board lists one `delivery` extension, the outside one with its client; it serves that client under `/api/ext/delivery/`; and the page shows one Delivery tab that mounts it, which hears a message of `/api/events`, reads the board payload and opens a plan. Added, not moved.
// 827 → 231 on 2026-12-17: `remove-the-delivery-tab` removes the Delivery extension. 596 `it(` leave with it: every `it(` of the 75 deleted files, and the `it(` on the Delivery or agents tab in `mine-filter`, `mock-board`, `plan-link-click`, `plan-moves-through-sections`, `sprint-item-destination`, `the-board-fits-a-phone`, `unreachable-overlay` and `a-proven-tracer-card-says-so`. Removed, not moved.
// 231 → 232 on 2026-12-18: the one `it(` in `release-pointer.browser.test.ts` (43 → 44 files): with a listed extension that replaces `release`, the Planning tab shows the pointer line and no Release section, and its link opens the extension's tab. Added, not moved.
// 232 → 233 on 2026-12-19: the one `it(` added to `plan-card-grammar.browser.test.ts` (#4317): the plan window names State, Sprint, Issue and Shape in header order where the plan declares them, and a plan with an empty sprint shows no Sprint row. Added, not moved; no file was added.
// 233 → 234 on 2026-12-20: the one `it(` added to `discovery-groups-toggle.browser.test.ts` (#4251): a story lane and a plan column show their rows newest-created first where the creation order disagrees with the activity or phase-date order. Added, not moved; no file was added.
// 234 → 235 on 2026-12-20: the one `it(` added to `settings-view.browser.test.ts` (#4346): Settings on http://localhost:<port> show one Remove button per declared origin that holds a passkey, and the click removes it. Added, not moved; no file was added.
const EXPECTED_TESTS = 235;
// 560 → 564 AND 62 → 63 FILES ON 2026-10-13: `spike-card-states.browser.test.ts`,
// the three spike card states and the confirm control. Added, not moved.
// 564 → 566 on 2026-10-13: one `it(` in `agents-tab.browser.test.ts`, for an
// old `?tab=` value rewritten to its new tab, and one in
// `mock-board.browser.test.ts`, for `?released=1` showing the released column
// (#1651). Both files already drove a page, so `EXPECTED_FILES` is unchanged.
// 566 → 568 on 2026-10-13: two `it(` in `agents-tab.browser.test.ts`, for the
// *Active sprint* button: a click checks every Active sprint box, and with no
// Active sprint it is disabled and names the reason (D32). The file already
// drove a page, so `EXPECTED_FILES` is unchanged.
// 568 → 569 on 2026-10-13: one `it(` in `agents-tab.browser.test.ts`, for the
// fleet's verify runs as plan-level rows in *Waiting on you* and *Working*,
// each counted, and the halted line once (#1640). The file already drove a
// page, so `EXPECTED_FILES` is unchanged.
// 569 → 574 on 2026-10-14: five `it(` in `mine-filter.browser.test.ts`, for
// *Waiting on you* saying what it hides (#1677 H2): the hidden-count sentence,
// its *at least* form, *show every ticket* with its *N of M* sentence, the
// unmatched notice, and *Only my work* over every ticket. The file already
// drove a page, so `EXPECTED_FILES` is unchanged.
// 574 → 575 AND 63 → 64 FILES ON 2026-10-14: `spec-run-rows.browser.test.ts`,
// the one `it(` showing a going spec run in *Working* and a failed one in
// *Waiting on you* with its restart command. Added, not moved.
// 575 → 579 AND 64 → 65 FILES ON 2026-10-14: `discovery-ticket-card.browser.test.ts`,
// four `it(` for the Discovery ticket card's state icon, shorthand-prefixed
// title, reference-and-age line, and Create plan / Create story on Open and
// In progress tickets, with no action on a Done ticket. Added, not moved.

/**
 * THE EXCEPTIONS — five on 2026-09-01, and the number is the whole assertion.
 *
 * A third tripwire beside the two above, and it tracks the one quantity the
 * plan is about: how many browser test files still need a board process. It
 * started at 33 by the plan's estimate, 32 by the Survey's count, and lands
 * at 5.
 *
 * **It is a count and not a list**, for the reason `EXPECTED_FILES` is derived
 * and this file's docblock argues at length: a list of names fails open, and a
 * list of exceptions fails open twice over — a file joins it by being added to
 * it. The count moves only when the entitled population moves, and the diff
 * that moves it has to say which file and which arm.
 *
 * **Lowering it is the interesting direction, and it has already happened
 * once.** This slice was written at 6, against a suite where a RENDERED
 * DOCUMENT was an entitlement: `renderPlanPage` takes a `repoRoot`, so a
 * document looked like a repository on disk. It is a `fetch` — `DocModal`
 * requests `<href>?embed=1` and injects the body — so the mock gained
 * `serveDoc`, `story-overlay` migrated whole, and this number came down by one
 * before the slice landed. The prediction was written here, the mock grew, the
 * count fell. That is what writing it down is for.
 *
 * Two of the five are held by an arm a richer mock could still retire: one that
 * could bind to a network interface would free `double-click` and `stuck-rows`.
 * The other three are structural in a way no mock reaches — `approve` needs a
 * POST that runs a real script, `dead-fetch` needs a real socket to abandon, and
 * `tiny-garden` asserts the page the SERVER assembles, where the board is the
 * thing under test rather than the thing serving the test.
 *
 * 5 → 6 on 2026-12-06: `the-board-serves-under-a-path`, by the server's own page
 * assembly arm — a plan page under a path, opened in a popup, and its `plan-back`
 * link — and the write arm, a POST past the same-origin check under the path. It
 * also reads `/api/events` through the proxy, which the mock does not serve.
 *
 * 6 → 7 on 2026-12-12: `the-board-opens-offline`, by the write arm — a POST to
 * `/api/approve` that the real handler refuses as not an object (until
 * 2026-12-17, `/api/fleet-controls`, which left with the board group) — and by
 * the service worker, which the real server serves at `/sw.js` and the mock
 * does not.
 *
 * 7 → 8 on 2026-12-15: `extension-outside-repo`, by the board extension arm —
 * the server imports an extension module from a plugin root outside the
 * repository, answers its route and serves its client module.
 *
 * 8 → 9 on 2026-12-17: `delivery-takeover-outside-repo`, by the board extension
 * arm — the server loads an outside extension with the id `delivery` in place
 * of the in-repo one and serves its client module.
 *
 * 9 → 8 on 2026-12-17: `stuck-rows` leaves with the Delivery tab it drove.
 */
const EXPECTED_EXCEPTIONS = 8;
