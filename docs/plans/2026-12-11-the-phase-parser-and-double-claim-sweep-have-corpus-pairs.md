# The phase parser and the double-claim sweep have corpus pairs

> Two rules exist twice, in TypeScript and in shell, with no test that compares them: `planPhaseOf` against `plot-plan-meta.sh`'s phase, and `doubleClaimedBranches` against section 14 of `plot-reconcile-scan.sh`; each pair gets a corpus test that names both answers and the subject, and the three wording and cast nits of #1615 close with it.

## Status

- **State:** Draft
- **Type:** bug
- **Sprint:**
- **Issue:** #1854
- **Assignee:** jwloka
- **Review:** pr
- **Impl:** own branches

## Changelog

- `packages/domain/corpus/plan-phase.corpus.test.ts` compares `planPhaseOf` with `plot-plan-meta.sh`'s `phase` for every plan under `docs/plans/` and for named edge fixtures; a disagreement prints `plan-phase :: <subject> :: rule="<phase>" shell="<phase>"`.
- `packages/domain/corpus/double-claim.corpus.test.ts` compares `doubleClaimedBranches` with the branch set of section 14 of `plot-reconcile-scan.sh` over a fixture estate, and prints the same shape of disagreement.
- `doubleClaimedBranches` skips a listing whose `deferred_reason` starts with `moved to` and a group whose plans are all terminal, as section 14 does; the board's double-claim hold no longer fires for a branch handed between plans.
- `parsePhaseMap` names the prefix it found in a wrong-case entry and names both holders of a duplicated member, and `PHASE_WORKFLOWS` takes its names from a `DEFAULT_PHASE_MAP` typed as `Phase`, with no cast.

<!-- Board impact: the board's double-claim reading (`fleet.ts:7371`) stops flagging a branch that one plan handed to another and a group of terminal plans. The plan format, the template, the helper scripts and the `docs/plans` layout do not change. -->

## Motivation

CLAUDE.md "A Shell Script Asks The Domain" requires that a duplicated rule joins the corpus tier at `packages/domain/corpus/`. Two duplicates have no pair. They come from the tracking issues #1854 (member #1563, review findings on #1561) and #1853 (member #1392, review findings on #1390), and from #1615 (review findings on #1614, a member of #1854).

Verified on `origin/main` at `eea256a2d` on 2026-12-11. Findings that hold:

- **#1563, the phase parser has no corpus pair.** `planPhaseOf` (`packages/domain/src/rules/phase-gate.ts:47-50`) duplicates the phase rule of `plot-plan-meta.sh`, and `packages/domain/corpus/` holds no `plan-phase` file. The shell reads a `## Status` `State:` or `Phase:` line, then front matter `status:` over `phase:`, and skips fenced and commented lines; `statusStateOf` (`state-transition.ts:19-31`) does not skip fences. Run on 2026-12-11, two of the five edge cases of #1563 still disagree: a plan with front matter `status: draft` and `State: TBD` reads `UNKNOWN` in the shell and `draft` in the domain, and a `Phase: Draft` line before `State: Approved` reads `approved` in the shell and `draft` in the domain. The HTML-commented line agrees today. The fenced example and the CRLF plan are not re-run here; the test covers them.
- **#1392, the double-claim sweep has no corpus pair.** Section 14 of `plot-reconcile-scan.sh` drops a listing whose `deferred_reason` starts with `moved to` and a group where every plan's phase is `delivered`, `released`, `superseded` or `rejected`. `doubleClaimedBranches` (`packages/domain/src/rules/pulse.ts:86`, called at `packages/board/src/server/fleet.ts:7371`) skips only `deferred` branches, so a branch handed between two plans shows double-claimed on the board and not in `/plot-reconcile`. `branch-state.ts:72` holds a second copy of the terminal set. `packages/domain/corpus/` holds no double-claim file, and `branch-claims.corpus.test.ts` compares `branchClaims` only.
- **#1615 L1-L3 still hold.** `workflow-phases.ts:88` refuses `Plan:draft` as lacking a `plan:` or `story:` prefix, without saying the prefix is case-sensitive; `:101` and `:117` name one holder of a duplicated member (`plan:draft is already held by "A"`); `entities/workflow.ts:102` casts `phaseWorkflows(DEFAULT_PHASE_MAP)` with `as Record<Phase, readonly WorkflowName[]>`.

Dropped as no longer holding: #1615 M1 (a comma in a phase name). `workflow-phases.ts:74` refuses it. #1392's rejected-phase test (`test/reconcile/scan.test.mjs:2103`) exists. The remaining findings of #1563, #1392 and #1615 (L4, L5, the README row note, the directory-path and `install-hooks` tests, the SKILL.md section number, the fixture-versus-acceptance case) stay on their issues.

## Design

### Approach

- **`[decision-phase-corpus]` `plan-phase.corpus.test.ts` compares the two readings over the plan directory and over edge fixtures.** The rule side is `planPhaseOf`. The shell side is `plot-plan-meta.sh`'s `phase` field read through `readPlanMeta` (`corpus/production.ts:57`). The subject is the plan's path, and an edge fixture's subject is its name. It follows `branch-claims.corpus.test.ts`: `compareField` with `SIDES = { left: 'rule', right: 'shell' }`, reporting `plan-phase :: <subject> :: rule="…" shell="…"`. The fixtures are the five edge cases of #1563.
- **`[decision-phase-agreement]` On a disagreement the branch stops, and the plan names the fix per case.** The domain follows the shell for the two live cases: `State:` before `Phase:` in `## Status`, and a `UNKNOWN` front-matter value that does not fall through to a lesser field. `statusStateOf` skips fenced lines. A case where the shell fails open on a crash (CRLF) is a declared exception in the test, with its reason, and not an adjusted comparison. The slice does not decide the CRLF case; `[question-crlf]` holds it.
- **`[decision-claim-corpus]` `double-claim.corpus.test.ts` compares the claimed-branch sets over a fixture estate.** The shell side runs section 14 through `plot-reconcile-scan.sh` over a temp repository with plan files, and reads its finding lines; the rule side is `doubleClaimedBranches` over a `FleetReading` built from the same plans. The fixture holds the acceptance case of #1392: one moved listing, one released-plus-released pair, one live collision, and a rejected-plus-delivered pair. The subject is the branch name, and the report reads `double-claim :: <branch> :: rule="claimed" shell="unclaimed"`.
- **`[decision-claim-rule-in-domain]` The domain takes the shell's two skips.** `doubleClaimedBranches` drops a branch whose `deferred_reason` starts with `moved to` and drops a group whose plans all read a terminal phase, using the one terminal set in `branch-state.ts` (`TERMINAL_PHASES`, exported) and not a third copy. `[question-claim-direction]` records why the domain moves and the shell does not: the shell's rule is the newer and the reviewed one (#1390), and a person reads the shell's report.
- **`[decision-nits]` The #1615 nits are fixed in the same slice.** `parsePhaseMap` names the prefix it found (`member "Plan:draft" has the prefix "Plan", which is case-sensitive; use "plan:" or "story:"`); the duplicate refusal names both holders as the spec's example does; `DEFAULT_PHASE_MAP` names are typed as `Phase` and the `as Record<Phase, …>` cast in `entities/workflow.ts:102` goes. The refusal table in `workflow-phases.ts` and its tests change with the wording.
- **`[decision-arrows]` The code written here is arrow functions with factual TSDoc,** per CLAUDE.md "The Domain Package".

### Open Questions

- [ ] `[question-crlf]` Does the domain follow the shell where the shell crashes and fails open on a CRLF plan, or does it read CRLF correctly and the shell gets the fix? The plan proposes the second, and records the case as a declared exception until `plot-plan-meta.sh` handles CRLF.
- [ ] `[question-claim-direction]` Does the double-claim rule move into the domain only, with the shell unchanged, or does the board's section 14 become a launcher over the domain rule? The plan proposes the first, because the shell line ratchet (`check-shell-lines.sh`) and the cost rule in `docs/shell-and-domain.md` favour the declared duplicate for a once-per-sweep script.
- [ ] `[question-one-slice]` Does the work stay one slice? The two corpus files share no code, and the rule changes are small; the plan proposes one branch and splits only if review finds the diff too large.

## Slices

### Both pairs under the corpus tier

- `bug/the-phase-parser-and-double-claim-sweep-have-corpus-pairs` — a corpus test for each shell-versus-domain pair, the domain rules aligned to the shell where they disagree, and the #1615 nits <!-- builds: packages/domain/corpus/plan-phase.corpus.test.ts and packages/domain/corpus/double-claim.corpus.test.ts; planPhaseOf and statusStateOf in packages/domain/src/rules/phase-gate.ts and state-transition.ts (State before Phase, fenced lines skipped); doubleClaimedBranches in packages/domain/src/rules/pulse.ts (moved listings and all-terminal groups) with TERMINAL_PHASES exported from packages/domain/src/rules/branch-state.ts; the prefix and duplicate refusals in packages/domain/src/rules/workflow-phases.ts; DEFAULT_PHASE_MAP typed as Phase and the cast removed in packages/domain/src/entities/workflow.ts; a patch changeset for plot. The generated bundles under skills/plot/scripts/board/ stay uncommitted (scripts/check-no-bundle-diff.sh) --> <!-- tests: tests that fail before the change. The two corpus files, which fail first on the named disagreements: plan-phase :: <status draft with State TBD> :: rule="draft" shell="UNKNOWN", plan-phase :: <Phase before State> :: rule="draft" shell="approved", and double-claim :: <moved branch> :: rule="claimed" shell="unclaimed", double-claim :: <terminal pair> :: rule="claimed" shell="unclaimed". packages/domain/test/pulse.test.ts: doubleClaimedBranches answers no entry for a moved listing and for a delivered-plus-superseded pair, and one entry for a live-plus-released pair. packages/domain/test/workflow-phases.test.ts: Plan:draft is refused naming the case-sensitive prefix; a duplicated member names both phases. The typecheck of packages/domain fails where a DEFAULT_PHASE_MAP name is not a Phase. --> → TBD

## Notes

Created on 2026-12-11 from issues #1854 and #1853, members #1563 and #1392, and from #1615. Issue #1853 is the second issue the slice closes; `Issue:` names the first. The sprint file is unchanged and `Sprint:` stays empty until a person assigns it.

**Proposed MoSCoW tier:** Should.
