# Factory-fit juror, round 2

Position: amend

Lens: factory fit. Can an unattended fleet agent build each slice from the plan alone in one PR? Are the slices sized and ordered right, and does the `waits:` annotation hold? Does an open question still block? Does the plan collide with open plan PRs or open implementation PRs? Are the changeset packages and skill bumps right?

## (a) Defects and citations

`origin/main` is at `4f27712ec`, the commit the plan says it re-read, so main has not moved under the plan. I re-checked the citations that round 1 corrected and the ones a fleet agent needs to find its edit points. All of these hold on `origin/main`:

- `PlanSourceLine.tsx:150` passes `frozen ? receivedAtRef.current : now`, and the clock comment sits at `:128-138`, inside the cited `:97-131` range and beyond it by a few lines. The range is close enough for an agent to find the block.
- `fleet.ts:2428-2430` holds "A failed lookup KEEPS the last good list". `:2464` computes `kept` only for the same connector. `:2491` holds "`entry.issues` keeps its last good value on purpose", and `:2500-2503` clears both fields on `'none'`. `:2645-2658` is the `offlineIssueRowsInto` JSDoc, and `:2672` is `if (plans === null) return 'memory'`. `:2479` is the `unaskable` arm, so the author's correction to `:2491` in `[decision-panel-round-1]` is right.
- `fleet.ts:8944-8948` holds `ageSeconds = readRefAge ?? 0` and the `shrinkNote` comment. `schema.ts:4743-4752` holds the `readRefAge` text that says `ageSeconds` keeps counting from the scan.
- `main-checkout-write.ts:19` names `#2740, a98afb890, 2026-10-26`. `:42` lists `reset`. `:105-107` is `readsOnly`, with `notes` decided by `args[0]` and `tag` by `-l`/`--list` only. `:668-674` is the `RESET_LINES` comment and paragraph, `:684-692` is `commonRefusalLines`, and `:777` is `strandingResetRefusal`.
- `main-checkout-write.test.ts:511` opens the `strandingResetRefusal` block, and `:532` is the `not.toContain(word)` loop over regexes.
- `plot-open-pr.sh:114`, `:130`, `:236` and `:238` are the lines the plan names, and `:238` is `url=$(bash "$script_dir/plot-host.sh" "${args[@]}")`, so the asserted call shape matches the real line. `main-checkout-writers.test.mjs:222-223` holds the two weak asserts.
- `plot-plan-meta.sh:1017` is `if (!overlay || defer_note != "") deferred_why[n] = defer_note`, and the comment at `:1008-1015` says the reason travels with the flag.
- `gate.ts:1404` (`packages/board/src/server/entry/gate.ts`) says "SERVES WAVE 2 ONLY". `workflow-phases.ts:69-75` splits members on `,` and accepts a comma in the name. `board.ts:1741-1746` (`declaredPhaseMap`) shows `DEFAULT_PHASE_MAP` and the refusal line on any refusal.
- `plot-reject/SKILL.md:125-129`, `:132-135` and `:190` say what the plan says. `plot-host.sh:109` documents `pr-merge-dest`, which prints one tab-separated line per merged PR and exits 3 when the question fails (`:1120`). `plot-sprint-release.sh:142` scores `withdrawn` only for `rejected|superseded`, so an `Approved` plan outside `delivered/` scores `false`.

Two statements are wrong or ambiguous for an agent:

1. **`Type: chore` is not a plan type.** `PlanTypeSchema` (`packages/domain/src/rules/phase.ts:29`) is `z.enum(['feature', 'bug', 'docs', 'infra'])`, the template (`.plot/templates/plan.md:14`) offers the same four, and `plot-plan-meta.sh:520` keeps only those four. I ran `plot-plan-meta.sh` on the plan: it emits `"type": ""`. No plan on `origin/main` uses `chore`. The board card and every consumer of `type` read this plan as untyped.
2. **`agent.ts:427-439` names two files.** `packages/domain/src/entities/agent.ts` and `packages/domain/src/transitions/agent.ts` both exist. Only `transitions/agent.ts` holds `IS THE TWELFTH` (`:427`) and `IS THE ELEVENTH` (`:434`). An agent finds it by grep, so this is a nit, not a blocker. `issue-index.ts:14-20` has the same shape (entities and ports), but `[decision-gh-pages]` already names `entities/issue-index.ts`.

## (b) Approach and layering

The behaviour changes stay where the layering rule puts them: `readsOnly`, the refusal text and `parsePhaseMap` are domain rules, and `offlineIssueRowsInto` and `PlanSourceLine` are the board's own server and component code. No new adapter or spawn appears. `[decision-tag-reads]` is internally consistent: `--sort` and `--format` consume a value and do not set list mode, so `git tag --sort=x v1` stays a write, and `git notes --ref list add` is a write because `--ref` consumes `list`.

One point in `[decision-offline-none]` can mislead an agent writing the second test. `offlineIssueRows` (`rules/issue-offline-fallback.ts:39-44`) answers `'memory'` before `ticketPlansOf` runs whenever `kept?.rows ?? null` is not null. So a test that "seeds entry.issues with kept from the same connector" and gives `kept` rows never reaches `:2672`, and it passes before and after the change. The `'memory'` arm of the new rule at `:2672` is reachable only where `kept` is non-null and carries no `rows`. The plan does not claim that this case fails first, so it is not a false fails-first claim, but the `tests:` comment should say which `kept` shape the case uses, or an agent writes a test that never exercises the line it changes.

The plan's `plot-plan-meta.sh:1017` replacement keeps one awk line, and `check-shell-lines.sh` counts no comment lines, so the comment edits in `plot-host.sh`, `plot-config.sh` and `plot-boardctl.sh` cannot trip the ratchet.

## (c) Slices, order, waits and tests

**Sizing.** Slice 1 has 5 findings, slice 2 has 13, slice 3 has 13, slice 4 has 16. Slice 4 is the largest and spans `packages/domain`, `packages/fleet` (`worker-loop-run.test.ts`) and one board file (`gate.ts`), but each finding is local, and one PR holds it.

**Order and `waits:`.** Heading order is the order rule (`plot-pulse/SKILL.md:103`), so the four slices run as four sequential rounds even though slices 1 to 3 share no file. That costs throughput and no correctness. The plan states the reason for putting the domain slice last. I ran `plot-plan-meta.sh` on the plan: the domain slice parses with `"waits_on": ["bug/an-absent-spawn-contract-blames-no-spawner"]`, so the annotation sits on the branch line and is read. The `builds:` text of every slice also parses.

**Fails-first claims I checked by reading:**

- The frozen-age browser test fails before the change: with `frozen ? receivedAtRef.current : now`, the frozen line shows the server age, not the server age plus the ticked seconds.
- The `cross-host-pr-reference.test.mjs` case with `PLOT_HOST=github` in the inherited environment fails before the two deletions, because the inherited variable overrides the `Git host` key.
- The `readsOnly` cases `git tag`, `git tag --contains X`, `git tag --points-at HEAD`, `git tag -n` and `git notes --ref=x list` read as writes today (`:106-107`), so they fail first.
- The unmarked-refusal assertion fails first, because `commonRefusalLines` spreads the whole `RESET_LINES` today (`:691`).
- The source test "`tracker-github.ts` and `tracker-fixture.ts` import no `ISSUE_PAGE_ROWS`" fails first.
- The existing `offline-issue-rows-into.test.ts` case at `:83-95` starts from a fresh entry with `issues` empty, so it still passes once `:2672` answers `'none'`.
- The worker-loop and forbidden-word claims are mutation claims ("fails when X is removed"), which is the right form for a test that is weak today.

## (d) Round-1 amendments

1. Applied. `PlanSourceLine.tsx:150`, `fleet.ts:2428-2430`, `:2491` (the author's correction of `:2479`, which is the `unaskable` arm) and `:2672`, `plot-open-pr.sh:238`, `strandingResetRefusal` at `:777`, and the `:532` loop in the `:511` block are all true.
2. Applied. The whole "Allowed:" sentence leaves `commonRefusalLines`, `strandingResetRefusal` keeps it, the test asserts neither string for an unmarked agent, and the `:668` comment is in scope.
3. Applied, and extended with `--format`. The test list holds `git tag --contains X`, `git tag --sort=x v1` as a write, and `git notes --ref list add` as a write. The author's replacement of the moderation's `git notes --ref x list add` is right: with `--ref` consuming `x`, that call lists notes and reads as a read.
4. Applied. `[decision-gh-pages]` says both constants are 100, the Changelog has no line for it, `[decision-domain-first]` does not list it, and its test is the source test.
5. Applied. The plan keeps the same connector's rows and adds the test. See (b) for the shape of that test.
6. Applied. Both browser-test changes are in slice 1's `tests:` comment.
7. Applied. The replacement line covers the non-overlay path, keeps the line count, and the fixture is split into two cases. The Notes line explains why the `tests:` comment spells the marker in words.
8. Applied. The new check fails before the change.
9. Applied. The refusal lives in `parsePhaseMap` in `workflow-phases.ts`, the archived spec stays, and the Changelog names the default columns and the refusal line.
10. Applied. `unaskable` on exit 3, the `:132-135` sentence restated against `plot-sprint-release.sh:142`, and the Model Guidance table stays with a reason.
11. Applied. All four questions are ticked with answers, two move to "Not covered", and `[decision-every-stays]` keeps the word "every".
12. Applied. The spawn-contract finding moved to the domain slice, and its `builds:` comment names `spawn-contract.ts`.
13. Applied. The domain slice is last with a `waits:` on #4097's branch, and the order has a stated reason.
14. Applied, with one error. Each slice names its package and bumps, but the domain slice's "no skill bump" breaks the repository's practice and the plan's own reasoning. See (e) 2.

## (e) Amendments required before approval

1. Set `Type:` to one of `feature`, `bug`, `docs` or `infra`. `chore` parses as `""` (`plot-plan-meta.sh:520`, `PlanTypeSchema` in `rules/phase.ts:29`). `bug` fits: three of the four slice branches use the `bug/` prefix.
2. Give the domain slice's changeset `plot: patch` under `bumps: skills:`. The slice changes the behaviour of `readsOnly`, the main-checkout refusal text and `parsePhaseMap`, and those rules ship to the plot skill through the bundles under `skills/plot/scripts/board/`. The plan bumps `plot` in the contracts slice because it "changes scripts under `skills/plot/scripts/`", and the same reason holds here. Open PR #4097 changes the same file (`main-checkout-write.ts`) and declares `'plot': patch` with `plot: patch`, and 15 of the last 15 changesets on `origin/main` that touch `packages/domain/src/rules/` declare a `plot` skill bump.
3. In slice 1's `tests:` comment, state that the same-connector case seeds `kept` with no `rows` (so `offlineIssueRows` answers `'index'` and `ticketPlansOf` runs), or state that it is a guard that never reaches `:2672`. As written, an agent seeds `kept` with rows, `offlineIssueRows` answers `'memory'` before `ticketPlansOf` runs, and the test exercises nothing the slice changes.

Not required, and worth one line in Notes: open PR #4115 (`bug/the-board-reads-fleetds-listing`, not draft) edits `packages/board/src/server/fleet.ts` at `:1-7`, `:155-175`, `:464-487` and `:3772`. None of those hunks overlaps slice 1's edits at `:2428-2672` or `:8944-8948`, so git merges both without a conflict, but if #4115 merges first every `fleet.ts` line number in slice 1 moves by about 20. The board slice still finds its edit points by the quoted text. Also write `transitions/agent.ts:427-439` for the `agent.ts` finding.

## Collisions checked

I listed all 15 open PRs other than the plan PR and compared the files of each with every file this plan edits.

- #4097 (`bug/an-absent-spawn-contract-blames-no-spawner`, MERGEABLE, checks green) touches `main-checkout-write.ts` from `:692` on, `spawn-contract.ts`, `main-checkout-write.test.ts:467-488` and `packages/board/test/unit/main-checkout-gate.test.ts`. The domain slice waits on it. `RESET_LINES` and `commonRefusalLines` (`:669-692`) sit just above #4097's first hunk, so the `waits:` is the right protection. `main-checkout-gate.test.ts` asserts only exit codes for `git reset`, so the `RESET_LINES` split does not break it.
- #4115 touches `fleet.ts` with no overlapping hunk (see above).
- No other open PR, draft or not, touches a file this plan edits. #4116 is the release PR.
- Of the open plan PRs, #4109 names `plot-plan-meta.sh:1074-1085` (slice 2 edits `:1017`) and #4108 names `main-checkout-write.ts:165` and `gate.ts` lines away from `:1404`. Both are plans with no code yet, and neither range overlaps an edit here. The other open plans (#4104-#4107, #4110, #4112) name none of these files.

## (f) What I read and what I ran

Read: the plan at `e57275c8d`, the round-1 `panel.md` and `factory-fit.md`, and, on `origin/main` through `git show` and `git grep`, the code at every citation listed under (a), `rules/issue-offline-fallback.ts`, `offline-issue-rows-into.test.ts`, `rules/phase.ts`, `.plot/templates/plan.md`, `plot-pulse/SKILL.md:95-115`, `scripts/check-shell-lines.sh` and `scripts/check-changeset-packages.sh`, the `plot-reject` skill, `plot-host.sh`'s `pr-merge-dest` header, and `plot-sprint-release.sh:138-143`. Ran: `git fetch origin main` (main is at `4f27712ec`), `gh pr list --state open`, `gh pr view <n> --json files` for every open PR, `gh pr diff` hunk headers for #4097 and #4115, the `bumps:` blocks of recent changesets that touch `packages/domain/src/rules/`, the plan files on the open `idea/*` branches, `plot-plan-meta.sh` on the plan (source of the `type: ""` and `waits_on` findings), and `check-plan-headings.sh`, `check-prose-says-slice.sh` and `check-plan-routes.sh` in the worktree, all exit 0. I ran no unit test. Every fails-first conclusion in (c) rests on reading. I modified nothing except this file.
