# A page-cap stop names its cause

> When a Bitbucket `pr-list` branch sweep stops at its page cap, `plot-host.sh` says the list may be truncated, once, and gives no login advice.

## Status

- **State:** Released
- **Type:** bug
- **Sprint:** plot-builds-axsy
- **Issue:** #2592
- **Review:** pr
- **Impl:** own branches
- **Approved:** 2026-12-04, jwloka, plan-PR #3881 merged
- **Started:** 2026-12-04, Jan Wloka, `bug/a-page-cap-stop-names-its-cause`
- **Delivered:** 2026-12-04
- **Released:** 2026-12-05, v2.41.0

## Changelog

- A Bitbucket `pr-list` that stops at its 20-page cap reports `possibly truncated` with the cap, once, and no longer tells the reader to run `bb auth status` or `bb auth login`.

<!-- Board impact: none. A helper script's stderr text changes; no plan-format, template or docs/plans change. -->

## Motivation

Verified on `origin/main` at `98b6b50bd` on 2026-12-04, all in `skills/plot/scripts/plot-host.sh`.

- `_bb_paged_walk` (`:1165`) prints `plot-host: $_label possibly truncated (… page cap $BB_BRANCH_QUERY_PAGE_CAP reached)` and returns 3 at `:1175`; the cap is 20 (`:1236`). `bb_branch_query` (`:1193`) and `bb_branch_sweep` (`:1275`, `:1312-1313`) pass the code on.
- `pr_list_call` (`:906`) calls `pr_list_failed` (`:852`) on a non-zero exit. `host_failure_kind` (`:785-795`) has no truncation arm and answers `failed`. `pr_list_failed` prints `plot-host: pr-list: $err` (`:883`), where `$err` already starts with `plot-host:`, then `host_repair` (`:824-838`) prints `bb auth status` and `bb auth login`.
- The login is fine in this case; the timeout arm (#1087) already refuses to give login advice for the same reason.
- `test/reconcile/host.test.mjs` covers the cap only for `pr-merged-heads` (`:6345`, `:11599`), not for `pr-list` or its advice.

## Design

### Approach

- `host_failure_kind` gains a `truncated` arm, matched on `possibly truncated`, after `timeout` and before `failed`.
- `pr_list_failed` prints a `truncated` error once, with no second prefix, and one line that the login is not the cause, then exits 3 with no `host_repair`. The exit code stays 3, so every caller reads the state as failed as before.

### Open Questions

- [ ] `[question-one-branch-fails-all]` Should one capped branch still fail the whole state for every swept branch? Recommended: yes, for this plan. A partial list read as whole is the silent under-read the cap exists to prevent; #2592 names the advice text, not the exit.

## Slices

### Truncation text

- `bug/a-page-cap-stop-names-its-cause` — `host_failure_kind` reads `possibly truncated` as `truncated`, and `pr_list_failed` prints it once with no login advice <!-- tests: a host.test.mjs contract test that fails before the fix: pr-list with PR_LIST_BRANCHES=feature/x against a stub serving 21 full pages exits 3, prints /page cap 20/ once, prints no /bb auth (status|login)/ and no /plot-host: pr-list: plot-host:/; the existing timeout and failed advice tests still pass --> → #3884

## Notes

Created on 2026-12-04 from the Should items of sprint `plot-builds-axsy` (ends 2026-12-12). Intended sprint: `plot-builds-axsy`; the sprint file is unchanged.

**Proposed MoSCoW tier:** Should, the tier of #2592 in the sprint. One small slice; it fits before 2026-12-12. `scripts/check-shell-lines.sh` ratchets shipped shell lines, so the slice must remove as many lines from `plot-host.sh` as it adds.

**Scope:** #2592 holds one MEDIUM and five LOW findings on PR #2573. Only the MEDIUM is planned. The LOW findings (stale line references, the history comment, the walk's temp files, de-duplication, the test stub's glob) are left on the issue.
