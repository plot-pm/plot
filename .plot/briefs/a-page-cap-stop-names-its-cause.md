## Implementation brief — a-page-cap-stop-names-its-cause (slice: Truncation text)

- **Plan (canonical):** `docs/plans/2026-12-04-a-page-cap-stop-names-its-cause.md` on main
- **Approved:** 2026-12-04, jwloka, plan-PR #3881 merged
- **Branch:** `bug/a-page-cap-stop-names-its-cause` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** `Review: pr` — a pull request, reviewed as code. Issue #2592.

This is the only slice of the plan. Nothing waits on it and it waits on nothing.

### What to build

A Bitbucket `pr-list` branch sweep that stops at its 20-page cap prints the wrong advice. `_bb_paged_walk` in `skills/plot/scripts/plot-host.sh` prints `plot-host: <label> possibly truncated (… page cap 20 reached)` and returns 3. `pr_list_call` passes the failure to `pr_list_failed`. `host_failure_kind` has no arm for it and answers `failed`. `pr_list_failed` then prints `plot-host: pr-list: plot-host: …` (a doubled prefix, because `$err` already starts with `plot-host:`) and calls `host_repair`, which prints `bb auth status` and `bb auth login`. The login is fine in this case.

The change, on top of what exists:

- `host_failure_kind` gains a `truncated` arm, matched on `possibly truncated`, placed after `timeout` and before `failed`.
- `pr_list_failed` gains a `truncated` case. It prints the error once with no second `plot-host:` prefix, adds one line saying the login is not the cause, and exits 3 with no `host_repair`.

Model the new case on the existing `timeout` case (#1087), which already refuses login advice for the same reason. The plan is canonical; this is orientation. Line numbers in the plan were read at `98b6b50bd` — find the functions by name.

### Settled decisions — do not re-derive

**The exit code stays 3.** Every caller reads exit 3 as `failed` today. A new code would need every caller changed, and #2592 names the advice text, not the exit.

**One capped branch still fails the whole state for every swept branch** (plan open question `question-one-branch-fails-all`, recommended yes). A partial list read as whole is the silent under-read the cap exists to prevent. Do not return a partial list with a warning. Absent is not false: a truncated list says nothing about the branches it did not reach.

**Order of the arms matters.** `secondary` and `throttled` run first so a rate-limit message that also contains the new text stays `throttled`. Put `truncated` after `timeout`, before `failed`, as the plan says.

**Scope is the MEDIUM finding only.** The five LOW findings on #2592 (stale line references, history comment, walk temp files, de-duplication, test stub glob) stay on the issue. Do not touch them.

### Done when

The plan's slice carries the test spec: a contract test in `test/reconcile/host.test.mjs` that **fails before the fix**: `pr-list` with `PR_LIST_BRANCHES=feature/x` against a stub serving 21 full pages exits 3, prints `/page cap 20/` once, prints no `/bb auth (status|login)/`, and prints no `/plot-host: pr-list: plot-host:/`. The existing timeout and `failed` advice tests must still pass.

What each assertion catches: "once" catches a doubled print from both the walk and `pr_list_failed`; the no-`bb auth` assertion catches a fall-through to `host_repair`; the no-double-prefix assertion catches printing `$err` under a second `plot-host: pr-list:`; the exit 3 assertion catches a new code. Run the test against the unfixed script first and see it fail. The existing cap coverage (`pr-merged-heads`, around `:6345` and `:11599`) shows how the 21-page stub is built; the plan says the stub's glob is a LOW finding left alone.

Plus: a changeset (package `plot`, description first, `bumps:` block last, with a `plan:` line naming this plan). Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Do not run `test:e2e` locally.

**Shell gate:** `scripts/check-shell-lines.sh` refuses a pull request whose shell under `skills/` is longer than at its merge base. This slice adds commands to `plot-host.sh` (one `elif` and one `echo` in `host_failure_kind`, one case arm with a `printf` and an `exit` in `pr_list_failed`). Pay for them in the same change: remove commands elsewhere in the shell, or write a rule in the domain and ask it through a bundle. The gate counts commands, not lines: joining statements with `;` or `&&`, or folding `fi` or `done` onto the line before, is not a payment. Comments do not count. The gate stores no number and has no override. Find the removal first, before writing the arm; a case arm sharing the `timeout` arm's `printf` shape is the first place to look.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves), which records `→ #<number>` in the plan. Never edit the plan by hand, never run `gh pr create`. Push the first real commit as soon as it exists. Commit message: `plot: <description>`.

### Scope guard

This branch owns `skills/plot/scripts/plot-host.sh`, `test/reconcile/host.test.mjs` and one `.changeset/*.md`. The generated board bundles stay out of the diff (`scripts/check-no-bundle-diff.sh`). No other slice of this plan exists. Other plans of sprint `plot-builds-axsy` may touch `plot-host.sh` — check `git fetch` and the open PRs for it before the push, and report a collision rather than resolving it by guess.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
