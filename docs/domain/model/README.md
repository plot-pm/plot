# A formal model of four Plot protocols

Four small [TLA+](https://lamport.azurewebsites.net/tla/tla.html) specifications of the places where Plot has more
than one writer, a check that is separated from its write, or a crash between two steps. Each is checked with
[TLC](https://github.com/tlaplus/tlaplus), the TLA+ model checker, by [`check.sh`](check.sh).

This is a study, read from the code at `76bd0003b`. It changes no code and fixes no finding. The citations, the
reproductions and all rows were checked again at `c8cd939b1`.

| Spec | Models | Code |
|---|---|---|
| [`Booking.tla`](Booking.tla) | approve, needs-design and deliver writing one plan on the default branch, each from its own checkout, through the push ladder | `packages/board/src/server/entry/{approve,needs-design,deliver,ladder}.ts` |
| [`HandMerge.tla`](HandMerge.tla) | a person merging a pull request while its head moves, a hold is written and the default branch turns red | `packages/domain/src/workflows/hand-merge.ts`, `skills/plot/scripts/plot-host.sh` |
| [`Claim.tla`](Claim.tla) | two sessions starting the same slice, with the branch as the lock | `skills/plot-implement/SKILL.md`, `packages/domain/src/adapters/refs/refs-remote-git.ts` |
| [`CrashRerun.tla`](CrashRerun.tla) | a command that dies between its booking and its later steps, and what the rerun repairs | `entry/deliver.ts`, `entry/release-finish.ts`, `skills/plot/scripts/plot-sprint-state.sh` |

Run:

```bash
bash docs/domain/model/check.sh             # all 37 rows of cfg.tsv, three to four minutes; needs tools/tla2tools.jar, see tools/PIN.md
bash docs/domain/model/check.sh claim       # only the rows whose name starts with "claim"
bash docs/domain/model/trace.sh booking-rule-design-redecides   # a stored counterexample, one line per step
bash docs/domain/model/repro-booking.sh     # findings 1, 2 and 10 against the shipped bundles, in a sandbox; needs node
bash docs/domain/model/claim-push.sh        # the facts about `git push` that Claim.tla takes as given, on real git
bash docs/domain/model/cite.sh              # every cited line of code still says what the specs took from it
```

## What a model is, for a reader who knows Plot and not TLA+

A specification here is a list of **variables** (the plan's `State:` on the default branch, a pull request's head,
a branch ref) and a list of **actions**, each one step that changes them (a run reads its checkout; a person pushes
a commit; a pull request merges). TLC tries every order in which the actions can happen, inside small bounds (two
runs, two slices, three heads), and checks a **property** in every state it reaches: "a Delivered plan names no
unmerged slice". Where the property fails, TLC prints the shortest sequence of steps that breaks it. That trace is
the result: a concrete sequence, usually five to nine steps, that no one has to think up.

A model is not the code. Each spec has one constant per rule, and one value of that constant is "what the code does
at `76bd0003b`", with the line cited. A trace is a fact about the model; it becomes a finding about Plot only
because each of its steps is tied to a line of code. Section [Findings](#findings) does that for every one, and
three of them were then run against the shipped bundles.

## How to read a result

[`cfg.tsv`](cfg.tsv) has one row per TLC job. `check.sh` builds the config, runs TLC (the output with its traces is
in [`runs/`](runs)), and compares the result with what the row must show ([`SUMMARY.txt`](SUMMARY.txt)). Four kinds
of row:

- **reached**: a "this never happens" invariant that must be *violated*. It shows the model gets to the case: a
  push is refused, a run decides on a stale checkout. Without it a pass could mean that nothing happened.
- **caught**: one rule is switched, and each named property must be violated, each in a run of its own. A row
  named `…-today-…` switches to what the code does. A row named `…-rule-…` takes away a rule the code has, to show
  that the property depends on it. A row named `…-cost-…` shows a property that the target does not give either.
- **holds**: a named property that must hold in a switched config. It backs one sentence of this file.
- **pass**: the target. No violation of any safety property of the spec, or of its liveness property.

The rule for a target's list of properties: a property goes in only with a row that violates it. `TypeOK` is exempt.

**What a pass is worth.** Less than its state count suggests. The content of this work is the `caught` rows and
their traces: they show which rule stops which failure. A pass says that the rules fit together inside the bounds.
Several properties are close to the rule they check, and the sections say which.

## Findings

Ten, in the order of the specs. "Confidence" is about the claim on the code, not about the model.

| # | Finding | Row | Code at `76bd0003b` | Confidence |
|---|---|---|---|---|
| 1 | **A delivery checks the slices of the caller's checkout and writes onto the plan that the default branch holds.** A slice that reached the default branch after the checkout was last pulled is delivered unchecked. No race is needed, only a checkout that is behind. **Fixed:** `bookDelivery` (`packages/board/src/server/entry/deliver.ts:375`) asks whether the slices of the plan text in the booking worktree merged, on the first cut and on every retry (`:575`); the check on the checkout (`:493`) remains as the early refusal. Contract test: `test/reconcile/deliver-checks-the-booked-plan.test.ts`. | `booking-rule-deliver-checks-booking` | `packages/board/src/server/entry/deliver.ts:426` reads the plan from the caller's checkout, `:464` asks whether its slices merged; `:355` in the booking worktree decides the phase only; `:546` on a retry the same | high: reproduced, see below; fixed |
| 2 | **`needs-design` decides from the checkout and replays its write onto whatever `State:` the default branch holds.** A plan that was approved, or delivered, on the default branch after the checkout was last pulled goes back to Design. **Fixed:** the booking asks `planNeedsDesign` again on the plan text of each cut (`packages/board/src/server/entry/needs-design.ts:287`), on the first cut and on every retry (`:523`); only a Draft plan moves, and the decision on the checkout (`:478`) remains as the early refusal. Contract test: `test/reconcile/needs-design-decides-on-the-booked-plan.test.ts`. | `booking-rule-design-redecides` (`LegalMoves`) | `entry/needs-design.ts:435` decides on the checkout's copy; `:471` cuts the booking at `origin/<default>`; `:478` applies the decided writes, on the first cut and on every retry; `:203` and `packages/domain/src/workflows/rendering.ts:162` overwrite any state value; `:247` checks only that the result reads `design` | high: reproduced, also from Delivered; fixed |
| 10 | **The same replay puts the placeholder over a Spec section it never saw.** Where the checkout's plan has no Spec, the decided writes include "replace the Spec section with the placeholder"; onto a plan whose Spec was written since, that deletes it. The move itself is a legal Draft to Design, so nothing about the state looks wrong. **Fixed** with finding 2: the Spec reading comes from the text of each cut, so the placeholder goes only into an empty Spec. Same contract test. | `booking-rule-design-redecides` (`NoLostEdit`) | `packages/domain/src/workflows/needs-design.ts:234`-`:235` adds the section write when the read Spec is empty; `rendering.ts:121` replaces the section | high: reproduced. Found by the independent review; fixed |
| 3 | **The claim that the implement skill teaches does not exclude.** It pushes a branch with no commit of its own. Two sessions that push the same commit both get exit 0, and so does a session that pushes a newer default-branch commit over the first one's ref. The skill says "pushing a ref that already exists is rejected"; `docs/board-domain-model.md` says why that is false for exactly this push. **Fixed** in #4364: the skill's block builds an empty `plot: claim <branch>` commit with a `claim-id:` nonce, which is what `Refs.claimBranch` builds, and pushes it with an empty lease (`skills/plot-implement/SKILL.md:155`-`:157`); its sentence says which push is rejected (`:167`). Contract test: `test/reconcile/skill-prose.test.ts`. | `claim-rule-commit`, `claim-rule-commit-same-base`, `claim-rule-commit-newer-base`; `claim-push.sh` lines 2 and 3 | before the fix: `skills/plot-implement/SKILL.md:155`-`:156` (the push), `:159`-`:160` (the sentence); `docs/board-domain-model.md:149`-`:153` | high: run on git 2.56; fixed |
| 4 | **A slice claimed that way does not read as claimed.** While the ref sits at the default branch's tip it reads `open`, and an eligible slice with an `open` branch is claimable. Once the default branch has moved on, the ref is behind it and the host's answer decides; with no host to ask it reads `merged`. | `claim-rule-commit` (`OwnedIsNotFree`), for the first case | `packages/domain/src/rules/branch-state.ts:367` (`open`), `:378` (`merged`); `packages/domain/src/rules/eligible.ts:207` | high, by reading |
| 5 | **`Refs.claimBranch` answers `won` over a branch that exists but has no commit of its own.** The claim commit is a fast-forward of a bare ref. It matters once the two ways of claiming meet. **Fixed** in #4364: the push carries `--force-with-lease=<ref>:`, so the remote refuses it wherever the branch exists (`refs-remote-git.ts:83`). The row `claim-mixed-claim-over-bare-ref` is removed: both builders now build the claim commit. Tests: `packages/domain/test/refs-remote-tip.test.ts`, a bare ref at the base and at an older base. | `claim-push.sh` line 4 | before the fix: `refs-remote-git.ts:82` | high: run on git; fixed |
| 6 | **On Bitbucket the merge is not tied to the head that was checked.** The script reads the head, compares, and then merges with no condition; a push in between is merged unreviewed. The code says so itself: the host's merge endpoint takes no head. | `merge-today-bitbucket-rereads` | `skills/plot/scripts/plot-host.sh:3344`-`:3347`; on GitHub the host compares (`:3341`) | high; a known limit, here with its trace |
| 7 | **A hold written while a merge run is between its read and its merge call does not stop it.** The run reads the hold once. Reading it a second time narrows the window and does not close it: only the host could refuse at the moment of the merge. The same holds for a default branch that turns red. | `merge-cost-held-at-merge`, `merge-cost-held-at-merge-read-twice`, `merge-holds-host-enforces-hold`, `merge-cost-red-at-merge` | `packages/domain/src/workflows/hand-merge.ts:214` (the one read of the hold), `:232` (only the head is read again), `:238` (the merge call) | high; a limit of any rule that reads a file, not a slip |
| 8 | **A release finish that dies after its push did not tell the tracker when it was run again.** The rerun found nothing left to book, answered `already-released` and returned before the tracker step. A delivery in the same position does run its later steps again. **Fixed**: the rerun still answers `already-released` with exit 0, and first tells the tracker about every plan whose `Released:` record names the version (`releasedRecordNames`, `packages/domain/src/rules/release-scope.ts`). Tests: `packages/board/test/unit/release-finish-real-repo.test.ts`, a rerun after a crash past the push, with the sprint closed and with it held open by a Must plan. The rows `rerun-stops-release-finish` and `rerun-live-stops-release-finish` stay as seeded rows: they show that the properties catch a rerun that stops. | `rerun-stops-release-finish`, `rerun-live-stops-release-finish` | before the fix: `packages/board/src/server/entry/release-finish.ts:461`-`:464` returned and `:488` was the tracker step; now `:479` takes the branch and `:485` runs the tracker step. `entry/deliver.ts:614` (delivery) and `:1150` (per-plan release) are reached after a push with nothing to commit | high: run in the tests; fixed |
| 9 | **A sprint transition that dies after it moved the file is refused when it is run again.** The file says the new state, the receipt and the `active/` link are missing, and the rerun answers `state-unchanged`. The script commits nothing, so the way out is by hand: restore the file and run it again. | `rerun-today-sprint-state`, `rerun-live-today-sprint-state` | `skills/plot/scripts/plot-sprint-state.sh:163` (the file), `:169` (the receipt), `:177` (the link); `packages/domain/src/transitions/sprint.ts:238` | high, by reading; the window is three file operations in a row |

**Findings 1, 2 and 10 were run, not only read.** [`repro-booking.sh`](repro-booking.sh) builds a sandbox per
scenario (a bare repository as origin, a clone that is not pulled, a second clone that moves origin on, a fake `gh`
for the host) and runs the shipped bundles in it. On `76bd0003b` it prints:

```
F1 stale clone  : REPRODUCED — exit 0, origin reads Delivered while naming unmerged feature/two
F1 control      : AS EXPECTED — pulled clone refused (exit 1), origin unchanged
F2 stale (Approved): REPRODUCED — exit 0, origin's Approved plan now reads Design
F2 control (Approved): AS EXPECTED — pulled clone refused (exit 1), origin unchanged
F2 stale (Delivered): REPRODUCED — exit 0, origin's Delivered plan now reads Design
F2 control (Delivered): AS EXPECTED — pulled clone refused (exit 1), origin unchanged
F10 stale clone : REPRODUCED — exit 0, a legal Draft to Design, and origin's Spec is replaced by the placeholder
F10 control     : AS EXPECTED — pulled clone moved the plan to Design and kept the Spec
```

In the first case the host was asked about `feature/one` only. In the fifth the plan keeps its `Delivered:` record
and its link under `delivered/` while its state reads Design. The controls show that both commands judge correctly
when the checkout is current: the rule is right and it is applied to the wrong copy.

Findings 1, 2 and 10 are fixed. Their stale lines now read `F1 stale clone  : FIXED — stale clone refused (exit 1), origin unchanged`, `F2 stale (Approved): FIXED — stale clone refused (exit 1), origin unchanged` (and the same for Delivered), and `F10 stale clone : FIXED — the stale clone moved the plan to Design and kept the Spec`; the script exits 1 where a line reads `REGRESSED`.

**What is a slip and what is a limit.** Findings 1, 2, 8, 9 and 10 are each one missing re-check, and the target
of the spec is the same code with that check in place. Finding 3 is a wrong sentence and a wrong code block in a
skill; the right code exists. Findings 6 and 7 are limits of what a client can promise against a host it does not
control, and the specs say which promise is left.

## Booking: three commands, one plan

One plan. `origin` is the plan as the default branch on the remote holds it: its state, the slices it names,
whether its Spec section is written, and a tip that counts commits. A run of approve, needs-design or deliver has
three steps that other writers can come between: it **decides** from its checkout (a delivery also asks the host
about each slice), it **cuts** a booking branch at origin's tip and writes onto the plan text found there, and it
**pushes**. Git refuses a push when origin moved since the cut; the run then cuts again, up to a bound
(`ladder.ts:82`: five attempts; the model: two). Besides the runs, a plan edit lands (one more slice, or the Spec
section), and pull requests merge.

| Property | Says | Fails in |
|---|---|---|
| `LegalMoves` | The plan's state on the default branch only makes a move the lifecycle allows: Draft to Design or Approved, Design to Approved, Approved to Delivered. | needs-design replaying its writes (finding 2, fixed); approve with its re-decision removed; a forced push |
| `DeliveredMeansMerged` | A plan that is Delivered on the default branch names no slice whose pull request has not merged. | deliver with its slice check on the checkout only (finding 1, fixed); a host with no answer read as merged |
| `NoLostEdit` | What a plan edit put on the default branch stays there: a slice stays named, a written Spec stays written. | needs-design replaying its writes (finding 10, fixed); a forced push |

| Row | Switched against the target | TLC | States | Depth |
|---|---|---|---|---|
| `booking-witness` (6 "never" invariants), `booking-witness-gave-up`, `booking-witness-delivery-race` | nothing; the third starts from an Approved plan | all violated | small | — |
| `booking-rule-deliver-checks-booking` | the slice check reads the checkout only (the code before finding 1 was fixed); nothing happens during a run | `DeliveredMeansMerged` | 9 070 | 9 |
| `booking-rule-design-redecides` | needs-design replays its writes (the code before findings 2 and 10 were fixed); nothing happens during a run | `LegalMoves`, `NoLostEdit` | 787 | 5 |
| `booking-rule-approve-redecides` | approve replays too; three runs, no plan edit | `LegalMoves` | 51 231 | 11 |
| `booking-rule-unknown-refuses` | a slice the host gave no answer for counts as merged | `DeliveredMeansMerged` | 21 371 | 8 |
| `booking-rule-plain-push` | the push is forced | `NoLostEdit`, `LegalMoves` | 11 198 | 7 |
| `booking-holds-no-lock`, `booking-holds-no-lock-three-runs` | no shared push lock; two runs, three runs | all three **hold** | 51 828; 3 503 552 | 15; 21 |
| **`booking-target`** | — | **no violation** | 49 652 | 15 |
| **`booking-target-any-start`** | —; the plan starts as Draft, Design or Approved; two plan edits | **no violation** | 488 338 | 17 |
| **`booking-target-three-runs`** | —, three runs | **no violation** | 3 108 415 | 20 |

For a row with a violation, states and depth are those at the moment TLC stopped in its last run; with two workers
they vary from run to run, and so can the depth TLC reports for a pass. [`SUMMARY.txt`](SUMMARY.txt) has the
numbers of the stored run.

**Bounds.** 2 runs (3 in three rows), 2 slices, 1 plan edit (2 in one row), 2 pushes per run. A runner runs one
command and does not start again, so "two runs" is two commands over the plan's life: from a Draft plan a delivery
can only meet a plan edit, never a second command in flight. `booking-target-any-start` and the three-run rows are
where a delivery races another run (`booking-witness-delivery-race` shows the case is reached).

**The target** differed from the code at `76bd0003b` in two values, and the code now matches it in both: the delivery
repeats its slice check on the text it is about to write, at every cut (`DeliverCheck = "booking"`,
`entry/deliver.ts:375`), and needs-design decides again from the text it writes onto (`DesignWrite = "redecide"`,
`entry/needs-design.ts:287`): only a Draft plan, and the placeholder only into an empty Spec. That is what approve
does for its state (`entry/approve.ts:662`, `:680`).

What this spec shows:

1. **Findings 1, 2 and 10 need no race.** Their rows run with `OneAtATime`: while a run is under way no other run
   starts and no plan edit lands. They still fail, and in each stored trace the run decided on a checkout that
   origin had left behind before the run began. A checkout that is one commit behind is enough, because the decision is taken on the checkout and the write lands
   on the fetched default branch. Trace of finding 10 (`trace.sh booking-rule-design-redecides`, 5 states): the
   Spec is written on the default branch; a runner that has not pulled decides needs-design; it cuts; it pushes;
   the Spec is gone.
2. **approve is right today for its state, and the row shows why it must stay so.** Its booking re-runs the
   transition on the text it writes onto and flips only from Draft or Design. With that taken away, a stale
   approve turns a Delivered plan back to Approved (`booking-rule-approve-redecides`). The model has only that
   part of approve: the readings it takes once from the checkout and keeps over every retry (who approves, the
   shape letters, whether the run is unattended) are not in it. The review read them as a possible fourth case of
   the same shape; that is not verified.
3. **The push lock is not what keeps the default branch safe.** With no shared lock at all the three properties
   hold (`booking-holds-no-lock`, also with three runs): git's refusal of a push that is not a fast-forward does
   it, and the retry decides again on the new text. That is the situation of two writers in two clones, where the
   lock (one per clone, `skills/plot/scripts/plot-push-lock.ts:50`) is not shared anyway. The lock excludes the
   other runs of the same clone while a retry is between its fetch and its push (`booking-witness` reaches a run
   that waits for it). It does not make the retry land: a plan edit merged on the host takes no lock, and
   `booking-witness-gave-up` reaches a run that used up its attempts under the lock.
4. **"No answer is not unmerged" has a twin: "no answer is not merged".** The code refuses a delivery when the
   host gave no answer for a slice (`packages/board/src/server/controllers/deliverability.ts:359`);
   `booking-rule-unknown-refuses` is that rule removed.

`DeliveredMeansMerged` holds only because the model allows no plan edit after the delivery. Nothing in the code
stops such an edit; a slice added to a Delivered plan is outside this spec.

## HandMerge: a moving head, a hold, a red default branch

One pull request. Its head moves when someone pushes. A head has "passed" when its checks are green and its
`plot/review` status is success; both are written per commit. A run of `plot-ask.mjs merge <pr> <sha>` starts with
the head a person named, makes one round of reads and decides (`hand-merge.ts:110`), reads the head once more
(`:232`) and calls the host (`:238`).

| Property | Says | Fails in |
|---|---|---|
| `MergedTheNamedHead` | The commit that was merged is the one the person named. | Bitbucket's merge call (finding 6); a merge call with no head |
| `MergedHeadPassed` | The commit that was merged had green checks and a passed review of its own. | the same two; checks and review accepted from any head |
| `HoldOnRecordStops` | A hold that was on record when the run made its reads stops the run. | a run that does not read the hold |
| `NotHeldAtMerge` (cost) | No pull request is merged while a hold on it is on record. | **the target**; a second read of the hold |
| `MainGreenAtMerge` (cost) | No pull request is merged while the default branch is red. | **the target** |

| Row | Switched against the target | TLC | States | Depth |
|---|---|---|---|---|
| `merge-witness` | nothing; 8 "never" invariants | all violated | small | — |
| `merge-today-bitbucket-rereads` | the script compares the head, then merges with no condition (the code on Bitbucket) | `MergedTheNamedHead`, `MergedHeadPassed` | 3 419 | 9 |
| `merge-rule-pin` | the merge call carries no head | the same two | 1 748 | 8 |
| `merge-rule-review-on-the-head` | a passed review of any head is enough | `MergedHeadPassed` | 1 550 | 8 |
| `merge-rule-hold-is-read` | the hold is not read | `HoldOnRecordStops` | 1 528 | 7 |
| `merge-cost-held-at-merge` | nothing: the target | `NotHeldAtMerge` **fails** | 1 736 | 8 |
| `merge-cost-held-at-merge-read-twice` | the hold is read again with the second read of the head | `NotHeldAtMerge` **fails** | 1 745 | 8 |
| `merge-holds-host-enforces-hold` | the host refuses to merge a held pull request | `NotHeldAtMerge` **holds** | 37 280 | 19 |
| `merge-cost-red-at-merge` | nothing: the target | `MainGreenAtMerge` **fails** | 1 745 | 8 |
| **`merge-target`** | — (the code on GitHub) | **no violation** | 19 044 | 18 |

**Bounds.** 2 runs, 3 heads.

**Scope.** The spec models a repository that declares CI. Where the `CI` key is empty and the default branch holds no workflow, `handMerge` reads a head with no checks as passed on its checks, and `MergedHeadPassed` then rests on the review alone. That reading is taken in the one round of reads and needs no second actor, so the spec is unchanged.

What this spec shows:

1. **On GitHub the head pin does its job, and it is the host that does it.** The target passes with the two reads
   of the head in place, and `merge-witness` reaches a run that passed both of its own reads and was then refused
   by the host (`NeverPinRefused` is violated): the second read alone would have let that merge through. `PUT
   …/merge` with `sha` is the rule; the read before it only makes the refusal earlier and clearer.
2. **On Bitbucket there is no such rule to lean on** (finding 6, a trace of 8 states): the head passes, the person
   names it, both reads agree, the script's own view agrees, a commit is pushed, the merge takes the new head.
3. **What a hold can promise.** `HoldOnRecordStops` holds, and it is the read rule restated: a hold written before
   a run reads stops that run. "No merge while held" does not hold and cannot, for any rule that reads a record
   and then calls the host: the hold can land between the two (finding 7, 7 states).
   `merge-cost-held-at-merge-read-twice` shows that a second read still leaves the gap. It closes only where the
   host itself refuses, in the same step as the merge (`merge-holds-host-enforces-hold`); a required commit status
   would be such a rule, and whether it is worth one is a design question, not a result of this model. Until then
   the accurate sentence for the docs is: *a hold stops every merge run that starts after it.*
4. **Three simplifications.** A head that passed stays passed: a check that is re-run and turns red on the same
   commit is not modelled. The first round of reads is one step; the code reads the review after the others
   (`hand-merge.ts:218`). And where no Review app is configured the code asks for no review at all, so
   `MergedHeadPassed` there means green checks.

## Claim: the branch as the lock

The remote holds the default branch, which moves, and the slice's branch ref. A starter fetches, builds a commit
for the branch and pushes it; exit 0 is the whole answer it gets. Git takes a push when the ref is absent or the
new commit descends from the one the ref points at. [`claim-push.sh`](claim-push.sh) checks nine cases on real git.
The code pushes the claim with an empty lease, which git takes only where the ref is absent (line 4). The spec keeps
the plain rule for a claim commit; the two differ only for a claim over a bare ref, and no remaining row has a bare
ref and a claim commit together.

| Property | Says | Fails in |
|---|---|---|
| `OneOwner` | At most one session believes it owns the slice. | a bare ref (finding 3, fixed); a claim commit with no nonce |
| `OwnedIsNotFree` | A slice someone owns does not read as free on the board. | a bare ref (finding 4) |

| Row | Switched against the target | TLC | States |
|---|---|---|---|
| `claim-witness` | nothing; 4 "never" invariants | all violated | 26 |
| `claim-rule-commit` | the branch points at the default branch's commit (the skill before finding 3 was fixed) | `OneOwner`, `OwnedIsNotFree` | 13 |
| `claim-rule-commit-same-base` | the same, and the default branch does not move | `OneOwner` | 11 |
| `claim-rule-commit-newer-base` | the same; the property allows two owners of one commit | `OwnersShareACommit` | 86 |
| `claim-rule-nonce` | a claim commit carries no nonce | `OneOwner` | 73 |
| `claim-holds-without-the-look` | no starter looks for the branch before it pushes; three starters | both **hold** | 717 |
| **`claim-target`** | — (`Refs.claimBranch`, and the starter looks first); three starters | **no violation** | 1 077 |

**Bounds.** 2 starters (3 in the last two rows), 2 new commits on the default branch.

What this spec shows:

1. **The skill and `Refs.claimBranch` build one claim.** Until #4364 the skill's code block was the bare ref
   (finding 3), while `docs/board-domain-model.md:150` described that failure ("both dispatchers believe they own
   the branch") and `Refs.claimBranch` built the claim commit with a nonce. Both now build and push the same
   commit. The target is that code.
2. **Two bare-ref traces, and the second is the one people do not expect**
   (`trace.sh claim-rule-commit-newer-base`, 7 states): a pull request merges between the two fetches, the
   second starter pushes the *newer* commit, and the push is a fast-forward. So even "the second push is from a
   different commit" does not save the bare ref.
3. **Looking first is not the lock.** The look and the push are two steps, so with the bare ref both starters
   look, see nothing, and push. With the claim commit the look is not needed for safety
   (`claim-holds-without-the-look`); it is only what turns "lost" into "resume this branch".
4. **The nonce is needed** (`claim-rule-nonce`): without it two claims built from one base are the same commit,
   and a push of a commit the remote holds succeeds. The comment at `refs-remote-git.ts:71` says so, and `claim-push.sh` line 9
   checks the push; the row is
   that sentence checked.

`OwnedIsNotFree` is close to a definition: it says how the board reads a ref, and it is in the list because the
bare ref violates it.

## CrashRerun: what a second run repairs

Every lifecycle command has one write that decides (the commit on the default branch, or the `State:` line in the
file) and steps that follow from it as separate writes. The process can die between any two. Plot's repair is that
a person runs the command again; the model has one switch for what a run does when it finds the booking made.

| Property | Says | Fails in |
|---|---|---|
| `FinishedMeansWhole` | A run that ends leaves nothing half done. | a rerun that stops at "already done" (findings 8, 9) |
| `RerunMakesWhole` (liveness) | Whatever crashed, running the command again gets every step made. Assumes: the person does run it again, and a run that does not crash makes its steps. | the same |

| Row | The steps after the booking | A rerun that finds the booking made | TLC |
|---|---|---|---|
| `rerun-witness` | tracker, plan state | continues | 3 "never" invariants violated |
| `rerun-stops-release-finish`, `rerun-live-stops-release-finish` | tracker | stops (the release finish before the fix; `release-finish.ts:479` now continues) | `FinishedMeansWhole`; `RerunMakesWhole` |
| `rerun-today-sprint-state`, `rerun-live-today-sprint-state` | receipt, link | stops (`sprint.ts:238`) | `FinishedMeansWhole`; `RerunMakesWhole` |
| **`rerun-target`**, **`rerun-live-target`** | tracker, plan state | continues (`entry/deliver.ts`: a push with nothing to commit still reaches `:614`) | **no violation** |

**Bounds.** 2 crashes. The state spaces are tiny (at most 34 states); the model is an argument written down more
than a search, and both properties follow from the switch by construction. The later steps happen in any order in
the model; the sprint script has one order.

What this spec shows: the delivery has the right shape, the release finish has it since the fix of finding 8, and
the sprint transition does not. The repair is the delivery's own rule: a run that finds its booking made runs the
later steps anyway. The model says nothing about a later step that fails without a crash, or about a repair by
another command.

## The independent review

A fresh agent got the first version of this folder with the task to doubt it. It could run TLC, and it did. All
rows, the citation check and both scripts reproduced. Its findings, and what became of each:

| # | Finding | Result |
|---|---|---|
| 1 | `NoLostEdit` passed on the code as it is, and the shipped bundle loses an edit: needs-design replaces a Spec section it never saw. The reviewer ran it in a sandbox. | **Right, and a new finding (10).** The plan in `Booking` now has a Spec; `NoLostEdit` covers it; the row that claimed the code keeps edits is gone; `repro-booking.sh` has the scenario. |
| 2 | "Under the lock a retry always lands" had no row and held by construction: the retry was one atomic step, even against a plan edit that takes no lock. | **Right.** The lock is a variable now, held from a retry's cut to its push; a plan edit ignores it. A run gives up under the lock too (`booking-witness-gave-up`), and the sentence is corrected. |
| 3 | Two stored traces were not the scenario this file described: the needs-design trace was a race, the bare-ref trace was the same-commit case. | **Right.** Rows now pin each scenario: `OneAtATime` for the stale checkout (it took two tries: the first form still let a plan edit land during a run), `OwnersShareACommit` for the newer commit. |
| 4 | Finding 8 said "never tells the tracker"; a per-plan repair command exists. | **Right.** Reworded, with the citation. |
| 5 | With two runs from a Draft plan, a delivery never races another command. | **Right.** Said under Bounds; `booking-target-any-start` and the three-run rows cover it, with a witness. |
| 6 | `DeliveredMeansMerged` rests on a guard: no plan edit after the delivery. | **Right.** Said in the Booking section. |
| 7 | approve is right for the phase only; other readings ride every retry from the checkout. | **Taken as an open question**, not verified: in the Booking section and under what the specs do not cover. |
| 8 | A bare ref reads `open` only at the default branch's tip; behind it, it can read `merged`. | **Right.** Finding 4 and the property say so. |
| 9 | "Stuck" overclaimed for the sprint transition. | **Right.** Reworded: refused until the file is restored by hand. |
| 10 | HandMerge simplifications were not listed. | **Right.** Listed. |
| 11 | Counts and wording: trace lengths given as depths, a header that said six pushes, a line count, a BSD-only `sed`, stored outputs that change on every run. | **Right, all.** Fixed; `check.sh` strips dates and seeds from the stored outputs. |

Nothing was refuted, and the review judged no finding wrong. Its table of the pass lists is the honest summary of
what the targets are worth: every property has a row that breaks it by one switch; `LegalMoves`,
`DeliveredMeansMerged`, `MergedHeadPassed` and `OneOwner` are composed of more than one rule; `MergedTheNamedHead`,
`HoldOnRecordStops`, `OwnedIsNotFree` and the two of `CrashRerun` restate one. The reworked `Booking` has had no
independent review since.

## What was looked at, and what was left out

The candidates came from reading the plan lifecycle, delivery, the merge and release side, and what is left of
starting work. Modelled are the ones with more than one writer, a check apart from its write, or a crash between
two steps.

| Candidate property | Kind | Who can break it | Where the code holds it | Modelled |
|---|---|---|---|---|
| A plan's state only makes legal moves on the default branch | safety | two commands; a stale checkout | each command's booking (`entry/approve.ts:662`, `entry/needs-design.ts:287`) | `Booking` |
| A Delivered plan names no unmerged slice | safety | a plan edit between check and write; a stale checkout | `controllers/deliverability.ts`, before the cut and again on the booking text at each cut (`entry/deliver.ts:375`) | `Booking` |
| A booking drops no other writer's edit | safety | two writers; a stale checkout | git's fast-forward rule (`plot-push-main.sh:132`), and each command writing only what it decided on the text it writes onto | `Booking` |
| A host with no answer is neither merged nor unmerged | safety | a failed host call | `deliverability.ts:359` | `Booking` |
| The merged commit is the reviewed commit | safety | a push during the merge | the host's head condition on GitHub (`plot-host.sh:3341`) | `HandMerge` |
| A held pull request is not merged | safety | a hold written during a merge run | `hand-merge.ts:129`, read once | `HandMerge` |
| One owner per slice branch | safety | two sessions, two machines | the push of a commit the remote does not have, to a ref that is absent | `Claim` |
| A crashed command can be finished by running it again | liveness | a crash between two steps | per command | `CrashRerun` |
| A `State:` change reaches a commit only through its owning command | safety | a hand edit; a receipt left over from an earlier run | the state gate and its receipts (`skills/plot/scripts/plot-state-receipt.sh`: a receipt is a path and a value, with no expiry and no tie to the text) | no: one machine, one step at a time; a test of the gate covers it better. Worth a second look: what spends the receipt a command leaves when it commits by itself |
| A release is approved once, by a person, for one head | safety | a replayed proof; a second request | the challenge store (`packages/board/src/server/passkey-challenges.ts`) | no: a single-process map with a synchronous take; a unit test covers it |
| The merge of a release and the booking of its plans both happen | liveness | a crash after the merge | `release-finish`, by hand | partly: `CrashRerun` has the rerun, not the merge |
| The push lock has one holder | safety | a holder older than the bound; a break that races a new holder | `plot-push-lock.ts` | no: `Booking` shows the properties do not rest on it. The takeover is a candidate if the lock is ever asked to carry more |
| One implement run per plan on a machine | safety | a stalled taker | `packages/domain/src/rules/implement-lock.ts` | no: time-based; the claim is the rule across machines |
| A plan is in `active/` or `delivered/` as its state says | safety | a crash | the links are in the booking's own commit (`ladder.ts`, `moveIndexLink`) | no: one commit, so no interleaving to search. Finding 2 broke it from outside, until it was fixed: a Delivered plan back in Design kept its `delivered/` link |
| The legal moves of a plan, a slice, a sprint, a release | safety | a wrong table | `packages/domain/src/transitions/*.ts` | no: pure functions; the unit tests are the right tool |
| A slice's verdict from its branches | safety | a wrong fold | `packages/domain/src/rules/eligible.ts` | no: a pure function |

**Why each modelled property matters.** A Delivered plan with an unmerged slice tells everyone the work is done
when it is not, and a release books it. A state that moves backwards on the default branch undoes a person's
decision (an approval, a delivery) without a record of who undid it. A lost plan edit is another person's writing
gone with no conflict shown. A merged commit that is not the reviewed one puts unreviewed code on the default
branch, which is what the review status exists to prevent. A hold is a person saying "not yet"; what it promises
decides whether they can rely on it. Two owners of one slice is the same work done twice and one pull request
thrown away. And a command that a crash leaves half done, with no rerun that finishes it, leaves a state that no
later command expects.

**Not in this repository any more.** Two desks on one slice, dispatch, the automatic merge and the reaper are the
obvious candidates for a model, and the plan [`public-plot-narrows-to-planning`](../../plans/2026-12-15-public-plot-narrows-to-planning.md)
removed them from this repository before this study. `Claim` covers what is left of them here. Where that code
lives now, its claim take-up, its merge gate against a moving default branch and its holds are a second round.

**What the specs do not cover**, beyond what each header lists: more than one plan; undeliver, supersede and
release in `Booking`, and the other commands that book through the same ladder; the plan pull request that an
approval merges before it books, and the readings an approval keeps from its checkout; time (every bound in
seconds: the lock's age, a proof's lifetime, `Checks wait`); the state branch; and the code itself. A spec is a
reading of the code by one reader. That the code does what an action says is for the tests of each step.

## What this costs to keep

- **Tooling**: Java and one jar of 2.3 MB, pinned by checksum, not in git. No build, no package.
- **Run time**: all 37 rows in three to four minutes on two workers (200 s on a clean clone); three rows of over three million states take most
  of it. Nothing here belongs in CI yet: the specs do not read the code, so a green run says nothing about a
  change to the code.
- **Drift**: a spec goes stale the moment the protocol it models changes. [`cites.tsv`](cites.tsv) lists the lines
  the specs rest on, and `cite.sh` fails when one of them moved or changed: that is the signal to read the spec
  again. It is the one check here that reads the code.
- **The four specs are about 680 lines**, and each was written and checked in under an hour once the code was
  read. The reading was the larger part, and the review the most useful hour.
