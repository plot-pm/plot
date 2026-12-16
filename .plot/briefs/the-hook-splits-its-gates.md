## Implementation brief — public-plot-narrows-to-planning (slice: Gate split)

- **Plan (canonical):** `docs/plans/2026-12-15-public-plot-narrows-to-planning.md` on main, `### Gate split` and `[decision-gate-split]`
- **Approved:** 2026-12-15, jwloka, plan-PR #4260 merged
- **Branch:** `infra/the-hook-splits-its-gates` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** per repo convention (`Review: pr`)

This slice runs after `feature/board-loads-a-tab-extension` (#4264) and `infra/planning-core-removal-gate` (#4268, merged at `5ae518ba7`). `infra/remove-the-delivery-tab` waits on it: that slice deletes the work entry and its hook line.

### What to build

Today one PreToolUse hook (`hooks/hooks.json` → `skills/plot/scripts/plot-gates.sh` → `board/plot-gate.mjs`) answers nine gate names from `packages/board/src/server/entry/gate.ts`: eight in `GATES` and `role-deny` in `NAME_ONLY_GATES`. The runtime removal later in the plan deletes the gates that guard fleet work, so the public entry must not carry them. Split the entry in two while both still ship:

- **`board/plot-gate.mjs` (public)** answers `bundle-commit`, `state`, `sprint-member`, `phase`, `main-checkout` and the public half of `controller`: the action receipts for `approve`, `deliver`, `release`, `needs-design`, `supersede` and `story-status`, and the person-hold refusal of a merge (`prPersonHold`).
- **`board/plot-work-gate.mjs` (new, source `packages/board/src/server/entry/work-gate.ts`)** answers `brief-name`, `brief-push`, `role-deny` and the other half of `controller`: the merge head pin (`--match-head-commit` / `--match-head`), the edit and release holds and the fleet routes (`dispatch`, `restart`, `loose-delete`, `amend`, `route-decide`, `ticket-plan-retry`, `release-hold*`, `edit-hold*`).
- `controller` splits on its arms: `rules/controller-gate.ts` and `controllerGateOf` (`gate.ts:1101`) become two gates that share the command reading (`withoutQuotedHeredocs`, `withoutMessageSinks`, `mayRunController`), each owning its actions. A command that names an action goes to exactly one entry.
- `hooks/hooks.json` lists both entries through a new launcher `skills/plot/scripts/plot-work-gates.sh`, which resolves `board/plot-work-gate.mjs` the way `plot-gates.sh` resolves the public bundle.
- Every caller asks the entry that answers its gate. Repoint `PLOT_ROLE_GATE` to `plot-work-gate.mjs` in `packages/fleet/src/server/entry/registryd-main.ts:1937`, `packages/fleet/src/shared/auto-fixer.ts:1154` and `packages/fleet/src/shared/repair-role.ts:176` (the plan cites `registryd-main.ts:1883`; the line moved, search for `PLOT_ROLE_GATE`). Repoint the `--spawn-contract` reader (`gate.ts:1413`). Make `plot-install-hooks.sh` (`:176`, the one-hook form) build per-gate hooks from both entries' `--list`.
- `packages/board/build.ts:2298` builds `plot-gate.mjs` only; add the second artifact to the build and the shipped-bundle copy.
- Add `work-gate.ts`, `plot-work-gate.mjs` and `plot-work-gates.sh` to `scripts/planning-core-removals.txt` on `add` lines under the board group (they join the set after `0d43a2b00`, so they count in no row).

### Decisions the plan settles — do not re-derive them

- **Two entries, not a flag on one.** The removal slice deletes a file; a flag would leave the removed gates compiled into the public bundle and `check-planning-core.sh` rule (4) would list the shared sources for a shipped bundle. The gate for this is in the plan: after `remove-the-delivery-tab`, `hooks/hooks.json` has one entry.
- **`role-deny` stays name-only.** It is in `NAME_ONLY_GATES` so an unqualified `--all` never runs it: a pinned `gh pr merge --match-head-commit` that the controller gate allows must not be refused a second time by a gate meant for a non-reviewer role agent's settings file alone. Moving it to the work entry keeps `--list` and `--all` away from it.
- **A public agent's unpinned `gh pr merge` passes the public hook after the split.** The public hand merge (`plot-ask.mjs merge`) pins on its own. The plan accepts this regression; do not add the pin check back to the public entry.
- **The person-hold refusal stays public**, so every removal PR can be held. `gh pr merge <n>` of a held PR is refused through the public entry alone, and an unpinned merge is refused through the work entry alone.
- **A missing bundle allows and says so.** The launcher contract of `plot-gates.sh` holds for `plot-work-gates.sh`: a missing entry or no `node` exits 0 with a message, because exit 2 would block every Bash call including the one that repairs the install. With the work entry missing, the public entry still answers.
- **Carried over unchanged:** read the exit code, never the emptiness of stdout; a git reading that throws allows the call unless it names a controller action or an unpinned merge (that refuses, `refuse-unread`); absent is not false.

### Done when

The plan's `### Gate split` `tests:` list is the specification. The assertions that exist because a naive split would pass without them:

- Each of the nine gate names answers from exactly one entry. This catches a gate copied into both bundles, which would run twice, and the state gate's receipt is spent by the first run.
- `plot-gate.mjs --list` names only the public gates and `plot-work-gate.mjs --list` names the rest. Before the change one entry lists eight `GATES`. `role-deny` is in neither `--list`.
- A `git commit` that changes `State:` with no receipt is refused through the public entry alone. A `gh pr merge` of a person-held PR is refused through the public entry alone. A `gh pr merge` without `--match-head-commit` is refused through the work entry alone.
- A role agent started with `PLOT_ROLE_GATE` still gets its `role-deny` refusal, run from `plot-work-gate.mjs`.
- `plot-install-hooks.sh` installs `brief-name` and `brief-push` hooks for a desk.
- With `plot-work-gate.mjs` absent, the public entry still answers.

Existing tests that name `plot-gate.mjs` and must follow the move: `test/reconcile/controller-gate.test.ts`, `gates-launcher.test.ts`, `install-hooks.test.ts`, `packages/fleet/test/unit/auto-fixer.test.ts:1083`, `repair-role.test.ts:88`, `packages/board/test/unit/gate-entry.test.ts`, `role-deny-gate.test.ts`, `brief-push-gate.test.ts`, `controller-gate-readings.test.ts`, `packages/domain/test/controller-gate.test.ts`. New tests go in `packages/board/test/gate`.

Plus: a changeset (`plot` level at least the highest `bumps:` level, description first, `bumps:` last), and no generated bundle in the diff (`scripts/check-no-bundle-diff.sh`; run `pnpm build:board` only to test, then restore generated paths). Run `node <plot scripts>/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` key run in CI and a failure there comes back as a correction. Run no full suite and not `test:e2e`.

`scripts/check-shell-lines.sh` refuses a pull request whose shell under `skills/` is longer than at its merge base. `plot-work-gates.sh` is new shell and `plot-install-hooks.sh` changes, so pay for the growth in the same change: remove shell elsewhere, or keep the launcher to the fewest commands that match `plot-gates.sh`. The gate counts commands, not lines; joining statements with `;` or `&&` is not a payment. It stores no number and has no override.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (add `--draft` while the work moves); it records `→ #<number>` in the plan. Never run `gh pr create` and never edit the plan by hand. Push the first real commit as soon as it exists.

### Scope guard

This branch owns `packages/board/src/server/entry/gate.ts`, the new `entry/work-gate.ts`, `packages/domain/src/rules/controller-gate.ts` and its tests, `hooks/hooks.json`, `skills/plot/scripts/plot-gates.sh`, `plot-work-gates.sh`, `plot-install-hooks.sh`, `packages/board/build.ts` (gate artifacts only), the three `PLOT_ROLE_GATE` sites in `packages/fleet`, and `scripts/planning-core-removals.txt` (the `add` lines).

In flight, verified against the plan at `5ae518ba7`: `feature/board-loads-a-tab-extension` (#4264) changes the board's tab loading and holds no gate file; later slices (`the-lifecycle-rules-stand-alone`, `the-board-stands-without-the-fleet-package`, `public-reads-ask-the-host`) cut other seam files and wait on this one in heading order. Do not touch `plot-brief-name-gate.sh` beyond what the install-hooks repoint needs: the runtime removal deletes it.

If you find something the plan did not anticipate, report it rather than improvising outside scope. One open reading to settle before you repoint it: which entry answers `--spawn-contract`. The plan lists the reader among the repoints; its consumers are fleetd's spawner and the board's `gateContractFile` payload reading, so check both callers and keep the answer where the public board still needs it.
