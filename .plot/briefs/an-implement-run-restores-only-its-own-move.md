## Implementation brief — an-implement-run-restores-only-its-own-move

- **Plan (canonical):** docs/plans/2026-12-07-an-implement-run-restores-only-its-own-move.md on main
- **Approved:** 2026-12-07, jwloka, plan-PR #3969 merged
- **Branch:** `bug/an-implement-run-restores-only-its-own-move` (base: `main`)
- **Ends as:** one PR to main
- **Review of the code:** PR review through the `plot/review` channel (plan `Review: pr`)

This is the only slice of the plan. Nothing waits on it and it waits on nothing.

### What to build

Two board implement or brief runs for different plans can share the main checkout, and the end-of-run restore in `startImplement` is unconditional. Measured sequence (issue #2539): run A starts on `main` and its agent moves the checkout to `bug/a`. Run B starts and records `bug/a` as its `startedOn`. A ends and checks out `main` under B's agent. B ends and checks out `bug/a`. The checkout ends on a slice branch and blocks the next `git merge --ff-only origin/main`. A failed restore also prints to stderr only, never to the implement log the board shows.

Build in two parts:

1. **`checkoutRestore`** in `packages/domain/src/rules/checkout-restore.ts`. An arrow function with a TSDoc block that states behaviour only. Input `{ startedOn, overlappedAtStart, endedOn, defaultBranch, siblingLive }`, answer `{ kind: 'restore', to } | { kind: 'keep', reason }`. Evaluate in this order:
   - `siblingLive` keeps with `another-run`.
   - The target is `defaultBranch` where `overlappedAtStart`, otherwise `startedOn`.
   - An empty target (detached HEAD at start, or an unread default branch) keeps with `detached`.
   - `endedOn` equal to the target keeps with `unchanged`.
   - Anything else restores to the target.
2. **Wiring in `packages/fleet/src/shared/implement-run.ts`.** Add `liveCheckoutRuns(repoRoot, exceptSlug)`: list the implement locks beside `implementStatePath(mainCheckout(repoRoot), …)` and count those whose holder reads live through the existing lock reader (`heldImplementLock` / `implementLockHeld`), implement and brief roles alike. `startImplement` reads it once at start (`overlappedAtStart`, next to `startedOn` at about `:655`) and once in the end callback (`siblingLive`), reads `endedOn` with `checkedOutBranch`, and replaces the unconditional `restoreCheckedOutBranch` call (about `:694`) with the rule's answer. The end callback appends one line to the implement log: `checkout: found <endedOn>, restored <to>`, `checkout: found <endedOn>, kept (<reason>)`, or `checkout: could not restore <to>: <git's reason>`. `restoreCheckedOutBranch` must return git's refusal so the log line can carry it.

The brief run (`askForBrief`, `packages/fleet/src/shared/brief-ask.ts`) restores nothing today and gains no restore here. It counts as a sibling only.

### Decisions the plan settles — do not re-derive them

- **The lock is per slug and cannot serialise this.** `implementLockPath` keys on the slug, and the brief run takes the same per-slug lock, so runs for two plans share the checkout. A per-checkout lock is not the fix: the runs are meant to overlap, and only the restore must not.
- **The run that ends last decides.** A run that ends while a sibling is live keeps (`another-run`). Restoring from the first end is the measured defect.
- **A run that started while another was live restores to the default branch, never to its own `startedOn`.** Its `startedOn` may be the sibling's move (`bug/a` in the sequence above), which is the exact wrong target.
- **Left as it is on purpose (`[question-operator-switch]`).** A person who switches the checkout's branch mid-run with no sibling is still moved back to `startedOn`. The run cannot tell an agent's move from a person's. Do not add detection.
- **Liveness reads through the existing lock reader.** Do not read pids from lock text by hand: the reader already handles pid reuse (`IMPLEMENT_LOCK_SKEW_MS`) and a stale record.
- **Absent is not live.** An unreadable lock directory or an unreadable lock counts as no sibling for the count, but an unread default branch keeps (`detached`) rather than restoring to an empty target.
- **Domain style.** `packages/domain/**` uses arrow functions and factual TSDoc (no history in the comment). A new helper you write in `implement-run.ts` or a test is an arrow too; leave the existing declarations alone.

### Done when

The plan has no `## Done when` list; its slice `tests:` annotation is the specification. Tests that fail before the fix:

- `packages/fleet/test/unit/implement-checkout-restore.test.ts` (extend the existing file, which already runs real `git checkout` in a temp repo): run A for slug a ends while a live implement lock for slug b holds the same checkout, and the checkout stays on `bug/a`. This catches the unconditional restore. Run B, started while A's lock was live, ends alone on `bug/a` and the checkout is restored to `main`. This catches a restore to the sibling's move. The implement log names the found and restored branches, and a refused restore names git's reason in the log. This catches the stderr-only report.
- `packages/domain/test/checkout-restore.test.ts`: `siblingLive` keeps `another-run`; `overlappedAtStart` targets the default branch; an empty target keeps `detached`; `endedOn` equal to the target keeps `unchanged`. Add the order case: `siblingLive` with `overlappedAtStart` still keeps.

Plus these gates:

- Docs: correct `skills/plot-implement/SKILL.md:143-152` (the restore gains the sibling and overlap conditions) and the doc comment on `restoreCheckedOutBranch` (`implement-run.ts:525-543`).
- Export the rule from the domain package the way sibling rules are exported, and run `pnpm --filter @plot-pm/domain exec tsc --noEmit -p .`.
- Add a changeset (`'plot'` package) with the description first and the `bumps:` block last; it may name the plan on a `plan:` line inside that block. Use the plan's `## Changelog` line as the description. Run `./scripts/check-changeset-packages.sh`.
- Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` key run in CI, and a failure there comes back as a correction. Do not run `test:e2e` locally.
- `scripts/check-shell-lines.sh` refuses a PR whose shell under `skills/` is longer than at its merge base. This slice should touch no `.sh` file. Keep the rule in the domain.
- The PR must carry no generated bundle (`scripts/check-no-bundle-diff.sh`).

### Bookkeeping

Open the PR with `../plot/scripts/plot-open-pr.sh` (use `--draft` while the work moves). It records `→ #<number>` in the plan. Never run `gh pr create` and never edit the plan by hand. Push the first real commit as soon as it exists.

### Scope guard

This branch owns `packages/domain/src/rules/checkout-restore.ts`, its domain export and test, `packages/fleet/src/shared/implement-run.ts`, `packages/fleet/test/unit/implement-checkout-restore.test.ts`, `skills/plot-implement/SKILL.md` (lines 143-152 only), and the changeset. It does not touch `brief-ask.ts` beyond reading it. Do not touch the other LOW findings of #2539; they stay on the issue. Other slices in flight in sprint `plot-proves-axsy-unattended` may edit `implement-run.ts`; rebase rather than resolve by hand, and report a collision rather than widening scope.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
