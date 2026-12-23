Position: amend

## Findings

1. The cited facts hold: `refusalSaid` at `plan-walk-branches.ts:374`, set at 410 and 437, and `hostCause` for `throttled` only at 728. The plan omits line 384: `--offline` and a `none` backend set `unasked` and leave `refusalSaid` at `''`.
2. "Summary" names no type. The words cross `BranchStageReadings` (`plan-walk-branches.ts:224-247`), `walkValueOf` (`board-view.ts:108` copies `hostCause` key by key) and `entities/view-readings.ts:108-125`. A naive slice passes a `readBranchReadings` test and drops the field in `walkValueOf`. The default `z.object` strips an unknown key with no error. The report's `summary:` key=value line (`plan-walk-report.ts:196`) is a fourth place called "summary".
3. The slice line ("show it in the terminal report's note") conflicts with Approach step 3 and with the Kept list. `reportNotes` (`plan-walk-report.ts:148`) reads `PlanWalkHeader` (`plan-walk-assembly.ts:480-499`), which has no field for the words. `HOST_NOTES` has no `unasked` entry. No caller in the repository uses `reportNotes` outside `test/plan-walk-report.test.ts`.
4. The third Kept item is false for `unasked`. `rules/branch-state.ts:327-334` gives `unknown` only for `throttled`, `secondary` and `failed`. Line 378 reads an unasked branch behind main as `merged`.
5. The mask over-masks. `github-api.ts:308` (`gh auth token --hostname …`) and `:271` (`refused the token from …`) lose words to a naive `token\s+\S+`. The order of mask and 200-character cut is not stated: a cut first leaves `https://user:secr` with no `@`, and the secret leaks.
6. `said` is stderr alone in the shell adapter (`host-shell.ts:420, 477`) and `HTTP <status>: <message> (<label>)` in-process (`github-api.ts:293`). It does not always name "the failed command", as the plan's summary line says.
7. Steps 3 (extension) and 4 (jyn) cannot be asserted in this repository.
8. Tests can fail before the change: `hostSaid` is undefined today. The `hostCause` test at `test/plan-walk-branches.test.ts:860-871` is the model.

## Amendments

1. Name the carriers: `BranchStageReadings.hostSaid`, `walkValueOf`, and `view-readings.ts` `branches.hostSaid: z.string().optional()`. Require one test from `readBranchReadings` through `walkValueOf` to a schema parse.
2. Make `hostSaid` absent, never `''`: for an empty `refusalSaid` (line 384, `unread` without `said`, a null `lastRefusal`), and for `ok`, `partial`, `throttled` and `secondary`. Test each case.
3. Choose the terminal behaviour, then match the slice line and the Kept list to it. Either add the words to `PlanWalkHeader` or `ReportContext` and append one line after the unchanged `failed` note, or drop the terminal note. State that `summary:` gains no key.
4. Change Kept item 3 to "throttled, secondary or failed".
5. Mask first, then cut. Match `token ` only as `Authorization: token <v>`, or only before a token-shaped value. Add negative tests: the texts at `github-api.ts:271` and `:308` keep their words, and a URL credential across character 200 leaks nothing.
6. Change the summary line to "what the host connector said". Move steps 3 and 4 to Notes as follow-ups.

## What I looked at

The plan file; `packages/domain/src/workflows/plan-walk-branches.ts`, `plan-walk-report.ts`, `plan-walk-assembly.ts`, `board-view.ts`; `entities/view-readings.ts`; `rules/branch-state.ts`; `adapters/host/host-shell.ts`, `github-api.ts`, `connector-https.ts`, `bitbucket-api.ts`; `test/plan-walk-branches.test.ts:850-871`. I used `git grep` for `hostCause`, `hostReach`, `reportNotes`, `kind: 'unread'` and the note text. I ran no tests or builds.
