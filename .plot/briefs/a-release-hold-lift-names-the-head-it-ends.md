## Implementation brief — a-release-hold-lift-names-the-head-it-ends

- **Plan (canonical):** docs/plans/2026-12-08-a-release-hold-lift-names-the-head-it-ends.md on main
- **Approved:** 2026-12-08, jwloka, plan-PR #4039 merged
- **Branch:** `bug/a-release-hold-lift-names-the-head-it-ends` (base: `main`)
- **Ends as:** one PR to main
- **Review of the code:** per repo convention (`Review: pr`)

One slice, no slice above or below it, no `waits:` line.

### What to build

`release-hold-lift <sha>` refuses a lift that should work. Observed 2026-12-08 (#4020): `release-hold.json` held PR #4019 at `cab93ab9`, while `release-hold-person.json` held an expired hold on PR #3977 at `79f32c2e`. The lift refused `head-not-held`, and worked only after a `release-hold` that held every merge into main for 0.16 s. After a lift on `cab93ab9` the PR regenerated on `ffecac1c`, fleetd's automatic hold applied again, and the next lift refused `nothing-held` because the person record held the earlier lift.

The cause: `releaseHoldLiftAt` (`packages/domain/src/workflows/release-hold.ts:116`) reads the caller and the person record only. Its ports (`releaseHoldPortsFor`, `packages/board/src/server/entry/release-hold.ts:36-58`) carry no `releaseHoldFile`, so it cannot see fleetd's automatic record. Build the lift so it matches the caller's sha against three sources and writes the matched source's full head. The plan is canonical; this is orientation.

### Decisions the plan settles — do not re-derive them

- **Three sources, any one matches** (`releaseLiftTarget`, pure, in `rules/release-hold-person.ts`): the person record's head where `releasePersonHold` holds; the automatic record's head where its PR is the OPEN release row's PR (`releaseRowOf`); the OPEN row's `headSha`. Match by `sameCommit`. Add a read-only automatic-record port to `ReleaseHoldPorts` and wire `releaseHoldFile` in `releaseHoldPortsFor`.
- **Write the matched source's full head and PR, never the caller's sha.** `liftedOn` compares `person.head === head` exactly (`rules/release-hold.ts:54-55`), so a short-sha lift record ends nothing. The test must run `autoReleaseHold` over the written record and get `null`.
- **A person record that does not hold refuses nothing by itself.** Expired, an earlier lift, another PR, missing: all read as "no person hold". A live person hold on the release PR ends with the lift, because `releasePersonHold` answers `lifted` for any lift record (`rules/release-hold-person.ts:70`) — that covers a lift for the PR's new head.
- **Two refusals remain.** `nothing-held`: no live person hold, no automatic record for the OPEN row's PR and no OPEN release row. `head-not-held`: sources exist, none names the caller's sha; the detail lists every source with its head. A lift for the OPEN row's head where nothing holds still writes the lift, so fleetd does not start an automatic hold on that head later.
- **An unread source never says no.** A failed person-record read refuses `unaskable` (the lift writes that file). A failed automatic-record, rows or default-branch read leaves that source out; if the read sources match nothing and one was unread, refuse `unaskable`, not `head-not-held`.
- **`index-behind`, not acceptance of the tip.** On a mismatch only, read the release branch tip once through `Refs.remoteSha`. Where it equals the caller's sha and the OPEN row names another head, both `release-hold` and `release-hold-lift` refuse `index-behind`, naming both heads and saying the next PR pass reads the tip. Do not accept the tip: `releaseHoldable` needs `checksSha === headSha` on the row (`rules/release-prepare.ts:328`), and the automatic hold follows the row's head, so a lift for an unread tip ends nothing. `remoteSha` answering `unaskable` or `unknown` keeps today's `head-moved` / `head-not-held`.
- **The board's `refs-git.ts` answers `unaskable` for `remoteSha`.** Compose `refs-remote-git.ts` in the entry, as fleetd does. Both open questions in the plan (`question-automatic-without-since`, `question-remote-tip-composition`) are left to review: implement as the plan states (accept a `since: null` automatic record; the call is bounded to a mismatch) and name both in the PR body.
- **The workflow decides, the entry wires.** Source matching lives in the domain; the entry only composes ports.
- Carried-over invariants: the index never says no; read the exit code, not the emptiness; a missing or unparseable store means "ask", never "none".

### Done when

The plan's `## Done when` and slice `tests:` list are the specification. Assertions that exist because a naive fix would pass without them:

- Lift for a 9-character prefix writes the **full** head, and `autoReleaseHold` over the new record answers `null` — catches a fix that writes the caller's sha.
- Person record holding a lift on B, automatic record at C: lift for C writes (was `nothing-held`) — catches a fix that only widens the person record.
- Live person hold on PR 4019 at A, row at D: lift for D writes and `releasePersonHold` holds nothing — catches a fix that ignores cross-head spans.
- `head-not-held` detail names every source's head.
- `index-behind` for both hold and lift writes nothing; `remoteSha` `unaskable` keeps `head-moved`.
- `packages/domain/test/release-hold.test.ts`: `advanceReleaseHold` over the lift record the new controller wrote ends the hold on that head.
- Update the existing assertions at `release-hold-person.test.ts:496-506` that pin the old refusals.

Plus: update the TSDoc of `releaseHoldLiftAt` and `releaseHoldAt`, and the release-hold paragraph in CLAUDE.md (the sentence "a lift for another head refuses `head-not-held`" names the three sources and `index-behind`); then run `./scripts/check-agents-md.sh --write`. Add a changeset (description first, `bumps:` block last). Before each push run `node skills/plot/scripts/board/plot-local-checks.mjs` and run what it prints; the suites in `CI suites` run in CI and a failure there comes back as a correction. Run no full suite and no `test:e2e`. This slice touches no `.sh` file, so `scripts/check-shell-lines.sh` does not bite. Do not commit generated bundles.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while work moves), which records `→ #<number>` in the plan. Never `gh pr create`, never edit the plan by hand. Push the first real commit as soon as it exists. Write functions as arrows.

### Scope guard

This branch owns `packages/domain/src/workflows/release-hold.ts`, `rules/release-hold-person.ts`, `packages/board/src/server/entry/release-hold.ts`, their tests, and the CLAUDE.md paragraph (and its `AGENTS.md` mirror). Other plans in flight in the same area (`w51-holds-and-index`): `a-merge-into-the-base-re-asks-open-mergeability` touches merge ports and `mergeAt`, not the lift. Avoid `merge-ports.ts` beyond reading it. Report anything the plan did not anticipate rather than improvising outside scope.
