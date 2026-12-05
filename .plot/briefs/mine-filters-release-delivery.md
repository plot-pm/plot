## Implementation brief — mine-filters-release-delivery (slice: Release rows)

- **Plan (canonical):** docs/plans/2026-12-05-mine-filters-release-delivery.md on main
- **Approved:** 2026-12-05, jwloka, plan-PR #3907 merged
- **Branch:** `bug/mine-filters-release-delivery` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** per repo convention (Auto-review on; the plan's `Review:` is `pr`)

One slice, no slice above or below, no `waits:` line.

### What to build

With Mine on, the Delivery tab's Release delivery section lists plans owned by other people and, in strict mode, unowned plans too. Issue #3908 saw this on another repository's board: Mine hid 16 rows, and Release delivery still listed six unowned plans and the reader's one. The section's header counts and the Mine chip's counts do not match what the reader sees.

The cause is in `packages/board/src/app/lib/agent-rows/delivery-view.ts`. `SectionHiddenCounts` holds `you`, `work-items`, `fleet` and `tickets` only. `releaseScoped` and `sprintBlocks` build their blocks from every approved plan with no owner test, although each plan row already carries its owner (`planRow` calls `planRowFacts` with `ownerOf`, which asks `planOwner` in `packages/domain/src/rules/plan-owner.ts`). `mineCounts`, `mineHiddenCount` and `mineStrictControl` in `packages/domain/src/rules/mine-mode.ts` read the rows of those four sections, so an unowned release plan is neither counted nor hidden.

Build on what exists:

- Add a rule `releasePlanShown(owner, reader, mode)` in the domain package, next to `mine-mode.ts`. It uses the rule `mineMode` already applies to rows: the reader's own plan shows; a plan owned by someone else hides in `mine-and-unknown` and `mine`; an unowned plan hides only in `mine`; every plan shows in `all`.
- Filter `plans` through the rule in `releaseScoped` and `sprintBlocks` before `stripStateCounts`, `headerCounts` and `releaseDeliveryHeader`, so every header count reads the shown plans. Drop a block left with no plan. A section left with no block shows the Mine-hidden frame the other sections show.
- Add `release-delivery` to `SectionHiddenCounts`, counted as the plans the unfiltered blocks hold minus the plans the filtered blocks hold. Add that count to the Mine chip's total and to the unknown count `mineStrictControl` reads.

The plan is canonical; this is orientation.

### Settled decisions — do not re-derive them

- **The decision is a domain property, not a `.tsx` condition.** Repo rule: every rendered state is a domain property. Computing the filter in a component makes it testable only by starting a board server (42 of 43 browser tests started one when this was measured). Put `releasePlanShown` in `packages/domain/src/rules/` and call it from `deliveryView`.
- **Reuse `mineMode`'s owner semantics; do not invent a second rule.** Owner comes from `planOwner`, already on the row. A second way to read the owner would drift.
- **Header counts read the shown plans, not the filtered-out total.** Counting hidden plans in the header is the bug's second symptom (#3908).
- **Open question `[question-card-owner]` is settled for this plan: do not hide `releasePersonCards`.** A card is the release's people, not a plan row, and #3908 names plan rows only. Leave the cards as they are. Do not edit the plan to resolve the question; report it if you think the answer is wrong.
- **Absent is not false.** An unowned plan (no owner answer) is not "someone else's". It hides only in strict `mine` mode, as unowned rows do in the four sections.
- Arrow functions for every function you write. The unit is the function: do not convert neighbouring declarations in `delivery-view.ts`. Write TSDoc that states behaviour only, no decision history.

### Done when

The plan's slice `tests:` annotation is the specification. Unit tests live in `packages/board/test/unit` and must fail before the fix:

- a `deliveryView` with Mine in `mine-and-unknown` hides another owner's release plan and keeps an unowned one; in `mine` it hides both; in `all` it keeps both
- `sectionHiddenCounts` gives `release-delivery` the hidden plans
- the strict control's unknown count includes an unowned release plan
- the header's plan count reads the shown plans (catches an implementation that filters rows but leaves the counts on the full set)
- a section with every plan hidden shows the Mine-hidden frame (catches a section that renders empty)
- one browser case in `packages/board/test/integration/mine-filter.browser.test.ts`: with Mine on, another owner's release plan row is not rendered (the rule is decided in the domain; this test proves it is seen)

Cover the `my-sprint` scope as well as the release scope: `sprintBlocks` and `releaseScoped` are two separate build paths, and a fix in one passes the other's tests.

Plus: a changeset for the board package (`@plot-pm/board`) with the description first and any `bumps:` block last. Do not commit the rebuilt board bundle; `scripts/check-no-bundle-diff.sh` refuses it. Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Run no full suite and no `test:e2e` locally.

The slice touches no `.sh` file. If that changes, `scripts/check-shell-lines.sh` refuses a pull request whose shell under `skills/` is longer than at its merge base, and growth is paid for in the same change.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (add `--draft` while the work moves). It records `→ #<number>` in the plan; never edit the plan by hand. Push the first real commit as soon as it exists. Do not run `gh pr create`.

### Scope guard

This branch owns:

- `packages/board/src/app/lib/agent-rows/delivery-view.ts`
- `packages/domain/src/rules/mine-mode.ts` or a new sibling rule file in `packages/domain/src/rules/`
- the tests named above
- one changeset file

It touches no plan-format, template or `docs/plans` file. Other slices in flight in the same files are not verified here; run `git fetch` and check open PRs on `delivery-view.ts` and `mine-mode.ts` before the first push.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
