## Implementation brief — adopt-formal-models (slice: Needs-design decides on what it books)

- **Plan (canonical):** `docs/plans/2026-12-19-adopt-formal-models.md` on `main`
- **Approved:** 2026-12-19, jwloka, plan-PR #4304 merged
- **Branch:** `bug/needs-design-decides-on-what-it-books` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** the `plot/review` gate (`Review: pr`)

This slice is second in `## Slices`. The slice above it, `bug/the-delivery-checks-the-plan-it-books`, merged (PR #4324) and fixed the same shape in `entry/deliver.ts`; read commit `b323a2ebe` first, it is the pattern. The slice below it, `bug/the-other-bookings-are-read`, lists every caller of `commitAndPush` and will name `entry/needs-design.ts`: keep the shape of that call.

### What to build

`needs-design` decides on one copy of the plan and writes onto another. `perform` (`packages/board/src/server/entry/needs-design.ts`) reads the plan from the caller's checkout (`:329`-`:339`) and asks `planNeedsDesign` once (`:435`). It then cuts a booking branch at `origin/<default>` (`:471`) and replays the decided writes onto whatever text is there (`:478`, and again on every retry through `reapply`). `writePlan` (`:228`) checks only that the result parses as `design` (`:247`); `withPhase` overwrites any `State:` value (`:203`).

The observed failures (`bash docs/domain/model/repro-booking.sh`, findings 2 and 10; a checkout one commit behind is enough, no race):

- **F2.** Clone B moves the Draft plan to Approved (or Delivered) on `main`. Clone A, not pulled, still reads Draft and runs `plot-needs-design`. It exits 0 and `origin` now reads `Design` over an Approved or a Delivered plan. With clone A pulled (`F2 control`) the same command refuses with exit 1 and `origin` is unchanged.
- **F10.** Clone B writes a `## Spec` section on `main` and the plan stays Draft. Clone A's copy has no Spec, so the decided writes contain "set the Spec section to the placeholder" (`packages/domain/src/workflows/needs-design.ts:234`). The move itself is a legal Draft to Design, so nothing looks wrong, and `origin`'s Spec is replaced by `_To be filled in during Design._`. With clone A pulled (`F10 control`) the move lands and the Spec stays.

Fix: the decision runs again on the plan text found at each cut of the booking branch. Only a Draft plan moves; the placeholder goes in only where that text has an empty Spec. The first cut and every `reapply` take the same path, so a plan edited on `main` between two attempts is judged again. The decision before the cut (`:435`) stays as the cheap early refusal and for `--dry-run`-style reporting; it is no longer the one that decides what is written.

Mechanics you will meet:

- Only the `booking` target is exposed. It is the branch of `perform` after `:470`: `Review: in-session` or `ballot` with `Impl` not `same-branch` (`NeedsDesignTarget`, `domain/workflows/needs-design.ts`). Both sandbox scenarios use `Review: in-session`. `bookOnPlanPr` already refuses where `origin/<head>` moved since the read (`:525`), and `caller-checkout` writes the operator's own checkout on purpose. Do not widen the change to either; say in the PR why they are not exposed.
- `planNeedsDesign` takes readings as values (`NeedsDesignReadings`): `phase`, `parsed`, `spec` (`specOf(text)`), `review`, `impl`, `file`, `pr`. For the re-decision, build the readings from the booking worktree's text (parse it the way `readPlanAt` does, through a scratch file) and keep the `review`, `impl` and `pr` readings of the first decision; re-ask `planNeedsDesign` and apply its `writes` with `applyPlanWrites`. `writePlan` takes the writes as an argument, so `reapply` passes the fresh ones. The domain stays synchronous; the entry reads.
- `who` and `today` come from the first decision. Do not re-read `git config` per cut.
- A refusal inside `reapply` must leave nothing pushed and nothing booked: `commitAndPush` calls `reapply` before staging, and `perform`'s `finally` removes the booking worktree and its branch. Check that a refusal thrown from the first cut and one thrown from a retry both end with `origin` byte-identical. `Refused` is the entry's existing refusal type.
- `writePlan` records the state receipt (`recordStateReceipt`, `:252`) after the write. A refused re-decision must not reach it: the gate reads the receipt as proof that a command moved the state.

The plan is canonical; this is orientation.

### Settled decisions — do not re-derive

- **One rule: a booking decides on the text it writes onto** (`[decision-book-on-the-text-written-onto]`). `approve` already does this (`entry/approve.ts:662`, `:680`), and the delivery does since #4324. The model's target is `DesignWrite = "redecide"`, and `booking-target` passes with it (49 652 states, no violation). The alternative, fetching and fast-forwarding the caller's checkout before the decision, was rejected: it mutates a checkout the command never opened for writing, and a plan edit that lands between the read and the push is still missed. Judging the text that is written closes both.
- **A second `plot-needs-design` over a plan already in Design now refuses `state-wrong`, because only a Draft plan moves.** Today the replay writes `Design` over `Design` and the ladder answers "nothing to commit — already in Design" with exit 0 only when the bytes match. Decide it by the rule, not by the old message: the re-decision refuses a non-Draft plan, name the state in the refusal, and keep the `nothing to commit` path only where the text on `main` is already exactly what this run would write (a retry whose first push landed). Say which of the two you found in the PR.
- **Absent is not false; read the exit code, not the emptiness.** A plan file that is not present in the booking worktree already refuses (`:236`); a plan that does not parse refuses. Do not turn either into "empty Spec, so write the placeholder". An unreadable Spec reading is not an empty one.
- **The `approve` readings beyond the phase are not this slice.** `[question-approve-readings]` and `bug/the-other-bookings-are-read` own them.
- **The model follows the code** (`[decision-model-follows-the-code]`). In the same PR: remove the rows `booking-today-design-replays` and `booking-today-design-replays-race` from `docs/domain/model/cfg.tsv`, or turn one into a `booking-rule-…` row if the model still needs a witness of the old behaviour (`booking-rule-approve-redecides` is the shape: a rule with its pre-fix line switched back, expected `caught`). `booking-today` sets `DesignWrite = "replay"` as well as `DeliverCheck = "checkout"`: read what slice 1 left in that row before you touch it. Update the lines of `needs-design.ts` that `docs/domain/model/cites.tsv` cites (435, 471, 478, 203, 247) and `domain/workflows/needs-design.ts:234`; update `README.md` findings 2 and 10 and the rows table to say fixed and where; run `bash docs/domain/model/cite.sh` until it passes. `check.sh` needs the TLC jar (`tools/PIN.md`) and runs in no CI job; run it only if the jar is present, and say in the PR if you did not.

### Done when

The plan's slice line is the specification: `needs-design` re-runs its decision on the plan found at each cut: only Draft moves, and a written Spec stays; the `F2` and `F10` stale scenarios become contract tests that refuse or keep. Each case below is a test, and each fails on the code at `origin/main` today:

- **F2 stale, Approved: refuses.** Two clones of a sandbox origin, `Review: in-session`. Clone B moves the plan to Approved on `main` and pushes. Clone A, not pulled, runs `plot-needs-design`. Assert exit 1, the refusal names the state, and `origin`'s plan has the same bytes. Catches: a decision that reads the checkout.
- **F2 stale, Delivered: refuses.** The same with the plan moved to Delivered and its file in `delivered/`. Catches: a rule that refuses only Approved.
- **F10 stale, Spec kept.** Clone B adds a written `## Spec` to the Draft plan. Clone A runs the command. Assert exit 0, `origin` reads `Design`, and the Spec body is B's text, byte for byte. Catches: a fix that refuses the legal move, or one that still writes the placeholder.
- **Control, current clone.** Clone A pulled: a Draft plan with no Spec moves to Design and gets the placeholder, exit 0. Catches: a rule that refuses everything or never writes the placeholder.
- **Retry re-decides.** A first push is rejected (a `pre-receive` hook, as `test/reconcile/needs-design-entry.test.ts` does), a plan edit moves the plan to Approved on `main` between the attempts, and the second attempt refuses, leaving no booking branch behind. Catches: a decision on the first cut only, which is the shape `reapply` invites.
- **Retry keeps a Spec written between attempts.** Same hook, but the edit between attempts is a Spec. Assert the Spec survives. Catches: the placeholder written on the retry from the first decision's writes.

Use the sandbox helpers that exist in `test/reconcile/` (`needs-design-entry.test.ts`, `deliver-checks-the-booked-plan.test.ts` for the two-clone setup, `approve-sandbox.ts`); `docs/domain/model/repro-booking.sh` holds the scenarios to port (`f2`, lines 177-211; `f10`, lines 218-241). A new helper you write is an arrow function. These tests run the built bundle, so run `pnpm build:board` locally to test, then restore every generated path under `skills/plot/scripts/board/` before you push (`scripts/check-no-bundle-diff.sh`).

Plus: add a changeset (`'plot'` patch, description first, `bumps:` block last; the plan's `## Changelog` line is the content: `plot-needs-design` moves only a Draft plan to Design, and leaves a written Spec section as it is, also when the caller's checkout is behind). Name the plan on a `plan:` line in the block; `.changeset/the-delivery-checks-the-plan-it-books.md` is the shape.

For tests, run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Do not run `pnpm run test:e2e` locally.

The shell gate: `scripts/check-shell-lines.sh` refuses a pull request whose shell under `skills/` is longer than at its merge base. This slice should touch no `.sh` file under `skills/`. If it does, pay for the growth in the same change: remove shell elsewhere, or write the rule in the domain and ask it through a bundle. The gate counts commands, not lines, and has no override.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves), which records `→ #<number>` on this branch's line in the plan. Never run `gh pr create`, and never edit the plan's `## Slices` by hand. Push the first real commit as soon as it exists. This slice changes no `State:` line.

### Scope guard

This branch owns:

- `packages/board/src/server/entry/needs-design.ts`, and `packages/domain/src/workflows/needs-design.ts` only if the re-decision needs an export from it (a new export, no change to `planNeedsDesign`'s refusals)
- a new contract test under `test/reconcile/` named for the subject, for example `needs-design-decides-on-the-booked-plan.test.ts`; `needs-design-entry.test.ts` stays as it is unless a case there pins the old replay
- `docs/domain/model/` (`cfg.tsv`, `cites.tsv`, `README.md`, and `repro-booking.sh` only to keep F2 and F10 meaningful)
- one changeset under `.changeset/`

Do not touch `entry/deliver.ts` or `entry/ladder.ts`; change neither the signature nor the retry behaviour of `commitAndPush` or `cutBooking`. In flight at dispatch (`git ls-remote --heads origin 'bug/*'`): `bug/bitbucket-prs-of-commit-fields`, which names none of these files. `bug/the-other-bookings-are-read` has no branch yet; re-check the list before you open the PR.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
