# The review nits of October are fixed

> A sweep of 45 comment, test and documentation findings from October's review tickets that still hold on `main` on 2026-12-10, in four slices by area, so a reviewer ticks each finding once and the source tickets close.

## Status

- **State:** Draft
- **Type:** chore
- **Sprint:**
- **Issue:** #2896
- **Assignee:** jwloka
- **Review:** pr
- **Impl:** own branches
- **Rounds:** 1

## Changelog

- Comments, TSDoc, skill text and test titles state what the code does. Tests assert what their names claim, and the refusal text of the main-checkout gate stops offering a command the gate refuses.
- The frozen plan-source age holds the last counted value instead of falling back by one poll interval.
- GitHub page counts divide by `GH_PAGE_ROWS`, `git tag --contains` and `git notes --ref=x list` read as reads, and a phase name with a comma is refused.

<!-- Board impact: none on the plan format, the template, the helper scripts or the `docs/plans` layout. One board component (`PlanSourceLine`) and one server fallback (`offlineIssueRowsInto`) change behaviour; both are covered by their own tests. -->

## Motivation

Review tickets from October 2026 left small findings that no slice owned: stale comments, tests that cannot fail, skill text that promises output no step produces. The covered tickets are #2896 (PR #2895), #2801 (PR #2800), #2766 (PR #2761), #2756 (PR #2751), #2702 (PR #2575), #2699 (PR #2698, closed), #2690 (PR #2689), #2652 (PR #2651, closed), #2650 (PR #2648), #2645 (PR #2640), #2637 (PR #2629), #2628 (PR #2627), #2611 (PR #2610), #2588 (PR #2579), #2555 (PR #2552), #2547 (PR #2545), #1835, and the members #1593, #1643, #1607 and #1615 of the umbrellas #1853, #1855, #1829, #1831 and #1834.

Verified on `origin/main` at `13bfe341f` on 2026-12-10: each finding below was read at its cited line. Line numbers that moved are corrected. Two findings no longer hold and are listed under Dropped. A finding larger than a nit is listed under "Not covered" in Notes.

## Design

### Approach

- **`[decision-one-bullet-per-finding]` Each finding is one checkbox with its file, line and ticket.** The bullets under Findings are the review checklist. A slice's PR ticks the bullets it fixes, and the plan's slices split them by area so no PR passes about 15 files.
- **`[decision-domain-first]` Behaviour changes go through the domain, with arrow functions.** The changes that alter behaviour are `readsOnly` (`git tag`, `git notes`), the refusal text of the main-checkout gate, `parsePhaseMap`, the GitHub page divisor and `offlineIssueRowsInto`. Each gets a unit test that fails before the change. Code written or rewritten is an arrow function and its TSDoc states behaviour only.
- **`[decision-comments-state-behaviour]` A corrected comment states what the code does now.** It carries no history, no line numbers of other files and no plan names.
- **`[decision-reset-lines]` The refusal for an unmarked agent stops offering `git reset --hard <ref>`.** `commonRefusalLines` (`main-checkout-write.ts:684-692`) ends in `RESET_LINES`, whose third line says `git reset --hard <ref>` on files you own is allowed. An unmarked agent never gets that: `mutatesGitState('git reset --hard')` reads true (`main-checkout-write.test.ts:89`), so the writer arm refuses it. `strandingResetRefusal` (`:776`) is read by a marked writer and keeps the line. The slice splits the paragraph into the lines both arms share and the `--hard` allowance only the stranding arm shows.
- **`[decision-gh-pages]` The GitHub reads divide by `GH_PAGE_ROWS`.** `tracker-github.ts:168` uses `GH_PAGE_ROWS` from `rules/listing-page.ts:99`. `issue-index.ts:14-20` documents `ISSUE_PAGE_ROWS` as Jira's `maxResults` only. `tracker-fixture.ts:109` takes the divisor from the connector the fixture names.
- **`[decision-tag-reads]` `readsOnly` reads a `git tag` with no write option as a read.** The write options are `-d`, `--delete`, `-a`, `-s`, `-u`, `-f`, `-m`, `-F`, `-e` and a positional tag name; `--contains`, `--no-contains`, `--points-at`, `--merged`, `--no-merged`, `-n` and `--sort` are list options. `git notes` reads as a read when `list` or `show` is the first non-option word, so `--ref=x list` passes.
- **`[decision-phase-comma]` `parsePhaseMap` refuses a phase name that holds a comma.** `DESIGN-phases.md` §2 allows any text without `;`, `=` or `,`. The refusal names the entry and joins the refusal table in the same file.
- **`[decision-offline-none]` `offlineIssueRowsInto` answers `'none'` when the plans cannot be read.** The branch is reached only where the memory holds no rows, so the rows `entry.issues` still holds can belong to an earlier connector. The caller clears both fields on `'none'`. The two comments that say a failed read keeps the last good list (`fleet.ts:1948-1949`, `:2009`) say what holds now.

### Findings

**Board and server (slice 1)**

- [ ] `PlanSourceLine.tsx:144` passes `receivedAtRef.current` as `now` while frozen, so the age drops back by the poll interval; pass `now`, which stops at the last tick once the interval clears. #2896
- [ ] `schema.ts:4743-4752` (`readRefAge`) says `ageSeconds` keeps counting from the scan; `fleet.ts:8944-8948` sets `ageSeconds = readRefAge ?? 0`, so both date the last fetch. State that, and name the `shrinkNote` side effect at `fleet.ts:8946`. #2896
- [ ] `PlanSourceLine.tsx:97-131` holds the clock comment between the unresolved-ref and connector comments and the code they describe; move the clock block below `checksLine`. #2896
- [ ] `read-ref.test.mjs:379-433` passes when the stub scan throws, because `fetchedAt` keeps its seeded value; assert `fleet.error === null` after the second fetch. #2896
- [ ] `fleet.ts:2672` (`if (plans === null) return 'memory'`) leaves the rows of an earlier connector in `entry.issues`; return `'none'` and correct the JSDoc at `:2645-2658`. #2611

**Domain and fleet (slice 2)**

- [ ] `tracker-github.ts:168` divides by `ISSUE_PAGE_ROWS`; use `GH_PAGE_ROWS`, and correct the comment at `:142`. #2766
- [ ] `tracker-shell.ts:306` divides every walked `issue-list` by `ISSUE_PAGE_ROWS`, GitHub's included; take the divisor from the connector (see `[question-shell-divisor]`), and correct the comment at `:274` and `ports/tracker.ts:202`. #2766
- [ ] `tracker-fixture.ts:109` (`pagesOf`) uses `ISSUE_PAGE_ROWS` for a fixture that names GitHub. #2766
- [ ] `issue-index.ts:14-20` documents `ISSUE_PAGE_ROWS` as both Jira's `maxResults` and the rows `gh` reads per request; document Jira only. #2766
- [ ] `main-checkout-write.test.ts:532` passes regexes to `not.toContain`, which searches for the regex's source text and always passes; use `not.toMatch`. #2756
- [ ] `gate.ts:1404` says "SERVES WAVE 2 ONLY — this wave never calls it"; the bridge calls `--spawn-contract` (`gate-path` reading in `schema.ts:1701`). State what the flag answers and who asks. #2756
- [ ] `main-checkout-write.ts:19` names issue, commit and date of a removal in a TSDoc; state which spawns set the variable. #2756
- [ ] `RESET_LINES` (`main-checkout-write.ts:669-674`) reaches an unmarked agent through `commonRefusalLines` and offers `git reset --hard <ref>`, a command that agent's gate refuses; split the paragraph per `[decision-reset-lines]`. #2645
- [ ] `readsOnly` (`main-checkout-write.ts:105-107`) reads `git tag --contains`, `--points-at`, `--merged`, `-n` and `git notes --ref=x list` as writes; fix per `[decision-tag-reads]`. #2588
- [ ] `worker-loop-run.test.ts:2529-2561` writes `.plot-worker.continue.md` over a file the first run never consumed, and asserts nothing about `r.runs`; make the first run consume it, assert the file is gone, write the identical text, and assert `r.runs.length` is 1 after the second run. #2628
- [ ] `rules-ending-action.test.ts:480` says "its twelve"; recount the endings that compose a marker (the loop at `:471-478` derives them) and write that number. #2547
- [ ] `agent.ts:427-439` puts the `permission-denied IS THE TWELFTH` block before `nothing-done IS THE ELEVENTH`; swap them. #2547
- [ ] `workflow-phases.ts:69-75` (`parsePhaseMap`) accepts `Build, Test = plan:approved` as one phase named `Build, Test`; refuse a name with a comma per `[decision-phase-comma]`. #1615
- [ ] `ports-real-state.test.ts:84-88` says "released or withdrawn", words the file does not use; say "released, rejected or superseded". #1607

**Shell, contract tests and CI (slice 3)**

- [ ] `plot-plan-meta.sh:1017` writes `deferred_why[n]` whenever `defer_note != ""`, so a list item with plain-text `moved:` overwrites a heading's reason on a non-deferred branch; write it when `is_deferred && defer_note != ""`. Keep the line count equal. #2702
- [ ] `plot-config.sh:23-25` and `:575` say `get-raw` strips only the backticks; it also drops everything after a leading backtick span. #2702
- [ ] `plot-host.sh:5190` says a run of "16+ digits" is outside signed 64-bit range; the range reaches 19 digits, and the refusal rests on the value exceeding 100. Comment only. #2699
- [ ] `host.test.mjs:10714` matches `*page-token*` in the curl stub, which never matches `nextPageToken=`; match `*nextPageToken=*` so `secondPageBody` is served. #2699
- [ ] `main-checkout-writers.test.mjs:222-223` pass with `plot-open-pr.sh:243` deleted, because `args=(pr-create` and another `plot-host.sh` call remain; assert the call shape `plot-host.sh" "${args[@]}"`. #2690
- [ ] `implement-brief-write-path.test.mjs:28` slices with an unguarded `indexOf`; a missing heading yields `slice(-1, ...)` and an empty text. Assert both indices are at least 0. #2652
- [ ] `ci.yml:1568-1569` says the "Install Playwright system packages" step copies the apt cache "into and back out of" the apt directory; that step copies in, and "Stage this run's apt packages for the cache" (`:1668`) copies out. #2637
- [ ] `plot-host.sh:4981-4983` names `runWasNotAcquired` for the logic that tells a timeout from a supersession; that is `runWasTimedOut` (`checks-verdict.ts:217`). #2637
- [ ] `cross-host-pr-reference.test.mjs:140-143` (`runScript`) keeps an inherited `PLOT_HOST` and `PLOT_HOST_FORCE_REST`, which override the `Git host` key under test; delete both. #2555
- [ ] `cross-host-pr-reference.test.mjs:186` runs `plot-deliver.sh` without `--dry-run`; add it, or assert the effects of a real delivery. #2555
- [ ] `cross-host-pr-reference.test.mjs:1-30` carries a script line number (`plot-impl-status.sh:320`) and an authoring block; state the case and the stubs only. #2555
- [ ] `spawn-contract-gate.test.mjs:63` deletes `PLOT_SPAWN_CONTRACT` from the names it compares, while the TSDoc of `spawn-contract.ts:15-24` lists it as a variable whose setters are binding; see `[question-contract-shape]`. #2756
- [ ] `plot-boardctl.sh:65` says "never reads `plot-registryd`"; the supervisor is `plot-fleetd`. Comment only. #1593

**Skills and docs (slice 4)**

- [ ] `plot-reject/SKILL.md:125-129` promises `merged: #54 #55` and step 3 prints only `found`, `none` or `unaskable`; get the numbers from `plot-host.sh pr-merge-dest <branch>` (it prints `number`, `base`, `sha`, `mergedAt`). #2801
- [ ] `plot-reject/SKILL.md:190` sends `prs_merged: [{"number": …}]` from the same missing source; fill it from `pr-merge-dest`. #2801
- [ ] `plot-reject/SKILL.md:132` says "The plan file carries `State: Rejected`"; after `plot-undeliver.sh` the plan reads `Approved`. #2801
- [ ] `plot-implement/SKILL.md:294` says "write no second commit for this slug"; the check is per branch. #2652
- [ ] `challenge-the-plan/SKILL.md:537` says "Commit locally as this skill always has" under the attached arm; state the arm's own steps. #2650
- [ ] `challenge-the-plan/SKILL.md:582` and `:612` use `$PLAN_FILE`, which no step sets; set it in the step that names the plan. #2650
- [ ] `docs/review-status-rollout.md:17` lists the "ladder bookkeeping micro-PR" row; no writer sets `bookkeeping: <rung>` (`grep 'bookkeeping: ' packages/` finds nothing). Remove the row. #1835
- [ ] `skills/plot-board/README.md:150` says "never reads `plot-registryd`"; write `plot-fleetd`. #1593
- [ ] `skills/plot/SKILL.md:220`, `:417` and `:422` say "Phase field" for the `State:` field; write "`State:` field". #1643
- [ ] `skills/plot/MANIFESTO.md:104` names the activity table's last column "Plot phase" while it holds plan states; name it "Plan state". #1643
- [ ] `skills/plot/MANIFESTO.md:118` says "A fifth artifact" under "Five phases, five artifacts", for the session log; say "A further artifact". #1643
- [ ] `skills/plot/intro-to-using-plot.md:9` says "four activities" above a five-row table. #1643
- [ ] `docs/board-entity-properties.md:38` and `:154` list `Discovery` as a plan's `phase`; write a declared phase name (default Design, Development, Testing, Released) with the source `State:` + `Workflow phases`. #1643

**Dropped, no longer holding on `main`**

- `packages/domain/corpus/refs.corpus.test.ts:101-108` (the #2896 "outside this change" note): the file does not exist and no corpus file mentions `fetch_failed`.
- The #2628 changeset clause and the #2547 changeset claim ("every run including bare `-p` invocations"): both shipped in `CHANGELOG.md` (`:4174` for #2545); a published entry stays. The command-runner question is below.

### Open Questions

- [ ] `[question-shell-divisor]` `tracker-shell.ts:306` serves GitHub and Jira through one `walk`. Does the divisor come from the connector name the shell adapter already holds, or does the script print its page size? Recommended: the connector name, `GH_PAGE_ROWS` for `github` and `ISSUE_PAGE_ROWS` otherwise, so no script output changes.
- [ ] `[question-contract-shape]` `PLOT_SPAWN_CONTRACT` is read by the gate through `spawnContractReading` and set by `spawnContractEnv()` in every spawner, but `SPAWN_CONTRACT_SHAPE` has no entry for it. Add it with `spawnContractEnv`'s callers as setters, or narrow the TSDoc at `spawn-contract.ts:15-24` to the five variables the shape holds? Recommended: narrow the TSDoc and keep the test's exclusion, because the variable carries the number the shape is keyed to.
- [ ] `[question-hook-denials]` `permissionDenialsOf` (`agent-run-sdk.ts:397`) counts every entry of `permission_denials`, including a denial of Plot's own poll hook (`pollRefusalHook`, `:257`), so a claim-only turn that tried one `sleep` ends `permission-denied` and not `nothing-done`. Does the slice drop the hook's denials, or leave the classifier and drop the word "every" from `ended-desk.ts:75`, `ending-action.ts:621` and `agent-loop.ts:979`? Recommended: drop the hook's denials, by the tool-use ids the hook denied in the same run, in a plan of their own, because it changes an ending; this plan then only rewords. #2547
- [ ] `[question-command-reader]` The `command` runner answers `permission-denials` as `unanswerable` (`agent-run-command.ts:145`), so the default runner still ends `nothing-done` where an `ask` decision ends a `claude -p` call. Does a reader for the command path belong in a plan? Recommended: yes, as a separate plan; it needs a decision on which stdout shape counts as a refusal, and this plan states only that the SDK runner carries the signal. #2547

## Slices

### Board and server

- `bug/the-review-nits-of-october-are-fixed-board` — the frozen plan-source age holds its last counted value, the `readRefAge` docs and the clock comment state the code, the live-scan test proves the scan finished, and a failed plan read clears the rows of an earlier connector <!-- builds: PlanSourceLine.tsx passes `now`, schema.ts and fleet.ts comments corrected, offlineIssueRowsInto answers 'none' with its JSDoc and the two contradicting comments corrected --> <!-- tests: plan-source.browser.test.ts ticks the clock before the server is cut off and asserts the frozen line shows at least the ticked age; read-ref.test.mjs asserts fleet.error is null; offline-issue-rows-into.test.ts seeds entry.issues from an earlier poll, makes ticketPlansOf answer null, and asserts the rows are cleared -->

### Domain and fleet

- `bug/the-review-nits-of-october-are-fixed-domain` — GitHub reads divide by `GH_PAGE_ROWS`, `git tag --contains` and `git notes --ref=x list` read as reads, an unmarked agent's refusal offers no `git reset --hard`, a phase name with a comma is refused, and seven tests and comments say what they check <!-- builds: GH_PAGE_ROWS in tracker-github.ts, tracker-shell.ts and tracker-fixture.ts, readsOnly tag and notes arms, RESET_LINES split between commonRefusalLines and strandingResetRefusal, a comma refusal in parsePhaseMap, corrected comments and titles --> <!-- tests: a 250-row GitHub read reports 3 pages and a 250-row Jira read reports 3 pages by its own divisor; mutatesGitState is false for git tag --contains X and git notes --ref=x list and true for git tag v1 and git tag -d v1; mainCheckoutWriteRefusal for an unmarked agent contains no "git reset --hard" and strandingResetRefusal still does; parsePhaseMap refuses "Build, Test = plan:approved" with a reason naming the entry; the main-checkout-write.test.ts forbidden-word test fails when a refusal text holds a forbidden word; the worker-loop-run.test.ts duplicate-answer test fails when correctionHasContinuation is removed -->

### Shell, contract tests and CI

- `bug/the-review-nits-of-october-are-fixed-contracts` — the overlay deferral reason follows `is_deferred`, six contract tests fail when the code they name is deleted, and four comments in `plot-host.sh`, `plot-config.sh`, `plot-boardctl.sh` and `ci.yml` state what the code does <!-- builds: plot-plan-meta.sh line 1017 gated on is_deferred with the same line count, comment corrections in plot-host.sh, plot-config.sh, plot-boardctl.sh and ci.yml --> <!-- tests: a plot-plan-meta fixture whose list item carries plain-text "moved:" outside a comment keeps the heading's reason and emits deferred false with an empty reason; host.test.mjs serves secondPageBody to the second page; main-checkout-writers.test.mjs fails with the plot-open-pr.sh host call deleted; cross-host-pr-reference.test.mjs passes with PLOT_HOST set to github in the caller's environment; implement-brief-write-path.test.mjs fails when a heading is renamed -->

### Skills and docs

- `docs/the-review-nits-of-october-are-fixed-prose` — `/plot-reject` gets its merged PR numbers from `pr-merge-dest`, `/challenge-the-plan` defines `$PLAN_FILE`, and the docs name the `State:` field, the declared phases and `plot-fleetd` <!-- builds: plot-reject, plot-implement, challenge-the-plan and plot SKILL.md text, MANIFESTO.md and intro-to-using-plot.md wording, the plot-board README, docs/review-status-rollout.md and docs/board-entity-properties.md --> <!-- tests: none beyond check-skill-script-paths.sh and the skill-parse test; the changes are prose, and plot-reject names pr-merge-dest, which exists in plot-host.sh -->

## Notes

Created on 2026-12-10 from the review tickets of October 2026. Each finding was read at its cited line on `origin/main` before it entered this plan.

**Fully covered by this plan** (every finding of the ticket is a bullet or is dropped above): #2896, #2766, #2702, #2628, #2555.

**Partly covered** (findings of the ticket that the plan does not list are not verified here, and the ticket stays open): #2801 (its exit-code wording, `unaskable` note and two layout lines), #2756 (the `plot-dispatch.sh:832` export leak, the placeholder test, the hard-coded module list), #2699 (the `versionRead` call-count MEDIUM), #2690 (the plan-prose MEDIUM and three LOW), #2652, #2650, #2645, #2637 (the `validate` comment), #2611 (the two comments of its LOW are fixed with `[decision-offline-none]`), #2588 (its three MEDIUMs), #2547 (see the two questions), #1835 (its other members), and the umbrellas #1853, #1855, #1829, #1831 and #1834, which keep their other members.

**Not covered**: #1855's #1725 and #1739, #1829's members #1655-#1785 (domain moves, board wiring and render tests), #1831's #1619-#1698, #1834's #1624-#1663, and #1853's #1284-#1584 are each larger than a nit and stay on their umbrellas.

**Proposed MoSCoW tier:** Could.
