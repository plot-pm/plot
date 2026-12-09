# Jira issue-list reads closed as issue-view does

> The Jira `issue-list` arm and its in-process duplicate decide a row's `closedAt` and print its `statusCategory` from `statusCategory.key` and `resolution`, the rule `issue-view` uses, so a listed row and a viewed issue agree on any Jira language.

## Status

- **State:** Released
- **Type:** bug
- **Sprint:** the-fleet-stops-only-where-it-must
- **Issue:** #2524
- **Review:** pr
- **Impl:** own branches
- **Approved:** 2026-12-08, jwloka, plan-PR #4009 merged
- **Started:** 2026-12-08, Jan Wloka, `bug/jira-issue-list-reads-closed-as-issue-view-does`
- **Delivered:** 2026-12-08
- **Released:** 2026-12-09, v2.44.0

## Changelog

- On a Jira instance whose status categories carry localised names, a ticket in the done category, or with a resolution, now leaves the board's open issues after a changed read, and `issue-list` and `issue-view` give the same state for it.

<!-- Board impact: no plan-format, template or docs/plans change. The Jira `issue-list` rows change value, not shape: `statusCategory` is always one of `To Do`, `In Progress`, `Done` or `''`, so the readers that compare it with `Done` (`fold-issue-rows.ts:87-88`, `waiting-view.ts:137`, `delivery-readings.ts:382`) see `Done` for a done ticket on a localised instance. `plot-host.sh` is a helper script: its header contract at `:362-372` gets the new rule. -->

## Motivation

Verified on `origin/main` at `ab2bf0ba6` on 2026-12-08.

- **The list arm reads the localised name.** The Jira `issue-list` arm prints `statusCategory: (.fields.status.statusCategory.name // "")` (`skills/plot/scripts/plot-host.sh:5225`) and adds `closedAt` to a changed row only where `.fields.status.statusCategory.name == "Done"` (`:5226`). Jira localises `statusCategory.name` (German: `Fertig`), so on such an instance a done ticket prints `statusCategory: "Fertig"` and no `closedAt`.
- **The view arm reads the stable key.** `issue-view` decides `state` as `closed` where `.fields.status.statusCategory.key == "done"` or `.fields.resolution != null` (`:5335`), and its comment names the reason: "`name` is localised" (`:5328`).
- **The two arms disagree on one ticket.** A done ticket on a German instance reads `closed` through `issue-view` and open through `issue-list`. A ticket with a resolution under a `To Do` category reads `closed` through `issue-view` and open through `issue-list` on every instance.
- **The disagreement holds tickets open on the board.** `foldChangedIssueRows` moves a changed row out of the open set only where `statusCategory === 'Done'` (`packages/domain/src/rules/fold-issue-rows.ts:87-88`). The board's *Waiting on you* reader (`packages/board/src/app/lib/agent-rows/waiting-view.ts:137`) and the delivery reading (`delivery-readings.ts:382`) compare the same word.
- **The arm has a declared duplicate.** `jiraIssueRow` (`packages/domain/src/rules/jira-issue-row.ts`) repeats the arm's jq program for the in-process Jira reads (`tracker-jira-reads.ts:104`), and `packages/domain/corpus/jira-issue-reads.corpus.test.ts` holds the two to one answer. It reads `statusCategory.name` the same way (`jira-issue-row.ts:61`, `:75`). Both sides change in one slice.
- **The list asks no `resolution`.** The arm's `fields` list is `summary,created,status,assignee,issuetype,fixVersions` (`plot-host.sh:5130`), and `BASE_FIELDS` in `packages/domain/src/rules/jira-jql.ts:5` is the same list.
- The issue's other findings are out of scope: the Bitbucket `issue-list` mapping, `PLOT_JIRA_JQL` in `issue-view`, and the Changelog and Motivation remarks were findings on the plan of PR #2523.

## Design

### Approach

- **One rule for closed.** A Jira issue is closed where `statusCategory.key == "done"` or `resolution != null`. This is the `issue-view` rule at `:5335`, unchanged.
- **The printed category comes from the key.** The list arm prints `statusCategory` as `Done` where the issue is closed by the rule above, `In Progress` where the key is `indeterminate`, `To Do` where the key is `new`, and `''` otherwise. These are the three words the header contract already names (`plot-host.sh:367-369`) and the words `githubIssueRow` prints (`packages/domain/src/rules/github-issue-row.ts:65`). A ticket with a resolution under a `To Do` category prints `Done`, so the row and `issue-view` agree.
- **`closedAt` follows the same rule.** A changed row carries `closedAt` where the issue is closed by the rule above. A closed read still carries `closedAt` on every row.
- **Both reads ask `resolution`.** The arm's `fields` list and `BASE_FIELDS` gain `resolution`, so the open, inbox, changed, closed and version reads all carry it.
- **One jq definition in the shell.** The view arm and the list arm read one jq `def` for the closed rule, defined once near the Jira helpers, so the two arms cannot drift again. The comment at `:5328-5329` moves to that definition. The arm's net shipped-shell line count does not grow, as `scripts/check-shell-lines.sh` requires.
- **The duplicate moves with it.** `jiraIssueRow` reads `statusCategory.key` and `resolution`, and its `JiraIssue` type gains both fields. `corpus/record-jira-issue-reads.mjs` re-records the fixtures, because every recorded request now asks `resolution`, and records one new case `changed-localised`: a changed read with a done ticket named `Fertig`, an in-progress ticket named `In Arbeit`, and a resolved ticket under a `new` category. The corpus test then compares both sides over that case. Neither side is adjusted to make the comparison pass.
- **Docs.** The header contract of `issue-list` (`plot-host.sh:362-372`): the category comes from Jira's `statusCategory.key`, and a resolution reads `Done`. The TSDoc of `jiraIssueRow`. No skill text names the rule.

### Open Questions

- [x] `[decision-resolution-reads-done]` A ticket with a resolution under a `To Do` or `In Progress` category prints `Done` rather than its category. The alternative keeps the category and adds `closedAt` alone, but then `foldChangedIssueRows` keeps the row open while `issue-view` calls it closed, which is the disagreement this plan removes.

## Slices

### List reads the key

- `bug/jira-issue-list-reads-closed-as-issue-view-does` — the Jira `issue-list` arm and `jiraIssueRow` print `statusCategory` from `statusCategory.key` and add `closedAt` where the key is `done` or a resolution is set, through one jq definition the `issue-view` arm also reads; both reads ask `resolution`; corpus fixtures re-recorded with a localised case; header contract and TSDoc updated <!-- builds: a jq definition of a closed Jira issue, shared by issue-list and issue-view --> <!-- tests: fail before the fix. test/reconcile/host.test.mjs: a Jira `issue-list --state changed` row whose status is `{name: "Fertig", statusCategory: {key: "done", name: "Fertig"}}` prints `statusCategory: "Done"` and carries `closedAt`; a row `{key: "indeterminate", name: "In Arbeit"}` prints `In Progress` and no `closedAt`; a row `{key: "new", name: "Offen"}` with `resolution: {name: "Erledigt"}` prints `Done` and carries `closedAt`; the request's `fields` names `resolution`. packages/domain/test/jira-rules.test.ts: `jiraIssueRow` gives the same three rows. packages/domain/corpus/jira-issue-reads.corpus.test.ts over the new `changed-localised` fixture. --> → #4013

## Notes

Created on 2026-12-08 from issue #2524, the MEDIUM finding on PR #2523 that `issue-view` and `issue-list` disagree on Jira state. The finding's line numbers (`:5042-5043`) have moved to `:5225-5226`; the code is unchanged.
