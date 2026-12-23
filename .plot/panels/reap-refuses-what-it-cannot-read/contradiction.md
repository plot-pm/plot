# Contradiction lens

Position: amend

## Findings

- No contradiction with the layering rule, the arrow rule, "readings as values" or "the index never says no". `recordOutcome` as a domain rule with the entry only printing fits the layering rule. A refusal on an unread tip fits the repo's refuse-on-unread direction.
- No sibling overlap. `fleet-state-is-read-whole-and-from-one-home` names `reap.ts:343` (`repoIdentityOf`) only as out of its slice 5. The plan's `reap.ts:1695-1698` change does not collide with it. `an-absent-spawn-contract-blames-no-spawner` touches neither reap nor reconcile.
- Stale claim 1: the Motivation says the repair prints `--plan-slug <slug>` unconditionally. `reconcile.ts:447-455` already falls back to the dry-run-then-yes pair when `slugOfBranch` answers null (a detached desk or a branch under no prefix). The defect holds only for a branch with a prefix match and a different plan slug. The plan should say so, because decision 1 then deletes the fallback's other half, not adds the pair.
- Missing for decision 1: removing `slugOfBranch` and `branchPrefixes` from `deskFindings` leaves `ReapReadings.branchPrefixes` (`reconcile.ts:164`), the `:407` TSDoc, the `:602` call and the `:12` import orphaned. The long comment at `reconcile.ts:435-446` states the opposite policy ("NAMES --plan-slug WHEN THE BRANCH RESOLVES"). The slice must rewrite the comment and drop the field, or the file contradicts itself. The plan's "unused import is removed" covers only the import.
- Decision 2 is buildable but under-specified. At `reap.ts:1696-1707` a `null` identity skips the write silently, and the `summary:` line is written after it. The plan says "returns 1 after the summary line" and that matches the layout. Open Question `[question-write-exit]` is answerable in code: the entry returns 0 at `:1710` and 1 is the refusal code elsewhere, so 1 is right. Close it.
- Decision 3 has a hidden conflict. Making the verdict rules refuse `''` on the "recorded" side changes `RecordedRefusal` (`recorded-reap.ts:45`), a union the entry and corpus may switch on. The plan lists no consumer check. It also says a dry run records "keep" rows with `tip-unread`, but the entry's dry-run row builder (`reap.ts:1355` area) decides the reason, so that part is entry logic, not `recordedBranchVerdict`. Name which function writes it.
- `[question-still-merged]` is answerable now. `reap.ts:961` and `:1254` both call `ctx.host.prMerged` fresh in the live gate (`firstBranchRefusal` at `:1276` takes that answer), and the same live gate runs at `--yes` before the recorded verdict. `stillPrMerged` (`recorded-reap.ts:144`) repeats a question that is already asked, so the plan's own fallback applies: remove it and its tests. The plan should decide this, not defer it, because `[decision-still-merged-wired]` hedges "wire or remove" and a builder cannot build a hedge. This also conflicts with "One answer to did this land": a second `prMerged` ask adds no authority.
- `[question-plan-branch-map]`: no code answer needed beyond the plan's own. Agree with "no".
- Gates over rules: the plan adds no gate for "unread answer refuses", only tests. This is acceptable for a bug fix. Note it is a rule held by tests.

## Required amendments

1. Correct the Motivation: the repair already falls back to the pair for an unresolved slug.
2. Add the `branchPrefixes` field and comment cleanup to decision 1.
3. Resolve `[question-still-merged]` as "remove" on the evidence above, and `[question-write-exit]` as 1.
4. Name which function records a `tip-unread` keep row in the dry run.
