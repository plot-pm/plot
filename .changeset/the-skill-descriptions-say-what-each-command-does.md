---
'plot': patch
---

Each skill's description now says what its command does, in the words of its row in `docs/reference/commands.md`, on one plain line. The lifecycle commands drop "Part of the Plot workflow. Use on /<command>."; `plot` and the four companions keep their trigger phrases in a `Use when` clause. `test/reconcile/skill-descriptions.test.ts` fails where a description differs from its row, runs over 407 characters, names a command that is no skill directory, or where the plugin, package and marketplace descriptions differ.

<!--
plan: docs/plans/2026-12-19-the-docs-say-each-thing-once.md
bumps:
  skills:
    plot: patch
    plot-init: patch
    plot-board-setup: patch
    plot-board: patch
    plot-idea: patch
    plot-approve: patch
    plot-implement: patch
    plot-deliver: patch
    plot-reject: patch
    plot-reconcile: patch
    plot-release: patch
    plot-sprint: patch
    plot-panel: patch
    challenge-the-plan: patch
    story-tracking: patch
    tracer-bullets: patch
    feature-shapes: patch
-->
