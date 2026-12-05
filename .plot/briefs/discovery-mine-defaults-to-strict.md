## Implementation brief — mine-shows-only-the-readers-own-tickets (slice: Discovery strict default)

- **Plan (canonical):** `docs/plans/2026-12-05-mine-shows-only-the-readers-own-tickets.md` on main
- **Approved:** 2026-12-05, jwloka, plan-PR #3933 merged
- **Branch:** `bug/discovery-mine-defaults-to-strict` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** PR review per `Review: pr`

Slice 1 (`bug/an-undeclared-assignee-is-somebody-elses`, #3934) has merged. Slice 3 (`bug/the-strict-control-always-shows`) waits on nothing in this slice and this slice waits on nothing in it; each leaves `main` green alone.

### What to build

With «Mine» on in the Discovery tab and no stored strict choice, the board shows unassigned tickets and stories with an undeclared author. The default mode is `mine-and-unknown`, because `mineMode` (`packages/domain/src/rules/mine-mode.ts`) answers `mine` only where `storage.strict === '1'`. Discovery holds only tickets and stories, so an unknown row there is almost always an unassigned ticket that nobody owns. This slice makes an absent strict key read `mine` on Discovery and nothing else.

1. **Domain.** `mineMode(reader, storage, surface)` takes `surface: 'discovery' | 'planning' | 'delivery'`. `'1'` is `mine` and `'0'` is `mine-and-unknown` on every surface. Only an absent (`undefined`) strict key differs: `mine` on `discovery`, `mine-and-unknown` on `planning` and `delivery`. The `all` gates (no comparable login, `mineOnly !== '1'`) stay first. Update the TSDoc of `MineModeStorage` (its `strict` comment says absence is off) and `mineMode`.
2. **Board.** `readMineStrict` (`packages/board/src/app/lib/agent-rows/mine-filter.ts`) returns the stored string or `undefined`, the shape `MineModeStorage.strict` already declares, instead of `boolean`. Today `App.tsx:329-335` and `AgentList.tsx:644,734` build `strict: mineStrict ? '1' : '0'`, so an absent key reaches the rule as `'0'` and the rule cannot tell a choice from a default. Pass the string through. Update the TSDoc of `readMineStrict` and `MINE_STRICT_KEY`.
3. **The control writes the opposite of the effective mode**, not the negation of a stored flag: `mode === 'mine' ? '0' : '1'`. On Discovery with no stored key the mode is `mine`; `onMineStrict(!mineStrict)` with a stored `false` would write `'1'` and change nothing visible. `writeMineStrict` stays the only writer and still takes a boolean or its equivalent; keep its call sites to the single click handler (`App.tsx:1406`, `AgentList.tsx:655`, `DeliveryFilters.tsx:144` via `onToggleStrict`). Read which surface each caller serves before passing one; do not guess from the file name.
4. Changeset for `@plot-pm/board`, description first, `bumps:` block last.

### Settled decisions — do not re-derive

- **Per-surface reading, no new key.** The two stored keys keep their names and values (`plot-board:agents:mine-only`, `plot-board:agents:mine-strict`). A per-tab strict key was rejected: a reader who presses «hide N unknown» on Delivery expects Discovery to follow.
- **Strict by default on Discovery alone.** On Planning and Delivery `unknown` also covers rows that are the reader's own: 51 of 113 plans had an undeclared free-text owner on 2026-10-28 (`2026-10-28-mine-hides-rows-with-no-known.md`), plus agents whose desk is elsewhere and builds. A strict default there hides the reader's work without a click. Planning getting the strict default is `[question-planning-later]`, explicitly out of scope.
- **An explicit stored choice wins on every surface.** `writeMineStrict` is the only writer and only a click calls it, so `'0'` is always a choice and an absent key never is. The reporter (#3932) may hold `'0'` from an earlier click and see no change until one press of «hide N unknown». The plan accepts that; do not migrate or overwrite the stored value.
- **Stories follow the same default.** One Discovery mode and one control with one `unknownCount` over stories and tickets (`LanesForReader.unknownCount`). A separate story mode needs a second control and count. A story the reader wrote under an undeclared spelling counts in «show N unknown».
- **Absent is not false.** `undefined` and `'0'` are different inputs here. Any code that collapses the stored string to a boolean before `mineMode` re-creates the defect.

### Done when

The plan's `## Slices` entry for this branch lists the tests; they are the specification. Write them failing first:

- `packages/domain/test/mine-mode.test.ts`: "is mine on discovery where mineOnly is on and strict is absent", "is mine-and-unknown on discovery where strict is '0'", "is mine-and-unknown on planning and delivery where strict is absent".
- `packages/board/test/unit/mine-filter.test.ts`: `readMineStrict` answers `undefined` for an absent key and `'0'` for a stored off.
- `packages/board/test/integration/discovery-mine-filter.browser.test.ts`: with Mine on and no strict key, an unassigned ticket is hidden and the control reads «show N unknown».

Assertions a naive implementation passes without:

- The `'0'`-on-discovery test catches an implementation that makes Discovery strict unconditionally and ignores a stored choice.
- The planning/delivery absent-key test catches a change to the shared default.
- The `undefined` vs `'0'` unit test catches `readMineStrict` still returning a boolean.
- `packages/domain/test/mine-mode.test.ts:24` (`is mine-and-unknown where mineOnly is on and strict is absent`) holds for `planning` and `delivery` and is reversed for `discovery`: split it, do not delete it.

Plus: a changeset for `@plot-pm/board`. Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints; the suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Run no full suite. This slice touches no `.sh` file, so `scripts/check-shell-lines.sh` does not bind it. Do not commit a rebuilt board artifact.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves), which records `→ #<number>` in the plan. Never edit the plan by hand and never run `gh pr create`. Push the first real commit as soon as it exists.

### Scope guard

This branch owns `packages/domain/src/rules/mine-mode.ts`, `packages/board/src/app/lib/agent-rows/mine-filter.ts`, the `mineMode` call sites in `App.tsx` and `AgentList.tsx`, their tests, and one changeset. Do not touch `ownership.ts` (slice 1, merged) or `mineStrictControl`, `ChipRow.mineStrict` and `MineStrictToggle` (slice 3, `bug/the-strict-control-always-shows`, not started). Both slices edit `mine-mode.ts` and `mine-filter.ts`, so a rebase conflict there is a known fact: keep each side's change. If you find something the plan did not anticipate, report it rather than improvising outside scope.
