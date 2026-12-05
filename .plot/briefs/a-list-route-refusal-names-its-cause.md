## Implementation brief — an-approve-refusal-names-the-host-cause (slice: Unnamed cause)

- **Plan (canonical):** docs/plans/2026-12-05-an-approve-refusal-names-the-host-cause.md on main
- **Approved:** 2026-12-05, jwloka, plan-PR #3907 merged
- **Branch:** `bug/a-list-route-refusal-names-its-cause` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** `Review: pr` — per repo convention
- **Order:** this slice is second. `bug/an-approve-refusal-reads-the-composed-host` (#3915) comes first and makes the host's reason readable through `lastRefusal`; this slice's `host-unaskable` text prints that reason. The two touch different functions and can merge in either order, but the reason is empty until #3915 lands.

### What to build

Issue #3679. After a plan PR merges, `plot-approve` can fail with `pr-merge-unnamed` via the list route. Today `refusalText` (`packages/board/src/server/entry/approve.ts`, ~line 518) always says "the host could only search its newest 100 merged PRs" and asks for a host credential. That text names one cause for three.

- **Bitbucket HTTP 202 or 404.** `bitbucketPrsOfCommit` (`packages/domain/src/adapters/host/prs-of-commit.ts`, ~lines 179-180) answers `unaskable` while `BB_EMAIL` and `BB_TOKEN` are set, so a credential is present and the advice is wrong. On a Bitbucket code repository, the 202 case is the first approve a person runs after a plan PR merges.
- **Found, then disagreed.** `planPrOf` (`packages/domain/src/rules/plan-pr.ts`, ~lines 360-364) returns the same `unnamed` value where the listing found the PR and the confirm read disagreed.
- **Not in the newest 100.** The only case today's text describes.

Build:

- `PlanPrUnnamed` (`plan-pr.ts`, ~line 134) gains `cause`: `host-unaskable` with the host's reason, `not-in-listing`, or `confirm-disagreed` with what the confirm read answered (its state and merge commit). The `via: 'commit'` arm keeps its text and carries no new cause unless the types force one.
- The `commit` ask in `choosePlanPr` (`packages/board/src/server/entry/open-prs.ts`, ~line 232) sets `byCommit: 'unaskable'` and discards why. `readings` must carry the host's reason from that call (read `ctx.host.lastRefusal()` right after the `prsOfCommit` call, while it still belongs to that call) so `planPrOf` can put it in `host-unaskable`. Add it to `PlanPrReadings` as data. Never read a host from inside the rule.
- `unnamedMerge` (`approve.ts` ~lines 473, 993, 1087, and `packages/domain/src/workflows/approve.ts` ~line 147) carries the cause to `refusalText`. Both declarations must match.
- `refusalText` gives each cause its own text. It asks for a host credential only for `host-unaskable` where the host's reason says no credential is set. A 202 prints the indexing reason and says a later run answers.
- `skills/plot-approve/SKILL.md` says that `unaskable` can also mean Bitbucket is indexing the commit, and that a later run answers. Update its Model Guidance table only if a step changes.

The plan is canonical; this is orientation.

### Settled decisions — do not re-derive

- **The cause lives on `PlanPrUnnamed`, not in a string.** The alternative is to build the sentence in `planPrOf`. Rejected: the rule returns data and `refusalText` owns wording, the split the repo already uses for every other refusal. Each cause is a tag plus its facts.
- **`host-unaskable` carries the host's reason, so slice 1 is a precondition for useful text, not for correctness.** With no reason (empty or absent), print the generic sentence for that cause. Absent is not false: decide from the reason value, not from whether a string is empty.
- **`not-in-listing` keeps today's text.** A PR absent from the newest 100 merged PRs is the case the current wording describes correctly. A test must show it unchanged. This catches an implementation that rewrites all three causes and loses the one that was right.
- **The credential advice depends on the reason, not on the cause tag.** The 202 and 404 answers arise with a credential set, so advice keyed to `host-unaskable` alone reproduces the defect. Key it on the host saying no credential is set.
- **Out of scope:** `approveHostOf`, `readPlanPr`, `hostSaid` and `needs-design.ts` belong to slice 1. Do not touch them. If `approve.ts` conflicts with #3915, the two edits are in different functions.

### Done when

The plan's slice test line is the specification:

- `rules-plan-pr.test.ts` gives each cause: `byCommit: 'unaskable'` with a reason gives `host-unaskable` carrying it; a listing without the head gives `not-in-listing`; a confirm naming another merge commit gives `confirm-disagreed` with that commit. The third catches an implementation that folds the confirm arm into `not-in-listing`.
- Approve refusal tests (`approve.test.ts` or `approve-route.test.ts`): a Bitbucket HTTP 202 reading prints the indexing reason and no credential advice; a confirm read naming another merge commit prints the disagreement; a PR absent from the newest 100 prints today's text. The first catches advice keyed on the tag alone.

Plus: a changeset with the description first and the `bumps:` block last (package `plot` or `@plot-pm/board`; `bumps:` names `plot-approve` as a skill bump because `SKILL.md` changes). No bundle in the diff (`scripts/check-no-bundle-diff.sh`). Write new functions and test helpers as arrows. `PlanPrUnnamed` is in `packages/domain`, so keep the domain's purity rule: `zod` only outside `adapters/`. Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints; the suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Run no full suite and no `test:e2e`. This slice touches no `.sh` file, so `scripts/check-shell-lines.sh` is not at stake.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves). It records `→ #<number>` in the plan. Never run `gh pr create` and never edit the plan by hand. Push the first real commit as soon as it exists.

### Scope guard

This branch owns `packages/domain/src/rules/plan-pr.ts`, `refusalText` and the `unnamedMerge` carriers in `packages/board/src/server/entry/approve.ts`, the `commit` ask in `packages/board/src/server/entry/open-prs.ts`, `packages/domain/src/workflows/approve.ts` (the `unnamedMerge` type only), `skills/plot-approve/SKILL.md`, their tests, and one changeset. `bug/an-approve-refusal-reads-the-composed-host` (#3915) owns `approveHostOf`, `readPlanPr`, `hostSaid` and `needs-design.ts`.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
