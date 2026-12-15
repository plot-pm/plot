# The review nits of October close, round two

> Six October review tickets (#2862, #2801, #2756, #2733, #2690, #2650) keep 17 small findings open on `origin/main`: duplicated miss phrases and an empty stderr line in `plot-host.sh`, a leaking `export` in `plot-dispatch.sh`, a placeholder test and a hard-coded module list in the spawn-contract gate test, a `HostTally` doc that overstates what it counts, stale test comments, and four wrong claims in the `challenge-the-plan` push phase; one slice fixes each and the tickets close.

## Status

- **State:** Released
- **Type:** bug
- **Sprint:** plot-runs-what-is-installed
- **Issue:** #2862
- **Assignee:** jwloka
- **Review:** pr
- **Impl:** own branches
- **Approved:** 2026-12-12, jwloka, plan-PR #4199 merged
- **Started:** 2026-12-12, Jan Wloka, `bug/the-review-nits-of-october-close-round-two`
- **Delivered:** 2026-12-12
- **Released:** 2026-12-15, v3.0.0

## Changelog

- `plot-host.sh` holds the `pr-merged` miss phrases once, and `miss_or_unknown` prints no stderr line where the host said nothing.
- `plot-dispatch.sh` sets `PLOT_SPAWN_CONTRACT` for the brief spawn only; the variable no longer leaks into the rest of the script.
- The spawn-contract gate test derives its domain-module list from `gate.ts` and has no placeholder test.
- The `HostTally` doc names what the tally counts and what it leaves out.
- `challenge-the-plan` Phase 7b tests `REMOTE_NOW == HEAD` where it claims a moved branch, names a rejected push by its own message, and cites no line numbers of `needs-design.ts`.
- `plot-reject` states its exit-1 wording once and has one blank line after `### 7`.
- Stale comments in `state-gate.test.mjs` and `main-checkout-writers.test.mjs` match the code, and the scratch-writer test has no bare `mv` fallback.

<!-- Board impact: none on the plan format, the template, the helper scripts or the `docs/plans` layout. The changes touch comments, skill prose, test code and one shell variable scope. -->

## Motivation

Six review tickets filed in October 2026 name small findings that each fell below the fix threshold of its own PR: #2862, #2801, #2756, #2733, #2690 and #2650. The 2026-12-11 re-triage found part of them still holding. Verified on `origin/main` at `2dc31b792` on 2026-12-12, every finding below still holds at the line named; several lines moved since the tickets and carry their current number.

- **#2862, the miss phrases exist twice.** `skills/plot/scripts/plot-host.sh:669` (`miss_or_unknown`) and `:2321` (`is_lookup_miss`) each carry the regex `no (pull request|pullrequest)s? (found|match)|could not find.*pull request`; the second adds `|not found`. A change to one phrase list reaches only one caller.
- **#2862, an empty stderr line.** `plot-host.sh:669` runs `echo "${1:+plot-host: $1}" >&2` in the else branch, which prints an empty line when `$1` is empty, the case the comment at `:662-668` calls the host failing to say anything.
- **#2801, the refusal wording.** `skills/plot-reject/SKILL.md:122` says "Exit 1 means the domain refused", and the script's exit code is what it states, not who refused; `plot-undeliver.sh` prints the refused rule.
- **#2801, a double blank line.** `skills/plot-reject/SKILL.md:166-167` holds two blank lines after `### 7. Summary`.
- **#2801, the stale test comment.** `test/reconcile/state-gate.test.mjs:494` reads "/plot-reject steps 4, 5 and 7, as SKILL.md writes them", and the test at `:495-505` moves the symlink and writes the receipt by hand with the reason "/plot-reject has no controller", where SKILL.md now runs `plot-undeliver.sh` for the whole write (`:112-122`).
- **#2756, the `export` leak.** `skills/plot/scripts/plot-dispatch.sh:754` runs `export PLOT_SPAWN_CONTRACT=...` inside the brief function, so the variable stays set in the dispatch process after the function returns. The detached spawn at `:755-760` already names its environment inline.
- **#2756, a placeholder test.** `test/reconcile/spawn-contract-gate.test.mjs:156` is `assert.ok(true)`.
- **#2756, a hard-coded module list.** `spawn-contract-gate.test.mjs:27-30` lists `'brief-push'` and `'main-checkout-write'` by hand, where `gate.ts` imports the modules.
- **#2733, the `HostTally` doc.** `packages/fleet/src/server/entry/registryd-main.ts:596-607` says each world's ports add one per host call "including a release either step triggers through `releaseClaimOf`". `plot-dispatch.sh --release` makes two host calls of its own, `pr-state` at `:1625` and `pr-merged` at `:1633`, and no tally counts them.
- **#2690, a bare `mv` fallback.** `test/reconcile/main-checkout-writers.test.mjs:118` falls back to `/\bmv\b/.test(window)` where the line names no scratch path, which hides an unrelated `mv` within three lines.
- **#2690, stale comments.** `main-checkout-writers.test.mjs:150` says "Three places the plan names" above four `HEAD mover` tests (`:154`, `:171`, `:190`, `:204`), and `:84-93` describes the scratch writer as unnamed.
- **#2650, the Phase 7b claim.** `skills/challenge-the-plan/SKILL.md:353` says "Phase 7b, unchanged" for the panel's push, and Phase 7b (`:518`) now holds the guards below.
- **#2650, the wrong moved-branch test.** `SKILL.md:566-581` refuses where `origin/$BRANCH` is not an ancestor of `HEAD`; the code at `:571` reads `REMOTE_NOW` and the text never compares `REMOTE_NOW` to `HEAD` or to `STARTED_AT`.
- **#2650, the wrong rejected-push message.** `SKILL.md:588-612` says a rejected push "is the same refusal as step 1", so it reports `plan-pr-branch-moved` and its text "the round's edits are uncommitted", where the edits are committed and local.
- **#2650, line-number citations.** `SKILL.md:557` and `:581` cite `needs-design.ts:501-543` and `:512-514`; the lines drift with every edit of that file.

Dropped as no longer holding: the long comment line in `skills/plot/scripts/plot-state-receipt.sh` named in #2801. The two lines over 130 characters, `:241` (206) and `:297` (258), are `echo` messages and not comments, and no comment line there exceeds 110 characters. The ticket's other findings in the re-triage are not in this scope and stay open on their tickets.

## Design

### Approach

- **`[decision-one-miss-phrase]` `plot-host.sh` holds the miss phrases once.** A single definition of the two strict phrases serves `miss_or_unknown` and `is_lookup_miss`, and `is_lookup_miss` adds the bare `not found` alternative itself. `miss_or_unknown` prints its stderr line only where `$1` is not empty. The change keeps both functions' answers, and `plot-host.sh:2300-2320` keeps its measurement of the `command not found` case.
- **`[decision-shell-lines]` The shell line count does not grow.** `scripts/check-shell-lines.sh pr` counts commands and refuses a net increase. The slice runs it before the commit, and where the shared definition adds a command it removes an equal number in the same files, for example by letting `is_lookup_miss` call the strict match in place of a second `grep`. The `PLOT_SPAWN_CONTRACT` move keeps its command count, because the assignment becomes an inline prefix of the subshell's command with no new line.
- **`[decision-export-in-subshell]` The spawn contract is set for the spawn only.** `plot-dispatch.sh:754` drops `export` and the variable becomes an environment prefix on the `exec nohup` command at `:756-758`, beside `PLOT_UNATTENDED`. The comment at `:748-753` keeps its reason that a conditional prefix is not an assignment and states that this prefix is unconditional.
- **`[decision-gate-test]` The gate test reads its module list from `gate.ts` and drops the placeholder.** The test parses the `rules/` imports of `gate.ts` and keeps those that export an `*_ENV` constant, which is the rule the comment at `:24-26` states, and the list at `:27-30` goes. The test at `:152-157` goes, because the suite above it runs against the real tree.
- **`[decision-tally-doc]` The `HostTally` doc is corrected and the shell calls are not counted.** The doc says the tally covers the host calls the two worlds and the nothing-done step's `prOpen` port make in the fleetd process, and that the host calls of `plot-dispatch.sh --release` (`pr-state`, `pr-merged`) run in its child process and reach no tally. Counting them would mean the script reports its calls to the process, which no decision reads (the doc already says none does).
- **`[decision-skill-prose]` Skill prose states the code.** `plot-reject/SKILL.md:122` reads "Exit 1 is a refusal: the script prints the refused rule and writes nothing to the plan", with one blank line after `### 7`. `challenge-the-plan/SKILL.md` Phase 7b compares `REMOTE_NOW` to `HEAD` (refuse where they differ and `HEAD` does not contain `REMOTE_NOW`), reports a rejected push as `plan-pr-push-rejected: the round is committed in <worktree path>; origin/$BRANCH moved after the fetch`, names `bookOnPlanPr` without line numbers, and drops "unchanged" from the panel step.
- **`[decision-test-comments]` Test comments state the test.** `state-gate.test.mjs:494` says the test holds the unowned-action escape for a `/plot-reject` write done by hand, and the reason string matches. `main-checkout-writers.test.mjs` drops the bare `mv` branch (a line with no scratch path is not an offender) and says "Four places".
- **`[decision-arrows]` Test helpers and any function written here are arrow functions,** per CLAUDE.md "The Domain Package".

### Open Questions

- [ ] `[question-state-gate-reason]` Does `state-gate.test.mjs:494` still need the by-hand escape test, given that `plot-undeliver.sh` now writes the state and receipt? Recommendation: keep the test, because the gate's behaviour on a hand-made receipt is its subject, and fix the comment and reason.
- [ ] `[question-tally-count]` Should `plot-dispatch.sh --release` report its two host calls to the tick tally? Recommendation: no; fix the doc, because no decision reads the tally.

## Slices

### The October nits close

- `bug/the-review-nits-of-october-close-round-two` — `plot-host.sh` holds one miss phrase list and prints no empty stderr line, `plot-dispatch.sh` scopes the spawn contract to its spawn, the gate test derives its modules, and the stale docs, comments and skill prose match the code <!-- builds: skills/plot/scripts/plot-host.sh (miss_or_unknown, is_lookup_miss), skills/plot/scripts/plot-dispatch.sh:754, test/reconcile/spawn-contract-gate.test.mjs, packages/fleet/src/server/entry/registryd-main.ts HostTally doc, test/reconcile/main-checkout-writers.test.mjs, test/reconcile/state-gate.test.mjs comment, skills/plot-reject/SKILL.md, skills/challenge-the-plan/SKILL.md Phase 7b; a patch changeset for plot; scripts/check-shell-lines.sh pr stays at a net of zero or below; the generated bundles stay uncommitted --> <!-- tests: tests that fail before the change. test/reconcile/host.test.mjs: miss_or_unknown with an empty message writes nothing to stderr and answers unknown (fails before: one empty line), and both functions classify one list of phrases alike, including a case-changed and a localised-miss message (fails before only if the lists drift). test/reconcile/dispatch tests: after a brief spawn, PLOT_SPAWN_CONTRACT is unset in the dispatch process (fails before: it is set). test/reconcile/spawn-contract-gate.test.mjs: a module that exports an *_ENV constant and is imported by gate.ts joins the list with no edit to the test (fails before: the list is fixed). A test that reads challenge-the-plan/SKILL.md asserts that Phase 7b names REMOTE_NOW against HEAD, names the push-rejected message and cites no needs-design.ts line number (fails before). --> → TBD → TBD → #4204

## Notes

Created on 2026-12-12 from issues #2862, #2801, #2756, #2733, #2690 and #2650, the remaining findings of six October review tickets after the 2026-12-11 re-triage. The sprint file is unchanged and `Sprint:` stays empty until a person assigns it.

The slice stays one branch: nine files and a changeset, under the 15-file bound, and none of the changes depends on another.

**The plan fully covers** #2801 and #2756, #2733, #2690 and #2650 as far as the re-triage listed them, and #2862 for its two shell findings. Each ticket's findings outside this list remain open on that ticket, so a person decides whether to close a ticket on delivery.

**Docs to update:** none beyond the files named in the slice.

**Proposed MoSCoW tier:** Could.
