## Implementation brief — the-tracker-read-cannot-lose-the-list

- **Plan (canonical):** `docs/plans/2026-12-11-the-tracker-read-cannot-lose-the-list.md` on main
- **Approved:** 2026-12-11, jwloka, plan-PR #4167 merged
- **Branch:** `bug/the-tracker-read-cannot-lose-the-list` (base: `main`)
- **Ends as:** one PR to main
- **Review of the code:** repo convention (CI green + plot review)

The plan has one slice. Nothing waits on it and it waits on nothing.

### What to build

Two small fixes, one branch, because they share no file.

1. **`plot-host.sh issue-list` (GitHub arm) loses every row when `gh` rejects `issueType`.** `skills/plot/scripts/plot-host.sh:5271` sets `gh_json="number,title,url,createdAt,assignees,issueType,milestone"` for every call, `:5282-5283` run `gh issue list ... --json "$gh_json"` once, and the `else` branch calls `gh_fail`. A `gh` that does not know `issueType` exits non-zero, so the Discovery lanes and the inbox read no rows at all. Make the call run over two field sets: the full set first, the set without `issueType` second. Run the second only where the first failed and `$HOST_ERR` names `issueType`. Any other failure (rate limit, auth) goes to `gh_fail` as now. The existing jq already omits `type` where `.issueType.name?` is absent, so the second attempt's rows print with no `type`.
2. **`ownerOf` shows an undeclared Jira assignee raw.** `packages/domain/src/rules/ticket-lanes.ts` (`ownerOf`, about line 118) falls back to `named[0]`, which for a `tracker-account` source is an email address or an opaque account ID. Return `null` where `reading.source?.match === 'tracker-account'` and no assignee is a declared spelling. A login-match source (GitHub) keeps the fallback, because a GitHub login is public. Leave `anyAssigneeIsReader` alone, so the Mine filter still matches the reader. Leave the row's `assignees` array alone.

### Decisions the plan settles — do not re-derive them

- **Retry by field set, not by version probe.** The minimum `gh` version that knows `issueType` was not measured, and the slice does not need it: the retry works on any version. Do not add a `gh --version` check.
- **Retry only on a failure that names the field.** A rate-limit or auth failure does not name `issueType` and must not be asked twice, because a second call spends budget on a read that cannot succeed. The boundary test pins this.
- **One loop over two field sets, not a second copy of the call.** `scripts/check-shell-lines.sh pr` counts commands, not lines or comments. Joining statements with `;` or `&&`, or folding `fi`/`done` onto a line, is not a payment, and the gate stores no number and has no override.
- **`null` for an undeclared Jira owner.** The plan's open question `[question-owner-none-or-word]` defaults to `null`; do not invent a word such as `unmapped`. `ticket-card.ts:35` reads `null` as unassigned. Note the trade-off in the PR body.
- **Absent is not false; read the exit code, not the emptiness.** The `gh` failure is told by the exit status and `$HOST_ERR`, never by an empty `$out`. An empty listing from a successful call is a valid answer.
- **Dropped findings stay dropped.** Do not repeat the `ownerOf` lookup (`declaresSpelling` already runs), do not touch `Tracker` config reads (`scriptsFor` caches), do not add browser tests for type or owner chips (their markup is gone), and do not re-fix the `host.test.mjs` assertions at `:2485` and `:10396` (already updated).
- **Domain style.** New code in `packages/domain` is arrow functions with factual TSDoc, per CLAUDE.md "The Domain Package". Update the `ownerOf` TSDoc to state the `null` case.

### Open questions the implementer settles

- **`[question-shell-payment]` — which commands does `plot-host.sh` give up?** Run `scripts/check-shell-lines.sh --per-file` before and after, remove as many counted commands from `plot-host.sh` as the retry adds, and name what you removed in the commit message. Prefer commands the loop makes redundant, such as a duplicated `rm -f "$HOST_ERR"` or a repeated `budget_record_call`. Do not touch behaviour you cannot test.
- **`[question-assignees-in-modal]` — does the ticket modal render `assignees` raw?** `rowOf` copies `row.assignees` (`ticket-lanes.ts`, about line 148). Read the modal's use first. Where it renders the raw values, mask them by the same rule and test it. Where it does not, say so in the PR body and change nothing.

### Done when

The plan's slice `tests:` note is the specification. The assertions that exist because a naive implementation would pass without them:

- `test/reconcile/host.test.mjs`: a `gh` stub that exits 1 with `Unknown JSON field: "issueType"` when `--json` names `issueType` and answers rows otherwise. `issue-list` exits 0 and prints the rows with no `type`. **Fails before the change** (non-zero exit, no rows). The stub must key on the `--json` argument, not on call order, or a naive "retry on any failure" passes it.
- A stub that fails with another message (for example a rate limit) is not retried and exits non-zero. This **passes before and after** and pins the boundary; assert the stub saw exactly one call.
- The existing assertions at `:2485` and `:10396` still hold: the first attempt asks for the full field set.
- `packages/domain/test`: `ownerOf` with a `tracker-account` source and an assignee the directory does not declare answers `null` (**fails before**: the raw string). A declared spelling still answers its handle. A login-source undeclared assignee still answers the login. The reader's own account still answers the reader's handle.

Plus the repo gates: a `patch` changeset for `plot`, with the description first and the `bumps:` block last (`./scripts/check-changeset-packages.sh`); and the generated bundles under `skills/plot/scripts/board/` stay uncommitted (`scripts/check-no-bundle-diff.sh`). For tests, run `node <plot scripts>/board/plot-local-checks.mjs` (`skills/plot/scripts/board/plot-local-checks.mjs`) before each push and run what it prints; the suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Do not run `test:e2e` locally.

`scripts/check-shell-lines.sh` refuses a pull request whose shell under `skills/` is longer than at its merge base. This slice touches `plot-host.sh`, so the retry's growth is paid for in the same change: remove shell elsewhere in the file.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (use `--draft` while the work moves), which records `→ #<number>` in the plan. Never run `gh pr create` and never edit the plan by hand. Push the first real commit as soon as it exists. Update the comment above the `gh_json` line in `plot-host.sh` to name the retry.

### Scope guard

This branch owns: the `issue-list` GitHub arm of `skills/plot/scripts/plot-host.sh`, `packages/domain/src/rules/ticket-lanes.ts` and its tests, `test/reconcile/host.test.mjs`, the modal's assignee rendering only if the open question requires it, and one changeset. It touches no other `plot-host.sh` arm (the Bitbucket and Jira arms keep their reads) and no plan, sprint or generated bundle file. No other slice of this plan exists. Check for other branches in flight on `plot-host.sh` or `ticket-lanes.ts` with `/plot-pulse` before the first push; this brief did not verify them.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
