## Implementation brief — verify-reaches-git-and-node-through-ports

- **Plan (canonical):** docs/plans/2026-12-12-verify-reaches-git-and-node-through-ports.md on main
- **Approved:** 2026-12-12, jwloka, plan-PR #4198 merged
- **Branch:** `bug/verify-reaches-git-and-node-through-ports` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** the PR review channel (`Review: pr`)

This is the only slice of the plan. Nothing waits on it and it waits on nothing.

### What to build

`packages/board/src/server/entry/verify.ts` imports `runProcess` (`:8`) and starts `git`, `node` and `pnpm` itself: a `git` helper at `:213` that carries seven calls (`:222`, `:398`, `:402`, `:470`, `:487`, `:803`, `:804`), the `node` hand-over at `:371` and `pnpm install --frozen-lockfile` at `:499`. CLAUDE.md "The Layering Rule" says a controller calls the domain and never spawns. The slice moves every one of those behind a port, and closes four Low findings of issue #1834 (#1627 M2, L3, L4, L5; #1632 L2, L3; #1663 L3) in the same branch.

Build, in this order:

1. **Git through `Refs`.** `defaultBranch()` replaces the `symbolic-ref` at `:222` (keep the host fallback and the `main` default). `resolve()` replaces the `rev-parse --verify` at `:402` and `:487`. `fetchRemoteHead()` replaces `fetch -q origin <main>` at `:398` and `:804`: `present` is success, `absent` and `unknown` are `fetch-failed`. Add two methods to `Refs`: `headOf(dir)` for `:470` and `configValue(key)` for `:803`. Each gets an implementation in `refs-git.ts` and an entry in `refs-fixture.ts`, and answers `PortResult` like its neighbours. No `git` literal remains in `verify.ts`.
2. **`VerifyRun` port.** New `ports/verify-run.ts` with `handOver(bundle, argv, options)` and `installDependencies(dir)`, each returning `PortResult<{ code, stdout, stderr }>`. New adapter in `adapters/verify-run/` over `runProcess`; `HANDOVER_TIMEOUT_MS` and the `PLOT_VERIFY_HANDOVER` environment word become constructor values; the adapter is the only place that names `node` and `pnpm`. `Context` gains `run: VerifyRun`; tests pass a recording fake. The port names no program.
3. **Panel labels.** `check` in `rules/panel.ts` returns the labels the juror's file failed (`failedLabels`); `entry/panel.ts:199-236` builds its stderr line from those only (#1627 L4). `readJuror` narrows its refusals with a type guard instead of the `(r as { why: string }).why` cast at `rules/panel.ts:244` (L3). `skills/plot-panel/README.md:98-101` shows a two-label call and its exit code (L5). Amend `docs/plans/2026-10-12-the-fleet-verifies-what-it-delivered.md:109` to say the CLI and `readJuror` take a label list (M2).
4. **Uncounted badge.** `refutedBadge` (`rules/verification-record.ts:155`) answers `refuted` where the state is `refuted` and the count is 0, and `<n> refuted` otherwise. `card-presentation.ts:711` drops its `refuted > 0` test and renders the domain's text.
5. **Supported claim keeps its issue.** `verificationBody` (`rules/verification.ts:179-192`) reads `notes` for any verdict that has one; a supported line ends `— was #<n>`. A claim that never carried an issue renders as today.
6. **Record-commit cache.** The two loops at `board.ts:2733` and `:3022` ask one helper that holds answers per `(file, ref SHA)` for the process's life, keyed by the `origin/<main>` SHA the board reads each build. A moved SHA drops the whole map. A failed read is not stored. `Refs.recordCommit` stays the one reader.

### Settled decisions — do not re-derive

- **`VerifyRun` is a new port, not `BoundedRun`.** `BoundedRun` (`ports/bounded-run.ts`) runs a shell child under a deadline and reaches its descendants; the hand-over is a plain `node` child with one environment word, and the process-group contract is more than it needs. The plan's recommendation stands.
- **The CI spawn ratchet stays at `allowed=9`; do not edit `ci.yml:1911`.** `One place reaches a process` (`ci.yml:1909`) greps `spawn` and `execFile` outside `adapters/`. `verify.ts` calls `runProcess`, which lives in `adapters/`, so it holds 0 of the 9 counted sites (they sit in `idea.ts`, `deliver.ts`, `fleet.ts`, `continuation.ts`). Lowering the number to make the slice look earned is the gate driving the design. Name the measured count in the changeset. No new gate here; a gate for `runProcess` callers is its own plan.
- **The badge word is `refuted`, not `? refuted`.** The detail text says no claim line could be counted, so the badge never claims a number it did not read.
- **`scriptsRel` is not in scope.** `toolsSourceOf` (released in v2.47.0) fixed the adopting-repository assumption; `:411-427` already falls back to the installed Plot.
- **#1627 L2, the "From #1624" note and #1624 M3 to M5 and L1 to L4 are not in scope.** They stay on #1834.
- **The cache holds an answer, never a verdict.** CLAUDE.md "Answers, never verdicts" applies: store `Refs.recordCommit` answers only, never a derived state.
- **Absent is not false.** `Refs` answers `PortResult` with `unknown`/`unaskable`; the new methods answer `unaskable` outside a repository, and the entry reads the exit code or the result tag, never the emptiness of the output.
- **New functions are arrows** (`export const f = (…) => …`). Domain TSDoc states what an export does, its parameters, its result and how it fails; reasoning goes in the commit message.

### Done when

The plan's `## Done when` and the slice's `<!-- tests -->` block are the specification. The assertions that exist because a naive change would pass without them:

- **A source test asserts `verify.ts` holds no string literal `'git'`, `'node'` or `'pnpm'` as a command.** It catches a port added beside the old calls instead of replacing them (fails before: seven git calls).
- **`verify.test.ts` with a recording `VerifyRun` and a fixture `Refs`:** `prepare`, `claims` and `record` issue no process through any other seam. It catches a second path that still spawns.
- **`test/reconcile/verify-pinned-run.test.mjs` passes before and after.** It catches a port that breaks the real prepare, hand-over and install in the sandbox.
- **`Refs.headOf` and `Refs.configValue` over a git sandbox** answer the tree's HEAD and the config value, and answer `unaskable` outside a repository. It catches an empty string read as "no value".
- **`failedLabels`** returns only the unsatisfied labels, and `readJuror`'s refusal text names no satisfied label. It catches the stderr that lists every label.
- **`refutedBadge`** answers `refuted` for state `refuted` with count 0, and nothing for `supported`, `stale` and `unverified`. It catches a badge that appears for every state.
- **`verificationBody`** renders a supported claim with a note as `supported — … — was #12`, and a refuted claim as before.
- **The Delivered card of a plan whose only claim line has no countable text shows the refuted badge.** It catches a domain fix the card never renders.
- **The record-commit helper** asks `Refs.recordCommit` once per plan across three builds at one SHA, asks again after the SHA moves, and stores no failed answer (fails before: 3 calls per plan).
- **`test/reconcile/panel-cli.test.mjs`:** `check Position a,b Claim-1 x,y lens` on a file that satisfies `Position` and not `Claim-1` exits 3 and names only `Claim-1` on stderr.

Plus the repo gates. Commit, then run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints; the suites in the `CI suites` key run in CI and a failure there comes back as a correction. Run no full suite and no `test:e2e`. Add a changeset (`'plot'` or `'@plot-pm/board'`, description first, `bumps:` block last) that states the measured ratchet count. A generated bundle must not appear in the diff (`scripts/check-no-bundle-diff.sh`). Update the TSDoc of `Context`, `prepareTools`, `handOver`, `check` and `refutedBadge`, and the `board/plot-verify.mjs` row in `skills/plot/scripts/README.md` if its text names the spawned programs.

This slice touches no `.sh` file. If that changes, `scripts/check-shell-lines.sh` refuses a pull request whose shell under `skills/` is longer than at its merge base: pay for growth in the same change, by removing shell elsewhere or writing the rule in the domain and asking it through a bundle. The gate counts commands, not lines, stores no number and has no override.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves); it records `→ #<number>` in the plan. Never run `gh pr create` and never edit the plan's slice line by hand. Push the first real commit as soon as it exists. If the sprint-membership check in a PR comment asks for it, the plan already names `Sprint: plot-runs-what-is-installed`.

### Scope guard

This branch owns:

- `packages/board/src/server/entry/verify.ts`, `entry/panel.ts`, `packages/board/src/server/board.ts` (the two record-commit loops only) and `card-presentation.ts:711`
- `packages/domain/src/ports/refs.ts`, `ports/verify-run.ts`, `adapters/refs-git.ts`, `refs-fixture.ts`, `adapters/verify-run/`
- `packages/domain/src/rules/panel.ts`, `verification-record.ts`, `verification.ts`
- `skills/plot-panel/README.md`, `skills/plot/scripts/README.md` (one row), the amendment at `docs/plans/2026-10-12-the-fleet-verifies-what-it-delivered.md:109`, the changeset and the tests named above

No other slice of this plan exists. No file in these paths changed on `main` between `2dc31b792` (the plan's verification point) and `ee3ff6fb2`, so the plan's line numbers hold. Other plans in flight (`the-review-nits-of-october-close-round-two`, `a-quoted-pr-arrow-names-no-pr`) were not checked for overlap with `board.ts`; run `git fetch` and look at `git diff origin/main` on `board.ts` before the rebase.

If the panel, badge and cache fixes make the branch too large for review, the plan's Notes name the split: panel, badge and cache as the second slice, the port work as the first, no dependency between them. Report it rather than splitting on your own.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
