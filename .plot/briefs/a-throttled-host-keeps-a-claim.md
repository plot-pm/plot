## Implementation brief — a-throttled-host-keeps-a-claim

- **Plan (canonical):** `docs/plans/2026-12-05-a-throttled-host-keeps-a-claim.md` on main
- **Approved:** 2026-12-05, jwloka, plan-PR #3907 merged
- **Branch:** `bug/a-throttled-host-keeps-a-claim` (base: `main`)
- **Ends as:** one PR to main
- **Review of the code:** per repo convention. The plan has one slice and nothing waits on it.

### What to build

A claim release must stop deciding on a host reading it does not hold. Fixes #2783 (the MEDIUM finding only).

The failure, measured on 2026-12-05 at `c7a75820d`:

- `prReading` (`packages/fleet/src/shared/release-claim-reader.ts:90`) returns `failed()` or `unaskable()` where `pr-merged` exits non-zero with a code other than 3. It drops the `prState` answer it already holds. `releaseClaim` then reads that unanswered reading with `localEvidence: 'claim-only'` as a licence to release.
- An answered `unknown` from `prMerged` reads as `merged: false` (`:92`, `:96`). With a CLOSED state or no PR, the domain then decides a release with no `viaLocalEvidence`. This contradicts the reader's own contract that silence never reads as no PR.
- An unanswered reading refuses with "could not ask the host about <branch>'s pull requests" (`dispatch-verbs.ts:562-565`) although the host did answer the PR question.
- The reader's 409 result carries the refusal's reason, not its sentence (`:131-135`), so fleetd's `nothing-done` line prints only `pr-open`.

The change, in order:

1. `prReading` returns `answered` right after `prState` where the state is OPEN or MERGED, with `open` and `merged` from the state. It asks `prMerged` nothing. `releaseClaim` refuses it `pr-open` as today.
2. For a CLOSED state or no PR, `prReading` asks `prMerged`. `merged` gives `merged: true`. `not-merged` gives the answered reading as today. A `prMerged` that does not answer, and one that answers `unknown`, give an answered reading with `merged: false` and `mergedUnread: true`, keeping the state and number the host gave. `ClaimReleasePrReading` gains the optional `mergedUnread`.
3. `releaseClaim` reads `mergedUnread` as the unanswered case. `localEvidence: 'claim-only'` licenses the release with `viaLocalEvidence: true`. Any other evidence refuses `pr-open` with this sentence: `plot-dispatch: the host answered <branch>'s pull request (#<n>, <state>) but could not say whether the branch ever merged — a release deletes a ref that cannot be re-created; the next attempt asks again.` Use `no pull request` in place of `(#<n>, <state>)` where none exists. The fully unanswered reading keeps its existing sentence.
4. The reader's 409 result for a domain refusal carries `<reason>: <detail>` instead of the bare reason (`:134`).

The plan is canonical; this is orientation.

### Decisions the plan settles — do not re-derive them

**A 429 does not reach this hole.** `plot-host.sh pr-merged` sends every failed host call, a 429 included, through `miss_or_unknown` (`plot-host.sh:661`, used at `:4044` and `:4062`), which prints `unknown` and exits 0. The adapter maps exit 3 to `answered('unknown')` too (`host-shell.ts:448-456`). Two panel jurors measured `unknown`, exit 0, against a 429 stub and a bad token. Do not write a test that expects a 429 to reach `failed()`; the narrow hole is exit 1, exit 4, a spawn failure, a bound kill or an unrecognised word.

**`unknown` counts as unread.** Alternative: keep `unknown` as not merged. Rejected: the domain decision must match what the script decides on `*:unknown` (`plot-dispatch.sh:1702-1713`), and the script only refuses it after two more host calls on a host already throttled.

**Behaviour change, stated and accepted.** A CLOSED or no-PR state with an `unknown` merge and claim-only evidence now releases through local evidence and skips the script's PR checks (`plot-dispatch.sh:1687-1716`), where today the script refuses on `*:unknown`. The script's step 3 still refuses a file-changing remote commit.

**Local evidence never overrides OPEN or MERGED.** It applies only where the host did not say the PR is open or merged.

**Callers.** Only fleetd's nothing-done step passes `claim-only` (`registryd-main.ts:3540`). The board's release route and `plot-ask.mjs release-claim` pass `localEvidence: 'unknown'` and refuse as before; their refusal text now names the new sentence for a partial reading.

**Out of scope, filed as #3909:** a failed `prState` with claim-only evidence consulting the PR index, and the release's unpinned, unleased `git push --delete`. Change neither. The two LOW findings on #2783 stay on the issue.

**Rules carried over:** absent is not false; read the exit code, not the emptiness. The index never says no.

### Done when

The plan's `## Done when` list and the test comment in its slice are the specification. Lift these, which a naive implementation passes without:

- `release-claim-reader.test.ts` claims the branch through a `refs/remotes/origin/<branch>` ref so `listBranches(true)` lists it. Without that, `claimed` is false and the test never reaches the decision it targets.
- A stub `plot-dispatch.sh` in `scriptDir` records whether it ran. It catches an implementation that refuses in the domain but still runs the release.
- `prState` OPEN counts 1 host call and refuses `pr-open` with no release. It catches a reading that still asks `prMerged`.
- `prState` CLOSED with `pr-merged` printing `unknown` on exit 0, evidence `unknown`: refuses with the new sentence, runs no release.
- `prState` CLOSED with `pr-merged` exiting 1 (a real non-zero exit, not 3), evidence `unknown`: refuses with the new sentence.
- The 409 result's detail names the sentence. It catches a reader that still returns the bare reason.
- `workflows-dispatch-verbs.test.ts`: a CLOSED reading with `mergedUnread` and `localEvidence: 'unknown'` refuses `pr-open` with the sentence. The same with `claim-only` releases with `viaLocalEvidence`.
- Guards that pass before and after: CLOSED with exit 1 and claim-only releases with `--claim-only`; the existing tally test (`:25-34`, NONE state, 2 calls); an OPEN reading with claim-only still refuses.

Plus: a changeset for `plot` with the description first and any `bumps:` block last. The plan's Changelog lines are the description. Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. List no full suite.

`scripts/check-shell-lines.sh` refuses a pull request whose shell under `skills/` is longer than at its merge base. This slice should touch no `.sh` file. If it does, pay for the growth in the same change: remove shell elsewhere, or write the rule in the domain and ask it through a bundle. The gate counts commands, not lines. Joining statements with `;` or `&&` is not a payment. The gate stores no number and has no override.

The arrow-function rule applies to every function you write or rewrite. `prReading` is rewritten, so it becomes an arrow. Leave its neighbours alone. TSDoc states what the export does, returns and how it fails, with no history.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves), which records `→ #<number>` in the plan. Never run `gh pr create` and never edit the plan by hand. Push the first real commit as soon as it exists.

### Scope guard

This branch owns:

- `packages/fleet/src/shared/release-claim-reader.ts` and its test
- `packages/domain/src/workflows/dispatch-verbs.ts` and its test (`workflows-dispatch-verbs.test.ts`)
- the `ClaimReleasePrReading` type
- one changeset

It does not touch `plot-dispatch.sh`, `plot-host.sh` or `host-shell.ts`. The plan has one slice, so no other slice of it runs. If you find something the plan did not anticipate, report it rather than improvising outside scope.
