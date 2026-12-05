## Implementation brief — mine-shows-only-the-readers-own-tickets (slice: Strict control shows)

- **Plan (canonical):** docs/plans/2026-12-05-mine-shows-only-the-readers-own-tickets.md on main
- **Approved:** 2026-12-05, jwloka, plan-PR #3933 merged
- **Branch:** `bug/the-strict-control-always-shows` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** PR review through the repository's review channel (`Review: pr`)

Slices 1 (#3934) and 2 (#3941) are merged. Nothing waits on this slice, and it needs nothing from them: the plan states that slice 3 reads correct without slice 2.

### What to build

Issue #3932: the «hide N unknown» / «show N unknown» control beside «Mine» disappears. `mineStrictControl` (`packages/domain/src/rules/mine-mode.ts:137`) returns `null` where the mode is `all` or the unknown count is 0, and `MineStrictToggle` (`packages/board/src/app/components/MineStrictToggle.tsx`) then renders nothing. The board's rule (memory: no hidden UI) is that a control always shows and is disabled with the missing criterion.

Change it so:

- `mineStrictControl` returns a `MineStrictControl` in every mode. The type gains a `disabled: string | null` field: `null` where the control can act, otherwise the reason.
- The reasons, in this order: (1) the reader has no comparable login — reuse `mineDisabledReason(reader)` (`chip-row.ts:158`); (2) «Mine» is off; (3) no row has an unknown owner. The first match wins. The function therefore needs the reader and the «Mine» on/off state as inputs, not only `mode` and `unknownCount`. `mode === 'all'` alone cannot tell reason 1 from reason 2, so pass what separates them (the reader and `mineOnly`) and keep the decision in the domain.
- Label and `pressed` follow the effective mode as today, including `hide 0 unknown` and `show 0 unknown`.
- `ChipRow.mineStrict` (`chip-row.ts:31`) loses its `| null`. `mineStrictChip` (`chip-row.ts:213`) passes the new inputs.
- `MineStrictToggle` takes a non-null control and renders a `<button disabled>` with the reason as its `title` where `disabled` is set. It decides nothing. A disabled button must not call `onToggle`.
- Callers: `App.tsx:1393` (Planning and Discovery header) and `DeliveryFilters.tsx:144` (Delivery chip row, from `chips.mineStrict`). Both always render the control after this change.

The plan is canonical; this is orientation.

### Settled decisions — do not re-derive them

- **Disabled, never hidden** (`[decision-control-shows]`). A hidden control tells the reader nothing; the 2026-12-05 report came from a reader who could not find it. Do not keep a `null` return "for the all mode".
- **Reasons are domain properties.** Compute them in `mine-mode.ts`, not in `.tsx`. The only way to test a reason computed in a component is a browser test, and the repo's rule (CLAUDE.md, "Every rendered state is a domain property") forbids that shape. One browser test proves the button shows it; the unit tests assert the decision.
- **The login reason comes before the «Mine is off» reason.** With no comparable login, `mineMode` answers `all` whatever the keys hold, and «turn Mine on» would send the reader to a chip that is itself disabled.
- **Do not touch `mineMode`, the storage keys or `readMineStrict`.** Slice 2 settled them. The control's `onToggle` already writes the opposite of the effective mode; leave it.
- **Do not touch ownership rules.** Slice 1 settled them.
- Absent is not false: a disabled control with `unknownCount` 0 still prints `hide 0 unknown` or `show 0 unknown`. Do not drop the label to show only the reason.
- Arrow functions for every function you write (CLAUDE.md, The Domain Package). TSDoc states what the export does and returns, with no history.

### Done when

The plan's `## Done when` list is the specification; here that is the three named test groups of the slice:

- `packages/domain/test/mine-mode.test.ts`: *"is a disabled control naming why in all mode"*, *"is a disabled control naming why with no unknown row"*, *"names the missing login before Mine is off"*. Replace the two `null` assertions at `:108` and `:112`. The third test catches an implementation that checks «Mine is off» first and so reports the wrong fix to a reader with no login.
- `packages/domain/test/chip-row.test.ts`: the chip row carries the disabled control. This catches a chip row that still builds a `null` for `mineStrict`.
- `packages/board/test/integration/mine-filter.browser.test.ts`: the control renders disabled with its reason as the title while «Mine» is off. This catches a toggle that renders the button but drops the `disabled` attribute or the title.
- A test that a disabled control, pressed, does not call `onToggle` (unit or browser, whichever the existing file uses).

Plus: a changeset for `@plot-pm/board` (description first, any `bumps:` block last); `pnpm run typecheck` clean, since `ChipRow.mineStrict` changes type.

Tests: commit, then run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Run no full suite and not `test:e2e`.

This slice touches no `.sh` file. `scripts/check-shell-lines.sh` therefore has nothing to count. If that changes, pay for shell growth in the same change.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves). It records `→ #<number>` in the plan; never edit the plan by hand. Push the first real commit as soon as it exists. Do not run `gh pr create`. Do not rebuild or commit `board-server.mjs` or any generated bundle (`scripts/check-no-bundle-diff.sh`).

### Scope guard

This branch owns: `packages/domain/src/rules/mine-mode.ts`, `packages/domain/src/rules/chip-row.ts`, their tests under `packages/domain/test/`, `packages/board/src/app/components/MineStrictToggle.tsx`, the two call sites in `App.tsx` (`:1393`, `:1411`) and `DeliveryFilters.tsx` (`:144`), `packages/board/test/integration/mine-filter.browser.test.ts`, and one changeset. It is the last slice of the plan; no other branch of this plan is in flight.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
