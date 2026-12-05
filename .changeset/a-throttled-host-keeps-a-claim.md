---
'plot': patch
---

Releasing a claim refuses `pr-open` as soon as the host reports the branch's PR as open or merged, and asks the merged question only for a closed PR or no PR. A refusing release costs one host call instead of two. Where the host answers a closed PR or no PR and cannot say whether the branch ever merged, a release without claim-only evidence refuses with its own sentence: `the host answered <branch>'s pull request (#N, CLOSED) but could not say whether the branch ever merged`. Before, a failed merged check read as "could not ask the host", and an `unknown` answer read as not merged. fleetd's `nothing-done` log line now prints the refusal's sentence instead of the bare reason `pr-open`.

<!--
plan: docs/plans/2026-12-05-a-throttled-host-keeps-a-claim.md
bumps:
  skills:
    plot-dispatch: patch
-->
