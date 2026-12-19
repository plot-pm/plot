## Implementation brief — pr-merged-reads-only-the-asked-branch

- **Plan (canonical):** `docs/plans/2026-12-19-pr-merged-reads-only-the-asked-branch.md` on `main`
- **Approved:** 2026-12-19, jwloka, plan-PR #4311 merged
- **Branch:** `bug/pr-merged-reads-only-the-asked-branch` (base: `main`)
- **Ends as:** one PR to `main`, opened with `skills/plot/scripts/plot-open-pr.sh`
- **Review of the code:** per repo convention — the PR is reviewed as code; CI is the authority for e2e

One slice, one branch. Nothing waits on it and it waits on nothing.

### What to build

`plot-host.sh pr-merged branch/that-never-existed-xyz` took 41.3 s and printed `merged`, twice (measured 2026-12-19 on `origin/main` at `32d2ce03b`). `ports-real-state.test.ts` › *answers the merged question with three values* therefore fails at vitest's 5000 ms default whenever `vitest related` selects it for a change to a pure rule such as `src/rules/merge-subject.ts` (issue #4241). A branch that never existed read `merged`, and `pr-merged` is the reading CLAUDE.md names for destructive decisions.

The cause is not load. GitHub's REST `head=<owner>:<branch>` filter returned 100 rows for `branch/that-never-existed-xyz`, `branch/foo`, `branch` and `branch-zz/a`, and 0 rows for `zz/…`, `feature/…`, `bug/…`, `docs/…`, `idea/…`, `infra/…`, `sprint/…`, `changeset-release/…`, `branchx/zz` and `mybranch/zz`. `gh_pr_list_routed` (`skills/plot/scripts/plot-host.sh`, near `:2187`) appends `&head=` from `head_args[1]` and keeps every returned row. Its page loop continues while a page is full, so an ignored filter walks every PR of the repository (about 43 pages). `gh_head_prs` asks it with `limit=100000`. Four operations read that listing: `pr-merged`, `pr-merge-commit`, `pr-merge-dest` and `pr-merged-heads`. Each answers about other branches when the filter is ignored.

Change two things:

1. In `gh_pr_list_routed`, where `head_args` names one branch, keep only rows whose `.head.ref` equals that branch. If a page holds a row with another head, stop paging and fail the listing with a message that names the branch and the ignored filter. Update the function's header comment: the row's head decides, and an ignored filter fails the question.
2. In `packages/domain/test/ports-real-state.test.ts`, change `prMerged('branch/that-never-existed-xyz')` (line 334) to `prMerged('feature/that-never-existed-xyz')`. Where the host answered, assert the value is not `merged`. Pass `30_000` as the timeout of the two host-calling tests, *answers the merged question with three values* (`:330`) and *answers for its own limit* (`:350`).

### Decisions the plan settles — do not re-derive them

- **The row's own head decides; the host filter is a prefilter.** The alternative, trusting the filter, is the defect. Do not add a client-side filter that silently drops other heads and answers from the rest: a page that mixes the asked head with another head must fail, not answer from the asked row. A partly ignored filter is not a trustworthy listing.
- **Failure, not a GraphQL fallback.** `pr-merged` then answers `unknown` through `miss_or_unknown`, because the message is not a lookup miss. The other three operations exit 3. A destructive caller keeps what it would have deleted, and the call costs one page instead of 43. A GraphQL fallback adds a second transport to the REST-only `pr-merged` family (`gh_route`, `:2100-2104`) and a GraphQL call that a rate-limited budget refuses. No measured Plot prefix triggers the ignored filter, so `unknown` costs nothing in practice. This is `[question-graphql-fallback]`; the recommendation is the plan's default.
- **The test stays in the related set.** The issue offers a place outside the related set. Moving the test hides an adapter regression from the local check of an adapter change. One bounded host call keeps it in.
- **The timeout covers one host call.** One `pr-merged` call measured 0.45 s. 30 s covers one call at load and still fails a call that pages a repository. Do not raise it further, and do not set a `testTimeout` in the vitest config (none exists).
- **`trees.forBranch` at `:247` keeps its name.** It reads no host.
- **Bitbucket is out of scope unless a probe shows the need.** `bb_branch_query` filters by `q=source.branch.name`, and #4241 measured GitHub only. Add the same head check to the Bitbucket arm only if a fixture or a probe shows its filter can return another branch (`[question-bitbucket]`). Otherwise leave it and say so in the PR.
- **Carried rules.** Absent is not false: `unknown` is a third answer and never reads as `not-merged`. Read the exit code, not the emptiness of stdout. `pr-merged` reads `mergedAt`, never ancestry. The host adapter `plot-host.sh` stays the one place that calls `gh`.

### Done when

The plan has no `## Done when` section. Its `## Changelog` and the slice's `tests:` comment are the specification, and the `tests:` comment names what must fail before the change. Add to `test/reconcile/host-pr-list-rest.test.ts`, using a stubbed `gh api`:

- A stub that ignores `head=` and returns a full page of rows with other heads makes `pr-merged <branch>` print `unknown` after one page. It fails before the change: it prints `merged` after paging every stubbed page. Assert the stub saw one page, not only the answer, because the page count is what the 42 s measures.
- The same stub makes `pr-merged-heads` and `pr-merge-commit` exit 3. It fails before the change: they print the other branches' heads and sha.
- A stub that honours `head=` and returns the asked branch's merged row still prints `merged` with one page. It guards against a check that refuses everything.
- A stub page that mixes the asked head with another head fails rather than answering from the asked row.
- `ports-real-state.test.ts`: the merged question for a never-existing branch is not `merged` where the host answers, and completes inside 30 s.

Plus: `scripts/check-shell-lines.sh` refuses a pull request whose shell under `skills/` is longer than at its merge base, and this slice adds lines to `plot-host.sh`. Remove an equal number of shell lines elsewhere in the same change, or write the rule in the domain and ask it through a bundle. The gate counts commands, not lines: joining statements with `;` or `&&`, or folding `fi` or `done` onto the previous line, is not a payment. It stores no number and has no override.

Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Do not run `pnpm run test:e2e` locally and list no full suite. Add a changeset if the local checks name one: description first, `bumps:` block last, and run `./scripts/check-changeset-packages.sh`.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves). It records `→ #<number>` in the plan; never edit the plan by hand and never run `gh pr create`. Push the first real commit as soon as it exists.

### Scope guard

This branch owns the `gh_pr_list_routed` header comment and body in `skills/plot/scripts/plot-host.sh`, `test/reconcile/host-pr-list-rest.test.ts`, `packages/domain/test/ports-real-state.test.ts`, and the lines removed elsewhere to pay the shell ratchet. No open PR touches those files, checked at dispatch on 2026-12-19. Leave the Bitbucket arms, `gh_route`, and `gh_head_prs`'s signature alone. If you find something the plan did not anticipate, report it rather than improvising outside scope.
