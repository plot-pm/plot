# The review nits of October are fixed

> A sweep of 45 comment, test and documentation findings from October's review tickets that still hold on `main` on 2026-12-10, in four slices by area, so a reviewer ticks each finding once and the source tickets close.

## Status

- **State:** Released
- **Type:** bug
- **Sprint:** the-review-findings-close
- **Issue:** #2896
- **Assignee:** jwloka
- **Review:** pr
- **Impl:** own branches
- **Rounds:** 2
- **Approved:** 2026-12-10, jwloka, plan-PR #4111 merged
- **Started:** 2026-12-10, Jan Wloka, `bug/the-review-nits-of-october-are-fixed-board`
- **Started:** 2026-12-11, Jan Wloka, `bug/the-review-nits-of-october-are-fixed-contracts`
- **Started:** 2026-12-11, Jan Wloka, `docs/the-review-nits-of-october-are-fixed-prose`
- **Started:** 2026-12-11, Jan Wloka, `bug/the-review-nits-of-october-are-fixed-domain`
- **Delivered:** 2026-12-11
- **Released:** 2026-12-11, v2.46.0

## Changelog

- Comments, TSDoc, skill text and test titles state what the code does. Tests assert what their names claim, and the refusal text of the main-checkout gate offers an unattended agent no `git reset` that its gate refuses.
- The frozen plan-source age holds the last counted value instead of falling back to the server's last age.
- `git tag --contains <commit>`, `git tag --points-at <ref>` and `git notes --ref <ref> list` read as reads; `git tag --sort=<key> <name>` still reads as a write.
- A failed plan read on the board clears *Waiting on you* rows that belong to an earlier connector and keeps the rows of the same connector under the failure line.
- A `Workflow phases` entry whose phase name holds a comma is refused: the board shows the default columns and the refusal line, where it showed a column named `Build, Test` before.
- `/plot-reject` writes the merged PR numbers that `plot-host.sh pr-merge-dest` reports in its annotation, its summary and its JSON, and writes `unaskable` where that lookup fails.

<!-- Board impact: none on the plan format, the template, the helper scripts or the `docs/plans` layout. One board component (`PlanSourceLine`), one server fallback (`offlineIssueRowsInto`) and the board's phase columns for a comma in a phase name change behaviour; each is covered by its own test. -->

## Motivation

Review tickets from October 2026 left small findings that no slice owned: stale comments, tests that cannot fail, skill text that promises output no step produces. The covered tickets are #2896 (PR #2895), #2801 (PR #2800), #2766 (PR #2761), #2756 (PR #2751), #2702 (PR #2575), #2699 (PR #2698, closed), #2690 (PR #2689), #2652 (PR #2651, closed), #2650 (PR #2648), #2645 (PR #2640), #2637 (PR #2629), #2628 (PR #2627), #2611 (PR #2610), #2588 (PR #2579), #2555 (PR #2552), #2547 (PR #2545), #1835, and the members #1593, #1643, #1607 and #1615 of the umbrellas #1853, #1855, #1829, #1831 and #1834.

Verified on `origin/main` at `13bfe341f` on 2026-12-10 and re-read at `4f27712ec` on the same day: no file this plan cites changed between the two commits. Each finding below was read at its cited line. Two findings no longer hold and are listed under Dropped. A finding larger than a nit is listed under "Not covered" in Notes.

## Design

### Approach

- **`[decision-one-bullet-per-finding]` Each finding is one checkbox with its file, line and ticket.** The bullets under Findings are the review checklist. A slice's PR ticks the bullets it fixes, and the plan's slices split them by area so no PR passes about 15 files.
- **`[decision-domain-first]` Behaviour changes go through the domain, with arrow functions.** The changes that alter behaviour are `readsOnly` (`git tag`, `git notes`), the refusal text of the main-checkout gate, `parsePhaseMap`, `offlineIssueRowsInto` and the frozen age in `PlanSourceLine`. Each gets a test that fails before the change. Code written or rewritten is an arrow function and its TSDoc states behaviour only.
- **`[decision-comments-state-behaviour]` A corrected comment states what the code does now.** It carries no history, no line numbers of other files and no plan names.
- **`[decision-reset-lines]` The refusal for an unmarked agent offers no `git reset`.** `commonRefusalLines` (`main-checkout-write.ts:684-692`) ends in `RESET_LINES` (`:669-674`), whose "Allowed:" sentence offers `git reset -- <path>` and `git reset --hard <ref>`. An unmarked agent gets neither: `reset` is in `MUTATING_GIT_SUBCOMMANDS` (`:42`) and `readsOnly` has no `reset` arm, so the writer arm refuses every `git reset` in the main checkout. The slice splits `RESET_LINES` into the explanation both arms share and the allowance sentence. `commonRefusalLines` keeps the explanation and carries no allowance. The one allowance in an unmarked refusal is the closing paragraph of `mainCheckoutWriteRefusal` (`:748-759`), which names a re-cut through a disposable worktree and which the proven-skew refusal already omits, because that sentence sent #2725's agent around the refusal (#2728; open PR #4097 keeps the omission). A skewed refusal therefore allows nothing and tells the agent to stop and report. `strandingResetRefusal` (`:777`), which a marked writer reads, keeps the whole paragraph. The comment at `:668` ("which both arms … can trigger") states which arm shows which part.
- **`[decision-gh-pages]` The GitHub reads divide by `GH_PAGE_ROWS`, a correction of a name with no numeric effect.** `GH_PAGE_ROWS` (`rules/listing-page.ts:99`) and `ISSUE_PAGE_ROWS` (`entities/issue-index.ts:20`) are both 100, so no page count changes. `tracker-github.ts:168` uses `GH_PAGE_ROWS`. `issue-index.ts:14-20` documents `ISSUE_PAGE_ROWS` as Jira's `maxResults` only. `tracker-fixture.ts:109` (`pagesOf`) takes the divisor from the connector the fixture names: `GH_PAGE_ROWS` for `github`, `ISSUE_PAGE_ROWS` for every other connector, `fixture` (its default, `:259`) and `jira` included, as `[decision-shell-divisor]` does for the shell adapter. The tests that fail before the change are source tests: `tracker-github.ts` imports no `ISSUE_PAGE_ROWS`, and `tracker-fixture.ts` references `GH_PAGE_ROWS`.
- **`[decision-shell-divisor]` `tracker-shell.ts` takes the divisor from the connector name it already holds.** `shell.connector` (`tracker-shell.ts:218`) selects `GH_PAGE_ROWS` for `github` and `ISSUE_PAGE_ROWS` otherwise, so no script output changes. This closes `[question-shell-divisor]`.
- **`[decision-tag-reads]` `readsOnly` reads a `git tag` in list mode as a read.** The value-taking options are `--contains`, `--no-contains`, `--points-at`, `--merged`, `--no-merged`, `--sort` and `--format`; the arm skips the value word that follows each of them, in both the `--opt=v` and the `--opt v` form. The filters (`--contains`, `--no-contains`, `--points-at`, `--merged`, `--no-merged`), `-n` (also `-n<num>`, as in `git tag -n3`), `-l` and `--list` put `git tag` in list mode, where a further word is a pattern, as `git` itself does. `--sort` and `--format` do not put `git tag` in list mode: `git tag --sort=v:refname v1` creates `v1`, so a positional word after them is a tag name and the call is a write. A bare `git tag` lists and reads as a read. The write options `-d`, `--delete`, `-a`, `-s`, `-u`, `-f`, `-m`, `-F` and `-e` keep the call a write. For `git notes`, `--ref <value>` and `--ref=<value>` consume their value, and the call reads as a read when `list` or `show` is the first word after the options.
- **`[decision-phase-comma]` `parsePhaseMap` refuses a phase name that holds a comma.** `DESIGN-phases.md:72` (`docs/stories/archived/plot-works-in-five-phases/`) allows any text without `;`, `=` or `,`. The refusal is a new `refuse(raw, …)` arm in `parsePhaseMap` (`packages/domain/src/rules/workflow-phases.ts`), whose reason names the comma, and `workflow-phases.test.ts` holds its case. No refusal table exists, and the archived spec stays as it is. The board's only reader, `declaredPhaseMap` (`board.ts:1741-1746`), shows the default columns and the refusal line on a refusal.
- **`[decision-offline-none]` A failed plan read clears the rows of an earlier connector and keeps the rows of the same connector.** `refreshIssues` computes `kept` as `entry.issueSets` only where `entry.issueConnector` equals this read's connector (`fleet.ts:2464`), so `kept === null` means that no read of this connector has answered in this process and that no index of this connector is installed. `installIssueIndex` (`fleet.ts:2818`) sets `entry.issueSets` from the fleet's index and today sets no `entry.issueConnector`; it records `index.connector` there where the index matches the board's source, so the rows installed from an index count as rows of that connector when fleetd stops and the first live poll fails. Where `ticketPlansOf` answers null, `offlineIssueRowsInto` returns `'none'` for `kept === null` and `'memory'` otherwise, and the caller clears `entry.issues` and `entry.issueAt` on `'none'` (`:2500-2503`). The rows of the same connector stay under the failure line and show no file age, which is what a memory-served poll shows today, including the first live poll after fleetd stops. The JSDoc at `:2645-2658`, the `refreshIssues` TSDoc at `:2428-2430`, the comment at `:2491` and the inline comment at `:2672` state this rule.
- **`[decision-every-stays]` Slice 4 keeps the word "every" in the `permission-denied` texts.** `ended-desk.ts:75`, `ending-action.ts:621` and `agent-loop.ts:979` say the worker "was refused every write". Which denials count is the subject of the plan that `[question-hook-denials]` recommends, and that plan rewords the three texts with its classifier change, so this plan changes no operator-visible ending text.
- **`[decision-contract-shape]` The `spawn-contract.ts` TSDoc names the five variables the shape holds.** `SPAWN_CONTRACT_SHAPE` has no entry for `PLOT_SPAWN_CONTRACT`, because that variable carries the number the shape is keyed to. The TSDoc at `spawn-contract.ts:15-24` drops `PLOT_SPAWN_CONTRACT` from its list and says why, and `spawn-contract-gate.test.mjs:63` keeps its exclusion. The finding moves to the domain slice, which edits `spawn-contract.ts` after open PR #4097. This closes `[question-contract-shape]`.
- **`[decision-slice-order]` The domain slice runs last and waits on PR #4097.** Heading order is the order rule (`plot-pulse/SKILL.md:103`). PR #4097 (`bug/an-absent-spawn-contract-blames-no-spawner`, open) rewrites `main-checkout-write.ts`, `main-checkout-write.test.ts` and `spawn-contract.ts`, which the domain slice also edits. The board, contracts and prose slices touch none of its files, so they run first, and the domain slice carries a `waits:` on #4097's branch.
- **`[decision-changesets]` Each slice names its changeset.** The board slice: `@plot-pm/board`, patch, no skill bump. The contracts slice: `plot`, patch, `plot: patch` (it changes scripts under `skills/plot/scripts/`). The prose slice: `plot`, patch, with `plot-reject`, `plot-implement`, `challenge-the-plan` and `plot` at patch; `skills/plot-board/README.md` is developer documentation and bumps nothing. The domain slice: `plot`, patch, `plot: patch`, because its rules (`readsOnly`, the refusal text, `parsePhaseMap`) ship to the plot skill through the bundles under `skills/plot/scripts/board/`; open PR #4097 bumps `plot: patch` for the same file, and the last 15 changesets that touch `packages/domain/src/rules/` all bump `plot`.
- **`[decision-panel-round-1]` Round-1 disagreements are decided as follows.** For `[decision-offline-none]` the operator juror's view wins: the same connector's rows stay, because the connector is already known through `kept`, and the correctness juror's alternative (clear every row and document it) loses. For `[decision-tag-reads]` both views hold: `--sort` consumes its value as the operator juror asked, and it does not put `git tag` in list mode, as the correctness juror required. The moderation's test case `git notes --ref x list add` reads as a read once `--ref` consumes `x` (it lists the notes of the object `add`), so the write case is `git notes --ref list add`, where `list` is the ref and `add` is the subcommand. The moderation's citation `fleet.ts:2479` is `:2491` on `origin/main`.

### Findings

**Board and server (slice 1)**

- [ ] `PlanSourceLine.tsx:150` passes `receivedAtRef.current` as `now` while frozen, so the age drops back to the server's last age; pass `now`, which stops at the last tick once the interval clears. #2896
- [ ] `schema.ts:4743-4752` (`packages/board/src/contract/schema.ts`, `readRefAge`) says `ageSeconds` keeps counting from the scan; `fleet.ts:8944-8948` sets `ageSeconds = readRefAge ?? 0`, so both date the last fetch. State that, and name the `shrinkNote` side effect at `fleet.ts:8946`. #2896
- [ ] `PlanSourceLine.tsx:97-131` holds the clock comment between the unresolved-ref and connector comments and the code they describe; move the clock block below `checksLine`. #2896
- [ ] `read-ref.test.mjs:379-433` passes when the stub scan throws, because `fetchedAt` keeps its seeded value; assert `fleet.error === null` after the second fetch. #2896
- [ ] `fleet.ts:2672` (`if (plans === null) return 'memory'`) leaves the rows of an earlier connector in `entry.issues`; fix per `[decision-offline-none]`, and correct the JSDoc at `:2645-2658` and the comments at `:2428-2430`, `:2491` and `:2672`. #2611

**Shell, contract tests and CI (slice 2)**

- [ ] `plot-plan-meta.sh:1017` writes `deferred_why[n]` whenever `defer_note != ""`, so a line with plain-text `moved:` writes a reason for a non-deferred branch: in overlay mode it overwrites a heading's reason, and in non-overlay mode it emits a reason beside `"deferred":false`, against the comment at `:1009-1011`. Replace the line with `if (!overlay || (is_deferred && defer_note != "")) deferred_why[n] = is_deferred ? defer_note : ""`, which keeps the line count. #2702
- [ ] `plot-config.sh:23-25` and `:575` say `get-raw` strips only the backticks; it also drops everything after a leading backtick span. #2702
- [ ] `plot-host.sh:5190` says a run of "16+ digits" is outside signed 64-bit range; the range reaches 19 digits, and the refusal rests on the value exceeding 100. Comment only. #2699
- [ ] `host.test.mjs:10714` matches `*page-token*` in the curl stub, which never matches `nextPageToken=`; match `*nextPageToken=*` so `secondPageBody` is served. #2699
- [ ] `main-checkout-writers.test.mjs:222-223` pass with `plot-open-pr.sh:238` deleted, because `args=(pr-create` (`:236`) and the `plot-host.sh` calls at `:114` and `:130` remain; assert the call shape `plot-host.sh" "${args[@]}"`. #2690
- [ ] `implement-brief-write-path.test.mjs:28` slices with an unguarded `indexOf`; a missing heading yields `slice(-1, ...)` and an empty text. Assert both indices are at least 0. #2652
- [ ] `ci.yml:1568-1569` says the "Install Playwright system packages" step copies the apt cache "into and back out of" the apt directory; that step copies in, and "Stage this run's apt packages for the cache" (`:1668`) copies out. #2637
- [ ] `plot-host.sh:4981-4983` names `runWasNotAcquired` for the logic that tells a timeout from a supersession; that is `runWasTimedOut` (`checks-verdict.ts:217`). #2637
- [ ] `cross-host-pr-reference.test.mjs:140-143` (`runScript`) keeps an inherited `PLOT_HOST` and `PLOT_HOST_FORCE_REST`, which override the `Git host` key under test; delete both. #2555
- [ ] `cross-host-pr-reference.test.mjs:186` runs `plot-deliver.sh` without `--dry-run`; add it, or assert the effects of a real delivery. #2555
- [ ] `cross-host-pr-reference.test.mjs:1-30` carries a script line number (`plot-impl-status.sh:320`) and an authoring block; state the case and the stubs only. #2555
- [ ] `plot-boardctl.sh:65` says "never reads `plot-registryd`"; the supervisor is `plot-fleetd`. Comment only. #1593

**Skills and docs (slice 3)**

- [ ] `plot-reject/SKILL.md:125-129` promises `merged: #54 #55` and step 3 prints only `found`, `none` or `unaskable`; get the numbers from `plot-host.sh pr-merge-dest <branch>`, which prints one `number`, `base`, `sha`, `mergedAt` line per merged PR, so one branch can give several numbers. Where `pr-merge-dest` exits 3, write `merged: unaskable`; an empty `merged:` means only that the host answered that no PR merged. Where step 3 read `found` and `pr-merge-dest` prints no line (the GitHub arm keeps only PRs with a `mergeCommit`), write no number for that branch and name it as `unnumbered: <branch>` beside `merged:`. #2801
- [ ] `plot-reject/SKILL.md:190` sends `prs_merged: [{"number": …}]` from the same missing source; fill it from `pr-merge-dest` with the numbers of the branches whose lookup answered, and send `"prs_merged_unaskable": ["<branch>", …]` with the branch names whose lookup exited 3 (an empty array where none did). `prs_merged` keeps the answered branches' numbers and is never `null`. #2801
- [ ] `plot-reject/SKILL.md:167` (step 7's summary) prints `Branches built: M/N (list merged PRs: #54, #55)` from the same missing source; fill the list from `pr-merge-dest`, and write `merged PRs: unaskable` for a branch whose lookup exited 3, so an empty list never reads as none merged. #2801
- [ ] `plot-reject/SKILL.md:132-135` says "The plan file carries `State: Rejected`" and that `plot-sprint-release.sh` scores the item `withdrawn`; after `plot-undeliver.sh` the plan reads `Approved` and sits in `active/`, so `plan_delivery` (`plot-sprint-release.sh:132-144`, case at `:142`) answers `false` and the unticked item scores `open`. State both. The Model Guidance table (`:36-40`) stays: the new lookup is a script call at the Small tier. #2801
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

**Domain and fleet (slice 4)**

- [ ] `tracker-github.ts:168` divides by `ISSUE_PAGE_ROWS`; use `GH_PAGE_ROWS` per `[decision-gh-pages]`, and correct the comment at `:142`. #2766
- [ ] `tracker-shell.ts:306` divides every walked `issue-list` by `ISSUE_PAGE_ROWS`, GitHub's included; take the divisor from the connector per `[decision-shell-divisor]`, and correct the comment at `:274` and `ports/tracker.ts:202`. #2766
- [ ] `tracker-fixture.ts:109` (`pagesOf`) uses `ISSUE_PAGE_ROWS` for a fixture that names GitHub. #2766
- [ ] `issue-index.ts:14-20` documents `ISSUE_PAGE_ROWS` as both Jira's `maxResults` and the rows `gh` reads per request; document Jira only. #2766
- [ ] `main-checkout-write.test.ts:532`, in the `strandingResetRefusal` block (`:511`), passes regexes to `not.toContain`, which searches for the regex's source text and always passes; use `not.toMatch`. #2756
- [ ] `gate.ts:1404` says "SERVES WAVE 2 ONLY — this wave never calls it"; the bridge calls `--spawn-contract` (`gate-contract-file.ts:109`, read as `gate-path` in `schema.ts:1701`). State what the flag answers and who asks. #2756
- [ ] `main-checkout-write.ts:19` names issue, commit and date of a removal in a TSDoc; state which spawns set the variable. #2756
- [ ] `spawn-contract-gate.test.mjs:63` deletes `PLOT_SPAWN_CONTRACT` from the names it compares, while the TSDoc of `spawn-contract.ts:15-24` lists it as a variable whose setters are binding; narrow the TSDoc per `[decision-contract-shape]`. #2756
- [ ] `RESET_LINES` (`main-checkout-write.ts:669-674`) reaches an unmarked agent through `commonRefusalLines` and offers `git reset -- <path>` and `git reset --hard <ref>`, both refused by that agent's gate; split the paragraph per `[decision-reset-lines]`. #2645
- [ ] `readsOnly` (`main-checkout-write.ts:105-107`) reads `git tag --contains`, `--points-at`, `--merged`, `-n`, `-n3` and `git notes --ref=x list` as writes; fix per `[decision-tag-reads]`. #2588
- [ ] `worker-loop-run.test.ts:2529-2561` writes `.plot-worker.continue.md` over a file the first run never consumed, and asserts nothing about `r.runs`; make the first run consume it, assert the file is gone, write the identical text, and assert `r.runs.length` is 1 after the second run. #2628
- [ ] `rules-ending-action.test.ts:480` says "its twelve"; recount the endings that compose a marker (the loop at `:471-478` derives them) and write that number. #2547
- [ ] `transitions/agent.ts:427-439` puts the `permission-denied IS THE TWELFTH` block before `nothing-done IS THE ELEVENTH`; swap them. #2547
- [ ] `workflow-phases.ts:69-75` (`parsePhaseMap`) accepts `Build, Test = plan:approved` as one phase named `Build, Test`; refuse a name with a comma per `[decision-phase-comma]`. #1615
- [ ] `ports-real-state.test.ts:84-88` says "released or withdrawn", words the file does not use; say "released, rejected or superseded". #1607

**Dropped, no longer holding on `main`**

- `packages/domain/corpus/refs.corpus.test.ts:101-108` (the #2896 "outside this change" note): the file does not exist and no corpus file mentions `fetch_failed`.
- The #2628 changeset clause and the #2547 changeset claim ("every run including bare `-p` invocations"): both shipped in `CHANGELOG.md` (`:4174` for #2545); a published entry stays. The command-runner question is below.

### Open Questions

- [x] `[question-shell-divisor]` `tracker-shell.ts:306` serves GitHub and Jira through one `walk`. Does the divisor come from the connector name the shell adapter already holds, or does the script print its page size? Answer: the connector name, per `[decision-shell-divisor]`.
- [x] `[question-contract-shape]` `PLOT_SPAWN_CONTRACT` is read by the gate through `spawnContractReading` and set by `spawnContractEnv()` in every spawner, but `SPAWN_CONTRACT_SHAPE` has no entry for it. Add it, or narrow the TSDoc at `spawn-contract.ts:15-24`? Answer: narrow the TSDoc and keep the test's exclusion, per `[decision-contract-shape]`.
- [x] `[question-hook-denials]` `permissionDenialsOf` (`agent-run-sdk.ts:397`) counts every entry of `permission_denials`, including a denial of Plot's own poll hook (`pollRefusalHook`, `:257`), so a claim-only turn that tried one `sleep` ends `permission-denied` and not `nothing-done`. Answer: a plan of its own drops the hook's denials and rewords the three texts; this plan keeps the word "every" (`[decision-every-stays]`). Moved to "Not covered". #2547
- [x] `[question-command-reader]` The `command` runner answers `permission-denials` as `unanswerable` (`agent-run-command.ts:145`), so the default runner still ends `nothing-done` where an `ask` decision ends a `claude -p` call. Answer: a reader for the command path is a separate plan, because it needs a decision on which stdout shape counts as a refusal. Moved to "Not covered". #2547

## Slices

### Board and server

- `bug/the-review-nits-of-october-are-fixed-board` — the frozen plan-source age holds its last counted value, the `readRefAge` docs and the clock comment state the code, the live-scan test fails when the scan fails, and a failed plan read clears the rows of an earlier connector and keeps those of the same connector <!-- builds: installIssueIndex records index.connector in entry.issueConnector, PlanSourceLine.tsx passes `now`, schema.ts and fleet.ts comments corrected, offlineIssueRowsInto answers 'none' for kept === null and 'memory' otherwise when ticketPlansOf answers null, its JSDoc and the comments at fleet.ts:2428-2430, :2491 and :2672 corrected; changeset @plot-pm/board patch --> <!-- tests: plan-source.browser.test.ts ticks the clock before the server is cut off and asserts the frozen line shows an age of at least the server age plus the ticked seconds; the existing case at :365 asserts the frozen age is at least 5 instead of toContain('5s ago'); read-ref.test.mjs asserts fleet.error is null; offline-issue-rows-into.test.ts: the earlier-connector case writes an index whose source matches the board's own and holds rows, polls with withPlans false, and asserts the rows are cleared; the same-connector case runs two failed polls on one entry (plans readable, then withPlans false), so kept holds no rows and the poll reaches the `if (plans === null)` line, and asserts the rows stay; the handover case installs an index with installIssueIndex and polls with withPlans false, and asserts entry.issueConnector holds the index's connector and the rows stay --> → #4125

### Shell, contract tests and CI

- `bug/the-review-nits-of-october-are-fixed-contracts` — the deferral reason follows `is_deferred` in both shapes, five contract tests fail when the code they name is deleted or overridden, and four comments in `plot-host.sh`, `plot-config.sh`, `plot-boardctl.sh` and `ci.yml` state what the code does <!-- builds: plot-plan-meta.sh line 1017 replaced by the one-line form with the same line count, cross-host-pr-reference.test.mjs runScript and header, comment corrections in plot-host.sh, plot-config.sh, plot-boardctl.sh and ci.yml; changeset plot patch with plot: patch --> <!-- tests: a plot-plan-meta fixture with a deferred heading carrying a reason and a list item carrying the word moved and a colon as plain text emits deferred true with the heading's reason; a second fixture with a non-deferred branch line carrying the word moved and a colon as plain text emits deferred false with an empty reason; host.test.mjs serves secondPageBody to the second page; main-checkout-writers.test.mjs fails with plot-open-pr.sh:238 deleted; cross-host-pr-reference.test.mjs runs runScript with PLOT_HOST=github and PLOT_HOST_FORCE_REST=1 in the inherited environment and asserts the outcome as before and that the bb stub logs at least one call, which fails before the two deletions because the inherited `PLOT_HOST` sends every call to `gh`; the gh stub is not asserted, because after the deletions a clean `bb` miss falls through `rules/cross-repo-probe.ts` to `gh`, which answers the reference; implement-brief-write-path.test.mjs fails when a heading is renamed --> → #4138

### Skills and docs

- `docs/the-review-nits-of-october-are-fixed-prose` — `/plot-reject` gets its merged PR numbers from `pr-merge-dest` and writes `unaskable` on a failed lookup, `/challenge-the-plan` defines `$PLAN_FILE`, and the docs name the `State:` field, the declared phases and `plot-fleetd` <!-- builds: plot-reject, plot-implement, challenge-the-plan and plot SKILL.md text, MANIFESTO.md and intro-to-using-plot.md wording, the plot-board README, docs/review-status-rollout.md and docs/board-entity-properties.md; changeset plot patch with plot-reject, plot-implement, challenge-the-plan and plot at patch --> <!-- tests: none beyond check-skill-script-paths.sh and the skill-parse test; the changes are prose, and plot-reject names pr-merge-dest, which exists in plot-host.sh --> → #4139

### Domain and fleet

- `bug/the-review-nits-of-october-are-fixed-domain` <!-- waits: bug/an-absent-spawn-contract-blames-no-spawner --> — GitHub reads name `GH_PAGE_ROWS`, `git tag` in list mode and `git notes --ref <ref> list` read as reads, an unmarked agent's refusal offers no `git reset`, a phase name with a comma is refused, and eight tests and comments say what they check <!-- builds: GH_PAGE_ROWS in tracker-github.ts and tracker-fixture.ts and the connector divisor in tracker-shell.ts, readsOnly tag and notes arms, RESET_LINES split between commonRefusalLines and strandingResetRefusal with the :668 comment corrected, a comma refusal in parsePhaseMap, the spawn-contract.ts TSDoc narrowed, corrected comments and titles; changeset plot patch with plot: patch --> <!-- tests: tracker-github.ts imports no ISSUE_PAGE_ROWS and tracker-fixture.ts references GH_PAGE_ROWS; mutatesGitState is false for git tag, git tag --contains X, git tag --contains X 'v*', git tag --points-at HEAD, git tag -n, git tag -n3, git notes --ref=x list and git notes --ref x list, and true for git tag v1, git tag -d v1, git tag -a v1 -m x, git tag --sort=x v1 and git notes --ref list add; mainCheckoutWriteRefusal for an unmarked agent contains neither "git reset -- <path>" nor "git reset --hard" and strandingResetRefusal contains both; a skewed mainCheckoutWriteRefusal contains no "disposable worktree"; mutatesGitState is true for git tag --format=x v1; parsePhaseMap refuses "Build, Test = plan:approved" with a reason naming the entry; the strandingResetRefusal forbidden-word test fails when the refusal text holds a forbidden word; the worker-loop-run.test.ts duplicate-answer test fails when correctionHasContinuation is removed --> → #4140

## Notes

Created on 2026-12-10 from the review tickets of October 2026. Each finding was read at its cited line on `origin/main` before it entered this plan.

- Amended 2026-12-10 from panel round 1 (14 amendments)
- Amended 2026-12-10 from panel round 2 (11 amendments); approved without a third round by jwloka's decision.
- Open PR #4115 edits `fleet.ts` with no hunk that overlaps the board slice, and shifts its line numbers by about 20 if it merges first; the slice finds its edit points by the quoted text.
- The panel jurors ran no test in either round. Each implementing agent proves its fails-first test red on `origin/main` before it writes the fix.
- The contracts slice's `tests:` comment spells the marker as "the word moved and a colon": with the literal marker, `plot-plan-meta.sh` on `4f27712ec` emitted the whole slice line as that non-deferred branch's `deferred_reason`, which is the `:1017` defect this slice fixes.

**Fully covered by this plan** (every finding of the ticket is a bullet or is dropped above): #2896, #2766, #2702, #2628, #2555. Each slice's PR names the tickets it closes with `Fixes #n`, and the last slice to merge for a ticket carries its `Fixes` line.

**Partly covered** (findings of the ticket that the plan does not list are not verified here, and the ticket stays open): #2801 (its exit-code wording, `unaskable` note and two layout lines), #2756 (the `plot-dispatch.sh:832` export leak, the placeholder test, the hard-coded module list), #2699 (the `versionRead` call-count MEDIUM), #2690 (the plan-prose MEDIUM and three LOW), #2652, #2650, #2645, #2637 (the `validate` comment), #2611 (the two comments of its LOW are fixed with `[decision-offline-none]`), #2588 (its three MEDIUMs), #2547 (see the two questions), #1835 (its other members), and the umbrellas #1853, #1855, #1829, #1831 and #1834, which keep their other members.

**Not covered**: #1855's #1725 and #1739, #1829's members #1655-#1785 (domain moves, board wiring and render tests), #1831's #1619-#1698, #1834's #1624-#1663, and #1853's #1284-#1584 are each larger than a nit and stay on their umbrellas. From #2547: `[question-hook-denials]` (drop the poll hook's denials from `permissionDenialsOf` and reword the three `permission-denied` texts) and `[question-command-reader]` (a `permission-denials` reader for the `command` runner) each need a plan of their own.

**Proposed MoSCoW tier:** Could.
