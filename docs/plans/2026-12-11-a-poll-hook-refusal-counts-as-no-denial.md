# A poll-hook refusal counts as no denial

> `permissionDenialsOf` counts every entry of the SDK result's `permission_denials`, including a call that Plot's own `pollRefusalHook` refused, so a claim-only turn that tried one `sleep` ends `permission-denied` and not `nothing-done`, and `endingAction` answers `needs-a-person` where it owes `release-claim`; the SDK runner leaves Plot's own refusals out of the count, and the three texts that say the agent was refused "every write" stop saying it.

## Status

- **State:** Released
- **Type:** bug
- **Sprint:** the-fleet-reads-what-it-delivered
- **Issue:** #2547
- **Assignee:** jwloka
- **Review:** pr
- **Impl:** own branches
- **Approved:** 2026-12-11, jwloka, plan-PR #4165 merged
- **Started:** 2026-12-11, Jan Wloka, `bug/a-poll-hook-refusal-counts-as-no-denial`
- **Delivered:** 2026-12-11
- **Released:** 2026-12-12, v2.47.0

## Changelog

- A tool call that Plot's own poll hook refuses no longer counts as a permission denial. A claim-only turn whose only refusal came from that hook ends `nothing-done` and releases its claim.
- The row note, the `PLOT-BLOCKED` question and the needs-a-person marker for `permission-denied` say the agent was refused tool calls by the harness, and no longer say it was refused every write.

<!-- Board impact: none on the plan format, the template, the helper scripts or the `docs/plans` layout. The ended-desk row note for `permission-denied` changes wording; a desk whose only refusal came from the poll hook ends `nothing-done` and leaves the needs-a-person list. -->

## Motivation

The review ticket #2547 (PR #2545) found that a refused tool call of any origin counts as "refused every write". The SDK runner runs with `permissionMode: 'bypassPermissions'`, so a normal `Edit`, `Write` or `Bash` call is not refused there. What does get refused is a poll-style call that Plot's own hook denies, and a call that a settings deny rule denies. A claim-only turn that tried one `sleep` poll and had nothing to do ends `permission-denied`; the board shows "agent was refused every write — check the worker command's permissions", and none of that is true for the desk.

Verified on `origin/main` on 2026-12-11. The finding holds, and its line numbers moved:

- **The count takes every entry.** `permissionDenialsOf` (`packages/domain/src/adapters/agent-run/agent-run-sdk.ts:397`) answers `yes` for any non-empty `permission_denials`, and `undefined` answers `unanswerable`. The result message's array is stored whole at `:543` and read at `:607`.
- **Plot's own hook refuses.** `pollRefusalHook` (`:257`) returns `permissionDecision: 'deny'` for each call `pollRefusal` names, and `:448` registers it as the `PreToolUse` hook of every SDK run.
- **The claim-only arm reads the word.** `agent-loop.ts:977-993` ends `permission-denied` on `permissionDenials === 'yes'` beside a pushed claim, no PR, no commit beyond the claim, and writes the `PLOT-BLOCKED` question that says the worker "was refused every write it tried". `endingAction` then answers `needs-a-person`.
- **Three texts say "every write".** The `PLOT-BLOCKED` question and summary at `agent-loop.ts:992-993`, `PERMISSION_DENIED_NOTE` at `packages/domain/src/rules/ended-desk.ts:73`, and the `permission-denied` case of `needsPersonMarker` at `packages/domain/src/rules/ending-action.ts:621`. The issue cited them at `agent-loop.ts:867`, `ended-desk.ts:73` and `ending-action.ts:522`; the first and last moved.
- **The write probe keeps its text.** `writeProbeRefusal` (`packages/domain/src/rules/write-probe.ts:38`) says "refused every write it tried" about a probe that attempted a write and was refused it. That observation is a different one, and the plan leaves it.

Not part of this plan, and covered elsewhere: the `command` runner answering `unanswerable` (`[question-command-reader]` of `2026-12-10-the-review-nits-of-october-are-fixed.md`), and the two LOW findings of #2547, which that plan lists.

## Design

### Approach

- **`[decision-own-hook-leaves-count]` The SDK adapter leaves out the denials Plot's own hook made.** `pollRefusalHook` records the `tool_use_id` of each call it denies in a set that the run owns. `permissionDenialsOf` takes that set and counts only the entries whose `tool_use_id` the set does not hold, so the adapter answers `yes` for a denial of any other origin, `no` where every denial was the hook's, and `unanswerable` where no result message arrived. The domain rule (`agentLoop`) and the port keep their three-word reading and learn nothing about hooks.
- **`[decision-by-id-not-by-tool]` The match is the call's id, not its tool name.** A `Bash` denial from a settings rule and a `Bash` poll refusal from the hook share a tool name, so a filter by name would hide a real permission fault.
- **`[decision-every-goes]` The three texts drop "every".** They say the worker was refused tool calls it tried, and name the permissions as the cause to check. The summary default at `agent-loop.ts:992` ("every write was refused") changes the same way. The write probe's text stays.
- **`[decision-no-tool-filter]` The count does not filter by tool.** The issue proposes counting only `Edit`, `Write` and `Bash`. A settings deny rule on any tool the slice needs makes a fresh session meet the same refusal, so the count keeps those denials.

### Open Questions

- [ ] `[question-hook-in-denials]` Does the SDK list a hook-denied call in `permission_denials` at all? The issue says it does. The slice's first test replays a recorded result message to prove it. Recommendation: if the SDK does not list it, drop this plan and say so on #2547.
- [ ] `[question-id-on-input]` Does the `PreToolUse` hook input carry the `tool_use_id` that the denial entry carries? Recommendation: confirm against the SDK's types in the slice; if it does not, filter by the same `pollRefusal` question asked of the denial's `tool_name` and `tool_input`.

## Slices

### The poll hook's refusals leave the denial count

- `bug/a-poll-hook-refusal-counts-as-no-denial` — `permissionDenialsOf` leaves out the calls `pollRefusalHook` denied, and the three `permission-denied` texts stop saying "every write" <!-- builds: the denied-id set in pollRefusalHook and its passing to permissionDenialsOf in agent-run-sdk.ts, the reworded question and summary in agent-loop.ts, PERMISSION_DENIED_NOTE in ended-desk.ts, the permission-denied case of needsPersonMarker in ending-action.ts --> <!-- tests: tests that fail before the change. packages/domain/test/agent-run-sdk.test.ts: a run whose hook denies one poll call and whose result lists that call reads permissionDenials no (fails before: yes); a run whose result lists a Bash denial the hook did not make reads yes; a run with one hook denial and one settings denial reads yes; an undefined list reads unanswerable. packages/domain/test/workflows-agent-loop.test.ts: a claim-only turn with permissionDenials no ends nothing-done (unchanged), and the permission-denied question names no "every". packages/domain/test/ended-desk.test.ts and packages/board/test/unit/ended-desks.test.ts: the row note reads the new wording. packages/domain/test/rules-ending-action.test.ts: the needs-a-person marker for permission-denied reads the new wording --> → #4177

## Notes

Created on 2026-12-11 from issue #2547, re-triaged on 2026-12-11. The sprint file is unchanged and `Sprint:` stays empty until a person assigns it.

The slice stays one branch: the filter and the three texts describe one fault, and the new wording is only true once the filter holds.

**Docs to update:** the TSDoc of `permissionDenialsOf`, which says the array is "the authoritative record" and must now say which entries it leaves out.

**Proposed MoSCoW tier:** Should.
