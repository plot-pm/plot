# Sprint: Bitbucket costs what it reads

> A fleet on Bitbucket asks the host once for what it already knows.

## Status

- **State:** Closed
- **Actual End:** 2026-12-11
- **Start:** 2026-12-10
- **End:** 2026-12-17
- **Owner:** jwloka
- **Release:** 2.46.0

## Sprint Goal

A one-day Bitbucket run on 2026-12-09 measured about 310 host requests per hour from one fleet, against an 800-per-hour token shared with the board, the reviewers and the operator. Three sources account for most of it: `pr-merged` asked for every claimable slice on every tick (407 calls, #4098), a merged-set delta that pages beyond its design (237 calls, #4099), and the board's scan re-listing the open PRs that fleetd already holds (166 calls, #4100). The sprint ends when each of the three asks the host only for an answer the fleet does not already hold, and a test counts the calls.

### Must Have
- [x] ~~[fleetd-reuses-a-not-merged-reading]~~ fleetd reuses a not-merged reading (#4098) <!-- pr: #4101, branch: bug/fleetd-reuses-a-not-merged-reading -->
- [x] ~~[the-merged-set-reads-the-fresh-store]~~ The merged set reads the fresh store (#4099) <!-- pr: #4102, branch: bug/a-large-bitbucket-store-narrows-the-merged-set -->
- [x] ~~[the-board-reads-fleetds-listing]~~ The board reads fleetd's listing (#4100) <!-- pr: #4103, branch: bug/one-open-listing-per-fleetd-pass -->
- [x] ~~[the-controller-gate-refuses-an-unreadable-word]~~ The controller gate refuses an unreadable word (#2773) <!-- pr: #4108, branch: bug/the-controller-gate-refuses-an-unreadable-word -->

<!-- An item is `- [ ] <description>`. A leading `[<plan-slug>]` names the plan it commits to, and only a plan slug is read as one. -->

### Should Have
- [x] ~~[reap-refuses-what-it-cannot-read]~~ The reap refuses what it cannot read (#2886) <!-- pr: #4104, branch: bug/reap-refuses-what-it-cannot-read -->
- [ ] ~~[the-default-label-refusal-names-its-own-stop]~~ The default-label refusal names its own stop (#2644) <!-- pr: #4105, branch: bug/the-default-label-refusal-names-its-own-stop -->
- [ ] ~~[unread-branch-token-strips-trailing-markup]~~ The unread-branch detector reads a branch token cleanly (#2859) <!-- pr: #4109, branch: bug/unread-branch-token-strips-trailing-markup -->

<!-- add items here -->

### Could Have
- [ ] ~~[drop-matches-a-desk-by-either-path-form]~~ Drop matches a desk by either path form (#2613) <!-- pr: #4106, branch: bug/drop-matches-a-desk-by-either-path-form -->
- [ ] ~~[a-board-load-during-a-request-runs-after-it]~~ A board load during a request runs after it (#2649) <!-- pr: #4107, branch: bug/a-board-load-during-a-request-runs-after-it -->
- [ ] ~~[the-review-nits-of-october-are-fixed]~~ The review nits of October are fixed (#2896) <!-- pr: #4111, branch: bug/the-review-nits-of-october-are-fixed-board -->
- [ ] ~~[a-plan-card-names-its-declared-author]~~ A plan card names its declared author <!-- pr: #4112, branch: bug/a-plan-card-names-its-declared-author -->
- [ ] ~~[the-board-serves-under-a-path]~~ The board serves under a path <!-- pr: #4126, branch: feature/the-board-serves-under-a-path -->

<!-- add items here -->

### Deferred

<!-- Items moved here during sprint when they won't make the timebox -->

## Retrospective

<!-- Filled during /plot-sprint close: What went well / What could improve / Action items -->

## Notes

### Scope Changes
- 2026-12-10: Added [the-controller-gate-refuses-an-unreadable-word] to Must — panelled 2 rounds, amended; approved by jwloka 2026-12-10
- 2026-12-10: Added [reap-refuses-what-it-cannot-read] to Should — panelled 2 rounds, amended; approved by jwloka 2026-12-10
- 2026-12-10: Added [the-default-label-refusal-names-its-own-stop] to Should — panelled 2 rounds, amended; approved by jwloka 2026-12-10
- 2026-12-10: Added [unread-branch-token-strips-trailing-markup] to Should — panelled 2 rounds, amended; approved by jwloka 2026-12-10
- 2026-12-10: Added [drop-matches-a-desk-by-either-path-form] to Could — panelled 2 rounds, amended; approved by jwloka 2026-12-10
- 2026-12-10: Added [a-board-load-during-a-request-runs-after-it] to Could — panelled 2 rounds, amended; approved by jwloka 2026-12-10
- 2026-12-10: Added [the-review-nits-of-october-are-fixed] to Could — panelled 2 rounds, amended; approved by jwloka 2026-12-10
- 2026-12-10: Added [a-plan-card-names-its-declared-author] to Could — panelled 2 rounds, amended; approved by jwloka 2026-12-10
- 2026-12-10: Added [the-board-serves-under-a-path] to Could — split from #3943, panelled and amended; Max handed it over; approved by jwloka 2026-12-10
- 2026-12-10: Removed [reap-refuses-what-it-cannot-read] from Should — split from bitbucket-costs-what-it-reads by jwloka 2026-12-10: the Bitbucket sprint keeps its host-cost goal
- 2026-12-10: Removed [the-controller-gate-refuses-an-unreadable-word] from Must — split from bitbucket-costs-what-it-reads by jwloka 2026-12-10: the Bitbucket sprint keeps its host-cost goal
- 2026-12-10: Removed [the-default-label-refusal-names-its-own-stop] from Should — split from bitbucket-costs-what-it-reads by jwloka 2026-12-10: the Bitbucket sprint keeps its host-cost goal
- 2026-12-10: Removed [unread-branch-token-strips-trailing-markup] from Should — split from bitbucket-costs-what-it-reads by jwloka 2026-12-10: the Bitbucket sprint keeps its host-cost goal
- 2026-12-10: Removed [drop-matches-a-desk-by-either-path-form] from Could — split from bitbucket-costs-what-it-reads by jwloka 2026-12-10: the Bitbucket sprint keeps its host-cost goal
- 2026-12-10: Removed [a-board-load-during-a-request-runs-after-it] from Could — split from bitbucket-costs-what-it-reads by jwloka 2026-12-10: the Bitbucket sprint keeps its host-cost goal
- 2026-12-10: Removed [the-review-nits-of-october-are-fixed] from Could — split from bitbucket-costs-what-it-reads by jwloka 2026-12-10: the Bitbucket sprint keeps its host-cost goal
- 2026-12-10: Removed [a-plan-card-names-its-declared-author] from Could — split from bitbucket-costs-what-it-reads by jwloka 2026-12-10: the Bitbucket sprint keeps its host-cost goal
- 2026-12-10: Removed [the-board-serves-under-a-path] from Could — split from bitbucket-costs-what-it-reads by jwloka 2026-12-10: the Bitbucket sprint keeps its host-cost goal
- 2026-12-11: Removed [fleetd-reuses-a-not-merged-reading] from Must — moved to the-review-findings-close: one active sprint per release, decided by jwloka 2026-12-11
- 2026-12-11: Removed [the-merged-set-reads-the-fresh-store] from Must — moved to the-review-findings-close: one active sprint per release, decided by jwloka 2026-12-11
- 2026-12-11: Removed [the-board-reads-fleetds-listing] from Must — moved to the-review-findings-close: one active sprint per release, decided by jwloka 2026-12-11

<!-- Format: - YYYY-MM-DD: Added/Moved/Removed [slug] reason -->
