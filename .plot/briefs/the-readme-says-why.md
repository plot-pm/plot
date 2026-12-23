## Implementation brief — the-readme-says-why

- **Plan (canonical):** `docs/plans/2026-12-21-the-readme-says-why.md` on `docs/the-readme-says-why`
- **Approved:** 2026-12-22, Jan Wloka, plan-PR #4395 reviewed
- **Branch:** `docs/the-readme-says-why` (base: `main`)
- **Ends as:** PR #4395 to `main`, carrying the plan and the README change
- **Review of the code:** the reviewer reads the README diff in #4395

### What to build

Change `README.md` only. The first sentence names Plot as a Claude Code plugin. A `## Why Plot` section before `## Who Plot is for` holds the four reviewed bullets. The two benefit bullets leave `## Who Plot is for`.

### Settled decisions

- **The time figure is 7 min 21 s** from `docs/internal/path-measurements/2026-12-21.md`, the figure the five-step path already cites (jwloka, 2026-12-22). Do not cite 17 min 39 s.
- **The board clause says "lists the items that wait on you".** The board's *Waiting on you* section lists unplanned tickets, PRs to mark ready and waiting agents; it names no step for each phase.

### Done when

- A reader who stops after `## Why Plot` can say what Plot is and what it does for them.
- No anchor that `docs/guide.md` or `skills/plot-board/SKILL.md` links to changes.
- `node skills/plot/scripts/board/plot-local-checks.mjs` runs clean before each push; CI runs the suites in `CI suites`.

### Scope guard

`README.md`, the plan file and this brief. Nothing else.
