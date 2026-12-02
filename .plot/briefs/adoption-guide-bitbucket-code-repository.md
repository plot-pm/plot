## Implementation brief — plot-runs-in-a-bitbucket-code-repository (slice: Guide)

- **Plan (canonical):** `docs/plans/2026-12-02-plot-runs-in-a-bitbucket-code-repository.md` on `main`
- **Approved:** 2026-12-01, jwloka, plan-PR #3820 merged
- **Branch:** `docs/adoption-guide-bitbucket-code-repository` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** the repository's `plot/review` status on the PR head
- **Sprint:** `plot-builds-axsy`

Both prerequisites are on `main`: `bug/bitbucket-checks-read-build-statuses` (#3821) and `bug/auto-deliver-refuses-a-restricted-default-branch` (#3832). The guide describes behaviour that exists now. The slice `docs/bitbucket-person-run` waits on this branch, and `bug/fixes-from-the-bitbucket-run` waits on that one.

### What to build

`docs/adoption-guide.md` says in its first paragraph that "Bitbucket, Jira and Jenkins are out of scope". A person who adopts Plot in a Bitbucket-hosted code repository that holds its own plans has no path. The measured case, `quatico/axsy-integrationlayer` read on 2026-12-01, declares `CI: jenkins` and `State branch: plot/state`, and its fleetd ran with no credentials: `host reads: shell (no credentials: BB_EMAIL and BB_TOKEN are unset …)`, 1112 requests an hour against `bb`'s 800 ceiling, and `plot/main success was not written (unaskable)`.

Add one Bitbucket section to the guide that a person follows in place of the GitHub-only steps 7 to 14, for a code repository whose plans live in the same repository. It covers:

1. **Credentials.** The fleet's Bitbucket read credential (`BB_EMAIL`, `BB_TOKEN`) and the credential that writes statuses (`BITBUCKET_REVIEW_USER`, `BITBUCKET_REVIEW_APP_PASSWORD`, read by `skills/plot/scripts/plot-bitbucket-commit-status.mjs`, which exits 4 naming both where one is missing). Name the 800 requests an hour a user's API token allows, and say that the run records which credential it used. Plan `the-bitbucket-client-sends-an-access-token` is not on `main`; do not describe an access token as available.
2. **`CI`.** Jenkins where `CI: jenkins` is declared and its build map answers; the head commit's build statuses otherwise, an unreadable Jenkins included (#3821). `CI: jenkins` with no Jenkins instance still exits 3 on `pr-list`.
3. **`State branch`.** Where the default branch restricts pushes and no `State branch` is declared, fleetd skips an auto-delivery and logs one line naming the key (#3832). Declare `State branch: plot/state`, as the measured case does.
4. **The `plot/review` status without an App.** No Review App exists on Bitbucket. `plot-bitbucket-commit-status.mjs` writes the status as the account that `BITBUCKET_REVIEW_USER` names. Say what that account is, and that a Bitbucket merge check requiring the status is untested (`docs/review-status-rollout.md`, section "Bitbucket").
5. **What the board shows for each.** A row with no build status reads `checks unknown`; `STOPPED` reads `unknown`; a `FAILED` or `INPROGRESS` status beside it still decides the row.

### Settled decisions — do not re-derive

**The checks source is decided, not open.** Jenkins where declared and answering `ok`; build statuses otherwise. The board does not name which source it read, because a PR row stores no source field and adding one is outside slice Checks. Write the guide to match; do not propose a source field.

**The guide holds no App material and no tier table.** `docs/review-status-rollout.md` owns App permissions, key resolution and refusals; `skills/plot-fleet/SKILL.md` owns the supervisor's verbs; `docs/automation-spectrum.md` owns the tiers. Link, repeat nothing. `test/reconcile/adoption-guide.test.mjs` fails on a table in the guide.

**Auto-deliver refuses; it does not open a records PR.** `question-deliver-refusal` recommends refusal and naming `State branch`, because a records PR is a second write path. The guide describes the refusal.

**Do not claim a run.** No person has run this on Bitbucket yet; slice `docs/bitbucket-person-run` produces that. The section marks each step that the run still has to prove with a `> Open question:` blockquote and states in its first line that the section is unrun on Bitbucket. Write no "tested on Bitbucket", no spend figure, and no result of the 2026-12-01 read beyond what this brief cites.

**The guide stays public.** It names no client, no person, no internal host and no App id. The measured repository's name stays out of the guide; the plan's Notes hold it. The test fails on a number of six or more digits.

**Rewrite the scope sentence, keep the others.** The first paragraph's assertions in the test (`not yet run end to end by a second person`, `Bitbucket, Jira and Jenkins are out of scope`, the README link, `Windows, WSL and Cursor are out of scope`) are held by `test/reconcile/adoption-guide.test.mjs` lines 85-90. Narrowing "Bitbucket … out of scope" to "Bitbucket is covered only by the section …, unrun" changes line 88: update that assertion in the same commit and say so in the PR body. The guide keeps exactly 14 numbered steps (test line 108); the Bitbucket section is a section, not step 15. The guide's `> Open question:` count must equal the plan's open `- [ ]` boxes under the matching questions: for each blockquote you add, add the matching box in the plan's `### Open Questions` — check the count both ways in the test before pushing.

Rules carried over: absent is not false (a step nobody ran is "not run", not "failed"); read the exit code, not the emptiness; find a line by its text, not its number.

### Done when

The plan's slice line is the specification: a Bitbucket section in `docs/adoption-guide.md` covering credentials, `CI`, `State branch`, the `plot/review` status without an App, and what the board shows for each; `test/reconcile/adoption-guide.test.mjs` passes with every `## Plot Config` key in the section known to `plot-config.sh`. The assertions that exist because a naive edit would pass without them:

- Every backticked key in the section (`CI`, `State branch`, `Worker command`) occurs in `skills/plot/scripts/plot-config.sh` or `packages/fleet/src/shared/fleet-settings-store.ts`. This catches an invented or renamed key.
- The section names `BB_EMAIL`, `BB_TOKEN`, `BITBUCKET_REVIEW_USER` and `BITBUCKET_REVIEW_APP_PASSWORD`, each once with the component that reads it. Check against the source with `grep`, not memory.
- The blockquote count equals the open-box count, in both directions.
- `node --test test/reconcile/automation-spectrum.test.mjs` passes, because the two pages link each other.

Plus the repository gates: run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` key run in CI, and a failure there comes back as a correction. List no full suite and do not run `test:e2e`. This branch edits no `.sh` file and nothing under `skills/`, so `scripts/check-shell-lines.sh pr` stays equal and no changeset is needed. `scripts/check-no-bundle-diff.sh` refuses a generated bundle in the diff; commit no `pnpm build:board` output.

### Bookkeeping

Open the PR with `../plot/scripts/plot-open-pr.sh` (`--draft` while the work moves), never `gh pr create`. When the PR exists, append `→ #<number>` to this branch's line in the plan's `## Slices` section. Push the first real commit as soon as it exists. Commit messages follow `plot: <description>`.

### Scope guard

This branch owns `docs/adoption-guide.md`, `test/reconcile/adoption-guide.test.mjs` and the plan file's `### Open Questions` boxes. It owns nothing else. A correction to `docs/review-status-rollout.md`, `skills/plot-fleet/SKILL.md` or `docs/automation-spectrum.md` is reported as out of scope, not edited.

In flight: no other branch of this plan runs now. `docs/bitbucket-person-run` and `bug/fixes-from-the-bitbucket-run` wait on this one. Plan `a-fleet-implements-a-plan-from-a-planning-repository` is separate and this plan does not wait on it. `README.md` and `skills/plot/docs/quickstart.md` carry the guide's links and stay untouched.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
