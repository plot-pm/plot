## Implementation brief — a-merged-release-reads-released (slice: Released after merge)

- **Plan (canonical):** `docs/plans/2026-12-21-a-merged-release-reads-released.md` on main
- **Approved:** 2026-12-22, Jan Wloka, plan-PR #4394 merged
- **Branch:** `bug/a-merged-release-reads-released` (base: `main`)
- **Ends as:** one PR to main
- **Review of the code:** the `plot/review` status and a person; the worker never merges

The plan has one slice. It waits on nothing in this repository; the plan's step 4 needs a change outside this repository, which the worker does not make (see Bookkeeping).

### What to build

Release PR #4316 merged on 2026-12-21 at 17:19 UTC as `82202961c`, and tag `v3.2.0` points at that commit. The W51 sprint closed four minutes later (`df390c38e`). After that, the boards showed "Approve release" disabled with `no open release PR into the default branch` (`APPROVE_NO_DEFAULT_ROW`). The cell never said that 3.2.0 had merged, so the person read the release as blocked on two machines.

The cause is that a release card reads its tag only where no release row binds it. The release row still binds after the merge, by design. Two paths drop the tag:

- **Targeted card, row binds:** `releaseCards` sets `released` to `null` whenever a row binds (`packages/domain/src/rules/release-card.ts:194`).
- **Untargeted card:** once no Active sprint names the version, the bound row becomes an untargeted card, which hard-codes `released: null` (`release-card.ts:236`). This is the state the person saw.

Make a tag win over a bound row on both paths, make a released card owe no approval, and keep a released candidate out of the release slot. All changes are in `packages/domain/src/rules/release-card.ts` and `packages/domain/src/rules/release-group.ts`, with their tests. `ReleaseGroup.tsx` stays unchanged: it already renders `line.released` first, so a released slot shows `Released <tag> on <date>` and Book as Released where `book` is set, and shows no Approve button.

Follow the plan's eight steps in order; the plan is canonical. Step 1 changes two existing tests first, so they fail on the current code.

### Settled decisions — do not re-derive them

**The tag list decides "released", not the row's PR reading.** The obvious alternative is to read the bound row's PR state and call the release merged when the PR is closed. `ReleaseRowReading` (`release-card.ts:16`) has no state field, and `ReleasePrReading.open` (`packages/domain/src/rules/release-approvable.ts:15`) is the reading that was stale on 2026-12-21: an open-only cache still read OPEN after the merge. `releaseCards` already receives `tagged` for every card and discards it where a row binds, and `releasedCard` (`release-card.ts:109`) reads only the version and the tags. Use the reading that exists.

**The bound row stays bound; fix the card, not the row list.** The obvious alternative is to drop a merged release PR from the row list so that the existing "no row binds" path reads the tag. The row binds by design: the server builds the release row from every PR of the release branch whatever its state, and `releaseRowPr` (`packages/domain/src/rules/release-row-pr.ts:22`) keeps a merged PR while its head is the branch tip. The row source also moved out of this repository with the board group (`0299284ef`). Do not touch `releaseRowPr`.

**A tag wins over a bound row, on both card kinds.** At `release-card.ts:194`, write `const released = releasedCard(version, tagged);`. At `release-card.ts:236`, write `released: releasedCard(version, tagged)`. A fix at line 194 alone was the first draft of this plan, and the panel's user lens killed it: after the sprint closed, no targeted card named 3.2.0, so line 194 never runs for the case the person reported.

**A released card owes no approval, and the change is in `releaseCardApprovable`.** The obvious shortcut is to change only `releaseCards` and expect the to-do list to follow. It does not: `releaseTodoEntries` emits an entry for every card with a `rowId` (`release-card.ts:304`) and takes `blocks` from `releaseCardApprovable`, which reads only `rowId` (`:267-272`). A tagged bound card keeps its `rowId`, so with a stale `open: true`, CI-green reading it would owe "Approve release" with `blocks: true` and block delivery. Add `released` to the `Pick` at `:268` and answer `{ state: 'disabled', reason: '' }` where `released` is set. Keep `rowId` on the card: the slot still needs it.

**A released candidate does not take the slot.** `releaseStatusLine` (`release-group.ts:221`) sorts `ready` and `bound` by lowest version and never reads `released` (`:230-234`). With a stale reading, a released 1.2.0 takes the slot from a ready 1.3.0 and moves the real Approve behind `+1 more ready`. Filter candidates whose `released` is set out of `ready` and `bound`. The slot then falls back to `group.candidates[0]` where every bound candidate is released, which reads `Released …` as before.

**The window between merge and tag stays.** Do not add a "merged, not yet tagged" reading. Until the release workflow pushes the tag, the cell keeps the hold view's reason (`APPROVE_NO_DEFAULT_ROW`, `packages/domain/src/rules/release-approve-button.ts:52`); the plan accepts that window (step 7).

**`releaseApproveButton` is unchanged.** `releaseStatusLine` answers `{disabled, ''}` for a released slot before it calls `releaseApproveButton` (`release-group.ts:237-238`), so the button's reasons and their order (origin, PR reading, hold view, passkey) stay as they are.

**Carried-over invariants.** A tag reading of `'unaskable'` is not "no tag": `releasedCard` returns `null` for it, and a card then keeps its row's answer; do not read it as released or as unreleased-for-sure. Absent `tagged` reads as unaskable (the default parameter at `release-card.ts:178`). A missing PR reading key reads as no reading, never as a closed PR.

### Done when

The plan's Approach steps and its Kept behaviour list are the specification. These assertions are the ones a naive implementation passes without, and each catches a named failure:

- **Group test with the reported state:** the fixture at `packages/domain/test/release-group.test.ts:261` uses hold view `holdable: 'no-row'` (not `HOLDABLE`) and a `ready` PR reading, and asserts `text === 'Released v1.2.0 on 2026-12-03'`, `caption === null` and `button.reason === ''`. With `HOLDABLE` the test does not reproduce the 2026-12-21 caption.
- **Card test flipped:** `packages/domain/test/release-card.test.ts:384` ("lets a bound release PR win over a tag") now expects `released` set and `releaseCardApprovable` to answer `{ state: 'disabled', reason: '' }`. Rename the test to the new order.
- **Untargeted path:** no Active sprint names 1.2.0, a row binds 1.2.0, tag `v1.2.0` exists; `releaseGroup` and `releaseStatusLine` read `Released v1.2.0 on <date>`. `releaseGroup` keeps untargeted cards only under scope `'release'` (`release-group.ts:140`), so the test must use that scope. Without this test, step 3 can be skipped and every other test still passes.
- **No to-do entry:** `releaseTodoEntries` returns `[]` for a bound, tagged card whose PR reading is `open: true` and CI-green. The existing test at `release-card.test.ts:400` uses a card with no row and passes on the current code; it does not cover this.
- **Slot order:** tagged 1.2.0 with a bound row and a `ready` reading, untagged 1.3.0 with a bound row and a `ready` reading; the slot is 1.3.0, the button is `enabled`, and `others` is empty.
- **Kept behaviour holds:** a bound card whose version has no tag keeps `releaseApprovable`'s answer; `APPROVE_HOLD_UNREAD` and `RELEASE_READING_MISSING` keep their cases; the existing tests for them stay green unchanged.
- **Doc comments** at `release-card.ts:93-96`, `:167-168` and `release-group.ts:78` state the new order: a tag wins over a bound row.

Plus: no generated bundle in the PR diff (`scripts/check-no-bundle-diff.sh`); a changeset per CLAUDE.md Versioning, because shipped code changes (package `'plot'`, description first, `plan:` line and `bumps:` block last). Tests: run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints; CI suites run in CI. List no full suite. `scripts/check-shell-lines.sh` refuses shell growth under `skills/`; growth is paid in the same change. New functions in the domain package are arrows; TSDoc states behaviour, not history.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (never `gh pr create`). Never edit the plan by hand. Push the first real commit as soon as it exists.

The plan's step 4 (the tag reading covers the bound rows' versions) needs a change in the extension outside this repository, which has its own issue in that extension's tracker. The worker does not make that change and does not edit the plan to link it. The person adds the issue link to the plan's slice line before the slice merges. In the PR body, commit messages and the changeset, write "the extension outside this repository" for that change and name no other repository. `releaseTagsFor` itself (`packages/board/src/server/release-unbooked-reading.ts:170`) needs no change in this repository: it reads tags for whatever versions its caller passes.

### Scope guard

This branch owns `packages/domain/src/rules/release-card.ts`, `packages/domain/src/rules/release-group.ts`, `packages/domain/test/release-card.test.ts`, `packages/domain/test/release-group.test.ts`, and one new file under `.changeset/`. It does not change `release-approve-button.ts`, `release-row-pr.ts`, `release-unbooked-reading.ts` or `ReleaseGroup.tsx`.

Other W52 branches in flight: `bug/controllers-read-no-email`, `bug/a-blind-scan-names-its-error`, `bug/local-checks-read-the-definition-of-done`, `bug/a-lost-localhost-passkey-can-be-replaced`, `bug/approve-decides-on-the-booked-plan` (plan `2026-12-21-every-booking-decides-on-the-booked-plan.md`), `bug/the-deny-rules-match-a-script-call`. None of their plans names a file this slice changes. The nearest is `bug/a-lost-localhost-passkey-can-be-replaced`, which changes `packages/domain/src/rules/passkey-settings.ts`; `release-card.ts` and `release-group.ts` import `passkeyOriginReason` from it. If that branch lands first and changes `passkeyOriginReason`'s signature, rebase and report the change; do not adapt it beyond the call sites.

Report these points the plan does not settle rather than improvising:

- The untargeted card's `stateText` stays `stateOf(row)` (`release-card.ts:233`, `release PR #N open`) after step 3 sets `released`, while the targeted card's `stateText` reads `released <tag> · <date>` (`:207`). No component in this repository renders a release card's `stateText`; the extension outside this repository may. The plan does not ask for this change.
- Where every bound candidate is released and an untagged, unbound targeted card exists, the slot falls back to `group.candidates[0]`, which can be the released card rather than the planned one. The plan's step 6 does not order that fallback.
