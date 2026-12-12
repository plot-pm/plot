# Sprint: Plot runs what is installed

> Every use of Plot runs the installed plugin version, and Plot's own code moves toward TypeScript on Node 26.

## Status

- **State:** Committed
- **Start:** 2026-12-12
- **End:** 2026-12-19
- **Owner:** jwloka
- **Release:** 2.48.0

## Sprint Goal

Release 2.47.0 made the board, the dispatch check and the hook installer read the installed plugin through one resolver. This sprint finishes that: fleetd's unit, the verify fallback and a refusal for scripts started from a marketplace checkout, then a gate that keeps marketplace paths out of shipped code. Beside it, Max's plans move the board to an installable app and Plot's code to TypeScript on Node 26, and the still-holding October review findings get fixed. It ends when the installed-plugin plan is delivered and every fix carries a test that fails on main before it.

### Must Have
- [ ] [every-plot-entry-runs-the-installed-plugin] Every Plot entry runs the installed plugin <!-- pr: #4193, branch: bug/a-gate-refuses-marketplace-paths -->

### Should Have

### Could Have

### Deferred

## Retrospective

## Notes

### Scope Changes

