## Implementation brief — a-release-row-pairs-its-own-pr (slice: Release pairing)

- **Plan (canonical):** docs/plans/2026-12-05-a-release-row-pairs-its-own-pr.md on main
- **Approved:** 2026-12-05, jwloka, plan-PR #3907 merged
- **Branch:** `bug/a-release-row-pairs-its-own-pr` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** per repo convention (Review: pr, Auto-review on)

This is the only slice of the plan. Nothing waits on it and it waits on nothing. The plan belongs to sprint `plot-runs-axsy-unattended`, so the PR targets `main` as the plan's Slices section states; read the sprint file before you pick a base.

### What to build

The board shows `RELEASE 3.18.3 · #110 · merged` for a release branch whose open PR #116 the listing did not carry. #110 merged 3.18.2 from an earlier head of the reused branch `changeset-release/<base>`. The version comes from the branch's current `package.json` (`releaseVersions`, `packages/board/src/server/fleet.ts:1428`). The PR comes from the all-states map by branch name (`known`, `fleet.ts:8318`). The two belong to different heads.

Add a domain rule `releaseRowPr` and call it in the refs loop, where `known` is read (`fleet.ts:8318-8321`). The rule pairs a release branch with a PR only where the PR's `headSha` equals the branch tip, compared with `sameCommit` (`packages/domain/src/rules/same-commit.ts`, prefix match, so a Bitbucket 12-character head matches). It answers the PR, `none`, or `unread` where the tip or the head is unknown. Put it in `packages/domain/src/rules/` as an arrow function and export it as the other rules are exported.

In the refs loop, for a `changeset-release/` branch:

- A paired merged or closed PR sets `prMerged` and `prClosed` and places the row under DONE, as today.
- `none` or `unread` gives no merged PR and no closed PR. The row is not placed under DONE, it shows no merged PR number, and it keeps `version: versions?.get(branch)` (`fleet.ts:8395`).
- A branch that is not a release branch keeps the current read of `known`. Do not touch it.
- Do not change the open-PR loop (`fleet.ts:8022-8057`). Its PR is open and its head is the tip.

Find where the branch tip is available in this loop (`tipAt` is keyed by branch and holds a time, not a sha; look for the sha the refs loop already reads, and add it to the loop's inputs only if none exists). The plan is canonical; this brief orients.

### Settled decisions — do not re-derive them

**The refs loop is the defect site, not the open-PR loop.** The open loop takes a PR that is open by construction, and its head is the tip. Only the refs loop reads a merged PR by branch name. Changing the open loop buys nothing.

**Compare heads; do not compare versions.** `releaseBranchVersion` (#3562) hides a version equal to the base's. It covers the moment after a release merges. It cannot cover a new version on the reused branch, because that version differs from the base's. A version rule is the alternative the plan rejects.

**Compare with `sameCommit`, not `===`.** Bitbucket records 12-character heads (#2112). An exact comparison reads every Bitbucket release PR as unpaired.

**`unread` is not `none`.** An absent tip or head is not evidence that no PR matches. Both answers show no merged PR, but the rule keeps them apart so a caller can say which one it had. The index never says no (CLAUDE.md, *A Decision Reads The Index*).

**The cause is inferred.** No run on this repository reproduced the row. The first test reproduces it with a stubbed listing; write that test first and watch it fail before you change `fleet.ts`.

### Done when

The plan's slice line is the specification. Two tests, both from the plan:

- A domain test for `releaseRowPr`: a merged PR whose `headSha` differs from the tip answers `none`; one whose `headSha` is the tip answers the PR; a 12-character head matches by prefix; a missing tip or head answers `unread`.
- A fleet test that fails before the fix: a refs-loop release branch at a new tip, with a merged PR from an older head, is not in the done group and shows no merged PR number. It still shows the new version. A second case, with the merged PR's head at the tip, stays in the done group.

Plus:

- `packages/board/dist/` and `skills/plot/scripts/board/` carry no generated bundle in the diff (`scripts/check-no-bundle-diff.sh`).
- A changeset for `@plot-pm/board` or `plot` (see Versioning in CLAUDE.md): description first, `bumps:` block last, `plan:` line inside the comment block.
- `node skills/plot/scripts/board/plot-local-checks.mjs`: run it before each push and run what it prints. The suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Do not run `test:e2e` locally.
- Shell gate: `scripts/check-shell-lines.sh` refuses a pull request whose shell under `skills/` is longer than at its merge base. This slice should touch no `.sh` file; if it does, remove shell elsewhere in the same change, or write the rule in the domain and ask it through a bundle. The gate counts commands, not lines, and has no override.
- Board impact: the release row's section and PR number change. Say so in the PR body (the plan's `Board impact` comment).

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh`, which records `→ #<number>` in the plan. Never run `gh pr create` and never edit the plan by hand. Push the first real commit as soon as it exists. Where a project board is configured, set the PR to "Ready" when it appears.

### Scope guard

This branch owns `packages/domain/src/rules/` (the new rule and its test), the refs loop in `packages/board/src/server/fleet.ts` and its fleet test, and one changeset. No other branch in flight holds the refs loop's release-branch read at dispatch time. Edit only the lines the slice needs; `fleet.ts` has thousands of lines, so do not rewrite neighbours into arrows (the function you write is an arrow; the ones you pass through stay).

The plan's open question `[question-proof-repository]` is a person's check after the sprint's next release. It is not this branch's work. If you find something the plan did not anticipate, report it rather than improvising outside scope.
