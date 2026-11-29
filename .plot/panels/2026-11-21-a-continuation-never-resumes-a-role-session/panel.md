# Panel: a-continuation-never-resumes-a-role-session

Round 1, written 2026-11-21 and moderated 2026-11-29. Lenses: estate, testability, user. Commitment: `Position: proceed|amend|reject`. The gate committed all three files on 2026-11-29.

**Reconciliation:** unanimous `amend` (estate, testability, user).

**This round was never moderated before the plan shipped.** The plan recorded `Rounds: 1`, was delivered on 2026-11-22 (slice PRs 3647 and 3657) and released in v2.36.0 on 2026-11-23. The three verdicts stayed untracked until 2026-11-29. This file records them; it amends nothing, because the plan is Released.

## Where the three agree

1. **Slice 2's claim about the correction resume did not hold when written.** The loop resumes the manifest's handle whatever `readings.resumeId` says, so the `''` reading does not reach the correction resume the plan names (estate 1, testability 1).
2. **Slice 1 alone removes the harm; slice 2 guards the write only.** `continuation.ts:1231` was the only reader of the ending's `resumeId` (user 3, estate 4).
3. **Both open questions:** reject declared roles only (`[question-any-agent-setting]`), and ignore a recorded role handle rather than rewrite the ending (`[question-repair-the-live-ending]`).

## Where they differ

- **User alone:** a reused desk holds transcripts of several branches, so a widened scan can hand a person's answer to another branch's conversation; the success line does not say where the answer went; and the resumed implementer is told there is no conversation.
- **Estate alone:** exporting the transcript readers from `continuation.ts` into the loop breaks a separation the estate keeps; the candidate order on the stamp path is unstated.
- **Testability alone:** the named `loop-writes.test.ts` case passes before the change; the stamp-path change also changes restart (`continueOnDesk`) with no test named.

## What to do now

Check the user lens's points 1, 2 and 4 against `origin/main`. Any that still hold need a new plan; this panel is their evidence.
