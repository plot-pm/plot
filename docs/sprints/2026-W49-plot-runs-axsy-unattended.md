# Sprint: Plot runs axsy unattended

> The fleet takes a change in axsy-integrationlayer from an approved plan to a merged pull request with no person stepping in, and a second person's Bitbucket run proves it.

## Status

- **State:** Closed
- **Actual End:** 2026-12-07
- **Start:** 2026-12-07
- **End:** 2026-12-11
- **Owner:** jwloka
<!-- Optional. The version this sprint is working toward, named before it is
     cut. With it, /plot-release refuses to cut past an unfinished Must Have
     and asks about unfinished Should Haves. Without it, nothing changes. -->
- **Release:** 2.42.0

## Sprint Goal

`plot-builds-axsy` (closed 2026-12-05, released as 2.41.0) fixed what the first person's Bitbucket run in `quatico/axsy-integrationlayer` found on 2026-12-03: the fleet now reviews Bitbucket pull requests, reads `base` on every row, and knows a pull request it opened within one pass. In that run a person still wrote the brief, reviewed and merged. This sprint closes what still needs a person on a Bitbucket code repository and ends with a second person's run that takes one slice from an approved plan to a merged pull request unattended. The three open Bitbucket questions of plan `plot-runs-in-a-bitbucket-code-repository` (state branch, status account, merge check) are answered by that run.

### Must Have

<!-- An item is `- [ ] <description>`. A leading `[<plan-slug>]` names the plan
     it commits to, and only a plan slug is read as one: `- [ ] [#123](url) …`
     names an issue, so it is an item with no plan and is scored on its
     checkbox. Strike a reference — `~~[<plan-slug>]~~` — to mark an item that
     left the sprint; the plan's own state then says whether it was withdrawn. -->

- [ ] A second person runs the Bitbucket run sheet in `quatico/axsy-integrationlayer` and the fleet takes one slice from an approved plan to a merged pull request with no person writing the brief, reviewing or merging; the run answers the open questions `question-bitbucket-state-branch`, `question-bitbucket-status-account` and `question-bitbucket-merge-check` of plan `plot-runs-in-a-bitbucket-code-repository`
- [x] [a-release-finish-books-what-shipped] A release finish books what shipped (#3905) <!-- pr: #3907, branch: bug/a-release-finish-books-what-shipped -->
- [x] [an-approve-refusal-names-the-host-cause] An approve refusal names the host cause (#3679) <!-- pr: #3907, branch: bug/a-list-route-refusal-names-its-cause -->

### Should Have
- [x] [a-throttled-host-keeps-a-claim] A throttled host keeps a claim (#2783) <!-- pr: #3907, branch: bug/a-throttled-host-keeps-a-claim -->
- [x] [mine-filters-release-delivery] Mine filters release delivery (#3908) <!-- pr: #3907, branch: bug/mine-filters-release-delivery -->
- [x] [a-continuation-counts-one-run] A continuation counts one run (#2512) <!-- pr: #3907, branch: bug/a-continuation-counts-one-run -->
- [x] [plot-undeliver-reads-the-config] plot-undeliver reads the config (#2796) <!-- pr: #3907, branch: bug/an-undelivery-writes-what-it-reports -->
- [x] [a-pin-names-the-full-ref] A pin names the full ref (#2852) <!-- pr: #3907, branch: bug/a-pin-names-the-full-ref -->
- [x] [mine-shows-only-the-readers-own-tickets] Mine shows only the reader's own tickets (#3932) <!-- pr: #3933, branch: bug/an-undeclared-assignee-is-somebody-elses -->
- [x] [a-person-holds-a-pr-until-a-person-lifts-it] A person holds a PR until a person lifts it (#3946) <!-- pr: #3947, branch: bug/a-held-pr-refuses-every-merge -->
- [x] [the-board-fits-a-phone-screen] The board fits a phone screen (#3951) <!-- pr: #3953, branch: bug/a-branch-name-truncates-at-phone-width -->

<!-- add items here -->

### Could Have
- [x] [the-controller-gate-arm-is-a-domain-rule] The controller gate arm is a domain rule (#1852) <!-- pr: #3907, branch: bug/the-controller-gate-arm-is-a-domain-rule -->
- [x] [the-bitbucket-fold-compares-slugs-in-any-case] The Bitbucket fold compares slugs in any case (#2551) <!-- pr: #3907, branch: bug/the-bitbucket-fold-compares-slugs-in-any-case -->
- [x] [a-release-row-pairs-its-own-pr] A release row pairs its own PR (#2841) <!-- pr: #3907, branch: bug/a-release-row-pairs-its-own-pr -->
- [x] [the-changelog-functions-carry-no-nul] The changelog functions carry no NUL (#2696) <!-- pr: #3907, branch: infra/the-changelog-functions-carry-no-nul -->
- [x] [the-shell-runs-on-an-adopter-machine] The shell runs on an adopter machine (#2704) <!-- pr: #3907, branch: bug/the-bash32-gate-reads-past-a-hash -->
- [x] [a-board-test-signals-no-live-agent] A board test signals no live agent (#1851) <!-- pr: #3907, branch: bug/a-board-test-signals-no-live-agent -->
- [x] [the-pr-reader-publishes-only-what-it-holds] The PR reader publishes only what it holds (#2724) <!-- pr: #3907, branch: bug/a-pr-pass-that-lost-the-lock-publishes-nothing -->
- [x] [bookkeeping-commits-leave-main-settled] Bookkeeping commits leave main settled (#3927) <!-- pr: #3928, branch: bug/a-bookkeeping-line-settles-at-any-depth -->

<!-- add items here -->

### Deferred

<!-- Items moved here during sprint when they won't make the timebox -->

## Retrospective

<!-- Filled during /plot-sprint close: What went well / What could improve / Action items -->

## Notes

### Scope Changes

<!-- Log scope changes here: added/removed items, tier changes, with date and reason -->
- 2026-12-05: Added the second Bitbucket person run to Must — the sprint goal's proof; an item with no plan, scored on its checkbox
- 2026-12-05: Added [bookkeeping-commits-leave-main-settled] to Could — #3927, about 5 min per merge; approved 2026-12-05
- 2026-12-05: Added [mine-shows-only-the-readers-own-tickets] to Should — #3932, Mine shows tickets the reader does not own; approved 2026-12-05
- 2026-12-06: Added [a-person-holds-a-pr-until-a-person-lifts-it] to Should — #3946, a draft does not hold a PR against the fleet; approved 2026-12-06
- 2026-12-06: Added [the-board-fits-a-phone-screen] to Should — #3951, the board breaks at phone width; approved 2026-12-06
<!-- Format: - YYYY-MM-DD: Added/Moved/Removed [slug] reason -->

<!-- Session log, decisions, links -->
