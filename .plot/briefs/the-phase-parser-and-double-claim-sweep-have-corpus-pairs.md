## Implementation brief — the-phase-parser-and-double-claim-sweep-have-corpus-pairs

- **Plan (canonical):** docs/plans/2026-12-11-the-phase-parser-and-double-claim-sweep-have-corpus-pairs.md on main
- **Approved:** 2026-12-11, jwloka, plan-PR #4163 merged
- **Branch:** `bug/the-phase-parser-and-double-claim-sweep-have-corpus-pairs` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** per repo convention (plot-review on the PR)

One slice, nothing above or below it, no `waits:` line.

### What to build

Two rules exist twice, in TypeScript and in shell, and no test compares them. CLAUDE.md "A Shell Script Asks The Domain" requires a corpus pair for every declared duplicate. Build both pairs, and align the domain to the shell where they disagree.

Observed on 2026-12-11 against `origin/main`:

- `planPhaseOf` (`packages/domain/src/rules/phase-gate.ts:51`) and `plot-plan-meta.sh`'s `phase` disagree on 2 of the 5 edge cases of #1563. A plan with front matter `status: draft` and `State: TBD` reads `UNKNOWN` in the shell and `draft` in the domain. A `Phase: Draft` line before `State: Approved` reads `approved` in the shell and `draft` in the domain. `statusStateOf` (`state-transition.ts:19`) also skips no fenced lines.
- Section 14 of `plot-reconcile-scan.sh` drops a plan with phase `NONE` and a group whose plans all read `delivered`, `released`, `superseded` or `rejected`. `doubleClaimedBranches` (`pulse.ts:95`) reads no phase, so the board (`fleet.ts:7371`) flags a terminal group that `/plot-reconcile` does not.
- #1615 L1-L3: the `Plan:draft` refusal in `workflow-phases.ts:88` does not say the prefix is case-sensitive, the duplicate refusals at `:101` and `:117` name one holder, and `entities/workflow.ts:102` casts `phaseWorkflows(DEFAULT_PHASE_MAP)`.

Build, in this order:

1. `packages/domain/corpus/plan-phase.corpus.test.ts`, following `branch-claims.corpus.test.ts`: `compareField` with `SIDES = { left: 'rule', right: 'shell' }`, `readPlanMeta` from `corpus/production.ts` for the shell side. It covers every plan under `docs/plans/` plus named edge fixtures (subject: the fixture name). A disagreement prints `plan-phase :: <subject> :: rule="<phase>" shell="<phase>"`. Write it first and watch it fail on the two live cases.
2. Align the domain to the shell: `State:`/`Phase:` order in `## Status` follows line order, `statusStateOf` skips fenced lines, and a `## Status` value with no known word (`State: TBD`) does not fall through to front matter `status:`. The fix for `State: TBD` goes in the fall-through in `planPhaseOf`, not in `frontMatterPhaseOf`.
3. `packages/domain/corpus/double-claim.corpus.test.ts`: run section 14 through `plot-reconcile-scan.sh` over a temp repository with plan files, read its finding lines, and compare the branch sets with `doubleClaimedBranches` over a `FleetReading` built from the same plans. Subject: the branch name. Report `double-claim :: <branch> :: rule="claimed" shell="unclaimed"`. Fixture: released+released pair, one live collision, rejected+delivered pair, live+released pair, a bare `<!-- deferred -->` listing beside a live listing, a phaseless plan naming a live branch, and a moved listing (agrees today; pins it).
4. `doubleClaimedBranches` drops a group whose plans all read a terminal phase, and drops a plan with an empty `phase`. Use the one terminal set in `branch-state.ts:72` (`TERMINAL_PHASES`) and export it; never add a third copy.
5. The #1615 nits: `parsePhaseMap` names the prefix (`member "Plan:draft" has the prefix "Plan", which is case-sensitive; use "plan:" or "story:"`), the duplicate refusal names both holders, `DEFAULT_PHASE_MAP` names are typed `Phase`, and the `as Record<Phase, …>` cast goes.
6. A patch changeset for `plot`, description first, `bumps:` block last.

The plan is canonical; this is orientation.

### Settled decisions — do not re-derive them

- **`planPhaseOf` changes its return type** to `PlanPhase | 'UNKNOWN' | 'NONE'`, and its callers in `phase-gate.ts` map `UNKNOWN` and `NONE` to the `null` they read today. The shell returns `NONE` for a missing field and `UNKNOWN` for a value with no known word (`plot-plan-meta.sh:84,90-91`). A corpus-side mapping cannot tell the two apart, so `rule="?" shell="UNKNOWN"` would be undefined. That alternative is refused.
- **The domain moves, the shell does not** (`[question-claim-direction]`). The shell's rule is the newer and the reviewed one (#1390), and `check-shell-lines.sh` plus the cost rule in `docs/shell-and-domain.md` favour a declared duplicate for a once-per-sweep script. Do not turn section 14 into a launcher.
- **A moved listing is not a difference.** `plot-plan-meta.sh:1028,1037` sets `deferred` true for every `moved` listing, and the domain skips every deferred branch. Do not add a moved-listing rule to `doubleClaimedBranches`; the review of PR #4163 removed it.
- **The bare-deferred difference is declared, not fixed.** Section 14 counts a bare `<!-- deferred -->` or `deferred: waits on …` listing as a claim (`plot-reconcile-scan.sh:1933,1982`); `doubleClaimedBranches` does not (`pulse.test.ts:148`). `[question-deferred-claim]` is open and a person decides. The corpus test declares it as a known divergence with `rule="unclaimed" shell="claimed"`. Do not change either side to make it pass.
- **CRLF is a declared exception** (`[question-crlf]`). Where the shell crashes and fails open on a CRLF plan, the test records the case as an exception with its reason. The plan proposes the domain read CRLF correctly and the shell get the fix later. Do not adjust the comparison to hide it.
- **`statusStateOf` has other callers.** The fence and order change reaches `state-transition.ts:381-382` and `:470` (transition guard, issue-owing check) and `state-sync.ts:123-124` (delivered and booked reads). Each gets a test that a plan reading right today stays unchanged.
- **On a disagreement the branch stops.** Adjusting either side to make a comparison pass is the one forbidden move. A disagreement not named above is a finding to report, not to absorb.
- Carried-over rules: absent is not false; read the exit code, not the emptiness of stdout.
- The code you write is arrow functions with factual TSDoc (CLAUDE.md "The Domain Package"); reasoning goes in the commit message, not the comments. No new `Wave` vocabulary.

### Done when

The plan's `## Done when`/Changelog list is the specification. The assertions that exist because a naive implementation would pass without them:

- The two corpus files fail before the domain change, with exactly these lines: `plan-phase :: <status draft with State TBD> :: rule="draft" shell="UNKNOWN"`, `plan-phase :: <Phase before State> :: rule="draft" shell="approved"`, `double-claim :: <terminal pair> :: rule="claimed" shell="unclaimed"`, `double-claim :: <phaseless plan branch> :: rule="claimed" shell="unclaimed"`. This catches a comparison that maps both sides to the same word and never disagrees.
- `pulse.test.ts`: a delivered+superseded pair yields no entry, a live+released pair yields one. This catches a filter that drops every group holding any terminal plan.
- `state-transition.test.ts` and `state-sync.test.ts`: a fenced `State:` line and a `Phase:` line before `State:` leave the guard, the issue-owing check and the delivered read unchanged for a plan that reads right today. This catches a `statusStateOf` fix that breaks its other callers.
- `workflow-phases.test.ts`: `Plan:draft` is refused naming the case-sensitive prefix, and a duplicated member names both holders. The typecheck of `packages/domain` fails where a `DEFAULT_PHASE_MAP` name is not a `Phase`.
- The bare-deferred and CRLF cases appear in the tests as declared exceptions with both answers.

Plus: the generated bundles under `skills/plot/scripts/board/` stay uncommitted (`scripts/check-no-bundle-diff.sh`), and the changeset names package `plot`. For tests, run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` key run in CI, and a failure there comes back as a correction. Run no full suite and no `test:e2e`.

`scripts/check-shell-lines.sh` refuses a pull request whose shell under `skills/` is longer than at its merge base. This slice should touch no `.sh` file. If it does, pay for the growth in the same change: remove shell elsewhere, or write the rule in the domain and ask it through a bundle. The gate counts commands, not lines, and has no override.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves), which records `→ #<number>` in the plan. Never edit the plan by hand and never run `gh pr create`. Push the first real commit as soon as it exists.

### Scope guard

This branch owns `packages/domain/corpus/` (two new files plus fixtures), `packages/domain/src/rules/{phase-gate,state-transition,pulse,branch-state,workflow-phases}.ts`, `packages/domain/src/entities/workflow.ts`, their tests under `packages/domain/test/`, and one changeset. No other plan names this branch. The board's `fleet.ts:7371` call site changes behaviour through the rule and needs no edit. Leave `plot-plan-meta.sh` and `plot-reconcile-scan.sh` unchanged.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
