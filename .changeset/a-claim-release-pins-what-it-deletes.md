---
'plot': patch
---

`plot-dispatch.sh --release` pins the claim ref's tip at `refs/plot/reaped/<branch>/<sha>` before it deletes the ref, and deletes it with a lease on the tip it read after its fetch, through the new `board/plot-pinned-delete.mjs`. A push that lands after the read keeps the ref and is named; a pin that does not land deletes nothing; a missing bundle refuses rather than falling back to a bare `git push --delete`. The output prints the restore command, and the `summary:` line carries `pin=<ref>`.

<!--
plan: docs/plans/2026-12-07-a-claim-only-release-asks-the-pr-index.md
bumps:
  skills:
    plot-dispatch: patch
-->
