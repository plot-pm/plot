## Implementation brief — public-plot-narrows-to-planning (slice: Kept board seam)

- **Plan (canonical):** `docs/plans/2026-12-15-public-plot-narrows-to-planning.md` on `main`
- **Approved:** 2026-12-15, jwloka, plan-PR #4260 merged
- **Branch:** `infra/the-kept-board-leaves-the-board-group` (base: `main`)
- **Ends as:** one PR to `main`, opened with `skills/plot/scripts/plot-open-pr.sh`
- **Review of the code:** per repo convention — the PR is reviewed as code; CI is the authority for e2e

This slice runs after `feature/the-board-shows-a-release-view` (#4278, merged) and before `infra/remove-the-delivery-tab` (PR #4279, open draft). #4279 waits on this slice: it measured 27 kept board files that import 140 board-group files, so its deletion cannot compile. Decided by jwloka on 2026-12-16 so that the removal slice only deletes.

### What to build

Make every kept file under `packages/board/src` stop importing a file of `group board` in `scripts/planning-core-removals.txt`, so that the removal slice deletes the group with nothing left importing it. Measured on `origin/main` at `887e34b27` by resolving every relative import of a non-group file in `packages/board/src` against the 140 group files (29 components, 33 `lib/agent-rows/` files plus `delivery.css`, 41 server files, 37 entries): **27 kept files import board-group files.** The list, each with what it loses:

- App and components (8): `app/App.tsx` (`AgentList`, `AmendControls`, `mine-filter`, `plan-level-row`), `PlanCard` (`StartWorkButton`), `ReleaseGroup` (`delivery-readings`, `state-classes`, `TupleRow`), `ReleasePersonCards` (`state-classes`), `ReleasePlanParts` (`delivery-view`, `state-classes`, `TupleRow`), `ScopeTicketGroups` (`menus`, `TupleRow`), `TicketsSection` (`menus`, `SectionHead`, `TupleRow`, `delivery-view`, `section-empty`), `UnbookedRelease` (`TupleRow`).
- Server (11): `approve` and `entry/approve` (`fleetd-wrote-read`), `board` (`dispatch`, `fleet`, `release-hold-view`), `controllers/board-answer` (`fleet`, `edit-hold-view`, `continue`, `restart`, `reslice`, `drop`, `fleet-state`), `deliver`, `idea`, `implement`, `discovery-lanes` and `entry/released-labels` (`fleet`), `estate` (`fleet-state`, `mock-fleet`), `passkey` and `pr-hold-route` (`release-hold`), `index` (21 route modules).
- Entries (6): `adopt` and `propose-stack` (`stack-readings`), `ask` (`fleet-state`, `estate-fingerprint`), `main` (`release-claim`, `release-hold`, `route-decide`, `ticket-plan-retry`, `edit-hold`), `record-pr` (`record-repo`), `verify` (`sprint-ticket-write`).

Reproduce the list before and after with a throwaway script outside the repository: take the group's files from `node scripts/planning-core.ts measure HEAD --files` (the `board` rows) and resolve each relative import (`.js` and `.jsx` specifiers map to `.ts` and `.tsx`). The target is an empty list. `check-planning-core.sh` does not report this number, because its rule (1) counts references into the whole set per directory (205 for `packages/board/src` at `887e34b27`) and the removal slice's own tests assert zero kept importers; the plan's test line for this slice names `scripts/planning-core.ts` for it. If you add a report to `planning-core.ts`, add it as a `measure` output with a test in `test/reconcile/check-planning-core.test.ts`, never as a new gate count that can rise.

### Decisions the plan settles — do not re-derive them

**The shared pieces move into the kept set or are replaced; the Delivery tab does not move.** `TupleRow`, `SectionHead`, `menus`, `section-empty`, `state-classes`, `delivery-view` and `delivery-readings` are rendered by the kept Release view and the tickets section. Rejected: a `keep` line for each. The move-set globs (`Delivery*`, `SectionHead`, `TupleRow`, …) match by stem, so a piece the kept board needs either gets a name and directory no glob matches, or a `keep` line. Prefer the new name: a `keep` line records that a file is kept although a glob matches it, and the plan's list of 45 is already the compiler's measurement. Where a `keep` line is the smaller change, amend the manifest and name the file in the PR body. A moved file must read no fleet payload: strip the fleet input rather than carry it.

**Absent is not false.** The board payload without its `fleet` half must render the Planning tab and the Release view. `board.ts`, `board-answer.ts` and `estate.ts` stop reading `fleet`, `fleet-state` and `mock-fleet`, and a payload with no `fleet` key renders, never an empty or errored tab. Measured on #4278: the Release view already renders with no fleet payload at all, so that path is covered; keep its tests green.

**`@plot-pm/fleet` stays a dependency of the board in this slice.** Decision (B) of jwloka, 2026-12-16: `package.json`, the fleet half of `contract/schema.ts`, the fleet bundle copy in `build.ts` and the board group's own imports of `@plot-pm/fleet` stay until `infra/remove-the-delivery-tab`, because the Delivery tab still runs from the board group. Do not remove them here, and add no new kept-file import of `@plot-pm/fleet`. A kept file that today reaches fleet code only through a board-group file loses that reach with the group import.

**The Delivery tab keeps working until its slice merges.** This slice moves and replaces; it deletes no board-group file. `server/index.ts` stops registering the board group's routes only through a seam the in-repo Delivery extension still answers: register those routes from the extension's own module (`packages/board/src/extensions/delivery.ts`, loaded through `board-extension.json`), so with the extension installed the tab and its routes serve as before, and with none installed the board registers none of them. Rejected: leaving `server/index.ts` importing the 21 route modules and deleting later, which is the 27th importer. Measured on #4279: its desk removed the extension and could not compile `index.ts`.

**`StartWorkButton`'s place in `PlanCard`.** The plan's `Kept behaviour` says public `plot-implement` prepares the branch, brief and `Started` record and "its dispatch button leaves with the Delivery tab". `PlanCard` therefore drops `StartWorkButton` (and its `dispatch` route) with this slice's seam, not the next one. Name the button's disabled-with-reason rule in the PR body if a test asserted it, and move that test to the removal slice only if it drives the Delivery tab alone.

**`release-hold`, `fleetd-wrote-read` and the fleetd-written readings.** `passkey.ts`, `pr-hold-route.ts`, `approve.ts`, `entry/approve.ts` and `entry/main.ts` read board-group modules that decide an autonomous action. A person's act stays public: `pr-hold-route` keeps serving `POST /api/pr-hold` and `pr-hold-lift` (the plan's person hold, and the way `[decision-removal-waits]` holds every removal PR) and `passkey` keeps the release approval with its refusals `person-unproven`, `passkey-unregistered`, `passkey-refused`, `challenge-expired`, `head-moved` and, where `Review app` is configured, `review-missing`. Cut the removed input and keep the question; a hold that a person writes stays a hold, and a fleetd-written reading that no kept caller consumes is dropped, not stubbed.

**`stack-readings`, `record-repo`, `sprint-ticket-write`, `estate-fingerprint`.** `adopt`, `propose-stack`, `record-pr`, `verify` and `ask` keep their public questions (`plot-init`'s adoption probe, `plot-open-pr.sh`'s PR record, the verify entry the plan's `[question-verify]` removes only with the runtime, the board answers). Move or replace the four modules they import by the same rule as the shared pieces; where one only serves a removed caller, drop it with the caller.

**Rules carried over unchanged.** Every rendered state is a domain property: a decision a moved component made inline stays in its rule file and is asserted there, not re-derived in `.tsx`. A test of a kept source is a seam file — edit it; do not delete it. No removal slice, and no seam slice, carries a changeset (`[decision-major]`).

### Done when

The plan's tests for this slice are the specification: zero kept importers of the board group, and the release view, `PlanCard` and the seven entry commands (`adopt`, `propose-stack`, `record-pr`, `verify`, `ask`, `approve`, `main`) keep their tests green. Lift these assertions, each because a naive cut passes without it:

- A kept-importer check over `packages/board/src` that fails first with the 27 files named, and passes at zero. Catches a cut that moves an import into a barrel the check does not resolve.
- A board built with the in-repo Delivery extension installed serves the Delivery tab and its routes as before, and one with no extension installed registers none of the removed routes and answers `?tab=delivery` as `planning`. Catches a `server/index.ts` that drops the routes for everyone.
- `/api/board` with no `fleet` key renders Discovery, Planning and the Release view. Catches a leftover read that works only while the fleet half is present.
- `pr-hold` and `pr-hold-lift` still refuse an unattended caller and hold the PR; `POST /api/release-approve` keeps every refusal above. Catches a seam that drops a person's act with the autonomous half.
- A fixture that adds a kept→group import back (`ReleaseGroup` importing `TupleRow` at its old path) is reported by the check. Catches a count that never refuses.

Plus the repo gates: `node skills/plot/scripts/board/plot-local-checks.mjs` before each push, and run what it prints. The suites in the `CI suites` key run in CI, and a failure there comes back as a correction; list no full suite. Run `pnpm build:board` only to test locally, and restore generated bundles from `origin/main` before you push (`scripts/check-no-bundle-diff.sh`). `scripts/check-shell-lines.sh` refuses a pull request whose shell under `skills/` is longer than at its merge base: this slice should touch no `.sh` file, and if one changes, pay for any growth in the same change. The gate counts commands, not lines, and it has no override.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh`, which records `→ #<number>` in the plan. Never edit the plan by hand and never run `gh pr create`. Push the first real commit as soon as it exists. Commit subjects follow `plot: <description>`. Amend `scripts/planning-core-removals.txt` only for a moved or kept file, and list every such file in the PR body. A removal group stays `present`: this slice flips no state word. Update `skills/plot/scripts/README.md` only where a moved script had a row.

### Scope guard

This branch owns the 27 kept files above, the pieces they import that it moves, `packages/board/src/extensions/delivery.ts` (route registration only), the manifest lines for moved files, and the tests of those files. It does not touch `packages/fleet`, the runtime, domain or tests groups, `hooks/hooks.json`, the work-gate entry, `docs/`, or any changeset.

**Collision, known and not guessed:** PR #4279 (`infra/remove-the-delivery-tab`, open draft, held by jwloka) edits `App.tsx`, `server/index.ts`, `entry/main.ts`, `extensions/delivery.ts`, `board-extension.json` and the manifest, and carries the work-gate removal. This slice merges first; #4279 rebases onto it and then deletes. Do not edit `#4279`'s branch and do not copy its deletions. All other slices of this plan are merged or wait: `infra/remove-the-agent-runtime`, `infra/remove-the-autonomous-rules` and `docs/docs-describe-the-planning-core` follow #4279.

If you find something the plan did not anticipate, in particular a kept file the 27-file list misses or a moved piece that still reads fleet data, report it rather than improvising outside scope.
