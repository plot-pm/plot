# A same-branch plan is read on its work branch

> On the route `/plot-idea` recommends for a first small plan (review `in-session`, implementation on the same branch), the plan lives only on its work branch until that branch merges, and `plot-open-pr.sh`, the PR record and `plot-ask.mjs shape-drift` read it from the default branch only. They read a one-slice `Impl: same branch` plan on its work branch, the PR still targets the default branch, and the PR record reaches the PR or refuses by name.

## Status

- **State:** Released
- **Type:** bug
- **Sprint:** the-path-and-the-bookings-hold
- **Issue:** #4362
- **Assignee:** jwloka
- **Review:** pr
- **Impl:** own branches
- **Rounds:** 1
- **Approved:** 2026-12-23, Jan Wloka, plan-PR #4386 merged
- **Started:** 2026-12-23, Jan Wloka, `bug/a-same-branch-plan-is-read-on-its-branch`
- **Delivered:** 2026-12-24
- **Released:** 2026-12-28, v3.3.1

## Changelog

- `plot-open-pr.sh` opens the PR of a one-slice plan with `Impl: same branch` that exists only on its work branch, instead of refusing with "does not read on origin/main". The PR targets the default branch.
- The opener records `→ #N` in that plan on its work branch and pushes the record from the person's checkout. Where the checkout is dirty or does not track `origin/<branch>`, the record refuses by name and prints the command to run after the push.
- `plot-ask.mjs shape-drift` answers for a same-branch plan that exists only on its work branch, instead of `unaskable plan-not-found`.

<!-- Board impact: none on the plan format, the template or the `docs/plans` layout. The board reads plans from the default branch and is unchanged; a same-branch plan gains its `→ #N` record before it merges, which the board shows once the branch merges as before. The helper scripts `plot-open-pr.sh` and `plot-record-pr.sh` change behaviour and keep their arguments. -->

## Motivation

The second measured run of the five-step path on 2026-12-21 (`docs/internal/path-measurements/2026-12-21-second.md`) took the route `/plot-idea` recommends for a one-slice plan: review `in-session`, implementation on the same branch. The plan `one-person-one-agent-path` names that route the measured path. After the five steps, the implementing session in the adopting project met the defect filed as #4362.

Verified on `1e2a6254a` (the merge of `origin/main` into this plan's branch) on 2026-12-23.

**#4362, the plan is read from the default branch only:**

- **`plot-open-pr.sh` refuses.** It asks `board/plot-plan-for-branch.mjs`, which finds the plan in the caller's tree and then asks `planBaseFor` (`packages/board/src/server/entry/plan-lookup.ts:80`) for the plan's home. `planBaseFor` checks `origin/<default>` and the `origin/sprint/*` tips only (`:86-106`). A plan held on neither gets home `''`, so `readSliceBase` (`packages/domain/src/workflows/slice-base-reader.ts:41-43`) reads the file on `origin/main`, finds nothing, and `planBaseFor` answers `unread` with "`<file>` does not read on origin/main" (`plan-lookup.ts:115`). `plot-open-pr.sh:120-122` refuses on that exit code. The session opened the PR through `plot-host.sh pr-create` instead.
- **The PR record is not written.** `planHome` (`packages/board/src/server/entry/record-pr.ts:87`) asks the same `planBaseFor` (`:95`) and refuses on `unread`, so the opener's last step at `plot-open-pr.sh:243` prints "PR #N is open and its plan does not record it".
- **The release refuses without the record.** Delivery proceeds without the record (`skills/plot-deliver/SKILL.md:143-148`), and the release then refuses with "names no '→ #N' annotation" (`packages/board/src/server/entry/deliver.ts:876`). Measured on 2026-12-23 for the same-branch plan `the-readme-says-why`: the release stopped there, and a person added `→ #4395` by hand in `5518bab5e`.
- **`shape-drift` answers `unaskable plan-not-found`.** `shapeDriftAnswerOf` (`packages/board/src/server/entry/main.ts:309`) lists the plan directory on `origin/<default>` only (`:312-321`).
- **The phase gate behaves as designed.** It reads the plan on the main ref and then on `origin/<branch>` (`packages/board/src/server/entry/gate.ts:727-729`), and it prints `unpushedPlanNote` (`packages/domain/src/rules/phase-gate.ts:275`) where only a local copy exists. It read the Draft copy on `origin/<branch>` until the approval was pushed. The approval was local until then, so the gate read the shared state correctly. This plan does not change it.

## Design

### Approach

- **`[decision-home-is-the-work-branch]` A one-slice same-branch plan's home is its work branch while no shared ref holds it.** `planBaseFor` reads one more place before it answers `unread`: where neither `origin/<default>` nor a sprint tip holds the plan file, the plan record says `Impl: same branch`, and the plan names exactly one slice branch, its home is that branch when `origin/<that branch>` holds the file. A same-branch plan with more than one slice branch answers `unread` as today, because no reading says which branch is its home (`shape-tally.ts:171` already reads "one slice and `Impl: same branch`" as the light shape). The decision is a domain rule over readings: `PlanBaseReadings` (`packages/domain/src/rules/slice-base.ts:84-93`) gains the `impl` value, the plan's slice branches and whether `origin/<work branch>` holds the file (one more `fileExistsSync` call in `planBaseFor`), and `planBaseOf` answers the work branch from them. The rule is unit-tested without git.
- **`[decision-base-stays-the-default]` The home moves and the base stays the default branch.** Today `sliceBaseOf` (`slice-base.ts:203-206`) answers `base: home` where the plan declares no `Base:`, and `readSliceBase` (`slice-base-reader.ts:41-43`) does the same, so a work-branch home alone would make the PR target its own head branch. Where the home is the work branch and no `Base:` is declared, `sliceBaseOf` answers `base: ''`, the default branch, and `readSliceBase` reads `Base:` on the work branch and hands the same readings on. The `based` answer carries whether its base is declared, and `plan-for-branch.ts:122` reads that field in place of `based.base !== based.home`, so a `--base` mismatch on a work-branch home does not print a false "declares Base:" message. `plot-plan-for-branch.mjs` prints the empty base (`plan-for-branch.ts:127`), and the opener resolves it to the default branch as it does today (`plot-open-pr.sh:124-125`).
- **`[decision-open-pr-follows]` `plot-open-pr.sh` needs no change of its own.** It reads `planBaseFor` through `plot-plan-for-branch.mjs`, so a home it can read lets the lookup exit 0 and the open proceed with the default branch as base.
- **`[decision-record-in-the-checkout]` The PR record of a same-branch plan goes into the work branch.** `record-pr.ts` today cuts a disposable worktree from `origin/<home>` and pushes there (`:168`, `:200`). For a home that is the slice's own work branch, that push puts a commit on the branch under the person's checkout and makes their next push non-fast-forward. The record therefore follows the same-branch, in-session approval, which writes in the caller's checkout (`sessionSameBranch`, `packages/board/src/server/entry/approve.ts:1464`; `packages/domain/src/workflows/approve.ts:505`), and `needs-design`, which writes there under `Impl: same branch` (`needs-design.ts:44`, `:394`). Where the caller's checkout is on that branch, the record is written there under `[decision-record-pushes-or-refuses]`; elsewhere it uses the disposable worktree as today. The checkout path reads the plan text it writes onto from the checkout itself, so CLAUDE.md "A Booking Decides On The Text It Writes Onto" holds; if the path still calls `commitAndPush`, its entry in `test/reconcile/booking-callers.test.ts:49` is updated in the same slice.
- **`[decision-record-pushes-or-refuses]` The record in the checkout is pushed, or it refuses by name.** Where the caller's checkout is on the work branch, is clean, and tracks `origin/<branch>`, the record commits the plan file alone and pushes the branch. Otherwise it refuses by name (a dirty checkout, or a branch that does not track `origin/<branch>`), commits nothing, and prints the command to run after the push: `plot-record-pr.sh <branch> <pr>`. It never leaves a local-only commit, because a record that waits for a later push does not reach the PR when the next action is the merge, and the release then refuses (`deliver.ts:876`). This differs from the approval, which pushes nothing (`approve.ts:1536-1537`): the approval precedes the implementation commits, and the record follows the PR's opening.
- **`[decision-shape-drift-reads-the-home]` `shape-drift` reads the plan on its home.** Where `origin/<default>` holds no plan file for the slug, `shapeDriftAnswerOf` lists the remote branches under the configured `Branch prefixes` and keeps each tip whose plan directory holds `<date>-<slug>.md` with `Impl: same branch` and exactly one slice branch that names that tip. It reads both readings (first `Approved:` commit and now) on that branch's first-parent history. A tip whose plan names another branch is skipped. A slug that matches no file anywhere still answers `unaskable plan-not-found`.
- **`[decision-phase-gate-unchanged]` The phase gate is unchanged.** It reads the shared refs and answered correctly for an approval that was not pushed yet.

### Kept behaviour

- An `Impl: own branches` plan that no shared ref holds still answers `unread`, also where `origin/<its slice branch>` holds the file.
- A sprint carrier still wins over a work branch, and `chooseSprintPlans` (`slice-base.ts:134`) answers as before for fleetd's sprint reads.
- A declared `Base:` still decides the base.
- `basedChoice` in `packages/board/src/server/origin-plan-home.ts:94-96`, which `/plot-implement` reaches through `implement.ts` and `implement-run.ts`, passes no work-branch reading and answers as before.
- `plot-plan-for-branch.mjs` answers as before for an `Impl: own branches` plan, and its exit-code contract in `test/reconcile/openpr-lookup.test.ts` holds.
- `plot-record-pr.sh --branch` and a caller not on the work branch record through the disposable worktree, which `test/reconcile/record-pr-decides-on-the-booked-plan.test.ts` proves (`booking-callers.test.ts:49`) and `test/reconcile/record-pr.test.ts:210` exercises.
- `shape-drift` for a plan on the default branch reads as before, and `packages/board/test/unit/ask-shape-drift.test.ts:169` (`unaskable plan-not-found` for a slug with no plan) holds.
- The phase gate is unchanged (`[decision-phase-gate-unchanged]`).

### Open Questions

- [x] `[question-shape-drift-lookup]` How does `shape-drift <slug>` find the work branch of a plan that only that branch holds? Options: list `refs/remotes/origin/*` blobs under the plan directory and keep the tips that hold `<date>-<slug>.md` with `Impl: same branch`; or take an optional `--branch <name>`. — Answered 2026-12-23 by the panel (estate, testability, user): the listing, bounded to branches under the configured `Branch prefixes`, keeping the tip that the plan's one slice names (`[decision-shape-drift-reads-the-home]`). `--branch` is added only if the listing measures slow.
- [x] `[question-record-push]` Does the record in the caller's checkout push, or wait for the person's next push? `needs-design` and the same-branch approval push nothing. — Answered 2026-12-23 by jwloka: where the caller's checkout is on the work branch, the record is committed there and pushed when the checkout is clean and tracks `origin/<branch>`; otherwise the record refuses by name and prints the command to run after the push. It never leaves a local-only commit (`[decision-record-pushes-or-refuses]`).

## Slices

### The plan is read on its work branch

- `bug/a-same-branch-plan-is-read-on-its-branch` — `planBaseFor` answers the work branch as the home of a one-slice `Impl: same branch` plan that only that branch holds, with the default branch as base, so `plot-open-pr.sh` opens its PR against `main`; the PR record lands on that branch and is pushed, or refuses by name; `shape-drift` answers for it <!-- builds: the same-branch home rule in planBaseOf and its readings in PlanBaseReadings (packages/domain/src/rules/slice-base.ts), the home-and-base separation in sliceBaseOf (slice-base.ts) and readSliceBase (packages/domain/src/workflows/slice-base-reader.ts), the work-branch reading in planBaseFor (packages/board/src/server/entry/plan-lookup.ts), the declared-base test in packages/board/src/server/entry/plan-for-branch.ts, the checkout record path with its push and its named refusals in packages/board/src/server/entry/record-pr.ts, the refusal and command line the opener prints in skills/plot/scripts/plot-open-pr.sh, the bounded home lookup in shapeDriftAnswerOf (packages/board/src/server/entry/main.ts), TSDoc of each --> <!-- tests: tests that fail before the change. packages/domain/test/slice-base.test.ts: for impl same-branch with one slice branch held only on origin/<work branch>, sliceBaseOf answers based with home <work branch> and base '' (fails before: the home is '', and readSliceBase answers held with declared null); '' where the default branch holds the file; the sprint carrier where one holds it; '' for impl own-branches where the work branch holds the file; unread for impl same-branch with two slice branches; a declared Base: still decides the base. test/reconcile/openpr.test.ts, modelled on the sprint-branch case at :415: in a sandbox repository whose default branch lacks the plan and whose work branch holds a one-slice Impl: same branch plan, plot-open-pr.sh --dry-run exits 0 with the plan title and base main (fails before: "does not read on origin/main"); the same with two slice branches still refuses. test/reconcile/record-pr.test.ts: on a clean checkout of the work branch that tracks origin/<branch>, plot-record-pr.sh records → #N in a HEAD commit that touches only the plan file, origin/<branch> equals HEAD, origin/main gains no commit, and a later local commit pushes without force (fails before: refused with "does not read on origin/main"); on a checkout with an unrelated modified or staged file, it refuses by name, commits nothing, leaves the file as it was and prints plot-record-pr.sh <branch> <pr> (fails before: refused with "does not read on origin/main"); a caller not on the work branch records through the disposable worktree. test/reconcile, beside release-resolves-its-tag-on-the-booked-plan.test.ts: after the sandbox PR merges with a merge commit, the release resolves its tag from the plan's → #N (fails before: "names no '→ #N' annotation"). packages/board/test/unit/ask-shape-drift.test.ts: a plan held only on origin/<work branch> whose Shape: changed on that branch after its Approved: commit answers drift <letter>, and one with no change answers clean (fails before: unaskable plan-not-found); where two branches hold the slug and only one is the branch the plan's slice names, the answer reads that branch --> → #4415

## Notes

Created on 2026-12-21 from issues #4361 and #4362, both found in the second measured run of the five-step path. The sprint file is unchanged and `Sprint:` stays empty until a person assigns it.

#4361 shipped in v3.3.0 through `docs/plans/2026-12-22-local-checks-read-the-definition-of-done.md`, so this plan covers #4362 only.

The phase gate part of #4362 is not planned: the gate read the shared refs and the approval was not pushed yet (`[decision-phase-gate-unchanged]`).

The record push moves the PR head, so a configured review (`Auto-review` or a Review app) runs again on the new head.

A squash-merged same-branch PR still releases with `no-merge-subject` (`skills/plot-release/SKILL.md:447`), also with `→ #N`. That stop is outside this plan.

**Docs to update:** `skills/plot/scripts/README.md` rows for `plot-open-pr.sh` and `plot-record-pr.sh`; `skills/plot-implement/SKILL.md:362-369`, which says the record is pushed "from a disposable worktree cut from the plan's base", that "A worker never edits the plan on its own branch", and that `/plot-deliver` back-fills a missed record.

**Proposed MoSCoW tier:** Should. The defect loses no work, merges or deletes nothing wrongly, and does not block the fleet: the session opened the PR through `plot-host.sh pr-create`. It stops the recommended route in an adopting project at release: delivery proceeds without the record (`skills/plot-deliver/SKILL.md:143-148`), and the release refuses (`packages/board/src/server/entry/deliver.ts:876`), measured on 2026-12-23 for `the-readme-says-why` and fixed by hand in `5518bab5e`. The command meant for the open step refuses, and the person and the agent learn of the missing record two commands later.

2026-12-23: panel round (estate, testability, user), unanimous amend; amendments applied; #4361 shipped in v3.3.0 through `docs/plans/2026-12-22-local-checks-read-the-definition-of-done.md`.
