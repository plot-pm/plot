## Implementation brief — the-bitbucket-release-chain-seeds-no-update-time (slice: First hop)

- **Plan (canonical):** `docs/plans/2026-12-04-the-bitbucket-release-chain-seeds-no-update-time.md` on `main`
- **Approved:** 2026-12-04, jwloka, plan-PR #3881 merged
- **Branch:** `bug/the-bitbucket-first-hop-seeds-no-update-time` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** per repo convention (PR review through the review channel; issue #2687)

One slice, no `waits:` line, nothing above or below it.

### What to build

On Bitbucket, the plan PR's merge time is `pr.updated_on`, and `updated_on` moves after the merge. `walkReleaseChain` (`packages/board/src/server/entry/release-chain-walk.ts`, `:78`) seeds the first hop with `planCommit: { commit, mergedAt: input.mergedAt, ... }`. `pickReleaseHop` (`packages/domain/src/rules/release-chain.ts:155-160`) keeps only candidates with `timeOf(c.mergedAt) >= after`. The walk runs only when the plan's merge commit is missing from the clone, so every first-hop candidate has unknown containment and the time alone decides. A later comment on the merged plan PR moves `updated_on` past the true carrier's merge time. The carrier drops out, and the hop reads `dead-end`, or an honest `ambiguous` reads as a wrong `shipped <tag>`.

The change: where `ports.host.backend()` answers `bitbucket`, seed the first hop's `mergedAt` with `''`. The walk already calls `ports.host.backend()` in `subjectReadingOf` (`:61-70`), and `backend` is already in `ResolvePorts`' `host` pick (`:37`). On GitHub, keep the real `merged_at`. The plan is canonical; this is orientation.

### Decisions the plan settles — do not re-derive them

- **Seed `''` on Bitbucket; do not seed a better time.** Bitbucket gives no merge time. Every arm of `plot-host.sh` reads `.updated_on` (`:4110`, `:4610` "The endpoint has no `merged_on`", `:4744`), and `BB_LIST_FIELDS` (`:1242`) asks for no merge-commit date. There is no source for a correct value, so no value is the honest seed.
- **Change the walk, not the reading.** `bitbucket-pr-reading.ts:100` (`mergedAt: ... pr.updated_on`, from #2686) and its note at `:59-64` stay. Other consumers read that field. The walk is the one place where a wrong floor drops a true candidate.
- **Hops 2 and later are unchanged** (`[question-later-hops]`, recommended: no). With no time at all, every later hop with two candidates refuses as `ambiguous`. The `updated_on` ceiling is documented in `pickReleaseHop`, and #2687 names only the first hop. Do not widen the slice.
- **Absent is not false.** An empty `mergedAt` means "no floor", not "merged before everything". Check that `timeOf('')` in `pickReleaseHop` yields "no filter" and not a `NaN` comparison that drops every candidate. Read it before relying on it.
- **A backend read that fails keeps the real time.** The seed is `''` only where the answer is `ok` and `bitbucket`; an unread backend is not evidence of Bitbucket.

### Done when

The plan's `## Done when` / slice test note is the specification. Board unit tests in `packages/board/test/unit/release-chain.test.ts` that fail before the fix:

- `prSource` Bitbucket, the plan PR's `mergedAt` later than the one unknown-containment candidate's: the hop resolves. It fails before the fix because the candidate falls below the floor and the walk reads `dead-end`.
- The same with two such candidates: the hop refuses `ambiguous`. It catches a fix that picks one by time.
- A GitHub plan PR keeps its `merged_at` floor and still filters an earlier candidate. It catches a fix that drops the floor on every backend.

Run each new test red against the unfixed code first.

Plus: the changeset (`.changeset/*.md`, package `@plot-pm/board`, description first and the `bumps:` block last, `plan:` line inside the comment block). The board artifact is generated: commit no bundle diff (`scripts/check-no-bundle-diff.sh`). Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` key run in CI, and a failure there comes back as a correction. Run no full suite, and not `test:e2e`.

The slice touches no `.sh` file, so `scripts/check-shell-lines.sh` has nothing to count. Any `.sh` growth is paid for in the same change.

New functions are arrows.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves). It records `→ #<number>` in the plan. Never edit the plan by hand and never run `gh pr create`. Push the first real commit as soon as it exists.

### Scope guard

Owned: `packages/board/src/server/entry/release-chain-walk.ts`, `packages/board/test/unit/release-chain.test.ts`, one changeset. Read-only: `packages/domain/src/rules/release-chain.ts`, `bitbucket-pr-reading.ts`, `plot-host.sh`. Other branches in flight under `bug/*` on origin at dispatch: `a-failed-run-names-its-cause` and three `main-repair-*`; none names these files. The LOW findings on #2687 (comments, test names, the paging loop's cap) stay on the issue.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
