# The tracker read cannot lose the list

> `plot-host.sh issue-list` asks `gh` for the `issueType` field in the same `--json` list as every other field and has no retry, so a `gh` that rejects the field fails the whole read and the lanes lose every row; and the board shows an undeclared Jira assignee as the raw email or account ID. The read retries without `issueType`, and the owner of a tracker-account source shows only where `People` declares it.

## Status

- **State:** Released
- **Type:** bug
- **Sprint:** the-fleet-reads-what-it-delivered
- **Issue:** #1829
- **Assignee:** jwloka
- **Review:** pr
- **Impl:** own branches
- **Approved:** 2026-12-11, jwloka, plan-PR #4167 merged
- **Started:** 2026-12-11, Jan Wloka, `bug/the-tracker-read-cannot-lose-the-list`
- **Delivered:** 2026-12-11
- **Released:** 2026-12-12, v2.47.0

## Changelog

- A `gh issue list` that rejects `issueType` as an unknown JSON field is asked again without it. The rows return with no `type` and the read does not fail.
- A Jira assignee that `People` does not declare no longer shows as an email address or an account ID on the Discovery card. The card shows no owner for it, and a GitHub login still shows as written.

<!-- Board impact: none on the plan format, the template, the helper scripts or the `docs/plans` layout. The Discovery ticket card shows no owner chip for an undeclared Jira assignee. -->

## Motivation

Review findings on PR #1766 (the Discovery ticket card shows the issue type and the owner) are filed as #1767 (HIGH 1, MEDIUM 1, LOW 3) and #1770 (MEDIUM 1, LOW 4), and both are members of the tracking issue #1829.

Verified on `origin/main` at `eea256a2d` on 2026-12-11. Two findings still hold:

- **MEDIUM, a `gh` that rejects `issueType` loses the whole list.** `skills/plot/scripts/plot-host.sh:5271` sets `gh_json="number,title,url,createdAt,assignees,issueType,milestone"` unconditionally, `:5278-5279` run `gh issue list ... --json "$gh_json"`, and the `else` at `:5296` calls `gh_fail` with no second attempt. `gh` rejects an unknown `--json` field and exits non-zero, so every GitHub `issue-list` call fails and the Discovery lanes and the inbox lose all rows, not only the type. The tests stub `gh` (`test/reconcile/host.test.mjs:2485`), so none can catch it. The installed `gh` here is 2.106.1; the minimum version that knows `issueType` was not measured, and the slice does not need it, because the retry works on any version.
- **LOW, an undeclared Jira assignee shows raw.** `plot-host.sh:5240` emits `emailAddress // accountId` as the assignee. `ownerOf` (`packages/domain/src/rules/ticket-lanes.ts:118-133`) returns `named[0]` as written where no assignee is a declared spelling, so a Jira card shows an email address or an opaque account ID. `entities/person.ts` calls an email a privacy surface and keeps it out of `Person`.

Dropped as no longer holding:

- **`ownerOf` repeats the lookup** (#1767, #1770). `ticket-lanes.ts:131` already calls `declaresSpelling`.
- **`Tracker` is read on every call** (#1770). `fleet.ts:2038` calls `scriptsFor(opts).config('Tracker', '')`, but `scriptsFor` is `configFor` (`board.ts:643`), which builds one `scriptsConfigCached` per `(repoRoot, scriptsDir)` that `people()` shares. A call after the first starts no `bash`.
- **The browser test for the type and owner chips** (#1767, #1770). No `data-ticket-type` or `data-ticket-owner` exists in `packages/` or `test/` on `origin/main`, so the finding names markup that is gone. Not re-planned here.
- **The `test/reconcile/host.test.mjs` assertions that fail** (#1767 HIGH). The assertions at `:2485` and `:10396` carry `issueType`; the file was updated after the review.

## Design

### Approach

- **`[decision-retry-without-issue-type]` The GitHub arm asks again without `issueType` when `gh` rejects the field.** In `plot-host.sh` the `gh issue list` call runs over the list of `--json` field sets, the full set first and the set without `issueType` second. The second attempt runs only where the first failed and `$HOST_ERR` names `issueType`; any other failure goes to `gh_fail` as now. Rows from the second attempt print with no `type`, which the existing jq already allows (`if .issueType.name? then {type: ...} else {} end`). A rate-limit failure is not retried, because it does not name the field.
- **`[decision-shell-pays]` The shell does not grow.** `scripts/check-shell-lines.sh pr` refuses a net increase against the merge base. The slice writes the retry as one loop over the two field sets instead of a second copy of the call, then removes as many counted commands from `plot-host.sh` as it adds, and names what it removed in the commit message. The slice does not add a comment-only exemption, because the gate counts commands and not comments.
- **`[decision-undeclared-jira-owner]` The domain withholds an undeclared tracker-account owner.** `ownerOf` answers `null` where the source matches by `tracker-account` and no assignee is a declared spelling. Where the source matches by login (GitHub), an undeclared login still shows as written, because a GitHub login is public. `anyAssigneeIsReader` is unchanged, so the Mine filter still matches the reader's own account, and the row's `assignees` array keeps the raw values for the modal.
- **`[decision-arrows]` The code written in this change is arrow functions with factual TSDoc,** per CLAUDE.md "The Domain Package".

### Open Questions

- [ ] `[question-owner-none-or-word]` Should an undeclared Jira owner show nothing or a neutral word such as `unmapped`? `null` reads as unassigned on the card (`ticket-card.ts:35`), which hides that someone holds the ticket. The default here is `null`, and the card keeps the `assignees` count where it shows one.
- [ ] `[question-assignees-in-modal]` Does the ticket modal show `assignees` raw? `rowOf` copies `row.assignees` (`ticket-lanes.ts:148`), so the privacy finding survives there if the modal renders them. The slice reads the modal's use first and masks it by the same rule where it renders the raw values.
- [ ] `[question-shell-payment]` Which counted commands does `plot-host.sh` give up to pay for the retry? The implementer measures with `check-shell-lines.sh --per-file` and names them.

## Slices

### The tracker read cannot lose the list

- `bug/the-tracker-read-cannot-lose-the-list` — the GitHub `issue-list` retries without `issueType` where `gh` rejects it, and `ownerOf` withholds an undeclared tracker-account assignee <!-- builds: the retry over two --json field sets in the issue-list GitHub arm of skills/plot/scripts/plot-host.sh and the commands removed to pay for it; the tracker-account branch of ownerOf and its TSDoc in packages/domain/src/rules/ticket-lanes.ts; a patch changeset for plot. The generated bundles under skills/plot/scripts/board/ stay uncommitted (scripts/check-no-bundle-diff.sh) --> <!-- tests: tests that fail before the change. test/reconcile/host.test.mjs: a gh stub that exits 1 with `Unknown JSON field: "issueType"` when --json names issueType and answers rows otherwise; issue-list exits 0 and prints the rows with no type (fails before: exit non-zero and no rows); a stub that fails with another message is not retried and exits non-zero (passes before and after, pins the boundary). packages/domain/test: ownerOf with a tracker-account source and an assignee that the directory does not declare answers null (fails before: the raw string); a declared spelling still answers its handle; a login-source undeclared assignee still answers the login. --> → TBD → #4186

## Notes

Created on 2026-12-11 from issue #1829, members #1767 and #1770, reviewing PR #1766. The sprint file is unchanged and `Sprint:` stays empty until a person assigns it.

The slice stays one branch: the retry and the owner rule share no file, and each is a few lines with its own test; splitting them would give two PRs of under 30 lines each.

**Docs to update:** the TSDoc of `ownerOf`, and the comment above the `gh_json` line in `plot-host.sh`, which names the retry.

**Proposed MoSCoW tier:** Should.
