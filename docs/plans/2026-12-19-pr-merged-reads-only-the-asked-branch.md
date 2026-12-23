# pr-merged reads only the asked branch

> `ports-real-state.test.ts` times out at 5 s in the related set of a changed rule because its branch name `branch/that-never-existed-xyz` makes GitHub's REST `head=` filter return every PR of the repository: `gh_head_prs` then pages all of them (42 s) and `pr-merged` answers `merged` for a branch that never existed; the REST listing keeps only rows whose head is the asked branch and refuses a page that holds another head, and the test asks a name the filter honours under a timeout that covers one host call.

## Status

- **State:** Released
- **Type:** bug
- **Sprint:** one-person-one-agent-path
- **Issue:** #4241
- **Assignee:** jwloka
- **Review:** pr
- **Impl:** own branches
- **Approved:** 2026-12-19, jwloka, plan-PR #4311 merged
- **Started:** 2026-12-19, Jan Wloka, `bug/pr-merged-reads-only-the-asked-branch`
- **Delivered:** 2026-12-19
- **Released:** 2026-12-21, v3.2.0

## Changelog

- `plot-host.sh`'s REST PR listing keeps only the rows whose head is the asked branch when it asks for one branch. A page that holds a row with another head ends the listing as a failed question, so `pr-merged` answers `unknown` and `pr-merge-commit`, `pr-merge-dest` and `pr-merged-heads` exit 3, never an answer about another branch.
- `ports-real-state.test.ts` asks `prMerged` for a branch name the host's filter honours, asserts that a never-existing branch never reads `merged`, and gives its two host-calling tests a 30 s timeout.

<!-- Board impact: none on the plan format, the template, the helper scripts' interfaces or the `docs/plans` layout. The board reads `pr-merged` through the same adapter; a branch whose name the host's filter ignores reads `unknown` instead of `merged`. -->

## Motivation

Issue #4241 reports that `packages/domain/test/ports-real-state.test.ts` › *Host reads the git host* › *answers the merged question with three values* times out under vitest's default 5000 ms when `vitest related` selects it for a change to a pure rule such as `src/rules/merge-subject.ts`. The issue reads the cause as load (load average 14) and asks for a longer timeout or a place outside the related set.

Verified on `origin/main` at `32d2ce03b` on 2026-12-19, at load average 3.9:

- **The timeout reproduces.** `vitest related --run src/rules/merge-subject.ts` in `packages/domain` fails the test at 5003 ms. The test is now at `ports-real-state.test.ts:330`, and the call at `:334`. The vitest config sets no `testTimeout`.
- **The call takes 42 s, not just over 5 s.** `plot-host.sh pr-merged branch/that-never-existed-xyz` took 41.3 s and printed `merged`, twice. `pr-merged feature/that-never-existed-xyz` took 0.48 s and printed `not-merged`; `pr-merged infra/the-fleet-keys-stay-in-the-config`, a merged branch with no remote ref, took 0.45 s and printed `merged`.
- **GitHub ignores `head=` for some names.** `GET repos/plot-pm/plot/pulls?state=all&per_page=100&head=plot-pm:<name>` returned 100 rows for `branch/that-never-existed-xyz`, `branch/foo`, `branch` and `branch-zz/a`, and 0 rows for `zz/…`, `feature/…`, `bug/…`, `docs/…`, `idea/…`, `infra/…`, `sprint/…`, `changeset-release/…`, `branchx/zz` and `mybranch/zz`. The plan records the measured names and does not claim the rule GitHub applies.
- **The listing trusts the filter.** `gh_pr_list_routed` (`skills/plot/scripts/plot-host.sh:2187`) appends `&head=<owner>:<branch>` (`:2196`) and keeps every returned row; its page loop continues while a page is full (`:2197`), so an ignored filter walks every PR of the repository (about 43 pages here). `gh_head_prs` (`:2207`) asks it with `limit=100000`.
- **Four operations read that listing.** `pr-merged` (`:3135`) answers `merged` where any row carries `mergedAt`; `pr-merge-commit` and `pr-merge-dest` (`:3195`) read the first or every merged row; `pr-merged-heads` (`:3235`) prints every merged head sha. Each therefore answers about other branches for a name the filter ignores. CLAUDE.md, "One Answer To Did This Land", names `pr-merged` as the reading for destructive decisions.

The issue's reading holds for the symptom and not for the cause: load lengthens a 42 s call, but a 0.5 s call does not reach 5 s at load 3.9.

## Design

### Approach

- **`[decision-head-checked]` The REST listing keeps only the asked head.** Where `head_args` names one branch, `gh_pr_list_routed` keeps only the rows whose `.head.ref` equals that branch. The host's filter is a prefilter; the row's own head decides.
- **`[decision-ignored-filter-fails]` A page with another head fails the question.** Where a one-branch listing reads a row whose `.head.ref` differs from the asked branch, the listing stops paging and fails, with a message that names the branch and the ignored filter. `pr-merged` then answers `unknown` through `miss_or_unknown`, because the message is not a lookup miss, and the other three operations exit 3. A destructive caller therefore keeps what it would have deleted, and the call costs one page instead of every page.
- **`[decision-test-name]` The real-state test asks a name the filter honours, and asserts the wrong answer away.** `ports-real-state.test.ts:334` asks `prMerged('feature/that-never-existed-xyz')`, and where the host answered it asserts the value is not `merged`, so the test proves the adapter never reports a merge for a branch that never existed. The `trees.forBranch` test at `:247` keeps its name, because it reads no host.
- **`[decision-timeout]` The two host-calling tests carry a 30 s timeout.** *answers the merged question with three values* and *answers for its own limit* each pass `30_000` as their timeout. One `pr-merged` call measured 0.45 s, so 30 s covers one host call at load and still fails a call that pages a repository.
- **`[decision-related-set-stays]` The test stays in the related set.** The issue offers a place outside the related set of a pure rule. The test reads the real estate through the adapters; moving it out hides an adapter regression from the local check of an adapter change. With one host call bounded, the related set fails only for a change that breaks the adapter.

### Open Questions

- [ ] `[question-graphql-fallback]` Does a one-branch listing whose filter the host ignores fall back to GraphQL (`gh pr list --head`) instead of failing? A branch whose name the host ignores then reads a real answer, at the cost of a second transport in the REST-only `pr-merged` family (`gh_route`, `:2100-2104`) and a GraphQL call that a rate-limited GraphQL budget refuses. Recommendation: fail as `unknown`; no measured Plot branch prefix triggers it, and `unknown` keeps every destructive caller safe.
- [ ] `[question-bitbucket]` Does Bitbucket's `bb_branch_query` (`:3150`) trust its `q=source.branch.name` filter the same way? It filters by query string, not by a path parameter, and #4241 measured GitHub only. Recommendation: the slice adds the same head check to the Bitbucket arm only if a fixture or a probe shows the filter can return another branch.

## Slices

### The REST listing reads the asked head

- `bug/pr-merged-reads-only-the-asked-branch` — `gh_pr_list_routed` keeps only rows whose head is the asked branch and fails a one-branch listing on a page that holds another head; `ports-real-state.test.ts` asks a honoured name, asserts a never-existing branch never reads `merged`, and gives its two host tests a 30 s timeout <!-- builds: the head check and the ignored-filter failure in gh_pr_list_routed in skills/plot/scripts/plot-host.sh, the test name, the not-merged assertion and the two 30_000 timeouts in packages/domain/test/ports-real-state.test.ts, the line-count offset check-shell-lines.sh requires --> <!-- tests: tests that fail before the change. test/reconcile/host-pr-list-rest.test.ts: a stubbed `gh api` that ignores head= and returns a full page of rows with other heads makes `pr-merged <branch>` print unknown after one page (fails before: prints merged after paging every stubbed page); the same stub makes `pr-merged-heads` and `pr-merge-commit` exit 3 (fails before: print the other branches' heads and sha); a stub that honours head= and returns the asked branch's merged row still prints merged with one page; a stub page mixing the asked head and another head fails rather than answering from the asked row. packages/domain/test/ports-real-state.test.ts: the merged question for a never-existing branch is not merged where the host answers (fails before against GitHub for the old name: merged), and completes inside 30 s --> → TBD → #4313

## Notes

Created on 2026-12-11 from issue #4241; the triage ran on 2026-12-19 against `origin/main` at `32d2ce03b`. The sprint file is unchanged and `Sprint:` stays empty until a person assigns it.

The slice stays one branch. The test change alone (a new name and a timeout) would make the local check pass and leave the adapter answering `merged` for a branch the host's filter ignores; the adapter change alone would leave a 5 s default on two host calls.

`scripts/check-shell-lines.sh` ratchets the shipped shell's line count against the merge base, so the lines the head check adds to `plot-host.sh` must be removed elsewhere in the same change.

Design direction from the issue is adjusted in one place: the issue reads the timeout as load and offers a longer timeout or a place outside the related set. The measurement shows a 42 s call caused by the test's branch name and a host filter the adapter trusts, so the plan fixes the adapter and keeps the test in the related set (`[decision-related-set-stays]`).

The tier is Should: the reported defect fails a local check for a change that has nothing to do with it, which stalls work and misleads a person. The adapter defect would delete wrongly through `pr-merged` and `pr-merged-heads`, which is Must ground, but every measured name that triggers it starts with `branch` and no Plot branch prefix does.

**Docs to update:** the header comment of `gh_pr_list_routed` in `plot-host.sh`, which states that the listing reads one-branch `$head_args`, must state that the row's head decides and that an ignored filter fails the question.

**Proposed MoSCoW tier:** Should.
