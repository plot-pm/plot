## Implementation brief — adopt-formal-models (slice: The delivery checks the plan it books)

- **Plan (canonical):** `docs/plans/2026-12-19-adopt-formal-models.md` on `main`
- **Approved:** 2026-12-19, jwloka, plan-PR #4304 merged
- **Branch:** `bug/the-delivery-checks-the-plan-it-books` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** the `plot/review` gate (`Review: pr`)

This slice is first in `## Slices` and has no `waits:` marker. The slice below it, `bug/needs-design-decides-on-what-it-books`, edits `entry/needs-design.ts`; this slice edits `entry/deliver.ts`. The two share no file, but both read `commitAndPush` in `entry/ladder.ts`: change neither the signature nor the retry behaviour of `commitAndPush` here.

### What to build

A delivery decides on one copy of the plan and writes onto another. `runDeliver` (`packages/board/src/server/entry/deliver.ts`) reads the plan from the caller's checkout (`:426`) and asks `deliverabilityOf` about its slices (`:464`). It then cuts a booking branch at `origin/<default>` (`:536`) and writes onto the plan text found there. `bookDelivery` (`:342`) decides the phase only (`:355`); it never asks whether the slices merged. The retry (`reapply`, `:546`) books again the same way.

The observed failure (`bash docs/domain/model/repro-booking.sh`, finding 1): a second clone adds slice `feature/two` to the plan on `main`; clone A is one commit behind and still reads one slice. `plot-deliver` from clone A exits 0, and `origin` reads `Delivered` while it names `feature/two`, which never merged. With clone A pulled (`F1 control`), the same command refuses with exit 1 and leaves `origin` unchanged. No race is needed, only a checkout that is behind.

Fix: the slice check runs on the plan found at each cut of the booking branch. `bookDelivery` asks the slice question on the text it writes onto, and returns `refused` with the deliverability refusal when the answer is not `deliverable`. The first cut and every `reapply` take the same path, so a plan edited on `main` between two attempts is checked again. The check before the cut (`:464`) can stay as the cheap early refusal; it is no longer the one that decides.

Mechanics you will meet:

- `deliverabilityOf(ports, slug, planFile)` (`packages/board/src/server/controllers/deliverability.ts:286`) needs `planStore`, `host`, `refs` and `defaultBranch`. `BookingPorts` (`deliver.ts:295`) has `planStore` and `trees`, and no `host` or `refs`. Add them to `BookingPorts` (the `Context` that callers pass already holds both) rather than reaching for a global.
- `readPlan(planFile)` takes the path the store resolves, and the booking worktree is a different root from the checkout. Read how `runDeliver` builds `store` and `readRoot` for the `--branch` copy (`:416`-`:418`) and give the booking check the same kind of store, rooted at `wt`. A check that reads the checkout again would pass the test and fix nothing.
- The host answers *did it merge*, not git (`plot-pr-merged.sh` / `Host.prMerged`). Do not read ancestry for this check.
- Under `--dry-run` nothing is booked, so the early check keeps deciding there.

The plan is canonical; this is orientation.

### Settled decisions — do not re-derive

- **One rule: a booking decides on the text it writes onto** (`[decision-book-on-the-text-written-onto]`). `approve` already does this (`entry/approve.ts:662`, `:680`). The model's target row is `DeliverCheck = "booking"`, and `booking-target` passes with it (49 652 states, no violation). The alternative, fixing the staleness by fetching and fast-forwarding the caller's checkout, was rejected: it mutates the operator's checkout, which the command never opened for writing, and a plan edit that lands between the read and the push is still missed. Checking on the text that is written closes both.
- **`needs-design` is not this slice.** It has its own slice and its own scenarios (`F2`, `F10`). Do not touch `entry/needs-design.ts`.
- **A slice the host gave no answer for refuses** (`cannot-tell`, `deliverability.ts:359`; model row `booking-rule-unknown-refuses`). Keep it. The booking check returns the same refusal, so an unknown never reads as merged.
- **The release arm is out of scope.** `bookRelease` (`:795`) and its `commitAndPush` call (`:1023`) belong to the audit slice (`bug/the-other-bookings-are-read`), which lists every caller of `commitAndPush`. Do not change them here.
- **Absent is not false; read the exit code, not the emptiness.** A plan that is not present in the booking worktree already refuses (`:352`); a plan that does not parse refuses (`:355`). Do not turn either into "no slices, deliverable".
- **The model follows the code** (`[decision-model-follows-the-code]`). This slice changes a modelled protocol, so in the same PR: remove the `booking-today-deliver-reads-checkout` row from `docs/domain/model/cfg.tsv`, or turn it into a `booking-rule-…` row if the model still needs a witness of the old behaviour; update the lines of `deliver.ts` that `docs/domain/model/cites.tsv` cites (lines 2-5, and 45 if its line moved); update `README.md` finding 1 and the rows table to say the finding is fixed and where; run `bash docs/domain/model/cite.sh` until it passes. `check.sh` needs the TLC jar (`tools/PIN.md`) and runs nowhere in CI; run it only if the jar is present, and say in the PR if you did not.

### Done when

The plan's slice line is the specification: the delivery repeats its slice check on the plan found at each cut of the booking branch, and `F1 stale clone` becomes a contract test that refuses. Each case below is a test, and each fails on the code at `2754ed2d8`:

- **Stale clone refuses.** Two clones of a sandbox origin. Clone B adds a second slice to the plan and pushes. Clone A, not pulled, runs `plot-deliver`. Assert exit 1, the refusal names the unmerged branch, and `origin`'s plan still reads `Approved` with the same bytes. Catches: a check that passes because it reads the checkout.
- **Control still delivers.** The same setup with every slice merged on the host: clone A delivers, exit 0, `origin` reads `Delivered`. Catches: a check that refuses everything.
- **Retry re-checks.** A first push attempt is rejected, a slice is added on `main` between the attempts, and the second attempt refuses. Catches: a check that runs on the first cut only, which is the shape `reapply` invites.
- **Host silence refuses.** A host that answers nothing for a slice of the booking text yields `cannot-tell`, and nothing is pushed. Catches: unknown read as merged.
- **Dry run writes nothing.** `--dry-run` from a stale clone prints its decision and leaves `origin` unchanged.

Use the sandbox helpers that exist in `test/reconcile/` and `test/e2e/helpers.ts`; `docs/domain/model/repro-booking.sh` holds the scenario to port (`f1`, lines 98-148). A new helper you write is an arrow function. These tests run the built bundles, so run `pnpm build:board` locally to test, then restore every generated path under `skills/plot/scripts/board/` before you push (`scripts/check-no-bundle-diff.sh`).

Plus: add a changeset (`'plot'` patch, the description first and the `bumps:` block last; the changelog line in the plan's `## Changelog` is the content: `plot-deliver` refuses a delivery when the plan on the default branch names a slice that has not merged, also when the caller's checkout is behind). Name the plan on a `plan:` line in the block.

For tests, run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Do not run `pnpm run test:e2e` locally.

The shell gate: `scripts/check-shell-lines.sh` refuses a pull request whose shell under `skills/` is longer than at its merge base. This slice should touch no `.sh` file under `skills/`. If it does, pay for the growth in the same change.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves), which records `→ #<number>` on this branch's line in the plan. Never run `gh pr create`, and never edit the plan's `## Slices` by hand. Push the first real commit as soon as it exists. The plan's `State:` is the approve command's to write; this slice changes no `State:` line.

### Scope guard

This branch owns:

- `packages/board/src/server/entry/deliver.ts`, and `controllers/deliverability.ts` only if the booking check needs an export from it
- a new contract test under `test/reconcile/` (name it for the delivery, for example `deliver-checks-the-booked-plan.test.ts`; `stale-booking-callers.test.ts` is a different subject, the leftover worktree, and is not this slice's file)
- `docs/domain/model/` (`cfg.tsv`, `cites.tsv`, `README.md`, and `repro-booking.sh` only to keep F1 meaningful)
- one changeset under `.changeset/`

In flight at dispatch (`git ls-remote --heads origin 'bug/*'`): `bug/bitbucket-prs-of-commit-fields`, `bug/the-board-shows-an-unpushed-plan`, `bug/the-plan-header-names-its-status`. None names `deliver.ts` or `docs/domain/model/`; re-check the list before you open the PR. The sibling slices of this plan, `bug/needs-design-decides-on-what-it-books` and `bug/the-other-bookings-are-read`, have no branch yet, and the second edits `CLAUDE.md` and adds a gate over `commitAndPush` callers: it will list `entry/deliver.ts`, so keep that call's shape.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
