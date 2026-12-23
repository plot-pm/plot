# An implement run restores only its own move

> An implement run restores the main checkout's branch only where no other implement or brief run is live on that checkout, and a run that started while another was live restores to the default branch, so overlapping runs no longer leave the checkout on a slice branch; each restore and each skip is written to the run's log.

## Status

- **State:** Released
- **Type:** bug
- **Sprint:** plot-proves-axsy-unattended
- **Issue:** #2539
- **Review:** pr
- **Impl:** own branches
- **Approved:** 2026-12-07, jwloka, plan-PR #3969 merged
- **Started:** 2026-12-07, Jan Wloka, `bug/an-implement-run-restores-only-its-own-move`
- **Delivered:** 2026-12-07
- **Released:** 2026-12-08, v2.43.0

## Changelog

- Two board implement or brief runs for different plans that overlap no longer leave the main checkout on a slice branch, and a run that ends no longer checks out a branch under another run that is still working. The implement log names the branch the run found and the branch it restored, or why it left the checkout alone.

<!-- Board impact: the implement log shown on the board gains one line per run end. No plan-format, template, helper-script or docs/plans change. -->

## Motivation

Verified on `origin/main` at `4058e7148` on 2026-12-07.

- **The restore is unconditional.** `implement-run.ts:655` reads the checkout's branch when the run starts, and the end callback (`:687-699`) calls `restoreCheckedOutBranch(opts.repoRoot, startedOn, …)` (`:544`) whatever happened since.
- **The lock does not stop an overlap.** The implement lock is per slug (`implementLockPath`, `:152`), and the brief run takes the same per-slug lock (`brief-ask.ts:161`) and runs in the main checkout with `MAIN_CHECKOUT_WRITER_ENV` (`brief-ask.ts:184-188`). Runs for two plans can share the checkout.
- **The measured sequence.** Run A starts on `main` and its agent moves the checkout to `bug/a`. Run B starts and records `bug/a`. A ends and checks out `main` under B's agent. B ends and checks out `bug/a`. The checkout ends on a slice branch, the 2026-10-20 incident #2538 fixed for one run.
- **A failed restore is invisible.** `restoreCheckedOutBranch` reports a refusal on stderr only (`:544-552`), never in the implement log the board shows.

## Design

### Approach

- **`[decision-restore-rule]` A rule decides the restore.** `checkoutRestore` (`packages/domain/src/rules/checkout-restore.ts`, arrow function, TSDoc) takes `{ startedOn, overlappedAtStart, endedOn, defaultBranch, siblingLive }` and answers `{ kind: 'restore', to }` or `{ kind: 'keep', reason }`:
  - `siblingLive` keeps (`another-run`): the run that ends last decides.
  - The target is `defaultBranch` where `overlappedAtStart`, because the branch read then may be another run's move; otherwise it is `startedOn`.
  - An empty target (a detached HEAD at start, or an unread default branch) keeps (`detached`).
  - `endedOn` equal to the target keeps (`unchanged`).
  - Anything else restores to the target.
- **The readings.** `liveCheckoutRuns(repoRoot, exceptSlug)` in `implement-run.ts` lists the implement locks beside `implementStatePath(mainCheckout(repoRoot), …)` and counts those whose holder reads live through the existing lock reader, implement and brief roles alike. `startImplement` reads it once at start (`overlappedAtStart`) and once in the end callback (`siblingLive`), and reads `endedOn` with `checkedOutBranch`.
- **The log carries the outcome.** The end callback appends one line to the implement log: `checkout: found <endedOn>, restored <to>`, `checkout: found <endedOn>, kept (<reason>)`, or `checkout: could not restore <to>: <git's reason>`.
- **Out of scope.** The brief run (`askForBrief`) restores nothing today and gains no restore here; it counts as a sibling only.

### Open Questions

- [ ] `[question-operator-switch]` An operator who switches the main checkout's branch during a run with no sibling is still moved back to `startedOn`. The run cannot tell an agent's move from a person's; this plan leaves that behaviour as it is.

## Slices

### Restore rule

- `bug/an-implement-run-restores-only-its-own-move` — `checkoutRestore` decides the end-of-run restore from the start and end readings and the sibling runs, and the implement log records the outcome <!-- builds: checkoutRestore, the end-of-run checkout rule --> <!-- tests: tests that fail before the fix. packages/fleet/test/unit/implement-checkout-restore.test.ts: run A for slug a ends while a live implement lock for slug b holds the same checkout, and the checkout stays on bug/a; run B, started while A's lock was live, ends alone on bug/a and the checkout is restored to main; the implement log names the found and restored branches. packages/domain/test/checkout-restore.test.ts: siblingLive keeps another-run; overlappedAtStart targets the default branch; detached keeps; endedOn equal to the target keeps unchanged --> → #3981

## Notes

Created on 2026-12-07 from the triage of open issues for sprint `plot-proves-axsy-unattended`. Intended sprint: `plot-proves-axsy-unattended`; the sprint file is unchanged.

**Proposed MoSCoW tier:** Should. An unattended run whose main checkout stays on a slice branch blocks the next `git merge --ff-only origin/main`.

**Docs to update:** `skills/plot-implement/SKILL.md:143-152`, which says `startImplement` restores the branch once the run ends; it gains the sibling and overlap conditions. The doc comment on `restoreCheckedOutBranch` (`implement-run.ts:525-543`) is corrected to the rule.

**Scope:** #2539 holds one MEDIUM finding (reported twice, on two heads of PR #2538) and LOW findings. The MEDIUM and the LOW finding on the log line are planned; the other LOW findings stay on the issue.
