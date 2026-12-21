## Implementation brief — delivery-and-the-bundle-leave-no-residue (slice: Delivery moves the dated link)

- **Plan (canonical):** `docs/plans/2026-12-20-delivery-and-the-bundle-leave-no-residue.md` on `main`
- **Approved:** 2026-12-20, jwloka, plan-PR #4344 merged
- **Branch:** `bug/delivery-moves-the-dated-active-link` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** PR review per repo convention; CI must pass

`infra/bundled-dependencies-without-advisories` is the other slice of this plan. It touches the board bundle's dependencies and none of the files below. Slices of one plan run in heading order, so it waits on this branch.

### What to build

Delivery leaves a plan's `active/` link behind when the link is not named `<slug>.md` (#4253). Measured 2026-12-15: `plot-reconcile-scan.sh` section 1 found 22 Released plans linked in both indexes, every stale link named `docs/plans/active/<YYYY-MM-DD>-<slug>.md` while delivery wrote `docs/plans/delivered/<slug>.md`. Example: `0f96affc1 plot: deliver a-new-mjs-file-fails-its-own-pr` added the delivered link and left `active/2026-12-12-a-new-mjs-file-fails-its-own-pr.md`.

The mechanism is one name guess. `indexSymlinkPlacement` (`packages/domain/src/rules/index-symlink.ts`) computes `activeLink` as `<activeDir>/<slug>.md`. `moveIndexLink` (`packages/board/src/server/entry/ladder.ts`, about line 630) removes only that path, and `runDeliver` in `packages/board/src/server/entry/deliver.ts` (about line 428) calls it. A dated link never matches, so nothing is removed. `supersession.ts` (about line 303) calls the same two functions and has the same defect.

Build: the active link is the link in the active index that resolves to the plan file, whatever its name. Delivery removes every such link and keeps one link in `delivered/`.

The plan is canonical; this is orientation.

### Settled — do not re-derive

- **Find the link by its target, not its name.** The issue's expected behaviour says "any link in the active index that resolves to the plan file". A pattern over dated names (`????-??-??-<slug>.md`) catches today's 22 and misses the next naming variant. A link whose target is the plan's basename (`../<basename>`, the value `indexSymlinkPlacement` already returns as `target`) is the identity, because the delivered link is created from the same target.
- **Where the decision lives.** The choice of which active entries are the plan's is a rule over values: it takes the active directory's entry names with their link targets and the plan basename, and returns the paths to remove. It belongs in `packages/domain/src/rules/index-symlink.ts` beside the placement, as an arrow function with TSDoc that states behaviour only (CLAUDE.md, The Domain Package). The directory read stays in the adapter side (`moveIndexLink`, which already touches the filesystem). The rule takes readings as values and imports no port (CLAUDE.md, The Layering Rule).
- **Absent is not "nothing to do" for the read.** A failed read of the active directory is not an empty directory. `moveIndexLink` keeps its existing `skipped` answer when the delivered link cannot be created, and the active links stay then.
- **Both callers get the fix.** `runDeliver` and the supersession booking share `moveIndexLink`. Fix it once there. Do not add a second removal in either caller.
- **No hand edits of `State:`.** This slice changes link placement only. `plot-state-gate.sh` and the receipts stay as they are.
- **The gate half of #4253 is not this slice.** The issue also asks for a check that refuses an index link not named `<slug>.md`. The plan's slice line names only the delivery rule and its fails-first test. Report the gate as a follow-up; do not add it here.

### Done when

The slice line is the specification: delivering a plan whose active link is dated leaves no link in `active/` and one in `delivered/`. Assertions that exist because a naive implementation would pass without them:

- **Fails first on a dated link.** Build a sandbox with `active/2026-12-12-<slug>.md -> ../2026-12-12-<slug>.md`, deliver, and assert `active/` holds no entry for the plan and `delivered/<slug>.md` resolves to the plan. Run it before the fix and see it fail (catches a test that only asserts the delivered link).
- **A slug-named link still moves.** The existing case (`active/<slug>.md`) ends the same way (catches a rewrite that drops the name match).
- **Another plan's link survives.** An `active/` link to a different plan, including one whose name ends in the same words, stays (catches a suffix or substring match on the name; `resolvePlanBySlug` in `server/deliver.ts` already matches with `endsWith`, do not copy that).
- **Two links to one plan both go.** A dated link and a slug-named link to the same plan leave no entry in `active/`.
- **The rule has its own domain test** in `packages/domain/test/index-symlink.test.ts` for the same four cases, with no filesystem.
- **The supersession path** is covered by one test: superseding a plan with a dated active link leaves none (catches fixing `runDeliver` only).

Plus: add a changeset (`plot` package, description first, `bumps:` block last). Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints; the suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Run no full suite and not `test:e2e`. The change touches no `.sh` file, so `scripts/check-shell-lines.sh` does not apply. Do not commit a rebuilt `board-server.mjs`; `scripts/check-no-bundle-diff.sh` refuses it.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves), never `gh pr create`. The opener records `→ #<number>` in the plan. Push the first real commit as soon as it exists.

### Scope guard

You own: `packages/domain/src/rules/index-symlink.ts` and its test, `moveIndexLink` in `packages/board/src/server/entry/ladder.ts`, and the tests for `entry/deliver.ts` and `entry/supersession.ts` that show the fix. In flight elsewhere: `infra/bundled-dependencies-without-advisories` (dependency versions only, not started). If you find something the plan did not anticipate, such as the release path leaving a link, report it rather than improvising outside scope.
