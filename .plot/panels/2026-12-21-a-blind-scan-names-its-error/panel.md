# Panel — a-blind-scan-names-its-error

- **Reconciled:** unanimous amend (estate, testability, user), 2026-12-22
- **Evidence:** all three jurors read the plan and the TypeScript sources; none ran a test.

## Agreed amendments

1. **Name the carrier.** `BranchStageReadings.hostSaid?` in `plan-walk-branches.ts`, its copy in `walkValueOf` (`board-view.ts`), and `hostSaid: z.string().optional()` in `WalkValueSchema.branches` (`view-readings.ts`). Add `walkValueOf` and the cached walk value to Kept behaviour.
2. **The slice and Kept behaviour disagree on the terminal note.** Either add `hostSaid` to `PlanWalkHeader` and append it after the unchanged `failed` note in `reportNotes`, or drop the terminal note from the slice. `summary:` gains no key.
3. **Absent, never empty.** `hostSaid` is absent for an empty `refusalSaid`, for `unread` without `said`, and for `ok`, `partial`, `throttled` and `secondary`. Test each.
4. **The headline overclaims.** The note carries what the host connector said, not "the failed command". Change the summary line and the Changelog.
5. **Tests.** `readBranchReadings` with `failed`, `unasked` and `throttled` refusals; a `walkValueOf` round trip; a schema parse of a value with no `hostSaid`. Each fails before the change.

## Raised by one or two lenses

- **estate, user:** `maskSecrets` misses Bitbucket/Atlassian forms: `ATATT` tokens and `x-token-auth:` URL credentials. Add them.
- **testability:** mask first, then cut to 200 characters, or a URL credential across the cut leaks; match `token ` only as `Authorization: token <v>`, so the texts at `github-api.ts:271` and `:308` keep their words.
- **user:** the board renders `hostSaid` only through the extension outside this repository. Link that change by issue, and add a Done-when: the board's blind note shows the masked host words.

## Shared blind spot

The person's report came from a board, and the board's rendering is outside this repository. Only the user lens asked whether the person sees the words after the slice; without the linked out-of-repo change the slice ships a field no screen shows.
