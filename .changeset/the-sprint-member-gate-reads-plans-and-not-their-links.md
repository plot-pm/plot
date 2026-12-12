---
'plot': patch
---

The sprint-member check reads only `.md` files directly in the plan and sprint directories. An index symlink under `docs/plans/active/` or `docs/plans/delivered/` is no longer read as a plan, so a merge that carries a plan, its index link and a sprint listing it no longer refuses with `the plan's field reads empty` (#4187). Agents run the PreToolUse gate from the installed plugin and get this fix with the next release; until then a person merges a pull request the gate refuses this way, because `./scripts/check-sprint-members.sh` exits 0 on it.

<!--
plan: docs/plans/2026-12-12-the-sprint-member-gate-reads-plans-and-not-their-links.md
bumps:
  skills:
    plot: patch
-->
