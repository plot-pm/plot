# Panel round 1

## Reconcile

`unanimous	amend	correctness,operator,factory-fit`

## Positions and evidence

- **correctness — amend.** Read the plan, `git diff origin/main...HEAD -- packages/` and the cited lines at `5cbec3543`; ran `git diff 5cbec3543 origin/main` greps over `packages/board/src/app` and the server. All citations hold at the merge base; every Approach claim has code; no layering violation. Did not run tests (no `node_modules`), so fails-first is argued by construction, not shown.
- **operator — amend.** Read the plan, the diff, the source gate and the browser test; ran `git grep` comparisons and called the `board-path.ts` functions with Node. Started no board and ran no vitest. Root behaviour and stored settings at `/` are unchanged; `/plot` → `/plot/` works; a non-stripping proxy fails visibly with 404 but with no cause named.
- **factory-fit — amend.** Ran `git merge-tree --write-tree --name-only origin/main HEAD` and `gh pr list --search "Plan:" --state open`. One textual conflict, `packages/board/test/integration/stubbed-tests-start-no-board.test.ts` (a counter file); 13 other overlapping files merge clean. #3939 changes only plan files.

## Disagreements

None on the position. The jurors differ in weight only: correctness and factory-fit treat the amendments as rebase work plus plan accuracy; operator adds a deployment hazard (mixed versions behind one origin) that neither other lens raised. That hazard is a substantive addition to the plan's Approach, not a rebase chore.

## Shared blind spot

No juror ran a test: the worktree has no `node_modules`, and every juror kept to read-only. So "the source gate and the browser test fail on main and pass on the branch" rests on reading. Two jurors independently found the same 7 uncovered `/api/` sites on main, which the branch's own gate would catch after a rebase; that agreement is evidence the gate's rule is right, not that it runs green. CI on the rebased branch must supply that evidence.

## Amendments

1. Rebase onto origin/main (about 1020 commits behind). Resolve `stubbed-tests-start-no-board.test.ts` by recounting (factory-fit measured 108 → 109 files, 790 → 796 tests, exceptions 5 → 6). Commit no generated bundle.
2. Wrap the 7 `/api/` literals origin/main added since `5cbec3543` in `boardUrl(…)`: `AmendControls.tsx:105,110,111`, `PrHoldControl.tsx:48,49`, `RouteDecideControl.tsx:41`, `TicketPlanRetryControl.tsx:38`. Re-run the source gate and the browser test.
3. Re-measure the Motivation counts and line citations against current origin/main (main now holds 52 lines in 40 files; `renderMarkdownPage` is at `board.ts:4076`, back link `:4087`), or date them as measured at `5cbec3543`.
4. Name the mixed-version hazard in the Approach and in `skills/plot-board/SKILL.md` › Remote access: a pre-path board under a path sends its reads and writes to the origin's root, so leave `/` unmounted when several boards share an origin, and run a path-aware version on every board behind it (rollback included).
5. State in the Approach that the source gate sees literal call-site addresses only (and `location.assign`, which the code already gates), and that an address passed through a variable relies on the browser test.
6. Say in the docs that a board moved from `/` to a path starts with default folds and Mine, and that its existing passkey keeps working.
7. Declare the order against #3939: this plan is its prerequisite for path scope, and both edit `skills/plot-board/SKILL.md`. Narrow the #3939 manifest-link claim to what this branch provides.
8. Optional: let the 404 of a non-stripping proxy carry a one-line body naming the mount as a likely cause.
