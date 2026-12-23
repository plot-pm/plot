# A blind scan names its error

> Where the fleet scan cannot reach the git host, its summary carries what the host connector said, so the board's note shows the host's error.

## Status

- **State:** Released
- **Type:** bug
- **Sprint:** path-to-release
- **Issue:** #4393
- **Review:** pr
- **Impl:** own branches
- **Shape:** I — one summary field from the plan walk; nobody special
- **Approved:** 2026-12-22, Jan Wloka, plan-PR #4394 merged
- **Rounds:** 1
- **Started:** 2026-12-22, Jan Wloka, `bug/a-blind-scan-names-its-error`
- **Delivered:** 2026-12-22
- **Released:** 2026-12-23, v3.3.0

## Changelog

- When the scan cannot read any PR from the git host, its summary carries what the host connector said, with secrets masked, and the terminal report prints it under the note "the git host could not be reached".

<!-- Board impact: the walk value gains one optional field, `branches.hostSaid`; readers that do not know it ignore it. The board's note shows it once the extension outside this repository renders it. -->

## Motivation

On 2026-12-21 the board on jyn showed "Fleet scan blind: the git host could not be reached, so no PR could be read." On the same machine, `gh auth status` reported a valid login with the `repo` scope, and `gh api repos/plot-pm/plot/pulls/4316 -q .state` answered `closed`. The note gave no command, exit code or error, so nobody could tell what the board's process failed to run.

The plan walk already holds the host's words: `refusalSaid` in `packages/domain/src/workflows/plan-walk-branches.ts:374`, set at lines 410 and 437. The summary passes them on only as `hostCause` for a throttled host (line 728). For `host=failed` and `host=unasked` the words are dropped.

## Design

### Approach

1. **The carrier.** Add `hostSaid?: string` to `BranchStageReadings` (`plan-walk-branches.ts`), beside `hostCause`. `walkValueOf` (`board-view.ts:108`) copies it, and `WalkValueSchema.branches` (`view-readings.ts:115`) declares `hostSaid: z.string().optional().catch(undefined)`, so an older reader ignores it and a cached walk value with no field still parses.
2. **When it is set.** `hostSaid` is the first line of `refusalSaid`, masked, then cut to 200 characters, where the host reach is `failed` or `unasked`. It is absent, never `''`, where `refusalSaid` is empty (line 384, `unread` with no `said`, a null `lastRefusal`), and for `ok`, `partial`, `throttled` and `secondary`.
3. **The mask.** Add `maskSecrets` to the domain beside the summary rule. It replaces with `***`:
   - the GitHub token forms `ghp_`, `gho_`, `ghu_`, `ghs_`, `ghr_` and `github_pat_` followed by token characters;
   - Atlassian API tokens (`ATATT` followed by token characters);
   - credentials in a URL (`https://<user>:<secret>@`, including `x-token-auth:<secret>@`);
   - the value after `Authorization:` and after `Bearer `, and after `token ` only in `Authorization: token <value>`.

   It masks before the cut, so a credential across character 200 leaks nothing.
4. **The terminal report.** Add `hostSaid` to `PlanWalkHeader` and have `reportNotes` (`plan-walk-report.ts`) append it as one line after the unchanged `failed` note, as it appends `fetchError`. Where the reach is `unasked` and `hostSaid` is present, print the same line after the `unasked` note. `summary:` gains no key.
5. **The board.** The note that renders `host=failed` on the board is in the extension outside this repository. It takes `branches.hostSaid` in its own change; link that change by issue in this plan's slice line before the slice merges. That change also passes `prs.said` on `unread`, or the field stays absent for that reach.
6. **Tests.** Each fails before the change:
   - `readBranchReadings` with a `failed`, an `unasked` and a `throttled` refusal that carry words: the field is present, present and absent.
   - The same with an empty `refusalSaid`: the field is absent.
   - A `walkValueOf` round trip that keeps `hostSaid`, and a schema parse of a value with no `hostSaid`.
   - A `reportNotes` assertion for the appended line.
   - `maskSecrets`: one example of each form, a URL credential that crosses character 200, and the texts at `github-api.ts:271` and `:308`, which keep their words.

### Kept behaviour

- The host reach words `throttled`, `secondary`, `failed`, `partial` and `unasked`, and `hostCause` for a throttled, secondary or failed host — `packages/domain/src/workflows/plan-walk-branches.ts`, `reachOfRefusal` and the summary at line 728.
- The text of each note in the terminal report — `packages/domain/src/workflows/plan-walk-report.ts`, `HOST_NOTES`. The host's words are appended as a new line; no existing note changes.
- `walkValueOf` and the cached walk value keep every field they carry today.
- A branch reads `unknown`, never `open`, while the host is not read — `plan-walk-branches.ts`.
- The `summary:` line's keys.

### Open Questions

- [x] `[question-secret-mask]` Which patterns does the mask cover? A `gh` error can echo a URL with a token; reuse a mask the host adapter already has, if one exists. → 2026-12-22: no mask exists to reuse. A search of `packages/*/src` and `skills/plot/scripts` on `fd2ede20f` finds no redaction helper; the only `mask` reads are `maskCode` in `rules/plan-shape.ts`, which masks code spans in plan lines. The slice adds `maskSecrets` to the domain beside the summary rule, with the forms Approach step 3 names.

## Slices

### Carry the words

- `bug/a-blind-scan-names-its-error` — carry the host connector's masked words as `hostSaid` from the plan walk to the walk value and the terminal report, for a failed or unasked host <!-- builds: hostSaid, a scan summary field; maskSecrets, a domain rule --> → #4400

## Notes

Found in the W51 retro (`docs/sprints/2026-W51-one-person-one-agent-path.md`).

Follow-up after the slice merges: on jyn, read the board process's `PATH`, `HOME` and `GH_CONFIG_DIR`, and record what `hostSaid` shows. Where it names a cause in Plot, file it.

Panel round 1, 2026-12-22 (`.plot/panels/2026-12-21-a-blind-scan-names-its-error/`): unanimous amend. This text holds the amendments.
