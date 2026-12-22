Position: amend

## Findings

1. The cited facts hold on 9b459bf60: `refusalSaid` at `plan-walk-branches.ts:374`, set at :410 and :437; `hostCause` only for `throttled` at :728; `HOST_NOTES` at `plan-walk-report.ts:118`. No redaction helper exists (a grep for redact/scrub/ghp_/github_pat finds only the unrelated `sanitizeSelection`), so nothing is rebuilt.
2. "The summary" is unnamed. It could be `BranchStageReadings` (`plan-walk-branches.ts:225-248`), the `summary:` line (`plan-walk-report.ts:192`) or the WalkValue schema (`entities/view-readings.ts:115`, the only schema with `hostCause`).
3. One caller is missing from the plan. `walkValueOf` (`workflows/board-view.ts:108`) copies `hostCause` by name, field by name, so a new `hostSaid` on `BranchStageReadings` stops there and never reaches the board's reading. The plan does not name this file.
4. The slice line asks for the note "in the terminal report's note". `reportNotes` (`plan-walk-report.ts:148-169`) reads only `PlanWalkHeader` (`plan-walk-assembly.ts:480-499`), and that header has no field for the words. No caller in `packages/*/src` builds that header or calls `reportNotes`: the only callers are tests and the fleet scan outside this repository. So the header has to gain an optional field, and the external caller has to fill it. The plan names neither change. It also lists `HOST_NOTES` as kept behaviour while the slice changes the note's output. `fetchError` (`plan-walk-report.ts:150-155`) is the precedent.
5. `HOST_NOTES` has no `unasked` entry (`plan-walk-report.ts:118-139`), so the terminal report prints nothing for `unasked`, and the plan states no behaviour there. For an offline walk or a `none` backend, `refusalSaid` stays `''` (`plan-walk-branches.ts:379-384`), and the in-repo caller at `adapters/refs/refs-git.ts:454` always passes `offline: true`. The plan does not say that `hostSaid` is absent where the words are empty.
6. The fix may not reach the motivating case. On the `unread` path the words come from the caller's `prs.said`. A caller that passes `{ kind: 'unread' }` with no `said` reads `failed` with `''` (test at `plan-walk-branches.test.ts:856`). Where the board's scan hands its listing in, `hostSaid` exists only if the extension passes `said`. Step 4 defers it.
7. The headline promises that the note "names the failed command", but the shell route's words are stderr only. `host-shell.ts:364` uses stderr, then stdout, then `plot-host.sh exited N`, and `:420` uses stderr alone. Only the HTTP connectors append the request label (`github-api.ts:293`, `bitbucket-api.ts:243`).
8. The mask covers GitHub token forms only. `bitbucket` is an in-process backend (`adapters/host/host-reads.ts:22`). A bare Atlassian API token (`ATATT…`) is not covered.
9. The plan has no Done-when section and names one test only, the mask test. `plan-walk-branches.test.ts:860-871` and `board-view.test.ts:273` show the test shape for `hostCause`.

## Amendments

- Name the structures: `BranchStageReadings.hostSaid?` (`plan-walk-branches.ts`), the optional field beside `hostCause` in `view-readings.ts:115`, and the copy in `board-view.ts:108`.
- Add `hostSaid?` to `PlanWalkHeader` and append it under the `failed` note in `reportNotes`, as `fetchError` is appended. Restate the `HOST_NOTES` kept item as "existing note text unchanged; words appended".
- State that `hostSaid` is absent where the words are empty, which covers offline, a `none` backend and an `unread` input with no `said`. State whether `unasked` gets a note.
- Reword the headline: the note carries "what the host call said", not "the failed command", or prefix the command for the shell route.
- Add Bitbucket and Atlassian token forms to `maskSecrets`, or state why they are excluded.
- Add Done-when tests: a stage test with `failed` and `auth` refusals carrying words, an empty-words case, a `walkValueOf` copy assertion, and a `reportNotes` assertion. Each fails before the change.
- Name the extension's obligation to pass `prs.said` on `unread`.

## What I looked at

`docs/plans/2026-12-21-a-blind-scan-names-its-error.md`; The plan; domain `workflows/{plan-walk-branches,plan-walk-report,plan-walk-assembly,board-view}.ts`, `entities/view-readings.ts`, `adapters/host/{host-shell,github-api,bitbucket-api}.ts`, `adapters/refs/refs-git.ts` and their tests. Commands: `git grep` for the cited symbols and redaction terms; `sed -n` over the cited ranges.
