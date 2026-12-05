# Juror: failure-and-cost lens

Position: amend

## What I read and what I ran

Read: the plan; issue #2783 (body and comments); `packages/fleet/src/shared/release-claim-reader.ts`; `packages/domain/src/workflows/dispatch-verbs.ts:435-575`; `packages/domain/src/adapters/host/host-shell.ts:425-540`; `packages/domain/src/adapters/run-script.ts:285-305`; `skills/plot/scripts/plot-host.sh` (`miss_or_unknown` :652-661, `failed_code` :684-685, `pr-merged` :4033-4066, `bb()` :3780-3796); `skills/plot/scripts/plot-dispatch.sh:285-298, 1680-1860`; `packages/fleet/src/server/entry/registryd-main.ts:3530-3545`; `packages/fleet/src/server/entry/registryd.ts:2000-2160`; `packages/fleet/test/unit/release-claim-reader.test.ts`.

Ran: `GH_CONFIG_DIR=<empty> GH_TOKEN=invalid bash skills/plot/scripts/plot-host.sh pr-merged bug/nonexistent-x` printed `unknown` with exit 0; the same for `pr-state` exited 3. No test suite was run.

## 1. Does the plan solve the stated problem?

Partly. The fix is correct for the case it names, but the motivation describes a mechanism the code does not have.

- **A throttled `pr-merged` does not fail; it answers `unknown`.** `plot-host.sh pr-merged` sends every host failure on both backends through `miss_or_unknown` (:652-661), which prints `unknown` and exits 0. A Bitbucket throttle (`bb` exit 75) fails inside `bb_branch_query` and reaches the same function (:4060-4063). The adapter also maps exit 3 to `answered('unknown')` (`host-shell.ts:448-456`). Measured: a 401 printed `unknown`, exit 0.
- **So `prReading` already keeps an OPEN or MERGED state through a 429.** The 429 gives `answered('unknown')`, so line 90's `failed()` does not run. Then `open` comes from `state === 'OPEN'` (:95) and `merged` from `state === 'MERGED'` (:96), and `releaseClaim` refuses `pr-open` (`dispatch-verbs.ts:566-571`). Line 90 runs only on a spawn failure, a bound kill, an unrecognised word, or exit 4 (`unaskable`). The plan fixes a real but narrow path. The issue's "429 between the two calls" scenario, and the Motivation and Notes paragraphs that repeat it, overstate the risk on `main` today. The Must tier rests on that claim.
- **The plan misses that `unknown` reads as not merged.** `merged.value === 'unknown'` gives `merged: false` (:92, :96). A CLOSED or null state with an unknown merge therefore becomes an answered "no PR, not merged" reading. `releaseClaim` then decides a release with no `viaLocalEvidence`. The script then runs without `--claim-only`, asks both host questions again, and refuses on `*:unknown` (`plot-dispatch.sh:1709-1713`). The shell catches it, so nothing is deleted. But the domain decision contradicts the reader's own doc comment ("silence never reads as no PR", :73-74), and it costs two more host calls on a host that is already throttled.

Citation drift (minor): the `failed()` return is `release-claim-reader.ts:90`, not `:88-89`. `dispatch-verbs.ts:554` is correct.

## 2. Slices

One slice is the right size, and it can land alone. Two of the named tests do not fail before the fix as the plan writes them:

- **The reader test.** If the stub models a real 429, `pr-merged` echoes `unknown` and exits 0 (or exits 3). That gives `answered('unknown')`, and today's code already refuses OPEN, so the test passes before the fix. The stub must exit with a code that `resultOf` maps to `failed` (1 or 5, `run-script.ts:298-299`). The plan must say that this models a broken call, not the script's 429 contract.
- **The fixture.** The existing fixture (`release-claim-reader.test.ts:13-22`) uses an unclaimed branch, so `releaseClaim` returns `hadClaim: false` (`dispatch-verbs.ts:550-552`) before it reads the PR. The new test must make the branch claimed: a remote ref that `listBranches(true)` lists, or a manifest. Otherwise it never reaches `pr-open`.

The dispatch-verbs tests are domain-level and do fail before the fix, because the `mergedUnread` form does not exist today.

## 3. What can still go wrong after the fix

- **The dominant residual path: `prState` itself fails.** The only claim-only caller is `registryd-main.ts:3536-3541`. Its `localEvidence` is set only where the ending rule already read `prOpen` as `'unanswerable'` (`registryd.ts:2010`), so it runs when the host is already failing. Then `prState` most likely fails too (exit 3/5/6). `prReading` returns at :87 without asking anything else, and `--claim-only` skips both PR checks (`plot-dispatch.sh:1687`). A PR whose branch holds only empty commits (a person's PR, or a branch whose file commits were force-pushed away) then closes when the ref is deleted. The plan leaves this path open and does not say so. A free guard exists: fleetd's PR index (`.plot/state/index/github.json`). An OPEN or MERGED row for the branch is positive evidence that a PR exists. Refusing on that row is the safe direction, and the index still never says "no PR". It costs no host call.
- **Undo cost.** The script deletes with `git push -q origin --delete "$br"` (`plot-dispatch.sh` ~:1850), with no lease and no pin. `loose-delete`, by contrast, pins at `refs/plot/reaped/<branch>/<sha>` before it deletes. Restoring a wrongly deleted claim ref depends on a local `refs/remotes/origin/<br>` that a fetch with prune removes. On GitHub, a PR closed by head deletion reopens only after the ref is restored. I did not check Bitbucket's behaviour for a PR whose source branch was deleted. The only content lost is an empty claim commit, but review history on the PR is lost with it.
- **Request budget.** The fix adds no call. It could save one: where `prState` answers OPEN or MERGED, the decision is already final, so the reader need not ask `prMerged`. That also removes the partial window for those two states. The existing tally test (`:25-34`, NONE state, 2 calls) still holds.
- **Window between decision and script.** With `--claim-only` the script asks the host nothing. A PR opened between the TypeScript read and the delete (seconds) is not seen. The risk is low and the plan does not name it.
- **Other callers of the same answer.** The board route (`packages/board/src/server/release-claim.ts:63`), the board entry (`main.ts:320`) and `plot-ask.mjs release-claim` pass `localEvidence: 'unknown'`. For them the partial form refuses exactly as `failed()` does today, so nothing changes. `loose-delete` reads `prState`/`prMerged` on its own path and already refuses `unaskable` on an unknown merge (CLAUDE.md, loose-delete paragraph), so this change does not touch it.

## 4. Open questions

"None" is not correct. Two questions carry design weight:

- **Q1: Does a `prMerged` answer of `unknown` count as `mergedUnread`?** Recommended answer: yes, so the reading stops saying `merged: false` when the host said nothing. The plan must name the consequence. For a CLOSED or null state with claim-only evidence, the fleet then releases through local evidence and the script's PR checks are skipped. Today the script refuses that release. The deleted ref then holds only empty commits on a branch whose PR is closed or absent, which is acceptable, but it is a behaviour change and needs its own test.
- **Q2: Does a failed `prState` with claim-only evidence consult the PR index before it licenses the release?** Recommended answer: yes. An OPEN or MERGED row refuses `pr-open`, and a missing or unreadable index changes nothing. This covers the path that unattended throttling actually takes.

## 5. Required amendment

- **Motivation:** state that `pr-merged` maps a host failure, 429 included, to `unknown` (`plot-host.sh:652-661`, `host-shell.ts:448-456`). State that an OPEN or MERGED state already refuses through a 429, and that `failed()` at `:90` is reached only by a spawn failure, a bound kill, an unrecognised word or exit 4. Re-tier the Notes' Must claim on that basis, or justify it with the Q2 path.
- **Design › Approach:** treat `answered('unknown')` from `prMerged` exactly as an unanswered merge (`mergedUnread`). Skip `prMerged` where `prState` answers OPEN or MERGED.
- **Design › Open Questions:** add Q1 and Q2 above with their recommended answers. Either take Q2 into this slice or file it as a follow-up issue named in Notes.
- **Slices › tests:** the reader test claims the branch (remote ref or manifest) and stubs `pr-merged` with an exit that `resultOf` maps to `failed` (1 or 5). Add a reader test where `pr-merged` echoes `unknown` and `pr-state` answers CLOSED, and assert the reading is partial, not `merged: false`.
- **Notes:** file the unpinned, unleased `git push --delete` in `--release` as a separate issue. `loose-delete` already shows the pin-then-lease pattern.
