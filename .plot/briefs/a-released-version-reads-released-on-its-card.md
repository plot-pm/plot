## Implementation brief — a-released-version-reads-released-on-its-card

- **Plan (canonical):** `docs/plans/2026-12-04-a-released-version-reads-released-on-its-card.md` on `main`
- **Approved:** 2026-12-04, jwloka, plan-PR #3881 merged
- **Branch:** `bug/a-released-version-reads-released-on-its-card` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** pr

One slice, so nothing waits on it and it waits on nothing. Issue #3729, sprint `plot-builds-axsy` (Could tier, ends 2026-12-12).

### What to build

Observed failure (#3729): a repository whose own CI job tags and publishes a release shows a release card for that version that still reads `planned · no release PR yet` with a disabled **Approve release** whose reason is `no release PR carries <version>`. The tag `v<version>` already exists, so the card offers an action no release PR can carry.

`releaseCards` (`packages/domain/src/rules/release-card.ts`) binds a card only to a release PR row (the `rows.find(...)` in the `targets.map`) and reads no tag. `releaseCardApprovable` then answers `disabled` with `unboundReason` whenever `rowId === null`. Build:

1. **`releaseCards` takes the repository's release tags as a reading**, the same `v<semver>` tag read `releaseUnbooked` already uses (`ReleaseTagReading` in `rules/release-unbooked.ts`: `{ tag, date } | 'none' | 'unaskable'`). Server side, the reading comes from `packages/board/src/server/release-unbooked-reading.ts`; the card's two callers are `packages/board/src/app/lib/agent-rows/delivery-readings.ts` (two `releaseCards(...)` calls). Thread the reading through the payload the way `fleet.releaseUnbooked` already reaches `delivery-readings.ts` (`input.releaseUnbooked`); do not add a second tag read on the client.
2. **A card whose version has a `v<version>` tag and no bound release PR reads `released`**, with the tag's date, and offers **Book as Released** where `releaseUnbooked` names Delivered plans for that tag, else no action. It does not offer Approve release. Extend `ReleaseCardView` with the state as a domain property (CLAUDE.md: every rendered state is a domain property), so the wording and the action are asserted in a unit test and the component only shows them.
3. **A card with no tag and no release PR keeps today's disabled Approve with its reason** (`no release PR carries <version>`).
4. **A bound release PR still wins over a tag.** A row that binds the card keeps the approval path.

Book as Released already exists: the `unbooked` You reason (`REASON_DO.unbooked`, `delivery-row-form.ts`, action `release-finish`), `plot-ask.mjs release-finish <version>`, `POST /api/release-finish`. Reuse that action. Do not add a booking path.

### Decisions the plan settles — do not re-derive them

- **The booking half of #3729 is already fixed** (`finishReleaseVersion`, v2.36.1; Delivered plans whose slices shipped in the tag, v2.38.0). This slice changes only the card. Do not touch `release-finish.ts`.
- **No `-rc.N` reading and no Plot Config key.** `[question-candidate-tags]` (option a: show "candidate rc.N cut"; option b: `Release process: external`) is open and a person decides. This slice builds the `released` state only, which both options need and which needs no configuration. Adding either now pre-empts that decision.
- **Tag state is a reading, not a verdict.** Absent is not false: where the tag read is `'unaskable'` or `'none'`, the card keeps today's behaviour (disabled Approve with its reason). Never read an unreadable tag as "no tag, show released" or as "released". Read the value, not whether it is empty.
- **The tag matches the card's version through `normalizeVersion`** on both sides, as the row binding already does (`v1.2.0` binds `1.2.0`). `releaseUnbooked` reads only the *newest* tag; a card for an older version has no tag reading under that shape. Decide whether the reading is the newest tag only or the list of release tags, argue it in the PR, and test an older card whose tag is not the newest.

### Done when

The plan's slice test list is the specification, in `packages/domain/test/release-card.test.ts`:

- A sprint names `1.2.0`, no row binds it, tag `v1.2.0` exists: the card reads released with the tag date and no approve action. **This case must fail before the fix** (run it red first).
- The same with Delivered plans owed: the card offers Book as Released.
- No tag and no row: the disabled approve and its reason are unchanged.
- A bound release PR plus a tag: the PR wins and Approve keeps its `releaseApprovable` answer.

Add what a naive implementation passes without: an `'unaskable'` tag reading keeps the disabled Approve (catches reading empty as false); `releaseTodoEntries` emits no approval entry for a released card (the to-do list otherwise keeps a line for an approval nobody can run; today it skips cards with `rowId === null`, so assert it stays skipped); the card's `version` compares through `normalizeVersion` (`v1.2.0` tag, `1.2.0` card).

Plus: a changeset (`plot` or `@plot-pm/board`, description first and the `bumps:` block last, with a `plan:` line); the board is first-class, so keep the Delivery tab payload and `packages/board/src/contract/schema.ts` in step with any new field. Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` key run in CI, and a failure there comes back as a correction. Run no full suite and no `test:e2e`. The slice touches no `.sh` file, so `scripts/check-shell-lines.sh` should not move.

Style: new functions are arrows; TSDoc states what an export does, not why.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves); it records `→ #<number>` in the plan. Never run `gh pr create` and never edit the plan by hand. Push the first real commit as soon as it exists. A PR must carry no generated bundle (`scripts/check-no-bundle-diff.sh`).

### Scope guard

This branch owns `packages/domain/src/rules/release-card.ts`, its tests, the `releaseCards` callers in `packages/board/src/app/lib/agent-rows/delivery-readings.ts`, the tag reading's plumbing in `packages/board/src/server/release-unbooked-reading.ts`, and the card's presentation in the Delivery tab component. Verified at dispatch: `origin/main` has no commit on `release-card.ts`, `release-unbooked.ts` or `delivery-row-form.ts` since the plan's verified commit `98b6b50bd`, and no `sprint/*` or other `bug/a-released-*` branch exists on origin. The sprint's other plans are separate slices; if one touches `delivery-readings.ts`, expect a merge conflict and resolve it, not around it.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
