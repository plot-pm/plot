## Implementation brief — jira-issue-list-reads-closed-as-issue-view-does

- **Plan (canonical):** `docs/plans/2026-12-08-jira-issue-list-reads-closed-as-issue-view-does.md` on main
- **Approved:** 2026-12-08, jwloka, plan-PR #4009 merged
- **Branch:** `bug/jira-issue-list-reads-closed-as-issue-view-does` (base: `main`)
- **Ends as:** one PR to main
- **Review of the code:** repo convention (CI green + review)

Single slice. Nothing waits on it and it waits on nothing.

### What to build

The Jira `issue-list` arm of `skills/plot/scripts/plot-host.sh` prints `statusCategory` from `.fields.status.statusCategory.name` (line 5225) and adds `closedAt` to a changed row only where that name equals `Done` (line 5226). Jira localises `name` (German: `Fertig`), so on such an instance a done ticket prints `statusCategory: "Fertig"` and no `closedAt`, and `foldChangedIssueRows` (`packages/domain/src/rules/fold-issue-rows.ts:87-88`) keeps it in the open set. `issue-view` already decides `closed` from `statusCategory.key == "done"` or `resolution != null` (line 5335). The fix gives the list arm that same rule, in one jq `def` both arms read, and moves `jiraIssueRow` (`packages/domain/src/rules/jira-issue-row.ts`, the declared duplicate) to the same rule. The plan is canonical; this is orientation.

### Settled decisions — do not re-derive them

**The rule is the `issue-view` rule, unchanged: closed = `key == "done"` or `resolution != null`.** Do not invent a second rule for the list. A row the rule calls closed prints `statusCategory: "Done"`; `key == "indeterminate"` prints `In Progress`; `key == "new"` prints `To Do`; anything else prints `''`. These are the three words the header contract names (lines 362-372) and `githubIssueRow` prints.

**A resolved ticket under a `To Do` or `In Progress` category prints `Done`** (plan question `decision-resolution-reads-done`). The rejected alternative keeps the category and adds `closedAt` alone, but then `foldChangedIssueRows` keeps the row open while `issue-view` calls it closed, which is the disagreement this slice removes. A test must pin it: `{key: "new", name: "Offen"}` with `resolution: {name: "Erledigt"}` prints `Done` and carries `closedAt`.

**Both reads must ask `resolution`.** The arm's `fields` default (line 5130) and `BASE_FIELDS` in `packages/domain/src/rules/jira-jql.ts:5` are the same list and both lack it. Without it the rule reads `resolution` as null on every row and the "resolved under To Do" case silently stays open. This is the assertion a naive fix passes without: change only the jq and the `statusCategory.key` cases pass while the resolution case fails. Add `resolution` to the base list, so open, inbox, changed, closed and version reads all carry it (the changed and closed reads append `updated,resolutiondate` at lines 5143 and 5157; leave those appends).

**`closedAt` follows the same rule.** A changed row carries `closedAt` where the rule says closed. A closed read still carries it on every row. Its value stays `resolutiondate // ""`.

**One jq `def` in the shell, and the shell does not grow.** Define the closed rule once near the Jira helpers and have the view arm (line 5335) and the list arm both call it. The comment at lines 5328-5329 ("`name` is localised") moves to that definition. `scripts/check-shell-lines.sh` refuses a PR whose shell under `skills/` is longer than at its merge base; it counts commands, not lines, and joining statements with `;` or `&&` is not a payment. Pay for growth by removing shell elsewhere in the same change. The gate stores no number and has no override. If the `def` cannot be paid for, report it rather than writing the rule twice.

**The duplicate moves in the same slice, and neither side is adjusted to pass the comparison.** `jiraIssueRow` reads `statusCategory.key` and `resolution`; the `JiraIssue` type gains both (`status.statusCategory.key`, `resolution`). Write it as an arrow, which is the repo rule for any function you write. TSDoc states what the function does and returns; the reasoning goes in the commit message. On a corpus disagreement the branch stops: the failure names both answers and the subject, and changing either side to make it pass is the one forbidden move.

**Re-record the corpus; do not hand-edit fixtures.** Run `node packages/domain/corpus/record-jira-issue-reads.mjs`. Every recorded request now asks `resolution`, so every fixture under `packages/domain/corpus/fixtures/jira-issue-reads/` changes. The recorder's `issue()` helper builds `statusCategory: { name }` with no `key`; give it `key` (`done`, `indeterminate`, `new`) and keep the existing cases' answers unchanged apart from the `fields` string. Add one case `changed-localised`: a changed read with a done ticket named `Fertig` (`key: done`), an in-progress ticket named `In Arbeit` (`key: indeterminate`) and a resolved ticket named `Offen` under `key: new` with a resolution. The corpus test then compares shell and `jiraIssueRow` over it.

**Out of scope, named by the plan:** the Bitbucket `issue-list` mapping, `PLOT_JIRA_JQL` in `issue-view`, and the other remarks on the PR #2523 plan. Do not touch them. No skill text names this rule, so no SKILL.md change. Update the `issue-list` header contract at lines 362-372: the category comes from `statusCategory.key`, and a resolution reads `Done`.

### Done when

The plan's `## Slices` `<!-- tests: -->` block is the specification, and each test must fail before the fix:

- `test/reconcile/host.test.mjs`: a Jira `issue-list --state changed` row with status `{name: "Fertig", statusCategory: {key: "done", name: "Fertig"}}` prints `statusCategory: "Done"` and carries `closedAt`; `{key: "indeterminate", name: "In Arbeit"}` prints `In Progress` and no `closedAt`; `{key: "new", name: "Offen"}` with `resolution: {name: "Erledigt"}` prints `Done` and carries `closedAt`; the request's `fields` names `resolution`. The last assertion catches a fix that forgot to ask for the field.
- `packages/domain/test/jira-rules.test.ts`: `jiraIssueRow` gives the same three rows.
- `packages/domain/corpus/jira-issue-reads.corpus.test.ts` passes over the new `changed-localised` fixture, with no host token (the corpus tier removes it).
- A view arm test still holds: `issue-view` answers the same `closed` for the same three tickets, so the shared `def` did not change it.

Plus: a changeset for package `plot` with the description first and a `bumps:` block last (no skill text changes, so likely none needed in `bumps:`; run `./scripts/check-changeset-packages.sh`). Before each push, commit, then run `node skills/plot/scripts/board/plot-local-checks.mjs` and run what it prints. The suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. List no full suite, and do not run `test:e2e`. Do not commit rebuilt board bundles (`scripts/check-no-bundle-diff.sh`).

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh`, which records `→ #<number>` in the plan. Never run `gh pr create` and never edit the plan by hand. Push the first real commit as soon as it exists.

### Scope guard

This branch owns: `skills/plot/scripts/plot-host.sh` (the Jira `issue-list` and `issue-view` arms and the header contract), `packages/domain/src/rules/jira-issue-row.ts`, `packages/domain/src/rules/jira-jql.ts`, `packages/domain/test/jira-rules.test.ts`, `test/reconcile/host.test.mjs`, `packages/domain/corpus/record-jira-issue-reads.mjs` with its fixtures and corpus test, and one changeset. No other `bug/jira-*` branch exists on origin at dispatch (checked with `git ls-remote --heads origin`). The sibling plans `jira-issue-list-answers-an-unknown` and `jira-issue-list-limit-above-one` touch the same arm and the same fixtures; both have briefs on main, so rebase over them rather than reverting their lines.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
