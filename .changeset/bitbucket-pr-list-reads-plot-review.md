---
'plot': patch
'@plot-pm/board': patch
---

On Bitbucket, `pr-list --rich` rows carry `plotReview`, `plotReviewSha`, `plotReviewAt` and `ciChecks` as the GitHub rollup arm does, so fleetd's review arm starts the reviewer and the merge arm merges instead of answering `not-asked`. Without Jenkins they come from the head's build-status read that already sets `checks`, at no extra request; under Jenkins, `plot/review` is read only for an open row Jenkins reads green on its head, at most five per pass. `plot/review` stays out of the CI colour, and `plot/main` out of `ciChecks`.

<!--
bumps:
  skills:
    plot: patch
-->
