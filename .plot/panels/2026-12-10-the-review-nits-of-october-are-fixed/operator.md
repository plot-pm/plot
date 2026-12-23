# Operator juror

Position: amend

Lens: operator — what a person running the fleet and board sees and does before and after, refusal and log wording, whether a failure can be mistaken for success, and rollback.

## (a) Defect statement against origin/main

Most findings hold as stated. `git diff --stat 13bfe341f origin/main` touches only plan, brief, index and sprint files, so the plan's verification point still describes main's code. Verified at the cited code: the frozen age in `PlanSourceLine.tsx` (`frozen ? receivedAtRef.current : now` makes the displayed age drop back to the server's last value when the board freezes, so a dead server shows a fresher age than the line had reached — a failure that reads better than it is); `offlineIssueRowsInto` returning `'memory'` on `plans === null` (`fleet.ts:2672`); `RESET_LINES` reaching the unmarked refusal through `commonRefusalLines` (`main-checkout-write.ts:669-691`); `readsOnly`'s tag and notes arms (`:105-107`); `parsePhaseMap` accepting `Build, Test = plan:approved` as one name; `FORBIDDEN` being regexes passed to `not.toContain` (`main-checkout-write.test.ts:454`, `:532`); `plot-plan-meta.sh:1017` writing `deferred_why[n]` on `defer_note != ""` alone; `plot-reject/SKILL.md` promising `merged: #54 #55` and `State: Rejected`; and `pr-merge-dest` existing in `plot-host.sh` with one `number\tbase\tsha\tmergedAt` line per merged PR.

The `RESET_LINES` defect is understated. The plan says the unmarked refusal wrongly offers `git reset --hard <ref>`. It also offers `git reset -- <path>`, and that is refused too: `reset` is in `MUTATING_GIT_SUBCOMMANDS` (`main-checkout-write.ts:42`) and `readsOnly` has no `reset` arm, so every `git reset` in the main checkout is refused for an unmarked agent. The whole "Allowed:" sentence is false for that reader except the disposable-worktree re-cut.

The GitHub divisor finding states a defect with no observable effect. `ISSUE_PAGE_ROWS` (`entities/issue-index.ts:20`) and `GH_PAGE_ROWS` (`rules/listing-page.ts:99`) are both 100. No page count an operator sees changes. The fix is a naming and coupling fix, but the Changelog and `[decision-domain-first]` list it as a behaviour change.

Some cited lines are wrong at `13bfe341f`: the frozen-age call is `PlanSourceLine.tsx:150`, not `:144`. The two "keeps the last good list" comments are `fleet.ts:2429` and `:2491`, not `:1948-1949` and `:2009` (those lines are `draftPlanFiles` and `ticketLaneData`). The `not.toContain` loop at `:532` is in the `strandingResetRefusal` block, not the `mainCheckoutWriteRefusal` block. The plan's slice-2 test text should name the block it changes.

## (b) Approach and new defects

The frozen-age fix holds. Passing `now`, which stops advancing once the interval clears on `frozen`, keeps the last counted value with ` (frozen)` appended. The operator then sees an age that only grows, which is the honest reading of a dead server.

`[decision-offline-none]` adds a regression an operator will see. After a failed poll, `entry.issueSets` is rebuilt as `{...kept, answer: 'failed', ...}`, and an index-served poll never puts rows into `issueSets`, so `kept.rows` is null on every later failed poll for the same connector. Every such poll goes through `offlineIssueRowsInto` to `ticketPlansOf`. With the change, one transient plan-read failure on a same-connector, index-served board blanks the *Waiting on you* rows. Today those rows stay (under a null age, which is its own mismatch). The `refreshIssues` header says why blanking is bad: "a row vanishing on a fetch error looks like someone planned the issue". The failure line still shows, but the empty list under it reads as "nothing waiting". The plan's test covers only the earlier-connector case.

The `RESET_LINES` split as written leaves `git reset -- <path>` in the shared lines, which the unmarked agent's gate refuses. The agent reads an allowance, runs it, and is refused again; that is the same defect class the slice fixes.

`[decision-tag-reads]` lists `--contains`, `--points-at`, `--merged` and `--sort` as list options and "a positional tag name" as a write. These options take a value, often as a separate word (`git tag --contains abc123`, `git tag --sort refname`). If the arm reads that value as a positional name, the read stays refused; that is the safe direction but keeps the defect. The arm must consume the option's value. `git notes --ref x list` (space form) has `x` as its first non-option word and stays refused; the plan names only `--ref=x`.

`/plot-reject` filling `merged:` and `prs_merged` from `pr-merge-dest` does not say what to write when the call exits 3 or prints nothing. An empty `merged:` in the sprint annotation and `"prs_merged": []` in automation output read as "no PR merged" when the question failed. `pr-merge-dest` also prints every merged PR for a branch, so a branch merged twice yields two numbers.

`parsePhaseMap` refusing a comma changes what an adopting repository sees: `declaredPhaseMap` (`board.ts:1741-1746`) falls back to `DEFAULT_PHASE_MAP` and shows `Workflow phases: "<entry>" — <reason>`. That is visible and correct, but a repository that declared such a name today loses its columns on upgrade. The Changelog does not say so.

Rollback holds: the four slices touch disjoint files and each reverts alone. No slice writes state that outlives a revert.

## (c) Slices and tests

Fails-first holds for the frozen age (browser test ticks the clock before the cut-off), `read-ref.test.mjs` (`fleet.error === null`), the `host.test.mjs` stub, the `main-checkout-writers.test.mjs` call shape, `plot-plan-meta.sh` fixture, `parsePhaseMap`, the tag and notes reads, and the reset split. The worker-loop and forbidden-word tests name a mutation that must turn them red, which is the right form.

Fails-first does not hold for the page divisor. "A 250-row GitHub read reports 3 pages" passes before and after, because both constants are 100. `[decision-domain-first]` says each behaviour change gets a test that fails before the change; this one cannot.

The offline-rows test covers the earlier-connector case only. The same-connector transient failure, which is what an operator meets most, has no test and no stated intended outcome.

The prose slice has no check that `/plot-reject` handles a failed `pr-merge-dest`; a sentence in the skill is enough, but it must exist.

## (d) Amendments before approval

1. `[decision-reset-lines]`: move the whole "Allowed:" sentence out of the shared lines, because `git reset -- <path>` is refused for an unmarked agent as well (`MUTATING_GIT_SUBCOMMANDS` holds `reset`, `readsOnly` has no `reset` arm). The unmarked refusal keeps only what that agent may do: the desk worktree or a disposable worktree. Test: `mainCheckoutWriteRefusal` for an unmarked agent contains neither `git reset --hard` nor `git reset -- <path>`, and `strandingResetRefusal` still contains both.
2. `[decision-offline-none]`: decide and state the same-connector case. Either return `'none'` only where `entry.issues` holds rows of another connector (track the connector the rows came from), or accept the blank and state in the decision that a transient plan-read failure empties the inbox under the failure line. Add a test for the same-connector case that asserts the chosen outcome.
3. `[decision-gh-pages]`: state that both constants are 100 today and the change alters no count. Move it out of `[decision-domain-first]`'s behaviour list and out of the Changelog's behaviour line, and drop the fails-first claim for it, or make the test inject a divisor so it can fail.
4. `/plot-reject` (slice 4): state what step 5 and the automation output write when `pr-merge-dest` exits 3 (for example `merged: unaskable` and `"prs_merged": null` with the reason), and that a branch can contribute several numbers. An empty value must mean only "the host said none merged".
5. `[decision-tag-reads]`: name the value-taking list options (`--contains`, `--no-contains`, `--points-at`, `--merged`, `--no-merged`, `--sort`, `--format`) and require the arm to consume their value in both `--opt=v` and `--opt v` forms. Add tests for `git tag --contains abc123` and `git tag --sort refname` (false) and `git tag -a v1 -m x` (true). State that `git notes --ref x list` stays refused, or handle `--ref x`.
6. Changelog: add that a repository whose `Workflow phases` names a phase with a comma now sees the default columns and the refusal line on the board.
7. Correct the cited lines: `PlanSourceLine.tsx:150`; `fleet.ts:2429` and `:2491` for the two "last good" comments; the `:532` loop is in the `strandingResetRefusal` block.

## What I read and ran

Read: the plan file in the worktree; on `origin/main`, `packages/board/src/app/components/PlanSourceLine.tsx` (lines 90-202), `packages/board/src/server/fleet.ts` (`refreshIssues` 2425-2510, `offlineIssueRowsInto` 2635-2680, lines 1935-2020), `packages/domain/src/rules/main-checkout-write.ts` (30-130, 660-790), `packages/domain/test/main-checkout-write.test.ts` (15-40, 85-92, 454-546), `packages/domain/src/rules/workflow-phases.ts` (1-140), `packages/board/src/server/board.ts` (1735-1746), `skills/plot-reject/SKILL.md` (95-200), `skills/plot/scripts/plot-host.sh` (`pr-merge-dest` 4079-4125, 1115-1130), `skills/plot/scripts/plot-plan-meta.sh` (995-1025), `tracker-github.ts` (138-172), `tracker-shell.ts` (270-310).

Ran (read-only): `git diff --stat 13bfe341f origin/main`; `git show origin/main:<path>` and `git show 13bfe341f:<path>` with `sed -n` and `grep -n` over the files above; `git grep -n "GH_PAGE_ROWS =\|ISSUE_PAGE_ROWS =" origin/main -- packages`; `git grep -n parsePhaseMap origin/main`; `git ls-tree -r --name-only origin/main | grep ...` to locate the cited files. No tests were run and no checkout was modified.
