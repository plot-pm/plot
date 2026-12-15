# Verify reaches git and node through ports

> `packages/board/src/server/entry/verify.ts` imports `runProcess` and starts `git`, `node` and `pnpm` itself, seven `git` calls, one `node` hand-over and one `pnpm install`, so the controller spawns where the layering rule says it never does; the entry asks `Refs` for the git answers and one port for the two commands that run a program, and the review findings that still hold on the verification panel and the verification record close in the same slice.

## Status

- **State:** Released
- **Type:** bug
- **Sprint:** plot-runs-what-is-installed
- **Issue:** #1834
- **Assignee:** jwloka
- **Review:** pr
- **Impl:** own branches
- **Approved:** 2026-12-12, jwloka, plan-PR #4198 merged
- **Started:** 2026-12-12, Jan Wloka, `bug/verify-reaches-git-and-node-through-ports`
- **Delivered:** 2026-12-12
- **Released:** 2026-12-15, v3.0.0

## Changelog

- `plot-verify.mjs` starts no process of its own. Its git questions go through `Refs`, and the hand-over to the tools tree's bundle and the `pnpm install` in `pin/` go through one port that an adapter implements.
- `plot-panel.mjs check` names only the labels a juror failed, `readJuror` narrows its refusals with a type guard, and `skills/plot-panel/README.md` shows the multi-label call.
- A `refuted` verification state whose claim lines carry no countable claim draws a badge, so the card shows the state.
- A claim refuted with an issue and later supported keeps its issue on the line as `supported — was #<n>`.
- The board reads the Delivered record commit of all Delivered plans in one pass, cached by the default branch's SHA.

<!-- Board impact: the Delivered card's verification badge gains one case (a refuted state with no countable claim). The plan format, the template, the helper scripts and the `docs/plans` layout do not change. The `## Verification` line of a supported claim may end in `— was #<n>`, which `CLAIM_LINE` already reads as part of the claim text. -->

## Motivation

Issue #1834 tracks the findings of the verification panel and the pinned run that stay open on `main`: #1627 (M2, L2 to L5), #1632 (L2, L3) and #1663 (L3). A 2026-12-11 re-triage found most of them holding. Verified on `origin/main` at `2dc31b792` on 2026-12-12; the line numbers below are today's.

**Held and in scope:**

- **The verify controller spawns.** `verify.ts:8` imports `runProcess` from `adapters/run-script`. `git` at `:213` carries seven calls (`:222`, `:398`, `:402`, `:470`, `:487`, `:803`, `:804`), `node` at `:371` is the hand-over, and `pnpm install --frozen-lockfile` at `:499` runs in `pin/`. CLAUDE.md, "The Layering Rule": a controller calls the domain and never spawns, and scripts and processes are reached from an adapter. The entry already holds `ctx.refs`, `ctx.host`, `ctx.trees` and `ctx.scripts`, so the seam exists for most of it: `Refs.defaultBranch` (`ports/refs.ts:239`), `Refs.resolve` (`:267`) and `Refs.fetchRemoteHead` (`:964`) answer what `:222`, `:402`, `:487`, `:804` ask. Neither `git config user.name` (`:803`) nor a `rev-parse HEAD` in another tree (`:470`) has a method yet.
- **The CI ratchet does not count these sites.** `One place reaches a process` (`.github/workflows/ci.yml:1909`) greps `spawn` and `execFile` outside `adapters/` and counts 9 today against `allowed=9`, in `idea.ts`, `deliver.ts`, `fleet.ts` and `continuation.ts`. `verify.ts` calls `runProcess`, which lives in `adapters/`, so it holds 0 of the 9 and the ratchet number does not move with this change. The gate does not see this crossing, and the plan does not add a gate for it (see `[question-gate]`).
- **#1627 M2.** `docs/plans/2026-10-12-the-fleet-verifies-what-it-delivered.md:109` says the per-claim send-back is "in `skills/plot-panel/SKILL.md` only". The shipped change extends the CLI: `check` takes further `<label> <positions>` pairs (`packages/board/src/server/entry/panel.ts:199-236`) and `readJuror` takes a list of commitments (`packages/domain/src/rules/panel.ts:225`).
- **#1627 L3.** `rules/panel.ts:244` casts `(r as { why: string }).why`.
- **#1627 L4.** `entry/panel.ts:232` builds the refusal text from every commitment, satisfied ones included.
- **#1627 L5.** `skills/plot-panel/README.md:98-101` shows only the single-label `check`.
- **#1632 L2.** `board.ts:2733` and `:3022` each call `refs.recordCommit` once per Delivered plan on every board build, in sequence, and `refs-git.ts` answers each with one `git log -p`.
- **#1632 L3.** `verificationOf` (`rules/verification-record.ts:134-140`) answers `refuted` when a line matches `CLAIM_LINE` with `refuted`, while `refutedClaims` (`:85-105`) skips a line with fewer than two ` — ` parts. Such a plan has state `refuted`, count 0, and `refutedBadge` (`:155`) returns `''`, so the card shows nothing for the state.
- **#1663 L3.** `verificationBody` (`rules/verification.ts:179-192`) reads `notes` only for a `refuted` verdict, so a claim refuted with an issue and later supported renders without it.

**Dropped as no longer holding or not a code change:**

- **`scriptsRel` assumes the adopting repository (`:951`).** The released plan `verify-runs-the-installed-plot-in-an-adopting-repository` (v2.47.0) added `toolsSourceOf`. `scriptsRel` now names only the vendored path inside the tools worktree (`:411`), and `:412-427` falls back to the installed Plot. The assumption is gone.
- **#1627 L2** (an older bundle ignores the extra pairs). The verify run uses the tools tree at `origin/main` or the installed Plot, and the plugin ships skill text and bundle together; no code change follows.
- **#1627 "From #1624"** (`fold` reads every `verify-*.md`). The note records an effect and asks for no change.
- **#1624 M3 to M5, L1 to L4** are not named in this brief's scope and stay on #1834.

## Design

### Approach

- **`[decision-git-through-refs]` The entry asks `Refs` for every git answer.** `defaultBranch()` replaces the `symbolic-ref` call at `:222` (the host fallback and `main` stay as today), `resolve()` replaces the `rev-parse --verify` calls at `:402` and `:487`, and `fetchRemoteHead()` replaces the `fetch -q origin <main>` at `:398` and `:804`, with `present` as success and `absent` or `unknown` as `fetch-failed`. Two methods are new on `Refs`, `headOf(dir)` for `:470` and `configValue(key)` for `:803`, each with a `refs-git.ts` implementation and a `refs-fixture.ts` entry. Each answers `PortResult` like its neighbours. No `git` literal remains in `verify.ts`.
- **`[decision-run-port]` One new port runs the two programs that are not git.** `ports/verify-run.ts` declares `VerifyRun` with `handOver(bundle, argv, options)` and `installDependencies(dir)`, each returning `PortResult<{ code, stdout, stderr }>`. The adapter in `adapters/verify-run/` uses `runProcess`, keeps `HANDOVER_TIMEOUT_MS` and the `PLOT_VERIFY_HANDOVER` environment word as constructor values, and is the only place that names `node` and `pnpm`. The port names no program: the entry says what it wants done, the adapter says how. `Context` gains `run: VerifyRun`; the tests pass a recording fake.
- **`[decision-ratchet-unchanged]` The CI ratchet number stays 9.** The slice removes 0 of the counted sites, because `runProcess` already lives in `adapters/`. The slice states the count it measured in the changeset and does not edit `ci.yml:1911`.
- **`[decision-panel-labels]` `check` names only the failed labels.** `check` in `rules/panel.ts` returns the labels the juror's file failed, and `entry/panel.ts` builds the stderr line from those commitments. A juror that satisfied `Position` and missed `Claim-3` reads `must write 'Claim-3: <…>'`, not all labels. `readJuror` narrows its refusals with a type guard in place of the cast at `:244`. `skills/plot-panel/README.md` shows a two-label call and its exit code. Amend `docs/plans/2026-10-12-the-fleet-verifies-what-it-delivered.md:109` to state that the CLI and `readJuror` take a label list (#1627 M2).
- **`[decision-badge-uncounted]` A `refuted` state with no countable claim draws a badge.** `refutedBadge` answers `refuted` (the state word, no count) where the state is `refuted` and the count is 0, and `<n> refuted` otherwise. The card's `piece` condition at `card-presentation.ts:711` drops its `refuted > 0` test and reads the domain's text. The rule stays in the domain; the card renders it.
- **`[decision-was-issue]` A supported claim keeps its issue as `— was #<n>`.** `verificationBody` reads `notes` for any verdict that has one, and a `supported` line ends in `was #<n>` (the issue's own reference form). The plan's "keeps each issue number on its claim's line" then covers the supported case. A claim that never carried an issue renders as today.
- **`[decision-record-commit-cache]` The board reads the Delivered record commits once per default-branch SHA.** The two loops at `board.ts:2733` and `:3022` ask a helper that holds the answers per `(file, ref SHA)` for the process's life and re-asks when the SHA moves. A moved SHA drops the whole map. The cache holds an answer, never a verdict, and `Refs.recordCommit` stays the one reader. A failed read is not stored.

### Open Questions

- [ ] `[question-gate]` Does a gate count `runProcess` and `runProcessSync` callers outside `adapters/`? The ratchet at `ci.yml:1909` misses this crossing, and `verify.ts` is one of its sites. Recommendation: no gate here. Count the callers in the slice, name the number in the changeset, and file the gate as its own plan with its own measurement.
- [ ] `[question-run-port-shape]` Does `VerifyRun` reuse `BoundedRun` (`ports/bounded-run.ts`) instead of a new port? `BoundedRun` runs a shell child under a deadline and reaches its descendants; the hand-over is a plain `node` child with one environment word. Recommendation: a new small port, because `BoundedRun`'s process-group contract is more than the hand-over needs.
- [ ] `[question-badge-word]` Does the uncounted badge read `refuted` or `? refuted`? Recommendation: `refuted`, and the detail text says no claim line could be counted, so the badge never claims a number it did not read.
- [ ] `[question-cache-bound]` Does the record-commit cache also drop on a fetch the board did not start? Recommendation: key by the `origin/<main>` SHA the board reads each build, so a moved ref drops it without a timer.

## Slices

### Verify asks ports

- `bug/verify-reaches-git-and-node-through-ports` — `verify.ts` holds no `git`, `node` or `pnpm` literal: git answers come from `Refs` (two new methods), the hand-over and the install from `VerifyRun`; `plot-panel.mjs check` names only failed labels and the cast becomes a type guard; the badge, the supported claim line and the record-commit cache close #1632 and #1663 <!-- builds: Refs.headOf and Refs.configValue in ports/refs.ts, refs-git.ts and refs-fixture.ts; ports/verify-run.ts and adapters/verify-run/; the Context field and every git, node and pnpm call in packages/board/src/server/entry/verify.ts; failedLabels in packages/domain/src/rules/panel.ts and entry/panel.ts; refutedBadge in rules/verification-record.ts and card-presentation.ts:711; verificationBody in rules/verification.ts; the record-commit helper in packages/board/src/server/board.ts; skills/plot-panel/README.md; the amendment at line 109 of the delivered plan --> <!-- tests: tests that fail before the change. packages/board/test/unit/verify.test.ts: with a recording VerifyRun and a fixture Refs, prepare, claims and record issue no process through any other seam, and a source test asserts verify.ts holds no string literal 'git', 'node' or 'pnpm' as a command (fails before: seven git calls). test/reconcile/verify-pinned-run.test.mjs: the pinned run still prepares, hands over and installs in the sandbox (passes before and after). packages/domain/test: Refs.headOf and Refs.configValue over a git sandbox answer the tree's HEAD and the config value and answer unaskable outside a repository (fails before: the methods are missing); failedLabels returns only the labels not satisfied, and readJuror's refusal text names no satisfied label (fails before: stderr lists every label); refutedBadge answers refuted for state refuted and count 0, and answers nothing for supported, stale and unverified (fails before: ''); verificationBody renders a supported claim with a note as `supported — … — was #12` and a refuted claim as before (fails before: the note is dropped). packages/board/test: the Delivered card of a plan whose only claim line has no countable text shows the refuted badge (fails before: no badge); the record-commit helper asks Refs.recordCommit once per plan across three builds at one SHA, asks again after the SHA moves, and stores no failed answer (fails before: 3 calls per plan). test/reconcile/panel-cli.test.mjs: `check Position a,b Claim-1 x,y lens` on a file that satisfies Position and not Claim-1 exits 3 and names only Claim-1 on stderr. --> → TBD → #4203

## Notes

Created on 2026-12-12 from issue #1834 and its members #1627, #1632 and #1663. The sprint file is unchanged and `Sprint:` stays empty until a person assigns it.

The slice stays one branch. The git methods and the run port change the same file the badge and panel changes do not touch, but each part is small and the tests share the fixtures; if a reviewer asks to split, the panel, badge and cache fixes (#1627, #1632, #1663) form the second slice and the port work the first, with no dependency between them.

Design direction from the brief is adjusted in two places. The brief says to lower the CI spawn ratchet where sites go away: none of `verify.ts`'s sites is counted, so the number stays 9 (`[decision-ratchet-unchanged]`). The brief says `scriptsRel` assumes the adopting repository: the released plan fixed that, and the plan drops it.

**Docs to update:** the TSDoc of `Context`, `prepareTools`, `handOver`, `check` and `refutedBadge`; `skills/plot-panel/README.md`; the `board/plot-verify.mjs` row in `skills/plot/scripts/README.md` if its text names the spawned programs; the changeset.

**Proposed MoSCoW tier:** Could. Nothing misbehaves for a user today: the crossing is a layering debt the gate does not see, and the panel, badge and line findings are Low.
