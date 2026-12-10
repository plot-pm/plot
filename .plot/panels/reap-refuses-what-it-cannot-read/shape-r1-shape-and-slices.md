# Shape and slices, round 1

Position: amend
Shape: O

The feature is four fail-open readings in domain rules (what a refusal means for an unreadable answer). Its hard part is the rule set, so O. No interface shell (V), no new technology (A).

## Findings

1. Feature Overlap, no `### Kept behaviour` list. The plan has none (subject lines 1-68). The slice changes existing behaviour. `reconcile.ts:441-455` already names the dry-run-then-yes pair when the slug is null, and `recordedBranchVerdict` (`recorded-reap.ts:92-96`) already refuses `tip-changed`, `now-checked-out`, `default-branch`. The plan should list what stays: the pair fallback for a detached desk, `reap` kind `git worktree remove`, the other three refusals, `no plan found` warning at `reap.ts:1658`.
2. The repair change removes a working branch. For a branch whose slug equals the plan slug, `--yes --plan-slug` works today when a record exists. The plan drops it for every desk (subject line 41); the test at `workflows-reconcile.test.ts:242` must change, and the plan does not say which assertion is rewritten.
3. Symmetry, input to output. `recordOutcome(identity, writeResult)` (line 42) names its refusal and exit code, but its refusal name is left unspecified ("the refusal name"). `tip-unread` has one name for two inputs (live `''` and recorded `''`); the dry-run row output (keep with `tip-unread`) is named. The `stillPrMerged` input has two outputs depending on an open question (line 44, 49).
4. Scattered slice, `[decision-still-merged-wired]`. It maps to the one slice but with an either-or outcome (wire or remove). A slice that can end as an addition or a deletion has no testable commitment before the question at line 49 is answered. Resolve the question in the plan, or split the decision out.
5. Obfuscated or bundled slices. One slice holds four independent defects with four different files (`reconcile.ts`, `reap.ts` write result, `reap.ts` three tip reads, `recorded-reap.ts`). Line 63 argues one branch because of shared `recorded-reap.ts`, but the repair change and the write-result change share nothing with the tip rule. It is a sized-for-one-PR choice, not a shape reason; state it as that, or cut the reconcile repair into its own slice.
6. Feature Gap, none: each scenario names an existing element (`reapRecord.write`, `tipResolved`).
7. Groundwork/Tracer: not applicable for O. The slice has no ordering to fail.

## Verified against code

- `reconcile.ts:447` derives the slug through `slugOfBranch`.
- `recorded-reap.ts:92` compares tips with no empty check, so `''` equals `''`.
- `stillPrMerged` not found in non-test code under packages/ by grep (consistent with the plan's claim).
