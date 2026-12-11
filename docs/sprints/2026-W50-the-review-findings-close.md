# Sprint: The review findings close

> The review findings that still hold on main are fixed, each with a test that fails before the fix.

## Status

- **State:** Closed
- **Actual End:** 2026-12-11
- **Start:** 2026-12-10
- **End:** 2026-12-17
- **Owner:** jwloka
- **Release:** 2.46.0

## Sprint Goal

A triage on 2026-12-10 checked 33 open review-finding issues against main and kept the defects that still hold. This sprint fixes them: a reap that records an unread tip, a gate reduction that a `"$(` word escapes, a stop refusal that names a command that cannot run, a branch token that hides unread repositories, and smaller board and test defects. It ends when each Must is delivered and every fix carries a test that fails on main before it.

### Must Have
- [x] [reap-refuses-what-it-cannot-read] The reap refuses what it cannot read (#2886) <!-- pr: #4104, branch: bug/reap-refuses-what-it-cannot-read -->
- [x] [fleetd-reuses-a-not-merged-reading] fleetd reuses a not-merged reading (#4098) <!-- pr: #4101, branch: bug/fleetd-reuses-a-not-merged-reading -->
- [x] [the-merged-set-reads-the-fresh-store] The merged set reads the fresh store (#4099) <!-- pr: #4102, branch: bug/a-large-bitbucket-store-narrows-the-merged-set -->
- [x] [the-board-reads-fleetds-listing] The board reads fleetd's listing (#4100) <!-- pr: #4103, branch: bug/one-open-listing-per-fleetd-pass -->

### Should Have
- [x] [the-controller-gate-refuses-an-unreadable-word] The controller gate refuses an unreadable word (#2773) <!-- pr: #4108, branch: bug/the-controller-gate-refuses-an-unreadable-word -->
- [x] [the-default-label-refusal-names-its-own-stop] The default-label refusal names its own stop (#2644) <!-- pr: #4105, branch: bug/the-default-label-refusal-names-its-own-stop -->
- [x] [unread-branch-token-strips-trailing-markup] The unread-branch detector reads a branch token cleanly (#2859) <!-- pr: #4109, branch: bug/unread-branch-token-strips-trailing-markup -->
- [x] [a-refused-desk-reset-is-retried-and-named] A refused desk reset is retried and named (#4127) <!-- pr: #4130, branch: bug/a-refused-desk-reset-is-retried-and-named -->
- [x] [fleetd-names-the-run-that-blocks-main] fleetd names the run that blocks main (#4129) <!-- pr: #4131, branch: bug/fleetd-names-the-run-that-blocks-main -->

### Could Have
- [x] [drop-matches-a-desk-by-either-path-form] Drop matches a desk by either path form (#2613) <!-- pr: #4106, branch: bug/drop-matches-a-desk-by-either-path-form -->
- [x] [a-board-load-during-a-request-runs-after-it] A board load during a request runs after it (#2649) <!-- pr: #4107, branch: bug/a-board-load-during-a-request-runs-after-it -->
- [x] [the-review-nits-of-october-are-fixed] The review nits of October are fixed (#2896) <!-- pr: #4111, branch: bug/the-review-nits-of-october-are-fixed-board -->
- [x] [a-plan-card-names-its-declared-author] A plan card names its declared author <!-- pr: #4112, branch: bug/a-plan-card-names-its-declared-author -->
- [x] [the-board-serves-under-a-path] The board serves under a path <!-- pr: #4126, branch: feature/the-board-serves-under-a-path -->
- [x] [main-takes-a-second-merge-before-the-first-settles] Main takes a second merge before the first settles (#4128) <!-- pr: #4132, branch: bug/main-takes-a-second-merge-before-the-first-settles -->
- [x] [release-delivery-shows-each-plans-tier] Release delivery shows each plan's tier <!-- pr: #4144, branch: feature/release-delivery-shows-each-plans-tier -->

### Deferred

## Retrospective

## Notes

### Scope Changes
- 2026-12-10: Added [a-refused-desk-reset-is-retried-and-named] to Should — fleet stalled silently on a refused desk reset (#4127); approved by jwloka 2026-12-10, no panel
- 2026-12-10: Added [fleetd-names-the-run-that-blocks-main] to Should — a hung main CI run blocked every merge for 85 min (#4129); approved by jwloka 2026-12-10, no panel
- 2026-12-10: Added [main-takes-a-second-merge-before-the-first-settles] to Could — merges ran at about 2.4 per hour on 2026-12-10 (#4128); approved by jwloka 2026-12-10, no panel
- 2026-12-11: Added [release-delivery-shows-each-plans-tier] to Could — the release view does not show which plan is a Must of which sprint; approved by jwloka 2026-12-11
- 2026-12-11: Added [fleetd-reuses-a-not-merged-reading] to Must — moved from bitbucket-costs-what-it-reads: one active sprint per release, decided by jwloka 2026-12-11
- 2026-12-11: Added [the-merged-set-reads-the-fresh-store] to Must — moved from bitbucket-costs-what-it-reads: one active sprint per release, decided by jwloka 2026-12-11
- 2026-12-11: Added [the-board-reads-fleetds-listing] to Must — moved from bitbucket-costs-what-it-reads: one active sprint per release, decided by jwloka 2026-12-11

