# Sprint: Plot runs what is installed

> Every use of Plot runs the installed plugin version, and Plot's own code moves toward TypeScript on Node 26.

## Status

- **State:** Closed
- **Actual End:** 2026-12-15
- **Start:** 2026-12-12
- **End:** 2026-12-19
- **Owner:** jwloka
- **Release:** 3.0.0

## Sprint Goal

Release 2.47.0 made the board, the dispatch check and the hook installer read the installed plugin through one resolver. This sprint finishes that: fleetd's unit, the verify fallback and a refusal for scripts started from a marketplace checkout, then a gate that keeps marketplace paths out of shipped code. Beside it, Max's plans move the board to an installable app and Plot's code to TypeScript on Node 26, and the still-holding October review findings get fixed. It ends when the installed-plugin plan is delivered and every fix carries a test that fails on main before it.

### Must Have
- [x] [every-plot-entry-runs-the-installed-plugin] Every Plot entry runs the installed plugin <!-- pr: #4193, branch: bug/a-gate-refuses-marketplace-paths -->

### Should Have
- [x] [the-board-installs-as-an-app] The board installs as an app <!-- pr: #3939, branch: docs/the-board-skill-names-the-install -->
- [x] [plot-runs-as-typescript-on-node-26] Plot runs as TypeScript on Node 26 <!-- pr: #3935, branch: infra/bundles-target-node-22 -->
- [x] [the-helper-tests-start-no-real-process] The helper tests start no real process (#1853) <!-- pr: #4197, branch: bug/the-helper-tests-start-no-real-process -->
- [x] [a-new-mjs-file-fails-its-own-pr] A new mjs file fails its own PR (#4211) <!-- pr: #4212, branch: bug/a-new-mjs-file-fails-its-own-pr -->
- [x] [a-gone-desk-does-not-stop-the-restart] A gone desk does not stop the restart (#4227) <!-- pr: #4228, branch: bug/a-gone-desk-does-not-stop-the-restart -->
- [x] [sprints-read-the-plan-source] Sprints read the plan source (#4230) <!-- pr: #4232, branch: bug/sprints-read-the-plan-source -->
- [x] [a-slice-is-cut-from-its-plans-base] A slice is cut from its plan's base (#4216) <!-- pr: #4229, branch: bug/slice-base-every-cut -->
- [x] [local-checks-hold-the-domain-coverage] Local checks hold the domain coverage (#4239) <!-- pr: #4240, branch: bug/local-checks-hold-the-domain-coverage -->

### Could Have
- [x] [the-review-nits-of-october-close-round-two] The review nits of October close, round two (#2862) <!-- pr: #4199, branch: bug/the-review-nits-of-october-close-round-two -->
- [x] [verify-reaches-git-and-node-through-ports] Verify reaches git and node through ports (#1834) <!-- pr: #4198, branch: bug/verify-reaches-git-and-node-through-ports -->

### Deferred

## Retrospective

## Notes

### Scope Changes
- 2026-12-12: Added [the-board-installs-as-an-app] to Should — Max's plan (eins78), approved by jwloka 2026-12-12
- 2026-12-12: Added [plot-runs-as-typescript-on-node-26] to Should — Max's plan (eins78), approved by jwloka 2026-12-12
- 2026-12-12: Added [the-helper-tests-start-no-real-process] to Should — triaged 2026-12-12; approved by jwloka
- 2026-12-12: Added [the-review-nits-of-october-close-round-two] to Could — triaged 2026-12-12; approved by jwloka
- 2026-12-12: Added [verify-reaches-git-and-node-through-ports] to Could — triaged 2026-12-12; approved by jwloka
- 2026-12-12: Added [a-new-mjs-file-fails-its-own-pr] to Should — main went red twice on new .mjs tests (#4211); approved by jwloka 2026-12-12
- 2026-12-14: Added [a-gone-desk-does-not-stop-the-restart] to Should — #4227: restart of stopped desks crashes on a gone desk after the 2.47.0 upgrade; approved by jwloka 2026-12-14
- 2026-12-14: Added [sprints-read-the-plan-source] to Should — #4230: Delivery misses sprint members that only origin/main holds; approved by jwloka 2026-12-14
- 2026-12-14: Added [a-slice-is-cut-from-its-plans-base] to Should — #4216: dispatch cut four of seven slices of a sprint-based plan from main; panel round 1 and two reviews amended; approved by jwloka 2026-12-14
- 2026-12-14: Added [local-checks-hold-the-domain-coverage] to Should — #4239: two slice PRs learned the domain coverage threshold only in CI; approved by jwloka 2026-12-14

