# A recovered default branch warns again

> fleetd's default-branch warning drops a line only while the same line repeated in the previous pass, so a failure that recovers and then returns is logged again, and a default-branch warning and a base warning in one pass no longer repeat each other every tick.

## Status

- **State:** Released
- **Type:** bug
- **Sprint:** plot-proves-axsy-unattended
- **Issue:** #2677
- **Review:** pr
- **Impl:** own branches
- **Approved:** 2026-12-07, jwloka, plan-PR #3969 merged
- **Started:** 2026-12-07, Jan Wloka, `bug/a-recovered-default-branch-warns-again`
- **Delivered:** 2026-12-07
- **Released:** 2026-12-08, v2.43.0

## Changelog

- fleetd logs a default-branch or base-branch warning again when the failure returns after a pass that read the branch without it. Before, a fail-recover-fail sequence logged the second failure never, for as long as fleetd ran.

<!-- Board impact: none. Log wording only. No plan-format, template, helper-script or docs/plans change. -->

## Motivation

Verified on `origin/main` at `4058e7148` on 2026-12-07.

- **The memo is never cleared.** `registryd-main.ts:3734-3739` holds `lastDefaultBranchWarning` and drops a line equal to it. Only a call to `warn` changes it, and a refresh that reads the branch cleanly calls no `warn` (`default-branch-refresh.ts:399-457`). The comment at `:3731-3733` says a reading that recovers lets the next line pass; nothing does that.
- **One memo serves the default branch and every base.** `warnDefaultBranchOnce` is passed to `refreshOnChange` (`:3745`) and to `refreshWithBases` (`:3770`), which suffixes each base line with `[base <name>]` (`default-branch-refresh.ts:592`). Two different lines in one pass replace each other, so both print on every tick.

## Design

### Approach

- **`[decision-once-per-pass]` A warning passes where the previous pass did not print it.** `warnOncePerPass(warn)` (`packages/fleet/src/shared/warn-once.ts`, arrow function, TSDoc) returns `{ warn, endPass }`. `warn(line)` prints a line that the previous pass did not hold and records it in the current pass; `endPass()` makes the current pass the previous one and starts an empty one. A pass with no failure therefore clears every line, and several lines in one pass each print once.
- **The tick ends the pass.** `registryd-main.ts` builds the memo once and calls `endPass()` after each `readDefaultBranch()` call, whatever it returned or threw. The `'skipped'` outcome of `refreshOnChange` reads the branch from the stored reading and warns nothing, so a skipped pass also clears the lines; a failure still standing is warned again at the next real read, at most once per half `Checks wait`.

### Open Questions

None.

## Slices

### Warn once per pass

- `bug/a-recovered-default-branch-warns-again` — `warnOncePerPass` replaces `warnDefaultBranchOnce`, and fleetd ends the pass after each default-branch read <!-- builds: warnOncePerPass, a per-pass log memo --> <!-- tests: tests that fail before the fix. packages/fleet/test/unit/warn-once.test.ts: fail, recover, fail prints the line twice; the same line in two passes in a row prints once; a default line and a base line in each of three passes print two lines in total. packages/fleet/test/unit/default-branch-refresh.test.ts: a world whose tip read fails, then answers, then fails, through refreshOnChange and warnOncePerPass with endPass after each call, warns twice --> → #3973

## Notes

Created on 2026-12-07 from the triage of open issues for sprint `plot-proves-axsy-unattended`. Intended sprint: `plot-proves-axsy-unattended`; the sprint file is unchanged.

**Proposed MoSCoW tier:** Should. A Bitbucket run that loses and regains its CI reading must show the second loss in the log.

**Docs to update:** none; no doc describes the memo. The comment at `registryd-main.ts:3729-3733` is replaced.

**Already fixed on main:** #2677's LOW finding that the `catch` path repeats every tick. `refreshWithBases` sends the caught error through the same `warn` (`default-branch-refresh.ts:662`), which is the memo. The two other LOW findings (the `Fleet label` header, the plist comment) stay on the issue.
