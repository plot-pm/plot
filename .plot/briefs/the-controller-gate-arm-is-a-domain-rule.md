## Implementation brief — the-controller-gate-arm-is-a-domain-rule

- **Plan (canonical):** `docs/plans/2026-12-05-the-controller-gate-arm-is-a-domain-rule.md` on `main`
- **Approved:** 2026-12-05, jwloka, plan-PR #3907 merged
- **Branch:** `bug/the-controller-gate-arm-is-a-domain-rule` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** pr

One slice, no slice above or below it, no `waits:` line. Sprint `plot-runs-axsy-unattended` lists it, and the sprint file is unchanged by this work.

### What to build

`controllerGateOf` (`packages/board/src/server/entry/gate.ts`, the `ask` body after the HTTP-final refusals) picks one of several arms inline from `PLOT_UNATTENDED`, `readings.desk(cwd)`, `where.root`, `where.linked` and `holdsMarker(root.value)`. No domain rule takes those readings, so the choice is testable only through the gate bundle. Extract the choice into `controllerGateArm` in `packages/domain/src/rules/controller-gate.ts` (arrow function, readings as values, no I/O, no new imports beyond `zod`). `controllerGateOf` reads the same facts it reads today and switches on the answer. The plan is canonical; this brief is orientation.

The arms, read from today's code, in order:

1. Not named and not at a desk: allow (`return null`) before git is read.
2. `where` throws: refuse by rethrowing when the call is named AND (`controllerInvocation !== null` OR `unpinnedMerges.length > 0`); otherwise write the "git could not be read" line to stderr and allow.
3. Unattended, at a desk, `root.ok`, `linked`, and the root holds the marker: run the CI-suite refusal. Exit code 3 returns its text. Any other result, including a throw, FALLS THROUGH to the lines below.
4. Not named: allow.
5. Named and `!root.ok`: write the "no git here" line to stderr and allow.
6. Named and `linked`: allow (a worker's own call).
7. Named in the main checkout: the controller check (action receipt, unpinned merge, final refusals).

### Decisions already settled — do not re-derive them

**The `ci-suite` arm is not terminal.** A rule that answers `ci-suite` must leave the entry free to fall through to arms 4–7 when the refusal does not fire. A switch that returns inside the `ci-suite` case would make a desk's own named controller call skip arms 5–7. The existing desk tests would still pass if they only cover the refusal, so add a domain test and a gate test that a desk with the marker, a non-refusing suite check and a named call still reaches `worker-own-call`.

**Two different "unread" cases exist and the plan's test line names only one.** `where` throwing (arm 2) and `root.ok === false` (arm 5) are separate readings with different outcomes. Arm 5 always allows. Arm 2 refuses only for a controller invocation or an unpinned merge. Give the rule a reading for each, or keep arm 2 in the entry and say so. Do not merge them: that changes behaviour, and the plan states that behaviour does not change.

**`atDeskMarker` is two facts today.** `readings.desk(cwd)` (`underDesk`, walks up from the working directory) runs before git. `holdsMarker(root.value)` runs after git, on the repository root. The plan's `{ unattended, atDeskMarker, root, linked }` folds them into one. Keep both as separate inputs to the rule, or the rule cannot reproduce arm 1 versus arm 3.

**What stays in the entry.** `writesReviewStatus`, the heredoc and message-sink blanking, and the HTTP-final refusals run before any git read and stay where they are. Do not move them into the rule. The refusal texts do not change.

**Only the arm choice moves.** `controllerInvocation`, `unpinnedMerges` and the receipt read stay as they are. The open question `[question-stale-gate-window]` is a person's decision and out of scope: build nothing for it.

**Rules carried over from related work.** An unread answer is not "no". A git failure allows and says it went UNVERIFIED except where the command is a controller action or an unpinned merge. Read the exit code of the CI-suite check, never whether its output is empty.

### Done when

The plan's `## Done when` equivalents are its `tests:` comment:

- Domain unit tests in `packages/domain/test/controller-gate.test.ts` (extend the existing file) for each arm: unattended at a linked desk holding the marker gives `ci-suite`; a linked worktree without the marker and a named call gives `worker-own-call`; the main checkout with a named call gives `controller-check`; an unreadable root gives `unverified` only for a call that is neither a controller invocation nor an unpinned merge, and refuses for one that is; an unnamed call away from a desk gives `allow`.
- Every gate test under `test/reconcile/*gate*.test.mjs` passes unchanged. That is the proof the extraction changes no behaviour. Do not edit an existing assertion to make one pass; a disagreement stops the branch.
- A new assertion that a desk whose CI-suite check does not refuse still reaches the later arms (see the first decision above). It catches a switch that returns inside the `ci-suite` case.

Plus: the domain package rules apply (`export const f = (…) => …`, TSDoc that states what the export does and returns, no history in comments). Add a changeset in the `plot` package with the description first and the `bumps:` block last. The change touches no `.sh` file, so `scripts/check-shell-lines.sh` is not in play. The change rebuilds the gate bundle: do not commit the rebuilt bundle (`scripts/check-no-bundle-diff.sh`); `main` builds it. Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Run no full suite and no `test:e2e` locally.

### Bookkeeping

Open the PR with `plot-open-pr.sh`, which records `→ #<number>` in the plan. Never edit the plan by hand. Push the first real commit as soon as it exists.

### Scope guard

This branch owns `packages/domain/src/rules/controller-gate.ts`, `packages/domain/test/controller-gate.test.ts`, the arm-selection part of `packages/board/src/server/entry/gate.ts`, and one changeset. Other work in flight on `origin` touches other areas (`a-release-finish-books-what-shipped`, `a-throttled-host-keeps-a-claim`, `an-approve-refusal-reads-the-composed-host`, `mine-filters-release-delivery`); none names the controller gate. The sprint's other slice, `bug/the-bash32-gate-reads-past-a-hash`, is a shell-syntax gate in `scripts/` and does not touch `gate.ts`.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
