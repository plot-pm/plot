# Correctness juror

Position: amend

Lens: correctness. Code read on `origin/main` at `f2cf27e5f` (the plan verified at `13bfe341f`; every file I compared at both commits matched on the cited lines).

## (a) Does the plan state the defect truly?

Mostly yes. Every behaviour-changing finding describes a real defect on `origin/main`, with four exceptions in the facts it cites:

1. `[decision-reset-lines]` understates the defect. `mainCheckoutGateOf` (`gate.ts:910-929`) gives an unmarked agent `mainCheckoutWriteRefusal` for every mutating git call in the main checkout. `reset` is in `MUTATING_GIT_SUBCOMMANDS` (`main-checkout-write.ts:42`), and `readsOnly` has no `reset` arm. So the unmarked arm also refuses `git reset -- <path>`, which `RESET_LINES:672` offers too. The 2026-12-08 reset plan says the same: only a marked writer is allowed `git reset -- <path>`. In the unmarked refusal the whole "Allowed:" sentence is wrong except the disposable-worktree re-cut, not only the `--hard` clause.
2. `[decision-gh-pages]` changes no number. `ISSUE_PAGE_ROWS` (`issue-index.ts:20`) and `GH_PAGE_ROWS` (`listing-page.ts:99`) are both 100. The change corrects a name. It is not a page-count fix, and the Changelog line "GitHub page counts divide by `GH_PAGE_ROWS`" must not read as a behaviour change.
3. `[decision-offline-none]` cites `fleet.ts:1948-1949` and `:2009` for the two comments that say a failed read keeps the last good list. At both `13bfe341f` and `f2cf27e5f`, those lines are `draftPlanText` and `ticketLaneData`. The comments are at `fleet.ts:2428-2430` (the `refreshIssues` TSDoc) and `fleet.ts:2479` (`entry.issues keeps its last good value on purpose`). The inline comment on `:2672` itself also contradicts the change.
4. `main-checkout-writers.test.mjs:222-223` cites `plot-open-pr.sh:243` as the host call. Lines 240-245 are comments. The `pr-create` call is `plot-open-pr.sh:238` (`url=$(bash "$script_dir/plot-host.sh" "${args[@]}")`), and `args=(pr-create` is `:236`. The finding itself holds: with `:238` deleted, `args=(pr-create` and the calls at `:114` and `:130` still satisfy all three assertions.

Smaller: `strandingResetRefusal` is at `:777`, not `:776`. `schema.ts` is `packages/board/src/contract/schema.ts`.

The other findings I checked hold as written (list below).

## (b) Does the Approach fix the defect without a new defect?

- **`[decision-reset-lines]`:** the split as worded ("the lines both arms share" vs "the `--hard` allowance only the stranding arm shows") keeps `git reset -- <path>` in the shared lines, so the unmarked refusal would still offer a command its gate refuses. The comment at `:668` ("which both arms … can trigger") also needs a correction.
- **`[decision-tag-reads]`:** the rule as worded has two holes.
  - `--contains`, `--no-contains`, `--points-at`, `--merged` and `--no-merged` take a separate value word. "No write option and no positional tag name" reads `X` in `git tag --contains X` as a positional tag name, so the plan's own test case fails unless value words are skipped. git itself sets list mode for these filters and `-n`, and then a further word is a pattern, the same shape as `BRANCH_LIST_OPTIONS`.
  - `--sort` does NOT imply list mode in git (`builtin/tag.c` sets list mode for the filters and `-n` only). `git tag --sort=v:refname v1` creates `v1`. If `--sort` is treated as a list option that makes positionals patterns, a write reads as a read, and that is the unsafe direction for this gate.
  - For `git notes`, "first non-option word" reads `git notes --ref list add` (separate-value `--ref`) as `list`, so a write reads as a read. `--ref <value>` must consume its value. The refusal direction (`git notes --ref x list` refused) is safe. This misread is not.
  - Bare `git tag` (no arguments) is a write today and becomes a read under the rule. That is correct, but no test covers it.
- **`[decision-gh-pages]`:** no regression, because the numbers are equal. The adapter importing `rules/listing-page.ts` points inward and is allowed. `tracker-shell.ts` holds `shell.connector` (`:218`), so the recommended answer to `[question-shell-divisor]` is implementable.
- **`[decision-phase-comma]`:** this holds. `parsePhaseMap` (`workflow-phases.ts:69-75`) splits members on `,` only after `=`, so `Build, Test = plan:approved` yields one phase named `Build, Test`. `DESIGN-phases.md:72` forbids `,`. The only reader is `board.ts:1743`, which renders the default map on a refusal, so a repo with such a name sees a refusal and no crash. "The refusal table in the same file" does not resolve: the archived `DESIGN-phases.md` has no refusal table (`:82` gives prose), so the plan must name the table or drop the clause.
- **`[decision-offline-none]`:** this holds, with one consequence the plan does not state. `'none'` also clears same-connector rows that a previous poll loaded from the index. After poll 1 loads them, poll 2's `kept` is `issueSets` with no `rows` (the spread at `:2480`), so the code reaches the `plans === null` branch again. Those rows are correct for the connector but sit under no age, because `issueAt` is cleared at `:2436`. The `#2372` comment (`:2482-2486`) already calls that state wrong, so clearing is consistent. The plan must say so, because it contradicts the "a failed lookup KEEPS the last good list" rule it rewrites.
- **PlanSourceLine `now`:** the fix is correct. With `frozen`, the effect clears the interval, `now` stays at the last tick, and `pagePlanRefAgeSeconds` (`plan-ref-age.ts:32-40`) clamps elapsed at 0. A new `ageSeconds` on unfreeze, with `now` one tick old, therefore cannot go negative. Regression risk: the existing test `plan-source.browser.test.ts:327-367` asserts `toContain('5s ago')` on the frozen line. After the fix, the frozen line shows `5 + elapsed`, so that assertion becomes timing-dependent and fails whenever one tick passes between the `5s ago` poll and the freeze. The slice does not mention that test.
- **`plot-plan-meta.sh:1017`:** the overlay fix is correct but partial. `defer_note` (`:897`) is set from any `moved:`/`deferred:` substring. `marker_value` (`:454-458`) returns the whole line when no `<!-- moved:` comment matches. In NON-overlay mode (a heading line, or the old list shape), `:1017` still writes that line text as `deferred_reason` for a branch emitted `"deferred":false` (`:720-721`). That contradicts the comment at `:1008-1010` ("empty for a non-deferred branch"). A one-line form covers both modes and keeps the line count: `if (!overlay || (is_deferred && defer_note != "")) deferred_why[n] = is_deferred ? defer_note : ""`.
- **Layering:** no violation found. Every behaviour change is in `packages/domain/src/rules`, a domain adapter, a board server function, or a component that already owns its clock.

## (c) Are the slices and tests sufficient and fails-first?

- The GitHub divisor test ("a 250-row GitHub read reports 3 pages and a 250-row Jira read reports 3 pages") passes before the change, because both divisors are 100. It is not fails-first, which contradicts `[decision-domain-first]` ("Each gets a unit test that fails before the change").
- The PlanSourceLine test ("asserts the frozen line shows at least the ticked age") passes before the change when read literally. The server age is 5 and the drop-back shows 5, so with a 3 s tick, 5 ≥ 3 holds. It fails first only when it asserts at least `ageSeconds + ticked`.
- The `cross-host-pr-reference.test.mjs` proof ("passes with `PLOT_HOST` set to github") passes before the change too. The defect is that an inherited `PLOT_HOST=github` masks the bitbucket backend under test (fixture `Git host: bitbucket`, `:115`). A passing run proves nothing. The fails-first form asserts that the child environment holds no `PLOT_HOST` or `PLOT_HOST_FORCE_REST`, or reverts the #2158 fix and shows the test still fails with `PLOT_HOST=github` exported.
- The reset test checks only `"git reset --hard"`. It must also assert that the unmarked refusal contains no `git reset -- <path>`.
- The tag/notes tests need the cases from (b): `git tag` (read), `git tag --contains X pattern` (read), `git tag --sort=x v1` (write), `git notes --ref list add` (write), `git notes --ref x list` (either, stated).
- The `plot-plan-meta` test text merges two cases ("keeps the heading's reason and emits deferred false with an empty reason"). It needs both: a deferred heading with a reason plus a list item carrying plain `moved:` keeps `deferred: true` and the heading's reason; a non-deferred heading line carrying plain `moved:` text emits `deferred: false` and `deferred_reason: ""`.
- The `read-ref.test.mjs` change (assert `fleet.error === null`) discriminates as claimed: `refresh`'s catch (`fleet.ts:3886-3906`) sets `entry.error` and leaves `fetchedAt` at its seed.
- The `offline-issue-rows-into.test.ts` plan is feasible. The existing `fixture({ withPlans: false })` makes `ticketPlansOf` answer null.

## (d) Amendments required before approval

1. `[decision-reset-lines]` and the slice-2 test: the unmarked refusal carries no reset allowance. Move the whole "Allowed:" sentence (both `git reset -- <path>` and `--hard <ref>`) to `strandingResetRefusal`, or reword it for the unmarked arm to the disposable-worktree re-cut only. Assert the unmarked text contains neither `git reset -- <path>` nor `git reset --hard`. Correct the `:668` comment.
2. `[decision-tag-reads]`: name the value-taking list filters and skip their value word. State that those filters and `-n` put `git tag` in list mode, where a further word is a pattern. Keep `--sort` out of the list-mode set. Make `--ref <value>` consume its value for `git notes`. Add the five test cases in (c).
3. `[decision-gh-pages]` and the Changelog: state that both constants are 100 and that the change is a naming correction with no numeric effect. Drop the fails-first claim for it, or replace the test with one that can fail (for example, a test that `ISSUE_PAGE_ROWS` is not imported by `tracker-github.ts`).
4. `[decision-offline-none]`: correct the cited comment lines to `fleet.ts:2428-2430` and `:2479` (plus the inline comment at `:2672`). State that `'none'` also clears same-connector rows loaded from the index by an earlier poll, and why that is intended.
5. Slice 1 tests: the frozen-age assertion is `≥ serverAge + ticked`. Update the existing `plan-source.browser.test.ts:366` `toContain('5s ago')` so it does not race the fix.
6. `plot-plan-meta.sh:1017`: cover the non-overlay path too, so a non-deferred branch emits an empty reason (the one-line form in (b) keeps the line count). Split the fixture into the two cases in (c).
7. `cross-host-pr-reference.test.mjs`: replace "passes with `PLOT_HOST` set to github" with a fails-first check (see (c)).
8. Small citation fixes: `plot-open-pr.sh:238` (not `:243`), `strandingResetRefusal` `:777`, and the "refusal table" clause of `[decision-phase-comma]`.

## Findings checked

Behaviour-changing, all checked: `[decision-reset-lines]` (`main-checkout-write.ts:42,105-107,668-692,745-787`, `gate.ts:895-929`, `main-checkout-write.test.ts:89,454,505-533`); `[decision-tag-reads]` (`readsOnly`, `:94-107`); `[decision-gh-pages]` including `tracker-shell.ts:274,306`, `tracker-github.ts:142,168`, `tracker-fixture.ts:109`, `issue-index.ts:14-20`, `ports/tracker.ts:202`, `listing-page.ts:99`; `[decision-phase-comma]` (`workflow-phases.ts:47-127`, `DESIGN-phases.md:72,82`, `board.ts:1743`); `[decision-offline-none]` (`fleet.ts:2425-2520,2630-2672`, `offline-issue-rows-into.test.ts`); PlanSourceLine `now` (`PlanSourceLine.tsx:97-150`, `plan-ref-age.ts:20-40`, `plan-source.browser.test.ts:315-367`); `plot-plan-meta.sh:1017` (`:454-458,720-721,897,999-1035`).

Comment and test findings checked, all hold except where (a) says otherwise:

- `schema.ts:4743-4752` with `fleet.ts:8944-8948`
- `PlanSourceLine.tsx:97-131` comment order
- `read-ref.test.mjs:379-433`
- `gate.ts:1404` (the bridge's `--spawn-contract` caller is `gate-contract-file.ts:109`)
- `main-checkout-write.ts:19`
- `main-checkout-write.test.ts:532`
- `worker-loop-run.test.ts:2529-2561`
- `rules-ending-action.test.ts:480`
- `agent.ts:427-439`
- `ports-real-state.test.ts:84-88`
- `plot-config.sh:23-25,535-536,575`
- `plot-host.sh:5186-5195`
- `plot-host.sh:4978-4985`
- `host.test.mjs:10708-10718`: the glob does not match `nextPageToken=`, but I did not trace which argument carries the token in that stub
- `main-checkout-writers.test.mjs:215-226` with `plot-open-pr.sh`
- `implement-brief-write-path.test.mjs:28`
- `ci.yml:1565-1570,1637,1668`
- `cross-host-pr-reference.test.mjs:1-30,136-146,182-190`
- `spawn-contract-gate.test.mjs:58-66`
- `plot-boardctl.sh:63-66`
- `skills/plot-board/README.md:150` (via grep)
- `plot-reject/SKILL.md:100-135,185-192` with `plot-host.sh:109,4079-4109` (`pr-merge-dest` exists and prints `number\tbase\tsha\tmergedAt`)

One residual question I did not resolve: `plot-reject/SKILL.md:132-135` also says `plot-sprint-release.sh` scores the item `withdrawn`. Once the plan reads `Approved`, that sentence may be false too, and the slice-4 finding fixes only the state word.

Not checked:

- `checks-verdict.ts:217` (`runWasTimedOut`)
- `plot-implement/SKILL.md:294`
- `challenge-the-plan/SKILL.md:537,582,612`
- `docs/review-status-rollout.md:17`
- `skills/plot/SKILL.md:220,417,422`
- `MANIFESTO.md:104,118`
- `intro-to-using-plot.md:9`
- `docs/board-entity-properties.md:38,154`
- the Dropped list
- the four Open Questions beyond `[question-shell-divisor]`'s feasibility

## What I read and ran

I read the plan file in the worktree and, for each finding above, the cited code on `origin/main` with `git show origin/main:<path> | sed -n`, `git grep -n <symbol> origin/main -- <paths>` and `git ls-tree -r --name-only origin/main`. I compared `fleet.ts` and `plot-open-pr.sh` at `13bfe341f` with `git show 13bfe341f:<path>`. I ran no tests and modified no checkout. The only file written is this verdict.
