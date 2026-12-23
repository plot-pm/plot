## Implementation brief — public-plot-narrows-to-planning (slice: Release view)

- **Plan (canonical):** `docs/plans/2026-12-15-public-plot-narrows-to-planning.md` on `main`
- **Approved:** 2026-12-15, jwloka, plan-PR #4260 merged
- **Branch:** `feature/the-board-shows-a-release-view` (base: `main`)
- **Ends as:** one PR to `main`, opened with `skills/plot/scripts/plot-open-pr.sh`
- **Review of the code:** per repo convention — the PR is reviewed as code; CI is the authority for e2e

This is the seventh of eleven slices. It follows `infra/public-reads-ask-the-host` (#4277, merged 2026-12-16), because release approval merges through the new `workflows/hand-merge.ts`. It precedes `infra/remove-the-delivery-tab`, which deletes the board group that renders release approval today. After that deletion this slice's view is the only place a person approves and books a release.

### What to build

Release approval, the unbooked release and Book as Released render inside the Delivery tab today: `ReleaseGroup.tsx`, `ReleaseApprove.tsx`, `UnbookedRelease.tsx` and `ReleasePersonCards.tsx`, all mounted by `AgentList.tsx` over the fleet payload's `AgentRow` rows (`fleet.releaseUnbooked`, `row.pr`). Measured 2026-12-15 on `0d43a2b00`: removing that tab removes public release approval. Build a Release section in the Planning tab that reads git and the host and reads no fleet payload, per `[decision-release-view]`:

1. **Domain.** `releaseViewOf` in `packages/domain/src/rules/` (arrow function, factual TSDoc), built over `release-placement.ts`. Input: the host's reading of the open release PR (`host.prState`: number, head, checks, `plot/review`), the unbooked answer of `release-unbooked.ts`, the passkey registration and the board origin. Output: the facts the section shows, and three actions — approve, Book as Released and the hand merge command — each `enabled`, or `disabled` with its reason. Reuse `releaseApprovable` / `releaseApproveButton` (`rules/release-approvable.ts`, `release-approve-button.ts`) and `unbookedReleaseRow` for the wording instead of writing a second set of reasons. The hand merge command is the text `plot-ask.mjs merge <pr> <sha>` with the open PR's number and head filled in; the view runs nothing.
2. **Server reading.** The board reads the open `changeset-release/` PR through `host.prState`, and the unbooked release through `releaseUnbooked` over git. `release-unbooked.ts` and `release-unbooked-reading.ts` import `releaseUnbookedReadingsFor` from `@plot-pm/fleet/shared/release-world` today (`packages/board/src/server/entry/release-unbooked.ts:7`, `server/release-unbooked-reading.ts:11`). Move that reading (and `readTagSlices` from `release-tag-slices`, which `entry/release-finish.ts:18` imports) into `packages/board/src/server` so the view's path imports nothing from `@plot-pm/fleet`. Leave the fleet copy in place: `registryd-main.ts:151` still uses `releasePortsFor`, and `infra/remove-the-agent-runtime` deletes the package.
3. **Board payload.** Add the release view's reading to the Planning payload as its own field. Do not route it through `fleet`, `agent-wire` or `AgentRow`.
4. **Client.** A Release section in the Planning tab renders `releaseViewOf`. Write new components; do not import `ReleaseGroup`, `UnbookedRelease`, `TupleRow`, `SectionHead` or any `delivery-*` module, because the next slices delete them. The approve button posts `POST /api/release-approve {pr, sha, assertion}` after the passkey ceremony; Book as Released posts `POST /api/release-finish`. Both routes exist and stay as they are.
5. **Controls always show.** A control that cannot act shows disabled with the missing condition as its title and caption, never hidden (`no-hidden-ui` rule of this repo). Text, chips and buttons stay inside their card at 375 px width.

### Decisions the plan settles — do not re-derive them

**The view reads git and the host, not the fleet payload.** Rejected: reading `fleet.releaseUnbooked` and `row.pr`, which is what the Delivery tab does. Measured: the fleet payload does not exist once `packages/fleet` leaves, and a view built on it works exactly until the runtime slice merges.

**The view does not take the person hold.** `approveRelease` (`app/lib/release-approve.ts`) posts `POST /api/release-hold` before the ceremony and `release-hold-lift` after a refusal. `release-hold*` are in the move set (domain rules and workflows, `server/release-hold-*`), and the approve route's `hold: true` body path (`server/passkey.ts:398-422`) serves the Delivery tab only. The public release view posts the approval directly and sends no `hold` field. `workflows/release-approve.ts` takes a hold store port today; if the approval cannot run without it, keep the port for this slice, name the dependency in the PR body and report it. Do not widen scope to remove it: `infra/remove-the-autonomous-rules` owns that.

**The approval merges through `hand-merge`.** `releaseApprove` already asks `workflows/hand-merge.ts` after #4277. `review-missing` refuses only where `Review app` is configured (`[decision-review-check]`), so a repository with no `Review app` approves on the passkey proof alone. The view must therefore not disable the approve button for a missing `plot/review` where no `Review app` is configured. A view that copies the Delivery tab's `reviewReason` rule disables the button on every public install.

**The merge command is shown, not run.** The board stays a reader of the host here: `plot-ask.mjs merge <pr> <sha>` pins the head and refuses on its own. Rejected: a board button that merges a non-release PR, which is a second merge route the controller gate has no receipt for.

**Rules carried over unchanged.** Absent is not false: an unread passkey, an unread PR and an unreadable tag list are `unread`/`unaskable`, never "no release" (`releaseUnbooked` answers `'none' | 'unaskable'`; read the word, not the emptiness). A refusal ends the action; the view never proceeds past `person-unproven`, `head-moved` or `review-missing`. Every rendered state is a domain property: the button's state and wording come from `releaseViewOf`, and a test asserts them without a browser.

### Done when

The plan's tests list for this slice is the specification. Each assertion below exists because a naive implementation passes without it:

- `packages/domain/test/release-view.test.ts` — `releaseViewOf` over a host reading of an open `changeset-release/` PR and an unbooked version answers the approve, finish and merge actions, each `disabled` with its reason where its condition fails. Fails before: the export is missing. Add a case with no `Review app` configured and no `plot/review` status: approve is `enabled`. Catches a copy of the Delivery tab's review rule.
- `packages/board/test/unit` — the release section renders with no fleet payload at all (no `fleet` key, no `AgentRow`). Catches a component that still reads `fleet.releaseUnbooked`.
- `packages/board/test/integration`, once per host backend (GitHub and Bitbucket fixtures) — a fixture board with `fleetd` absent, no `Review app` configured and no `plot/review` status approves a release with a stubbed passkey assertion and books it (`release-finish`). Catches a view that works only beside a running fleet or only on one backend.
- A check that the view's source path imports nothing from `@plot-pm/fleet` and nothing in the plan's move set: run `scripts/check-planning-core.sh`; its per-directory counts for `packages/board/src` must not rise.

Plus the repo's gates: run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints; the suites in the `CI suites` key run in CI, and a failure there comes back as a correction. List no full suite, and do not run `test:e2e` locally. `board-server.mjs` and the other generated bundles are never committed in a PR (`scripts/check-no-bundle-diff.sh`): run `pnpm build:board` only to test locally, then restore generated paths before pushing. This slice carries no changeset — the plan books one `'plot': minor` changeset in `docs/docs-describe-the-planning-core`.

This slice touches no `.sh` file under `skills/`. If a change does, `scripts/check-shell-lines.sh` refuses a PR whose shell is longer than at its merge base, and the growth is paid for in the same change.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves), which records `→ #<number>` in the plan — never edit the plan by hand and never run `gh pr create`. Push the first real commit as soon as it exists. Commit subjects follow `plot: <description>`.

### Scope guard

This branch owns: a new `rules/release-view.ts` and its test, the release reading moved from `@plot-pm/fleet/shared/release-world` and `release-tag-slices` into `packages/board/src/server`, the Planning payload field, the new Release section components in `packages/board/src/app/components/`, and the new tests above. It does not delete or edit `ReleaseGroup`, `UnbookedRelease`, `ReleaseApprove`, the Delivery extension, `packages/fleet`, `hooks/hooks.json` or any other file of the plan's move set: `infra/remove-the-delivery-tab` deletes the Delivery side, and the new section must already work when it does.

Slices 1 to 6 (#4264, #4268, #4269, #4271, #4273, #4277) are merged at dispatch, so no open slice of this plan shares a path. The two slices after this one (`infra/remove-the-delivery-tab`, `infra/remove-the-agent-runtime`) are removals and wait for this one; they touch the files listed above as not owned.

If you find something the plan did not anticipate — in particular a kept file that the new section cannot read without a removed module — report it rather than improvising outside scope.
