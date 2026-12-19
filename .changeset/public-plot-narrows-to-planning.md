---
'plot': minor
---

Public Plot narrows to the planning core, and this release removes parts that 3.0 shipped. Removed: `packages/fleet`; the board's Delivery tab; the skills `plot-dispatch`, `plot-fleet`, `plot-pulse`, `plot-merge-queue`, `plot-reslice` and `ralph-plot-sprint`; the `plot-follow` mod; the `plot-ask.mjs` subcommands `edit-hold`, `edit-hold-lift`, `route-decide`, `ticket-plan-retry`, `repair-pr`, `release-hold` and `release-hold-lift`; the domain rules that decide an autonomous action. These `## Plot Config` keys are no longer read: `Worker command`, `Worker bound`, `Main repair bound`, `Default branch checks`, `Merge checks`, `Runner steps`, `Aggregate steps`, `Correction budget`, `Slice idle after`, `Agent registry`, `Brief command`, `Verify command`, `Design command`, `Auto-verify`, `Auto-design`, `Auto-review`, `Auto-dispatch`, `Auto-admit`, `Release hold` and `Review required since`. The `Merger app` key stays: `plot-host.sh pr-merge` reads it. Added: the board's tab extension point, through which an extension adds a tab; the Release view in the Planning tab, with the open release PR, the passkey approval (Approve release) and Book as Released; and the public hand merge, `plot-ask.mjs merge <pr> <sha>`, which the board has no control for and which re-asks the host and merges pinned to `<sha>` or refuses by name. CLAUDE.md, AGENTS.md, README.md, `skills/plot/scripts/README.md` and the `docs/` pages describe the planning core only.

<!--
plan: docs/plans/2026-12-15-public-plot-narrows-to-planning.md
bumps:
  skills:
    plot: minor
    plot-idea: patch
    plot-release: patch
    plot-sprint: patch
-->
