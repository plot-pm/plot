# An approve refusal names the host cause

> A `plot-approve` refusal after a failed commit read prints the host's own reason, and the list-route refusal says why the PR was not named instead of always asking for a host credential.

## Status

- **State:** Released
- **Type:** bug
- **Sprint:** plot-runs-axsy-unattended
- **Issue:** #3679
- **Review:** pr
- **Impl:** own branches
- **Approved:** 2026-12-05, jwloka, plan-PR #3907 merged
- **Started:** 2026-12-05, Jan Wloka, `bug/an-approve-refusal-reads-the-composed-host`
- **Started:** 2026-12-05, Jan Wloka, `bug/a-list-route-refusal-names-its-cause`
- **Delivered:** 2026-12-05
- **Released:** 2026-12-07, v2.42.0

## Changelog

- `plot-approve` and `needs-design` print the host's reason when the commit-to-PR read fails, such as the HTTP status, the rate limit or a missing origin slug, instead of "The host adapter gave no reason."
- The `pr-merge-unnamed` refusal names its cause: Bitbucket is still indexing the commit (HTTP 202) or has not indexed it (HTTP 404), the PR was not in the newest 100 merged PRs, or the PR was found and its confirm read disagreed. It asks for a host credential only where none is set.

<!-- Board impact: the approve route's refusal text changes. No plan-format, template or docs/plans change. -->

## Motivation

Verified on `origin/main` at `e700e11e3` on 2026-12-05.

- **The composed host's reason is lost.** `approveHostOf` (`packages/board/src/server/entry/approve.ts:764-767`) spreads the shell host and takes only `prsOfCommit` from the composed host. `lastRefusal` therefore reads the shell host, which a `prsOfCommit` call does not change. The composed host records the reason (`hostWithPrsOfCommit`, `packages/domain/src/adapters/host/prs-of-commit.ts:214-232`), and nothing reads it. The refusal sites read `ctx.host.lastRefusal()` (`approve.ts:330`, `:384`).
- **The list-route text names one cause for three.** `refusalText` for `pr-merge-unnamed` with `via: 'list'` (`approve.ts:518-521`) always says the host searched only its newest 100 merged PRs and asks for a host credential. `bitbucketPrsOfCommit` answers `unaskable` on HTTP 202 and HTTP 404 while `BB_EMAIL`/`BB_TOKEN` are set (`prs-of-commit.ts:179-180`), so a credential is present. `planPr` also returns the same `unnamed` value where the listing found the PR and the confirm step disagreed (`packages/domain/src/rules/plan-pr.ts:360-364`).
- **`needs-design` drops the detail.** It passes `() => refuseOpenList(ctx)` (`packages/board/src/server/entry/needs-design.ts:171`, `:364`), so a failed commit read refuses as "the host could not list its open PRs".
- On a Bitbucket code repository the 202 case is the first approve a person runs after a plan PR merges, and the printed fix (set a credential) is wrong.

## Design

### Approach

- **One host for every read.** `approveHostOf` returns the composed host's `lastRefusal` after a `prsOfCommit` call, the rule `hostWithPrsOfCommit` already holds, so the refusal sites print the reason of the call that failed. `needs-design` passes the detail `choosePlanPr` gives to its refusal.
- **`unnamed` carries its cause.** `PlanPrUnnamed` gains `cause`: `host-unaskable` with the host's reason, `not-in-listing`, or `confirm-disagreed` with what the confirm read answered. `refusalText` gives each cause its own text, and asks for a credential only for `host-unaskable` where the host says no credential is set.
- `skills/plot-approve/SKILL.md` says that `unaskable` can also mean Bitbucket is indexing the commit, and that a later run answers.

### Open Questions

None.

## Slices

### Host reason

- `bug/an-approve-refusal-reads-the-composed-host` — `approveHostOf` takes `lastRefusal` from the composed host after a `prsOfCommit` call, and `needs-design` keeps `choosePlanPr`'s detail <!-- tests: approve-host.test.ts: a composed host whose prsOfCommit fails with a reason gives that reason through lastRefusal, and a later shell call gives the shell's; a needs-design route test where the commit read fails prints the host's reason, not "could not list its open PRs" --> → #3915

### Unnamed cause

- `bug/a-list-route-refusal-names-its-cause` — `planPr`'s `unnamed` carries `host-unaskable`, `not-in-listing` or `confirm-disagreed`, and `refusalText` prints one text per cause <!-- tests: plan-pr tests give each cause; approve refusal tests: a Bitbucket HTTP 202 reading prints the indexing reason and no credential advice, a confirm read naming another merge commit prints the disagreement, a PR absent from the newest 100 keeps today's text --> → #3930

## Notes

Created on 2026-12-05 from the triage of open issues for sprint `plot-runs-axsy-unattended` (2026-12-07 to 2026-12-11, release 2.42.0). Intended sprint: `plot-runs-axsy-unattended`; the sprint file is unchanged.

**Proposed MoSCoW tier:** Must, both slices. The second person's Bitbucket run approves a plan PR, and a wrong fix in the refusal costs that run. The two slices touch different files and can run in either order; the heading order puts the host reason first because the second slice's `host-unaskable` text prints it.

**Proof:** the 202 and 404 arms need a Bitbucket repository to reproduce on a host; the slice tests use a stubbed reader. A person checks the text in `quatico/axsy-integrationlayer` during the sprint's run.
