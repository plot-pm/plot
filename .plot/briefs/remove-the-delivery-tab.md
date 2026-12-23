## Implementation brief — public-plot-narrows-to-planning (slice: Remove the Delivery tab)

- **Plan (canonical):** `docs/plans/2026-12-15-public-plot-narrows-to-planning.md` on `main`
- **Approved:** 2026-12-15, jwloka, plan-PR #4260 merged
- **Branch:** `infra/remove-the-delivery-tab` (base: `main`)
- **Ends as:** one draft PR to `main`, opened with `skills/plot/scripts/plot-open-pr.sh --draft`, held by jwloka until the go of `[decision-removal-waits]`
- **Review of the code:** per repo convention — the PR is reviewed as code; CI is the authority for e2e

This is the eighth of eleven slices. Slices 1 to 7 (#4264, #4268, #4269, #4271, #4273, #4277, #4278) are merged, so the Release view already serves release approval from the Planning tab. This slice precedes `infra/remove-the-agent-runtime`, which deletes `packages/fleet` and needs the board to import nothing from it.

### What to build

Delete the board group of the move set (`group board` in `scripts/planning-core-removals.txt`) and flip its state word from `present` to `removed`. Measured on the plan's `0d43a2b00`: the group holds 29 components in `packages/board/src/app/components/`, 33 files in `app/lib/agent-rows/` plus `styles/delivery.css`, 39 files in `packages/board/src/server/` and 35 in `server/entry/`, plus the three `add` lines (`entry/work-gate.ts`, `board/plot-work-gate.mjs`, `plot-work-gates.sh`). Verify the counts on `origin/main` before you start; the file's `row` lines hold the table's counts and the kept list is the authority for the exceptions.

1. **The Delivery extension.** Delete `packages/board/src/extensions/delivery.ts`, the repository-root `board-extension.json` and `packages/board/board-extension.json` (`module: dist/extensions/delivery.mjs`), and the build step that emits `dist/extensions/delivery.mjs`. Keep the extension point itself (`contract/extension.ts`, the loader, `boardTabOf` over extension ids). `App.tsx` stops rendering `AgentList` for the extension id `delivery`. With no extension installed the board shows Discovery and Planning, and `?tab=delivery` and `?tab=agents` redirect to `planning` (`[decision-tab-extension]`, `### Kept behaviour`).
2. **The board group.** Delete the components, `lib/agent-rows/`, `delivery.css`, the server files and the entries that the move-set globs name, minus the kept list. Delete the tests of each removed source in this slice (`packages/board/test/`, and `test/reconcile/` and `test/e2e/` tests that name a removed board bundle). A test of a kept source is a seam file: edit it, do not delete it.
3. **The board's `@plot-pm/fleet` dependency.** By decision (B) of jwloka, 2026-12-16, `infra/the-board-stands-without-the-fleet-package` (#4273) left these in place because the Delivery tab ran inside the board: the dependency in `packages/board/package.json`, the fleet half of `contract/schema.ts` and `server/board.ts` (the board payload's `fleet` key), the group's imports of `@plot-pm/fleet`, and the fleet bundle copy in `packages/board/build.ts`. Remove all of them here. `scripts/check-planning-core.sh` over `packages/board/src` must report zero imports of `@plot-pm/fleet`. `packages/fleet` stays on disk and keeps its own CI job and `test:fleet`; its build step already owns the fleet bundle after #4273.
4. **The work-gate entry and its hook line.** Delete `entry/work-gate.ts`, `skills/plot/scripts/board/plot-work-gate.mjs` and `skills/plot/scripts/plot-work-gates.sh`, and the second command in `hooks/hooks.json`, so the file lists `plot-gates.sh` only (`[decision-gate-split]`). Their rows leave `skills/plot/scripts/README.md`, the `.gitattributes` line and the `build.ts` declaration with them, and `scripts/check-helper-table.sh` is the gate.
5. **The gate file.** In `scripts/planning-core-removals.txt`, the board group reads `removed`. Rules (3) and (4) of `scripts/check-planning-core.sh` switch on for it: no public `SKILL.md`, `README.md`, `CLAUDE.md`, `AGENTS.md` or `hooks/hooks.json` names one of its scripts or bundles, and `packages/board/dist/bundle-inputs.json` lists none of its sources for a shipped bundle.

### Decisions the plan settles — do not re-derive them

**The Delivery tab leaves with its whole group, and it does not move.** Rejected: keeping a reduced Delivery tab for the person cards or the release rows. Measured 2026-12-15: removing the tab removed public release approval, and #4278 built the Release view for that reason, over git and the host with no fleet payload. A component this slice still needs for Discovery or Planning is a seam file: if a kept file imports a component the glob names, report it. Do not rescue the component by adding it to the kept list.

**The work-gate entry leaves here, while `packages/fleet` still exists.** The fleet's `PLOT_ROLE_GATE` callers (`registryd-main.ts`, `auto-fixer.ts`, `repair-role.ts`) point at `plot-work-gate.mjs` since the gate-split slice (#4269). Deleting the entry before `packages/fleet` leaves means fleet code names a missing bundle, and fleet tests that spawn it fail. The plan accepts that, because the runtime slice deletes both next and the fleet's CI job runs apart from public CI. Delete or edit only the fleet tests that fail for that reason, and name each in the PR body. Do not keep the entry to spare them.

**A removal slice carries no changeset.** The plan books one `'plot': minor` changeset in `docs/docs-describe-the-planning-core`, and `[decision-major]` says 3.1.0 never ships half-cut. Add none here.

**A removal PR merges on a person's go (`[decision-removal-waits]`).** Open it as a draft. jwloka holds it with `plot-ask.mjs pr-hold <pr>`. It is ready when its tests pass, and it merges after jwloka confirms in the PR that nothing on the operator's machine still runs the removed paths from this checkout, and that a PR opened after the switch received a `plot/review` status. Do not mark it ready, merge it or lift the hold. This repository's own fleet uses the Delivery tab, so the person decides when.

**Rules carried over unchanged.** The board's Discovery and Planning tabs, the Release view, `POST /api/release-approve`, `release-finish`, `plot-ask.mjs merge`, `pr-hold` and `pr-hold-lift` stay as they are. Absent is not false: a payload with no `fleet` key must render the Planning tab, never an empty or errored one. Every rendered state is a domain property, so a rule that a removed component computed and a kept file still reads is a seam to report, not to inline.

### Done when

The plan's tests for this slice are the specification:

- `packages/board/test/integration`: the board with no extension installed shows Discovery and Planning and the Release view, and `?tab=delivery` redirects to `planning`. Fails before: the in-repo Delivery extension answers. Add `?tab=agents`, which catches a redirect that covers one legacy id only.
- `scripts/check-planning-core.sh`: no board source or bundle input lies in the set. Run it after `pnpm build:board`, since rule (4) needs `packages/board/dist/bundle-inputs.json`. Its counts for `packages/board/src` must reach zero for the group and zero imports of `@plot-pm/fleet`.
- A fixture that adds a removed board path back (an import of `AgentList`, or `board-extension.json` naming `delivery.mjs`) is refused by the gate. Catches a gate that counts but never refuses.
- A board built with `packages/fleet` hidden from `node_modules` in a fixture starts and serves `/api/board` with no `fleet` key. Catches a leftover import that works only while the package is present.
- `hooks/hooks.json` lists one entry, and `packages/board/test/unit/gate-entry.test.ts` and the gate tests still answer each of the six public gate names from `plot-gate.mjs`.

Plus the repo's gates. Commit, then run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` key run in CI, and a failure there comes back as a correction. List no full suite, and do not run `test:e2e` locally. `board-server.mjs` and the other generated bundles are never committed in a PR (`scripts/check-no-bundle-diff.sh`): run `pnpm build:board` only to test, then restore the generated paths before you push; on a conflict there, restore them from the merge base.

This slice deletes shell under `skills/` (`plot-work-gates.sh`), so `scripts/check-shell-lines.sh` has nothing to charge, but any `.sh` you edit in a kept file must not grow the shipped shell. The gate counts commands, not lines, and it has no override.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh --draft`, which records `→ #<number>` in the plan. Never edit the plan by hand and never run `gh pr create`. Push the first real commit as soon as it exists. Commit subjects follow `plot: <description>`. Update `skills/plot/scripts/README.md` and the root `README.md` skills table only where a removed file had a row; the docs slice rewrites the prose.

### Scope guard

This branch owns the board group of the move set, `packages/board/package.json`, `packages/board/build.ts`, the board half of `contract/schema.ts` and `server/board.ts`, `hooks/hooks.json`, the `board` group of `scripts/planning-core-removals.txt`, and the tests of the removed sources. It does not touch `packages/fleet` beyond the fleet tests named above, the runtime group (`skills/plot/scripts/*.sh` other than `plot-work-gates.sh`, the six skills, `mods/plot-follow`), the domain group, `docs/`, or any changeset. All other slices of this plan are merged or wait: `infra/remove-the-agent-runtime`, `infra/remove-the-autonomous-rules` and `docs/docs-describe-the-planning-core` follow this one.

If you find something the plan did not anticipate, in particular a kept file that imports a removed board module, report it rather than improvising outside scope.
