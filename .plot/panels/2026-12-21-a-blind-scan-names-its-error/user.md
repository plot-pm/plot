Position: amend

## Findings

1. The cited code facts hold: `refusalSaid` at `packages/domain/src/workflows/plan-walk-branches.ts:374`, set at 410 and 437; `hostCause` only for `throttled` at 728; `reachOfRefusal` at 260; `HOST_NOTES` at `plan-walk-report.ts:118`.
2. The person still sees no change on the board after this plan's only slice. No file under `packages/board/src` renders a host-reach note (`git grep hostReach packages/board/src` finds only `entry/branch-state.ts`), and "Fleet scan blind" appears in no source in this tree. Approach step 3 hands the visible fix to an extension change that the plan does not link and no Done-when tracks. Issue #4393 stays open in effect.
3. "The summary" names no one artifact. The walk's `AssemblySummary` (`plan-walk-assembly.ts:144-163`) has no host field. The pulse JSON `summary.host` (`packages/board/test/fixtures/tiny-garden/.plot/state/last-pulse.json`) has no schema in this tree. The field that carries `hostCause` is `BranchStageReadings` (`plan-walk-branches.ts:236`). `walkValueOf` copies that field by name (`board-view.ts:108`) into `WalkValueSchema.branches.hostCause` (`view-readings.ts:115`). A new field that is not added at all three places is dropped silently.
4. The slice contradicts Kept behaviour. The slice line says "show it in the terminal report's note", and Kept behaviour keeps `HOST_NOTES`. `reportNotes` reads only `PlanWalkHeader` (`plan-walk-report.ts:148,169`), and that header has `host: string` and no other host field (`plan-walk-assembly.ts:494`). The terminal note cannot show `hostSaid` without a new header field, which the plan does not name.
5. `hostSaid` for `unasked` is shown nowhere. `reportNotes` prints no note for `unasked` (`packages/domain/test/plan-walk-report.test.ts:136`). An auth refusal maps to `unasked` (`plan-walk-branches.ts:263`). That is the likeliest jyn cause: the board process's `PATH`, `HOME` and `GH_CONFIG_DIR`.
6. The Motivation and Changelog promise the "failed command and its error". The host's words do not always carry a command or an exit code. They are `HTTP <status>: <message> (<label>)` at `github-api.ts:293` and bare stderr at `host-shell.ts:420`. They are `''` where `lastRefusal()` is null (`plan-walk-branches.ts:437`) or where a caller passes `{ kind: 'unread' }` with no `said` (`plan-walk-branches.test.ts:857` reads that as `failed`). An empty `hostSaid` gives the person nothing more than today.
7. The mask covers only GitHub forms. Bitbucket is an in-process backend (`host-reads.ts:22`), and its refusals echo HTTP messages (`bitbucket-api.ts:243`). An Atlassian API token (`ATATT…`) is not in the list.
8. The plan names one test: the mask test. It has no Done-when. A `readBranchReadings` test that expects `hostSaid` would fail before the change, but the plan does not require one.
9. Kept behaviour leaves out `walkValueOf` and the cached `WalkValue` (`view-readings.ts:85`). Both change shape.

## Amendments

1. Name the carrier: `BranchStageReadings.hostSaid`, its copy in `walkValueOf` (`board-view.ts`), and `hostSaid: z.string().optional().catch(undefined)` in `WalkValueSchema.branches` (`view-readings.ts`). Add `walkValueOf` and the cached walk value to Kept behaviour.
2. Make the slice and Kept behaviour agree. Either add `hostSaid` to `PlanWalkHeader` and have `reportNotes` append it after the `failed` note (and give `unasked` a note when `hostSaid` is present), or drop "terminal report's note" from the slice line.
3. Link the extension change that renders `hostSaid` on the board, by issue number. Add a Done-when step: on jyn, the board's blind note shows the masked host words.
4. Omit `hostSaid` where `refusalSaid` is empty. Change "names the failed command" to "carries the host's words" in the summary line and the Changelog, or add the request label or command to `said` in the adapters.
5. Add `ATATT` tokens and `x-token-auth:` URL credentials to `maskSecrets`.
6. Add Done-when tests: `readBranchReadings` with `failed`, `unasked` and `throttled` refusals (field present, present, absent); a `walkValueOf` round trip; a schema parse of a value with no `hostSaid`.

## What I looked at

The plan; in `packages/domain/src`: `workflows/plan-walk-branches.ts`, `plan-walk-report.ts`, `plan-walk-assembly.ts`, `board-view.ts`, `entities/view-readings.ts`, `adapters/host/{github-api,bitbucket-api,host-shell,host-reads}.ts`; tests `plan-walk-report.test.ts`, `plan-walk-branches.test.ts`; fixture `last-pulse.json`. Commands: `git grep` for `hostCause`, `hostReach`, `Fleet scan blind`, `reportNotes`, `readBranchReadings`, `said:`.
