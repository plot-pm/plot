## Implementation brief — a-sprint-ticket-joins-its-sprint (slice: Auto-admit switch)

- **Plan (canonical):** docs/plans/2026-12-08-a-sprint-ticket-joins-its-sprint.md on the default branch
- **Approved:** 2026-12-08, jwloka, plan-PR #4046 merged
- **Branch:** `feature/auto-admit-switch` (base: default branch)
- **Ends as:** one PR to the default branch
- **Review of the code:** per repo convention (`Review: pr`)

This slice has no slice above it. Both `waits:` prerequisites have merged (`feature/route-run-log-steps` #4053, `feature/ticket-route-per-head` #4065). Every other slice of the plan waits on this one: `feature/fleetd-plans-same-sprint-tickets` reads the switch first.

### What to build

A fourth automatic-step switch, `Auto-admit`, beside `Auto-design`. It records an intention and starts nothing: the ticket-planning pass and the admission pass that read it are later slices. The slice adds the setting, its config key, its write route, its board control and its line in the fleetd controls output.

The switch is a copy of `autoDesign` in every place `autoDesign` appears. Measured on `origin/main` at `0d92356a4`, those places are:

- `packages/fleet/src/shared/fleet-settings-store.ts`: the key constant (`AUTO_DESIGN_SWITCH_KEY` at `:71`, add `AUTO_ADMIT_SWITCH_KEY = 'Auto-admit'`), the `FleetSettings` field (`:106`), `SWITCH_KEYS` (`:114`), the config read in `defaultFleetSettings` (the `Promise.all` of six reads, then the `rawDesign === 'true'` line), the `coerce` flag list (`:196-200`), and `writeFleetSettings`' clamped copy (`:320`). Miss one of these and the switch reads or writes as a different value than the one saved.
- `packages/board/src/server/fleet-settings.ts` (`:105-124`): parse `autoAdmit` as a boolean field and merge it onto `current`.
- `packages/board/src/contract/schema.ts` (`:5180`): `autoAdmit: z.boolean().optional()` in the fleet-controls payload.
- `packages/board/src/app/components/FleetControls.tsx` (`AUTO_SWITCHES`, `:126`) and `AgentList.tsx` (`:1948`): the checkbox, labelled `auto-admit`, in the Fleet header row beside `auto-design`.
- `packages/fleet/src/server/entry/fleet-controls.ts` (`SWITCH_WORDS`, `:30-35`): the `auto-admit` word in the controls line.

### Decisions the plan settles — do not re-derive them

- **Default `false`, exact-literal `true` only.** An absent key, an empty value, a typo and an unparseable file all read `false`, the rule `autoDesign` already keeps. A default of `true` is refused: the switch lets fleetd start an Idea run and push a sprint write to the default branch without a person.
- **One switch governs both later passes** (`[decision-auto-admit-switch]`). Do not add a second switch for admission and one for planning.
- **The switch stays out of `DeliverySwitches`.** `delivery-row-form.ts:848-856` and `switchesOf` (`delivery-row-facts.ts:275`) tie group headers to the four switches that hold a row back (`auto-dispatch`, `auto-review`, `auto-verify`, `auto-design`). Nothing in the Delivery tab waits on `Auto-admit` in this slice, so adding it there changes headers and tests that this slice has no reason to touch. Leave it out. If a later slice needs a held-by-switch reason, it adds the field then.
- **No hidden UI** (project memory): the checkbox always shows, including while the switch is off. It never appears only after something else is configured.
- **Turning it off is a promise about the future.** The comment on `fleet-settings-store.ts` already says it for the other switches; the `Auto-admit` switch signals no live run either (`[decision-auto-admit-off-in-flight]`). This slice writes no code that reads the switch to stop anything.
- **The file is the running answer, the config seeds it.** `.plot/state/fleet-controls.json` stays machine-local. Do not write `Auto-admit` into `CLAUDE.md`; this repository runs with the key absent, so it reads `false`.

Carried over unchanged from the other switches: a file written before this field existed drops to the config fallback (`coerce`), never to `true`; a body field that is not a boolean answers 400 and writes nothing; a partial write leaves every other switch alone.

### Done when

The plan's slice `tests:` line is the specification. Lifted assertions, each of which a naive implementation passes without:

- **`packages/board/test/fleet-settings.test.mjs`:** a config with no `Auto-admit` key reads `autoAdmit: false` (fails before: the field does not exist); `Auto-admit: true` reads `true`; an unparseable value reads `false`. Extend the existing key loop at `:252` (`autoReview`, `autoVerify`, `autoDesign`) with `autoAdmit` so the write, the 400 on a non-boolean and the "other switches keep their value" checks all run for it. Extend the `:144` key list (the payload's exact key set) too. Missing it leaves a payload that omits the switch with no test failing.
- **A state file saved by `writeFleetSettings` reads back `autoAdmit` unchanged.** This catches a switch that is in `FleetSettings` but not in the clamped copy at `:320`: the board shows it on, and the next read reads it off.
- **`packages/board/test/integration/fleet-settings.browser.test.ts`:** the fleet controls show the `Auto-admit` switch beside `Auto-design`, and a click writes it. Seen at 375 px and wider: the Fleet header row wraps (`flex-wrap`), and no label crosses its card's edge (project memory: content stays in its box).
- **`packages/fleet` controls line:** `controlsLine` prints `auto-admit off (config)` for a reading with no file, and `auto-admit on` once the file holds it. Extend the existing `fleet-controls` test, or add one beside it.

Plus: a changeset that names the package (`plot` or `@plot-pm/board`, nothing else; `scripts/check-changeset-packages.sh`), description first and the `bumps:` block last, with a `plan:` line naming this plan. Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints; the suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Run no full suite and no `test:e2e`.

`scripts/check-shell-lines.sh` refuses a pull request whose shell under `skills/` is longer than at its merge base. This slice needs no shell change. If one appears, pay for it in the same change: remove shell elsewhere, or write the rule in the domain and ask it through a bundle.

Docs: the plan's "Docs to update" names the fleet settings documentation. Add `Auto-admit` to the place that lists `Auto-design`, `Auto-verify` and `Auto-review` (find it with `git grep -l "Auto-design" -- '*.md' docs skills`). Leave the `admit` and `ticket-plan-retry` text for the slices that build them.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves); it records `→ #<number>` in the plan. Never edit the plan by hand and never run `gh pr create`. Push the first real commit as soon as it exists. Do not commit a rebuilt `board-server.mjs` or any other generated bundle: `scripts/check-no-bundle-diff.sh` refuses it.

New functions are arrows. The board's neighbouring declarations stay as they are.

### Scope guard

This branch owns the six files above, their tests, the changeset and the one docs line. It does not touch `packages/domain/src/rules/delivery-row-form.ts`, `auto-dispatch.ts`, `sprint-member.ts`, `plot-state-gate.sh` or any fleetd pass: those belong to `feature/fleetd-plans-same-sprint-tickets`, `feature/cycle-admits-sprint-tickets`, `feature/admission-line-receipt` and `feature/fleetd-runs-admission`, which wait on this branch. Three other `feature/*` branches are in flight on origin; none holds the settings store at the time of this brief.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
