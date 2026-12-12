# The struck-population test pins no live count

> The sprint-item corpus asserts that the repository's own sprint files hold exactly 18 struck lines, so every sprint scope change reddens the corpus tier on every PR that selects it; the test asserts that the struck population is non-empty and that each struck line resolves to a slug on both sides, and counts a fixture population instead of the live estate.

## Status

- **State:** Released
- **Type:** bug
- **Sprint:** the-fleet-reads-what-it-delivered
- **Issue:** #4152
- **Assignee:** jwloka
- **Review:** pr
- **Impl:** own branches
- **Approved:** 2026-12-11, jwloka, plan-PR #4154 merged
- **Started:** 2026-12-11, Jan Wloka, `bug/the-struck-population-test-pins-no-live-count`
- **Delivered:** 2026-12-11
- **Released:** 2026-12-12, v2.47.0

## Changelog

- The corpus test "resolves the struck-through population on BOTH sides" no longer asserts a count over `docs/sprints/`. It asserts that the live population is non-empty and that every struck line resolves to a non-empty slug on both readers.
- An exact count moves to a fixture sprint directory with a known population, so a reader change that hides strikes still fails the test.
- A sprint scope change (`plot-sprint-member.mjs remove` or `defer`) never turns a code PR's CI red.

<!-- Board impact: none on the plan format, the template, the helper scripts or the `docs/plans` layout. The change is one corpus test. -->

## Motivation

`packages/domain/corpus/sprint-item.corpus.test.ts` asserts `expect(struck).toHaveLength(18)` over the repository's own sprint files (`:290` on `origin/main` at `ca979a6b9`, verified 2026-12-11). Each sprint scope change that strikes a line moves the number, and the number changes with no code change.

Measured 2026-12-10 to 2026-12-11, the pin broke twice from sprint changes alone:

- The split of `bitbucket-costs-what-it-reads` struck 9 lines, 6 to 15 (#4137). Until it merged, every PR that selected the corpus tier failed, including #3943 and #4134, whose fixer spent both attempts on a defect outside its slice.
- Moving three Musts to `the-review-findings-close` struck 3 more, 15 to 18 (#4150). The corpus job failed on release PR #4116.

The history of the file shows the same edit five times: `907eda9cd` (5), `e24984b9a` (6), `365f39615` (15), `ffc2136f0` (18), each a bookkeeping commit.

The pin has a purpose. Removing the `~~` carve-out could hide the struck population as easily as reconcile it: if both readers stopped seeing the strike, the slug test would compare `''` with `''` and pass. The resolution check in the same test (a real slug on each side for every struck line) carries that intent. The count only measures how many sprint changes happened. The comment's rule, "if the count moves the population changed, which is a finding and not a pass", holds for a fixed population and is false for a live one.

No other test of the corpus tier reads the struck count: the grep for `toHaveLength` over struck lines finds this one site.

## Design

### Approach

- **`[decision-live-nonempty]` The live estate asserts a floor and a resolution.** Over `docs/sprints/` the test asserts `struck.length > 0` and keeps the loop that requires a non-empty slug from both readers for every struck line. A population that falls to zero still fails, because it means both readers stopped seeing the strike or the estate lost its history.
- **`[decision-fixture-count]` An exact count reads a fixture.** A fixture sprint directory under `packages/domain/corpus/fixtures/` holds a known number of struck lines in several tiers. A test runs both readers over it and asserts the exact count and the slugs. If the shell reader loses the `~~` form, the fixture test fails even while the live estate still holds strikes the other reader sees.
- **`[decision-comment]` The comment states the new rule.** The "Measured" history lines (2026-09-29, 2026-12-10, 2026-12-11) leave the test body, which states what the test asserts. The footnote at the foot of the file keeps its measured counts as dated history.
- **`[decision-no-reader-change]` Neither reader changes.** The corpus contract forbids adjusting a side to pass. The slice edits the test and adds a fixture.

### Open Questions

- [ ] `[question-fixture-shape]` Does the fixture reuse the estate readers' `Estate` root (`production.ts`) by pointing `root` at a fixture directory with its own `docs/sprints/`? Recommendation: yes, because `readSprintRelease` and the TypeScript replica already take a root.
- [ ] `[question-floor]` Is a floor of one enough? Recommendation: yes. The fixture holds the exact count, and the live estate holds a floor that a legitimate cleanup of every strike would trip once, with a named reason.

## Slices

### The struck test counts a fixture

- `bug/the-struck-population-test-pins-no-live-count` — the live struck test asserts a non-empty population and a resolved slug on both sides, and a fixture sprint directory carries the exact count <!-- builds: the assertion change and comment in packages/domain/corpus/sprint-item.corpus.test.ts, a fixture under packages/domain/corpus/fixtures/sprint-item-struck/docs/sprints/ --> <!-- tests: the fixture test fails before the change, because no fixture exists and the live test is the only count; a manual check adds a struck line to a sprint file and the corpus tier stays green; a reader that stops matching `~~` makes the fixture test fail --> → #4174

## Notes

Created on 2026-12-11 from issue #4152. The sprint file is unchanged and `Sprint:` stays empty until a person assigns it.

The slice stays one branch: the assertion, the comment and the fixture change together.

**Docs to update:** the comment above the test and the footnote's count of struck lines in `sprint-item.corpus.test.ts`.

**Proposed MoSCoW tier:** Should. The defect stalls work and misleads a person: the red tier blames an unrelated PR, and a fixer spent both attempts on it. It loses and deletes nothing, and the fleet still runs.
