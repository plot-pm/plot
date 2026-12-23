## Implementation brief — a-sprint-ticket-joins-its-sprint (slice: Admission rule and verb)

- **Plan (canonical):** docs/plans/2026-12-08-a-sprint-ticket-joins-its-sprint.md on the default branch
- **Approved:** 2026-12-08, jwloka, plan-PR #4046 merged
- **Branch:** `feature/cycle-admits-sprint-tickets` (base: default branch)
- **Ends as:** one PR to the default branch
- **Review of the code:** per repo convention (`Review: pr`)

Its one `waits:` prerequisite, `feature/fleetd-plans-same-sprint-tickets`, merged as #4075. `feature/admission-line-receipt` and `feature/fleetd-runs-admission` wait on this slice, so the names you give `admitByCycle` and the `admit` verb are what they build on. `feature/ticket-plan-retry` (#4080 in the plan) does not wait on it; no remote ref of that name existed when this brief was written, so check whether #4080 has merged before you edit CLAUDE.md.

### What to build

A way to add an Approved plan to the running sprint with no person, and the rule that says when. Today a person adds every ticket that enters a sprint: 182 items were added during sprints, 6.2 per sprint in W40 to W45 and 5.3 in W46 to W51, each with the scope-change line "approved by <person>". `plot-sprint-member.mjs` refuses every write under `PLOT_UNATTENDED=1` (`packages/board/src/server/entry/sprint-member.ts:237-240`), so no unattended path exists.

New code:

- `admitByCycle` in `packages/domain/src/rules/` — a pure rule over readings. It admits where all of these hold: the plan is Approved; the plan's `Issue:` names the ticket that `.plot/state/tickets/<pr>.json` records for PR `<pr>`; the record routes every covered head `same-sprint`; the plan behind PR `<pr>` is on a live Must, Should or Could line of the one active sprint (`activeSprintOf`, `rules/sprint-ticket-record.ts:165`) and is neither Delivered nor Released; the sprint holds no line for the admitted plan (live, struck or deferred); the admitted plan carries a `Done when`. Refusals by name: `plan-not-approved`, `not-a-finding-ticket`, `not-same-sprint`, `item-not-in-sprint`, `sprint-ambiguous`, `already-member` (live line), `removed-by-person` (struck or deferred line), `done-when-missing`, plus the existing `addSprintMember` refusals unchanged.
- The `admit` verb of `plot-sprint-member.mjs`: `admit <sprint> <slug> --pr <n>`. It asks `admitByCycle`, calls `addSprintMember` into Should with the reason `admitted by the cycle: finding on #<n> of [<item>]`, which yields the scope-change line `Added [<slug>] to Should — admitted by the cycle: finding on #<n> of [<item>]`, and pushes through `commitAndPush`.
- `auto-admit-off`: under `PLOT_UNATTENDED=1`, `admit` refuses while the `Auto-admit` switch is off. A person's `admit` from a session does not read the switch.

### Decisions the plan settles — do not re-derive them

- **`admit` is the one verb that runs unattended; `add`, `defer` and `remove` still refuse.** A sprint's scope is a person's decision, and `defer` and `remove` are how a person strikes a line. Move the `PLOT_UNATTENDED` refusal so it exempts `admit` only. A test asserts `add` under `PLOT_UNATTENDED=1` still refuses.
- **Admission refuses wherever the sprint holds any line for the plan (`[decision-admission-any-line]`).** `addSprintMember` revives a struck or deferred line (`transitions/sprint-member.ts:382-383`) and moves a live line to the new tier (`:391`). A second admission would rewrite a tier, and an admission of a removed plan would undo a person. So `admitByCycle` reads the line first and refuses; `admit` asks again at write time. A person who wants the plan back uses `add`.
- **The write pushes, under the default-branch lock (`[decision-admit-pushes]`).** The current write path stages two files and calls `commitStaged` (`sprint-member.ts:376-420`) and pushes nothing. Measured at `948e9ca`: two machines would each commit the same admission locally. `admit` goes through `commitAndPush` (`ladder.ts:448`), which holds the lock across fetch, reset, reapply, commit and push. On a rejected push it re-cuts from the new `origin/<default>`, and `reapply` asks `admitByCycle` again, so a plan another machine admitted meanwhile refuses `already-member` and pushes nothing.
- **The rule reads no issue index.** CLAUDE.md states that no lifecycle decision reads `issues.json`. The inputs are the ticket record, the plan, the sprint file.
- **The tier is Should.** `[question-admit-tier]` stays open in the plan: an admitted ticket never changes the Must commitment. Do not decide it here and do not add a tier flag.
- **`[question-keeps-before-step-2]` stays open.** Check `Done when` only. Do not build a "keeps" parser.
- **Carried over:** absent is not false. A missing or unreadable ticket record refuses (`not-a-finding-ticket` for a missing one; an unreadable one is `unaskable`, never read as absent). A failed read is not an answer. No refusal writes anything.

### Four places where the plan and the code disagree

Measured on `origin/main` at `948e9ca`. Report each in the PR body. Each has a recommendation; follow it and say so.

1. **`commitAndPush` cannot refuse `push-locked`.** `locked()` loops `while (await lock.take(...) === 'locked')` with no bound (`ladder.ts:476`); `realLockFor.take` already waited `PLOT_PUSH_LOCK_WAIT` (120 s default) before it answered `locked`. After exit 3 or 4, and after five rejections, it returns the same `{rejected: true}`, so `push-refused` and a rejection are not told apart. **Recommendation:** do not change `commitAndPush`'s loop or return type — it serves every booking. Pass `ctx.lock` as a wrapper whose `take` throws `NamedRefusal('push-locked', …)` on the first `locked` answer, and map `{rejected: true}` to one refusal `push-refused` whose detail quotes the `step:` lines it wrote. Add `'admission'` to the `noun` union (`ladder.ts:455`); that is the one edit to the shared file.
2. **The existing write path is the wrong shape.** `perform` writes into the checkout it runs in. `admit` runs from fleetd with the operator's checkout as `repoRoot`, and writing there is the failure that `brief-book.ts` exists to end. **Recommendation:** book in a disposable worktree cut from a fetched `origin/<default>`, the shape of `story-status-move.ts` and `brief-book.ts` (read both first), and leave the checkout's index, `HEAD` and branch as found. Leave `add`, `defer` and `remove` on their present path.
3. **The switch lives in two places.** The board's Auto-admit control writes `.plot/state/fleet-controls.json`; the `## Plot Config` key is the fallback (`readSwitch`, `packages/fleet/src/shared/fleet-settings-store.ts`). Reading the config key alone would ignore a switch a person turned on in the board. **Recommendation:** read through `readSwitch(opts, 'autoAdmit')`; `packages/board/src/server` already imports `@plot-pm/fleet/shared/...` (`amend.ts:8`). Test both sources: file true over config false, and the reverse.
4. **The plan does not say how `admit` learns which plan PR `<n>` belongs to.** The ticket record holds `pr`, `id`, `heads` and `routes`, and no slug. Two readings exist: the PR's head branch asked of the host and matched to the plan that names it, or the sprint file's `### Opened tickets` line `Opened ticket <key> from slice <branch>` (`recordOpenedTicket`, `rules/sprint-ticket-record.ts`), which is shared through origin and needs no host call. **Recommendation:** read the sprint's record, and where it holds no line for the ticket refuse `not-a-finding-ticket`; check that the ticket-open path writes it for every ticket before you rely on it, and report what you find. The domain rule takes the resolved slug as a value.

Also: `findMemberLine` is module-private in `transitions/sprint-member.ts`. Export it for `admitByCycle`; do not copy it. The ticket record lives under the common git dir's `.plot/state/tickets/` (`ticket-record-file.ts:20`), so read it from the main repository root, not from the disposable worktree.

### Done when

The plan's slice `tests:` line is the specification. Lifted assertions, each of which a naive implementation passes without:

- **A struck line and a deferred line each refuse `removed-by-person`, and the sprint file is unchanged.** A rule that tests only "a line exists" passes `already-member` and still revives the person's removal.
- **A rejected push followed by another machine's admission refuses `already-member`, and origin holds one admission line with its tier unchanged.** This catches a retry that replays the first commit instead of asking the rule again.
- **A lock held for the whole wait refuses `push-locked`, pushes nothing and leaves the lock file free of this holder.**
- **`add` under `PLOT_UNATTENDED=1` still refuses; `admit` under it with `Auto-admit` off refuses `auto-admit-off` before it reads a plan.**
- **The switch reads from `fleet-controls.json` first.** Catches disagreement 3.
- **The operator's checkout is unchanged after a successful `admit` and after a refused one:** `git status --porcelain`, `HEAD` and the branch.
- **A Draft plan, a Delivered item, a missing `Done when` and an ambiguous sprint each refuse by their own name.**

Plus: a changeset naming the package (`plot` or `@plot-pm/board`, nothing else; `scripts/check-changeset-packages.sh`) with the description first, the `bumps:` block last and a `plan:` line naming this plan. Add to CLAUDE.md, *The Master Agent Uses The Controllers*, the sentence that names `admit` as the one sprint write that runs unattended, with its refusals and its push; the receipt belongs to the next slice, and the `ticket-plan-retry` paragraph to #4080, so expect a text conflict in that section and keep both paragraphs. Then run `./scripts/check-agents-md.sh --write` and commit the regenerated `AGENTS.md`. Update the `plot-sprint-member.mjs` row in `skills/plot/scripts/README.md` (`scripts/check-helper-table.sh` gates it). Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints; the suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Run no full suite and no `test:e2e`.

`scripts/check-shell-lines.sh` refuses a pull request whose shell under `skills/` is longer than at its merge base. This slice needs no shell change. If one appears, pay for it in the same change: remove shell elsewhere, or write the rule in the domain and ask it through a bundle.

New functions are arrows, in the domain package and in every file you write in this slice. The CI spawn ratchet counts direct `spawn` and `execFile` in `*.ts` under `packages/` outside `adapters/` and fails when the number grows: add none. Do not commit a rebuilt `plot-ask.mjs`, `plot-sprint-member.mjs` bundle or any other generated bundle (`scripts/check-no-bundle-diff.sh`).

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves); it records `→ #<number>` in the plan. Never edit the plan by hand and never run `gh pr create`. Push the first real commit as soon as it exists.

### Scope guard

This branch owns: `admitByCycle` and its test; the `admit` verb and its parser, usage text and refusal mapping in `packages/board/src/server/entry/sprint-member.ts`; the `'admission'` noun in `ladder.ts`; the export of `findMemberLine`; the CLAUDE.md sentence and the regenerated `AGENTS.md`; the README row.

It does not own: the admission receipt, `plot-state-gate.sh` and `plot-state-receipt.sh` (`feature/admission-line-receipt`); fleetd's admission pass (`feature/fleetd-runs-admission`); the ticket-planning pass, the ticket-plan record and `auto-ticket-plan.ts` (merged, #4075); the `ticket-plan-retry` controller, its route and the gate arm for it (`feature/ticket-plan-retry`, #4080). In flight beside it: `feature/a-ticket-plan-without-a-juror-takes-the-person-arm`, which changes `approve.ts`, `approval-arm.ts`, `fleetd-wrote.ts` and `person-cause.ts` and no file named here.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
