## Implementation brief — a-poll-hook-refusal-counts-as-no-denial

- **Plan (canonical):** docs/plans/2026-12-11-a-poll-hook-refusal-counts-as-no-denial.md on main
- **Approved:** 2026-12-11, jwloka, plan-PR #4165 merged
- **Branch:** `bug/a-poll-hook-refusal-counts-as-no-denial` (base: `main`)
- **Ends as:** one PR to main
- **Review of the code:** `Review: pr` — Plot's review app reviews the PR; issue #2547 is the origin.

The plan has one slice. Nothing waits on it and it waits on nothing.

### What to build

A claim-only turn that tried one `sleep` poll ends `permission-denied` instead of `nothing-done`, and `endingAction` answers `needs-a-person` where it owes `release-claim`. The cause: `permissionDenialsOf` (`packages/domain/src/adapters/agent-run/agent-run-sdk.ts:397`) answers `yes` for any non-empty `permission_denials`, and that array also lists calls that Plot's own `pollRefusalHook` (`:257`) denied. The SDK runner runs `bypassPermissions`, so a normal `Edit`, `Write` or `Bash` is not refused there; the board's "agent was refused every write" is false for such a desk.

Build, in this order:

1. `pollRefusalHook` records the `tool_use_id` of each call it denies in a set the run owns. Create the set per run in `agentRunSdk`, pass it to `pollRefusalHook`, and pass it to `permissionDenialsOf` at `:607`.
2. `permissionDenialsOf` counts only the entries of `permission_denials` whose `tool_use_id` the set does not hold. It answers `yes` for a denial of any other origin, `no` where every denial was the hook's, and `unanswerable` where `denials === undefined` (no result message).
3. Reword the three "every write" texts to say the worker was refused tool calls it tried, naming the permissions as the cause to check: the `PLOT-BLOCKED` question and summary default at `agent-loop.ts:992-993`, `PERMISSION_DENIED_NOTE` at `packages/domain/src/rules/ended-desk.ts:73`, and the `permission-denied` case of `needsPersonMarker` at `packages/domain/src/rules/ending-action.ts:621`.
4. Update the TSDoc of `permissionDenialsOf`: it calls the array "the authoritative record" and must now say which entries it leaves out. Keep the TSDoc factual — what it returns and how it fails, no history (CLAUDE.md, Factual API documentation).

The plan is canonical; this is orientation.

### Settled decisions — do not re-derive

- **Match by `tool_use_id`, not by tool name.** A `Bash` denial from a settings deny rule and a `Bash` poll refusal from the hook share the name `Bash`. A name filter hides a real permission fault.
- **No tool filter.** The issue proposes counting only `Edit`, `Write` and `Bash`. A settings deny rule on any tool the slice needs makes a fresh session meet the same refusal, so those denials stay counted.
- **The port and `agentLoop` stay untouched.** They keep the three-word reading (`yes`, `no`, `unanswerable`) and learn nothing about hooks. The filter lives in the adapter, the only place that sees the SDK (layering rule).
- **The write probe keeps its text.** `writeProbeRefusal` (`rules/write-probe.ts:38`, "refused every write it tried") describes a probe that attempted a write and was refused it. That is a different observation; do not touch it.
- **Both open questions are checkable now.** `question-id-on-input`: `PreToolUseHookInput` in the installed SDK 0.3.288 (`sdk.d.ts:2740`) carries `tool_use_id`, and so does `SDKPermissionDenial` (`:5507`), so the id match works and the `tool_name`/`tool_input` fallback is not needed. `question-hook-in-denials`: the first test must prove with a replayed result message that the SDK lists a hook-denied call in `permission_denials`. If a recorded or constructed result shows it does not, stop, write nothing else, and report on #2547 that the plan has no fault to fix.
- **Carried invariants:** an absent list is `unanswerable`, never `no`; read the reading, not whether the array is empty. A hook denial id the run never recorded must still count as a denial.
- **Arrow functions** for every function you write (`export const f = (…) => …`); the domain rule follows the diff.

### Done when

The plan's `## Slices` `tests` list is the specification. Write each test first and watch it fail:

- `packages/domain/test/agent-run-sdk.test.ts`: a run whose hook denies one poll call and whose result lists that call reads `permissionDenials: 'no'` (fails before: `yes`). Catches the reported fault.
- Same file: a result listing a `Bash` denial the hook did not make reads `yes`. Catches a filter by tool name.
- Same file: one hook denial plus one settings denial reads `yes`. Catches a filter that drops the whole list once the hook fired.
- Same file: an undefined list reads `unanswerable`. Catches `no` for a missing result.
- `packages/domain/test/workflows-agent-loop.test.ts`: a claim-only turn with `permissionDenials: 'no'` ends `nothing-done` (unchanged), and the `permission-denied` question names no "every".
- `packages/domain/test/ended-desk.test.ts` and `packages/board/test/unit/ended-desks.test.ts`: the row note reads the new wording.
- `packages/domain/test/rules-ending-action.test.ts`: the needs-a-person marker for `permission-denied` reads the new wording.

Plus: a changeset (`'plot'` or `'@plot-pm/board'` as the package, description first, `bumps:` block last, with the `plan:` line) — run `./scripts/check-changeset-packages.sh`. No generated bundle in the diff (`scripts/check-no-bundle-diff.sh`). Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints; the suites in the `CI suites` key run in CI, and a failure there comes back as a correction. Run no full suite and no `test:e2e`. The slice touches no `.sh` file, so `scripts/check-shell-lines.sh` has nothing to count.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (add `--draft` while the work moves); it records `→ #<number>` in the plan. Never run `gh pr create`, and never edit the plan by hand. Push the first real commit as soon as it exists.
### Scope guard

This branch owns `packages/domain/src/adapters/agent-run/agent-run-sdk.ts`, `packages/domain/src/workflows/agent-loop.ts`, `packages/domain/src/rules/ended-desk.ts`, `packages/domain/src/rules/ending-action.ts`, their tests listed above, and one changeset. Do not touch `rules/write-probe.ts`, the `command` runner (`[question-command-reader]` of `2026-12-10-the-review-nits-of-october-are-fixed.md` covers its `unanswerable`), or the two LOW findings of #2547 that that plan lists. No other slice of this plan exists. If you find something the plan did not anticipate, report it rather than improvising outside scope.
