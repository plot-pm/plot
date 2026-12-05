# Correctness juror: a-throttled-host-keeps-a-claim

Position: amend

## What I read and what I ran

Read: the plan; issue #2783 (body and comments); `packages/fleet/src/shared/release-claim-reader.ts`; `packages/domain/src/workflows/dispatch-verbs.ts:440-580`; `packages/fleet/test/unit/release-claim-reader.test.ts`; `packages/fleet/src/server/entry/registryd.ts:1980-2110` and `registryd-main.ts:3530-3542`; `packages/domain/src/rules/ending-action.ts` (prOpen arms); `packages/domain/src/adapters/host/host-shell.ts:382-465, 533-538`; `skills/plot/scripts/plot-host.sh` (`pr-merged` at :4033-4067, `miss_or_unknown` at :661, `failed_code` at :684-692); `skills/plot/scripts/plot-dispatch.sh:285-298, 1660-1720`.

Ran: `plot-host.sh pr-merged feature/x` in a throwaway GitHub-remote repo with a `gh` stub on PATH that prints `HTTP 429: API rate limit exceeded (too many requests)` and exits 1. Output: `unknown` on stdout, exit 0. I ran no test suite.

## 1. Does the plan solve the stated problem?

The type-level hole is real: `prReading` returns `failed()`/`unaskable()` at `release-claim-reader.ts:90` and drops an answered `prState`, and `releaseClaim` (`dispatch-verbs.ts:554-565`) reads that as a licence under `claim-only`. The fix closes it.

The mechanism the plan and the issue name is false. A 429 on the second call does not produce a failed `prMerged`:

- `pr-merged` catches every failed host call through `miss_or_unknown` (`plot-host.sh:661`, used at :4044 and :4062) and prints `unknown` on exit 0. Measured above for a GitHub 429. The Bitbucket arm uses the same function.
- `host-shell.ts:450-456` maps exit 3 from `pr-merged` to `answered('unknown')` as well.
- So after a 429, `prReading` passes `:90`, and an OPEN or MERGED `prState` already yields `open: true` or `merged: true` (`:95-96`), which `releaseClaim` refuses as `pr-open` (`dispatch-verbs.ts:569-574`) today.

The path that reaches `:90` is a `pr-merged` run that exits non-zero with a code other than 3: a spawn failure, a `die` (exit 1, e.g. argument or config errors), or output `record` cannot parse. That is narrower than "a 429 between the two calls".

The daemon path is narrower still: `nothingDoneDecisions` sets `localEvidence` only where its own earlier `prOpen` read was `'unanswerable'` (`registryd.ts:2071, 2101-2103`; `ending-action.ts:387`). The release then needs a second `prState` that answers OPEN and a `prMerged` that fails outright. Step 3 of the script still refuses any file-changing commit (`plot-dispatch.sh` step 3), so the PR at risk carries only the claim commit. The plan states that limit correctly.

Citation nits: the drop is at `:90`, not `:88-89`. `plot-dispatch.sh:296-298` is the flag's parse; the skip of the PR checks is at `:1687`.

Related, not in scope but worth one line in the plan: `prReading` folds an answered `unknown` into `merged: false` (`:92`, `:96`). That is safe today only because a non-claim-only release runs the script's own `pr-state`/`pr-merged` checks, which refuse `*:unknown` (`plot-dispatch.sh:1705-1716`).

## 2. Slices and failing-before tests

One slice is the right size and lands alone.

Two of the four named tests do not fail before the fix as written:

- **The reader test.** If its stub makes `pr-merged` answer like the real script (print `unknown`, or exit 3), the reading is answered, refuses `pr-open`, and the test passes before the fix. The stub must exit non-zero with a code other than 3 (for example `exit 1` or `exit 5`). The test should name that path rather than "a 429 refusal".
- **The reader test harness.** The existing helper (`release-claim-reader.test.ts:8-22`) uses a branch that is not claimed, so `releaseClaim` returns `hadClaim: false` (`dispatch-verbs.ts:543-545`) before the PR reading counts. The new test must make the branch claimed (a `refs/remotes/origin/<branch>` ref so `listBranches(true)` lists it) and pass `localEvidence: 'claim-only'`. Before the fix it then reaches `claimReleaseShell` and answers 500 (no `plot-dispatch.sh` in `scriptDir`). After the fix it answers 409 `pr-open`.
- The CLOSED-with-`mergedUnread` test behaves the same before and after. It is a regression guard, not a failing-before test, and the plan should label it that way.

The two `dispatch-verbs` tests for OPEN and MERGED fail before the fix only because `mergedUnread` does not exist yet. That is a compile failure, not a behaviour failure.

## 3. What can go wrong

- **Request budget.** The planned design still spends the second call on a branch whose `prState` already says OPEN or MERGED. The existing tally test (`release-claim-reader.test.ts:25-34`) holds 2 calls. A short-circuit would save one call on every refusing release, which matters on the 800-per-hour Bitbucket token the plan cites.
- **Irreversible path.** With the fix, `claim-only` still licenses a release where `prState` fails outright. That is the case the flag exists for, and the script's step 3 still guards work. No new destructive path.
- **Interaction.** `ClaimReleasePrReading` has one producer (`prReading`) and one consumer (`releaseClaim`). No other caller reads the new field.

## 4. Open questions

"None" is right on design. The proposed MoSCoW tier is not: "Must" rests on the claim that a 429 on an 800-per-hour token reaches the hole, and a 429 does not (measured). With the reachable path being a failed spawn or a `die` after a fresh `prState` answer, Should fits.

## 5. Required amendments

1. **Motivation:** replace "A 429 between the two calls" with the reachable path: a `pr-merged` run that exits non-zero with a code other than 3. A host 429 answers `unknown` on exit 0 (`plot-host.sh:661`, `:4044`; measured), and exit 3 maps to `answered('unknown')` (`host-shell.ts:450-456`). Correct `:88-89` to `:90`, and cite `plot-dispatch.sh:1687` for the skip.
2. **Slice test comment:** the reader test stubs `pr-merged` to exit 1 (or 5), not to "fail with a 429", and the branch is claimed through a remote-tracking ref with `localEvidence: 'claim-only'`. Mark the CLOSED test as a guard.
3. **Notes:** change the proposed tier from Must to Should, or name a measured path that reaches `:90` in production.
4. **Approach (recommended, not required):** consider the smaller fix: in `prReading`, return `answered` right after `prState` where its state is OPEN or MERGED, and ask `prMerged` only for CLOSED or no PR. That needs no `mergedUnread` field and no change to `releaseClaim`, saves one host call per refusing release, and the decision stays where it is (`dispatch-verbs.ts:569`). The tally test at `release-claim-reader.test.ts:25` then gains an OPEN case that counts 1.
