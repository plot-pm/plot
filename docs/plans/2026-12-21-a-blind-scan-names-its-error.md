# A blind scan names its error

> Where the fleet scan cannot reach the git host, its summary carries what the host call said, so the board's note names the failed command and its error.

## Status

- **State:** Approved
- **Type:** bug
- **Sprint:** path-to-release
- **Issue:** #4393
- **Review:** pr
- **Impl:** own branches
- **Shape:** I — one summary field from the plan walk; nobody special
- **Approved:** 2026-12-22, Jan Wloka, plan-PR #4394 merged

## Changelog

- When the scan cannot read any PR from the git host, its summary carries the host call's error, and the board's note shows it instead of only "the git host could not be reached".

<!-- Board impact: the scan summary gains one optional field; readers that do not know it ignore it. -->

## Motivation

On 2026-12-21 the board on jyn showed "Fleet scan blind: the git host could not be reached, so no PR could be read." On the same machine, `gh auth status` reported a valid login with the `repo` scope, and `gh api repos/plot-pm/plot/pulls/4316 -q .state` answered `closed`. The note gave no command, exit code or error, so nobody could tell what the board's process failed to run.

The plan walk already holds the host's words: `refusalSaid` in `packages/domain/src/workflows/plan-walk-branches.ts:374`, set at lines 410 and 437. The summary passes them on only as `hostCause` for a throttled host (line 728). For `host=failed` and `host=unasked` the words are dropped.

## Design

### Approach

1. Add `hostSaid` to the plan walk's summary where the host reach is `failed` or `unasked`: the first line of `refusalSaid`, at most 200 characters, with any token-shaped value masked.
2. Add the field to the summary schema as optional, so an older reader ignores it.
3. The note that renders `host=failed` appends `hostSaid` where it is present. That note is in a board extension outside this repository, which takes the field in its own change.
4. Measure jyn: read the board process's `PATH`, `HOME` and `GH_CONFIG_DIR`, and record what `hostSaid` shows. Where it names a cause in Plot, file it.

### Kept behaviour

- The host reach words `throttled`, `secondary`, `failed`, `partial` and `unasked`, and `hostCause` for a throttled host — `packages/domain/src/workflows/plan-walk-branches.ts`, `reachOfRefusal` and the summary at line 728.
- The text notes for each reach in the terminal report — `packages/domain/src/workflows/plan-walk-report.ts`, `HOST_NOTES`.
- A branch reads `unknown`, never `open`, while the host is not read — `plan-walk-branches.ts`.

### Open Questions

- [x] `[question-secret-mask]` Which patterns does the mask cover? A `gh` error can echo a URL with a token; reuse a mask the host adapter already has, if one exists. → 2026-12-22: no mask exists to reuse. A search of `packages/*/src` and `skills/plot/scripts` on `fd2ede20f` finds no redaction helper; the only `mask` reads are `maskCode` in `rules/plan-shape.ts`, which masks code spans in plan lines. The slice adds `maskSecrets` to the domain beside the summary rule. It replaces with `***` the GitHub token forms (`ghp_`, `gho_`, `ghu_`, `ghs_`, `ghr_`, `github_pat_` followed by token characters), the credentials in a URL (`https://<user>:<secret>@`), and the value after `Authorization:`, `Bearer ` and `token `. A unit test holds one example of each.

## Slices

### Carry the words

- `bug/a-blind-scan-names-its-error` — add `hostSaid` to the scan summary for a failed or unasked host, and show it in the terminal report's note <!-- builds: hostSaid, a scan summary field -->

## Notes

Found in the W51 retro (`docs/sprints/2026-W51-one-person-one-agent-path.md`).
