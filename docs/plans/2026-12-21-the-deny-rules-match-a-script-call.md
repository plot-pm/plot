# The deny rules match a script call

> The agent settings deny a merge, delete, release or state script by any command that contains its name, so `git add`, `git diff` and `git commit` of a Plot script stop a Start work session; the deny rules match the script where a command runs it, and a test holds both the refused calls and the permitted `git` commands.

## Status

- **State:** Released
- **Type:** bug
- **Sprint:** path-to-release
- **Issue:** #4339
- **Assignee:** jwloka
- **Review:** pr
- **Impl:** own branches
- **Rounds:** 1
- **Approved:** 2026-12-22, Jan Wloka, plan-PR #4384 merged
- **Started:** 2026-12-22, Jan Wloka, `bug/the-deny-rules-match-a-script-call`
- **Delivered:** 2026-12-22
- **Released:** 2026-12-23, v3.3.0

## Changelog

- The agent settings deny rules for a merge, close, hold, deliver, release or state script match a command that runs the script: by an absolute or dot-relative path, by bare name, or through `bash`, `sh` or `node`. A command that only names the script as an argument, such as `git add skills/plot/scripts/plot-deliver.sh` or `git commit -m "fix plot-host.sh pr-merge quoting"`, is no longer refused. The deny does not reach a script run by a relative path with no leading dot (`skills/plot/scripts/plot-deliver.sh`), behind an environment or variable prefix, or through `env`, `exec`, `xargs`, `eval` or `$(…)`; a later hook gate on the command word closes these gaps.
- A test lists the script calls the settings refuse and the `git` commands they permit, under the same matcher, so a change to the patterns that loses either side fails.

<!-- Board impact: none on the plan format, the template, the helper scripts or the `docs/plans` layout. `/plot-init` rewrites a marked `.plot/agent-settings.json` with the new deny list; the board's session buttons read the file unchanged. -->

## Motivation

The review of PR #4338 at `0db3aa2` raised F5 MEDIUM, and #4339 carries it: the name-only deny rules match any command that contains the name. The finding routed to a person, because narrowing the patterns weakens the deny.

Verified on `origin/main` at `f7fb68d3b` on 2026-12-21. No commit since PR #4338 changed the deny lists; the last change to `packages/domain/src/rules/adoption.ts` is `cd89ee018` (the `.gitignore` write).

- **`AGENT_DENY_SCRIPTS` holds 23 patterns of the form `*<script>*`** (`packages/domain/src/rules/adoption.ts:827-851`), for example `*plot-deliver.sh*`, `*plot-push-main.sh*` and `*plot-state-receipt.sh*`. `AGENT_DENY` wraps each as `Bash(<pattern>)` (`:862-866`). `Bash(*plot-deliver.sh*)` matches `git add skills/plot/scripts/plot-deliver.sh` and `git diff -- skills/plot/scripts/plot-approve.sh` under the matcher in `test/reconcile/init-agent-commands.test.ts:142-148`, which reads `*` as any run of characters anchored at both ends.
- **`AGENT_SCRIPT_DENY_CALLS` holds 7 patterns of the form `*<script> <subcommand>`** (`adoption.ts:812-820`), and `callRules` adds a ` *` form for each (`:859`). `Bash(*plot-host.sh pr-merge *)` matches `git commit -m "fix plot-host.sh pr-merge quoting"`.
- **A deny rule wins over an allow rule** (`agentPermissions` TSDoc, `adoption.ts:885-893`), so `Bash(git add *)` and `Bash(git commit *)` in `AGENT_GIT_RULES` (`:716-717`) do not help.
- **A `claude -p` session has no person to answer a refused command**, so the session stops (`skills/plot-init/SKILL.md:691`). A Start work session in a checkout whose plan edits one of the scripts the 30 patterns name cannot stage, diff or commit its own change.
- **Plot's own repository is not affected today.** Its `.plot/agent-settings.json` carries no `AGENT_SETTINGS_MARKER`, so `/plot-init` keeps it. A fork of Plot, or this repository once it adopts the marked file, is affected.
- **The test asserts the broad form.** `packages/domain/test/adoption.test.ts:900-911` expects `Bash(*plot-deliver.sh*)` and `Bash(*plot-host.sh pr-merge *)` in the deny list, and no test lists a harmless command the deny must permit.

## Design

### Approach

- **`[decision-command-position]` A deny rule matches the script in command position.** For each script `S` in `AGENT_DENY_SCRIPTS`, and each call `S sub` in `AGENT_SCRIPT_DENY_CALLS`, the domain builds one rule per invocation form: an absolute path (`/*S`, `/*S *`), a dot-relative path (`.*S`, `.*S *`, which covers `./` and `../`), a bare name (`S`, `S *`), and an interpreter in front (`bash *S`, `sh *S`, `node *S`, each with ` *`). No rule starts with `*`. The lists keep their script names; one arrow function in `rules/adoption.ts` maps a name to its forms, and `AGENT_DENY` uses it for both lists.
- **`[decision-subcommand-stays]` A subcommand deny keeps its exact word.** `plot-host.sh pr-merge` still does not match `pr-merged`, because each form ends with the subcommand or with the subcommand and a space.
- **`[decision-one-matcher]` The domain owns the matcher the tests use.** `test/reconcile/init-agent-commands.test.ts` and `adoption.test.ts` both need to decide whether a `Bash(…)` rule matches a command. The slice moves the matcher into `rules/adoption.ts` as an exported arrow (`ruleMatches`) with factual TSDoc, and both tests import it, so the two tests cannot drift apart.
- **`[decision-table-test]` One table holds both sides.** A test in `packages/domain/test/adoption.test.ts` runs every refused call and every permitted command through `agentPermissions` and `ruleMatches`. Refused: each script in each invocation form, with and without arguments, inside a `cd … &&` compound split as Claude Code splits it, and `plot-host.sh pr-merge` and `plot-ask.mjs merge` with arguments. Permitted: `git add`, `git diff --`, `git log --`, `git show HEAD:` and `git commit -m` naming each script by a repository-relative path, and a commit message that names `plot-host.sh pr-merge`.
- **`[decision-accepted-gaps]` The deny leaves named gaps open.** The command-position forms do not refuse a script run by a relative path with no leading dot (`skills/plot/scripts/plot-deliver.sh …`), behind an environment or variable prefix (`FOO=1 /…/plot-deliver.sh`, `$DIR/plot-deliver.sh`), through `env`, `exec`, `xargs`, `eval` or `$(…)`, or by an interpreter other than `bash`, `sh` and `node`. The relative path with no leading dot is the usual call in a Plot checkout (`AGENTS.md` calls `skills/plot/scripts/plot-config.sh get`), so the gap falls on a fork of Plot, the repository this fix is for. Under the written settings alone the allow list names no such call, so the session stops on it. Under a person's broader allow rule, such as `Bash(*)` or `Bash(skills/plot/scripts/*)`, a session runs `skills/plot/scripts/plot-deliver.sh` or `env /…/plot-deliver.sh` and no deny rule refuses it. These gaps are accepted for now. A later hook gate that reads the parsed command word closes them, in a separate plan; a `Bash(…)` pattern cannot.
- **`[decision-docs]` The docs state the new reach.** `skills/plot-init/README.md:181` and the `agentPermissions` TSDoc (`adoption.ts:891`) say "in any directory"; `skills/plot-init/SKILL.md:691` says "denies the rest by name" and "refuses by name every script that merges, closes, holds, delivers, releases, deletes a ref or books a state". Each of the three states the invocation forms the deny refuses and the gaps in `[decision-accepted-gaps]`, including the broader allow rule that lets them through.

### Open Questions

- [x] `[question-coverage]` Narrower patterns refuse fewer harmless commands and cover fewer harmful ones. The command-position forms in `[decision-command-position]` no longer refuse a script run by a relative path with no leading dot (`skills/plot/scripts/plot-deliver.sh …`, the usual call in a Plot checkout), behind an environment assignment (`FOO=1 /…/plot-deliver.sh`), through `env`, `exec`, `xargs`, `eval` or `$(…)`, or by an interpreter not in the list. Three options exist: (a) keep `*S*` and accept that a session cannot stage or commit Plot's scripts; (b) the command-position forms, with the gaps above; (c) the command-position forms plus `*/S` and `*/S *` for a relative path, which refuse `git add skills/…/S` again and so do not meet the issue's Done-when. Recommendation: (b). The deny is the second line: the allow list names no merge, delete or release call (`AGENT_SCRIPT_CALLS`, `adoption.ts:774-794`), so a command outside it already stops an unattended session; `plot-approve-command.mjs` and `plot-deliver-command.mjs` refuse `PLOT_UNATTENDED=1` before they read anything; and `plot-state-gate.sh` refuses a commit that changes a `State:` line without a receipt. Answered 2026-12-21 by jwloka: option (b). A deny rule matches only where a command runs the script, by absolute or dot-relative path, by bare name, or through `bash`, `sh` or `node`; the remaining gaps are accepted for now and named in `[decision-accepted-gaps]`.
- [x] `[question-other-settings]` The deny exists for the case where another settings file allows more (`adoption.ts:806-811`). Under (b), a person's broader allow rule such as `Bash(*)` lets a session run `env /…/plot-deliver.sh`, and an allow rule such as `Bash(skills/plot/scripts/*)` lets it run `skills/plot/scripts/plot-deliver.sh`. Recommendation: name this reach in the `/plot-init` docs and leave a hook-based gate on the command word to a separate plan, because a hook reads the parsed command and a `Bash(…)` pattern cannot. Answered 2026-12-21 by jwloka: the docs name the reach, and a later hook gate is the route to close it (`[decision-accepted-gaps]`).
- [x] `[question-interpreters]` Which interpreters does the list name? Recommendation: `bash`, `sh` and `node`, the three the shipped skills and launchers use; add `zsh` only where a skill calls it. Answered 2026-12-21 by jwloka: `bash`, `sh` and `node`.

## Slices

### The deny rules match a script call

- `bug/the-deny-rules-match-a-script-call` — the 30 deny patterns for scripts and script calls match the script in command position, the domain exports the rule matcher both tests use, one table test holds the refused calls and the permitted `git` commands, and the `/plot-init` docs and the `agentPermissions` TSDoc state the reach and the accepted gaps <!-- builds: the invocation-form mapping and ruleMatches in packages/domain/src/rules/adoption.ts, AGENT_DENY over both lists, the matcher import in test/reconcile/init-agent-commands.test.ts, the deny paragraph in skills/plot-init/SKILL.md and README.md, the agentPermissions TSDoc --> <!-- tests: tests that fail before the change. packages/domain/test/adoption.test.ts: under agentPermissions(DIR) and ruleMatches, `git add skills/plot/scripts/plot-deliver.sh`, `git diff -- skills/plot/scripts/plot-approve.sh`, `git commit -m "fix plot-host.sh pr-merge quoting"` and a `git add` of each of the 23 scripts are permitted (fails before: each matches a `*S*` or `*S sub *` deny rule); `/opt/x/plot-deliver.sh`, `../plot/scripts/plot-deliver.sh --release 1.0.0 s`, `bash /opt/x/plot-push-main.sh`, `node /opt/x/board/plot-deliver.mjs s`, `plot-sprint-state.sh`, `/opt/x/plot-host.sh pr-merge 12` and `node /opt/x/board/plot-ask.mjs merge 12 abc` are refused; `/opt/x/plot-host.sh pr-merged 12` is not refused by a deny rule; no deny rule starts with `*`. test/reconcile/init-agent-commands.test.ts: the session skills' script calls still match an allow rule and no deny rule under the imported matcher --> → TBD → #4403

## Notes

Created on 2026-12-21 from issue #4339, which carries F5 of the review of PR #4338. The sprint file is unchanged and `Sprint:` stays empty until a person assigns it.

The slice stays one branch. The patterns, the shared matcher and the table test change together: a narrower pattern without the permitted-command rows is the change the review warned about, and the table without the narrower patterns fails.

`[question-coverage]` records three options; jwloka chose option (b) on 2026-12-21, and the slice builds it with the gaps in `[decision-accepted-gaps]`.

**Docs to update:** the TSDoc of `AGENT_DENY_SCRIPTS`, `AGENT_SCRIPT_DENY_CALLS` and `agentPermissions`; `skills/plot-init/SKILL.md:691` and `skills/plot-init/README.md:181`.

**Proposed MoSCoW tier:** Should. The defect stops a Start work session that edits a Plot script, which stalls work; it loses no work, merges or deletes nothing, and does not block the fleet. Plot's own repository is not affected until its settings file carries the marker.
