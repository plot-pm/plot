# The reconcile scan asks no desk rule

> Section 21 of `plot-reconcile-scan.sh` collects worktree readings and asks `board/plot-reconcile.mjs --desk-rows`, which refuses every call since 3.1.0 because the desk rule left the planning core; the section leaves the scan, the footer and the `/plot-reconcile` skill text, and a contract test refuses a scan line that asks a bundle for a verb the bundle refuses.

## Status

- **State:** Released
- **Type:** bug
- **Sprint:** one-person-one-agent-path
- **Issue:** #4307
- **Assignee:** jwloka
- **Review:** pr
- **Impl:** own branches
- **Approved:** 2026-12-19, jwloka, plan-PR #4310 merged
- **Started:** 2026-12-19, Jan Wloka, `bug/reconcile-asks-no-desk-rule`
- **Delivered:** 2026-12-19
- **Released:** 2026-12-21, v3.2.0

## Changelog

- `/plot-reconcile` prints no section 21, "Desks", and no `(not evaluated — the desk rule could not be asked)` line. The planning core holds no desk rule, so the section could never answer.
- The scan's summary footer drops the `desks=` field.
- `plot-reconcile.mjs` no longer names a `--desk-rows` argument; an unknown argument is refused as before.
- A contract test fails where the scan asks a `board/*.mjs` bundle that the repository does not ship, or passes it an argument that the bundle refuses.

<!-- Board impact: none. The board reads no reconcile output, no plan format, template or `docs/plans` layout changes, and the only helper script that changes is `plot-reconcile-scan.sh`, whose section 21 and `desks=` field no board code reads. -->

## Motivation

Issue #4307 reports that `/plot-reconcile`'s section 21 prints `(not evaluated — the desk rule could not be asked)` on every run since 3.1.0.

Verified on `origin/main` at `32d2ce03b` on 2026-12-19. The issue holds, with one correction: the bundle still ships, and the verb it is asked for is refused.

- **The scan asks the bundle.** `skills/plot/scripts/plot-reconcile-scan.sh:2574` prints the section heading, `:2593` sets `desk_rule="$script_dir/board/plot-reconcile.mjs"`, and `:2710` pipes one row per worktree to `node "$desk_rule" --desk-rows "$MAIN"`. An empty answer prints `(not evaluated — the desk rule could not be asked)` at `:2713`.
- **The bundle refuses the verb.** `packages/board/src/server/entry/reconcile.ts:205-208` writes `plot-reconcile: --desk-rows is not answered: no desk rule is read` and returns 2. `packages/board/test/unit/reconcile-desk-rows.test.ts` holds that refusal. Run today in this checkout, `printf '' | node skills/plot/scripts/board/plot-reconcile.mjs --desk-rows main` printed that line and exited 2.
- **The rule left with the planning-core narrowing.** `docs/plans/2026-12-15-public-plot-narrows-to-planning.md` (Released in 3.1.0) lists `reconcile` among the workflow seam files that lose `desk-lifecycle`, `reap` and `sweepable`, and its move set removes `rules/reapable.ts`, `rules/sweepable.ts` and `rules/desk-*` except `rules/desk-root.ts`. No kept rule judges a desk.
- **The section's other readers.** The footer prints `desks=$n_desks` at `:3438`, and `n_desks` stays 0 on every run. `test/reconcile/desk-finding.test.ts:83` asserts the field, and `test/reconcile/scan.test.ts:307` holds the whole footer with `desks=0`. `skills/plot-reconcile/SKILL.md:126-128` describes the section as item 10, "Desks", with `reap()` deciding. The comment at `plot-reconcile-scan.sh:680-688` names section 21 as a reader of the merged-PR list.
- **The scan still needs `plot-desk-dirt.sh`.** `real_commits` at `:727` (section 20) comes from the same sourced file, and `adapters/trees/trees-git.ts:292` reads it too, so the source line at `:401-402` stays. Only the `keep` comment in `scripts/planning-core-removals.txt:578` and the header of `plot-desk-dirt.sh:8-16`, which name section 21 as a reader, change.

## Design

### Approach

- **`[decision-remove-section]` Section 21 leaves the scan.** The planning core holds no rule that classifies a worktree, and the scan must not decide one in shell (`CLAUDE.md`, "A Shell Script Asks The Domain"). The section's readings (`:2592-2727`), its heading and its row format leave `plot-reconcile-scan.sh`. A worktree report that an installed extension adds is out of this plan's scope.
- **`[decision-keep-numbers]` The other sections keep their numbers.** Section 22 and the ones after it keep their numbers, because tests, skill text and plans cite them (`14a`, `22`). The scan prints no `== 21.` heading. The README's section count in `skills/plot/scripts/README.md:45` drops by one.
- **`[decision-footer]` The footer drops `desks=`.** A field that is always 0 reads as *no desks have drifted*, which the scan's own comment at `:2586-2591` calls the one lenient direction a drift report must avoid. `scan.test.ts:307` loses the field.
- **`[decision-entry-verb]` `plot-reconcile.mjs` drops its `--desk-rows` branch.** With no caller left, `run` in `entry/reconcile.ts` treats `--desk-rows` as any other argument and reads stdin as one JSON request. `reconcile-desk-rows.test.ts` is removed, and one case in the entry's existing tests holds that an argument does not change the answer.
- **`[decision-skill-text]` The skill text describes what the scan prints.** `skills/plot-reconcile/SKILL.md` drops item 10 and its "A tree it cannot classify" paragraph and renumbers the list. The comments that name section 21 as a reader (`plot-reconcile-scan.sh:680-688`, `plot-desk-dirt.sh:8-16`, `planning-core-removals.txt:578`) name the readers that remain.
- **`[decision-bundle-contract]` A contract test holds the scan to the bundles it ships.** A new `test/reconcile/scan-asks-shipped-bundles.test.ts` reads every `node "$script_dir/board/<name>.mjs" <verb>` call in `plot-reconcile-scan.sh`, fails where `<name>.mjs` is not under `skills/plot/scripts/board/`, and runs each fixed first argument against the bundle with empty stdin, failing where stderr says the argument is not answered. `desk-finding.test.ts` is replaced by one case in it: a scan of a fixture holding a worktree under `Worktree root` prints no `could not be asked` line and no `== 21.` heading.

### Open Questions

- [ ] `[question-report-worktrees]` Does the planning core report worktrees under `Worktree root` at all, without judging them (path, branch, clean or not)? #4307 names this as the second option. Recommendation: no. A list with no verdict is the board's and `git worktree list`'s job, and a report that names a removal command needs the rule that left.
- [ ] `[question-desk-dirt-scope]` `plot-desk-dirt.sh` keeps `desk_dirt`, `bundle_paths` and `exclude_bundle_paths` for `trees-git.ts`. Does the slice check that each export still has a reader once section 21 leaves? Recommendation: yes, and remove only an export with no reader left; `check-shell-lines.sh` counts the removal in the slice's favour.

## Slices

### The scan drops the desk section

- `bug/reconcile-asks-no-desk-rule` — section 21 and the `desks=` field leave `plot-reconcile-scan.sh`, the `--desk-rows` branch leaves `entry/reconcile.ts`, the skill text and the comments that name section 21 follow, and a contract test holds the scan to the bundles and verbs it ships <!-- builds: plot-reconcile-scan.sh without section 21 and desks=, the merged-PR list comment and the README section count; entry/reconcile.ts without the --desk-rows branch; skills/plot-reconcile/SKILL.md without item 10; plot-desk-dirt.sh header and planning-core-removals.txt keep comment naming the remaining readers; test/reconcile/scan-asks-shipped-bundles.test.ts; desk-finding.test.ts and reconcile-desk-rows.test.ts removed; one changeset, 'plot': patch, bumps plot-reconcile: patch --> <!-- tests: fails first. test/reconcile/scan-asks-shipped-bundles.test.ts: a scan of a fixture with a worktree under Worktree root prints no "could not be asked" line and no "== 21." heading (fails before: section 21 prints it); every board/*.mjs the scan names exists under skills/plot/scripts/board/; each fixed first argument the scan passes to a bundle is not refused as "not answered" (fails before: --desk-rows is refused); the footer names no desks= field. test/reconcile/scan.test.ts: the footer assertion without desks=. packages/board/test/unit: plot-reconcile's run answers a JSON request the same with and without an extra argument --> → TBD → #4315

## Notes

Created on 2026-12-19 from issue #4307, dated 2026-12-11 by the triage brief. The sprint file is unchanged, and `Sprint:` stays empty until a separate step assigns the plan.

One slice does it: the scan section, its footer field, the entry's refused verb, the skill text and the tests that hold them change together, and a split would leave a test asserting a field another branch removed.

The issue's premise is corrected in one place: the bundle `plot-reconcile.mjs` still ships. What left is the desk rule, and the entry refuses the verb that asked it. The contract test therefore checks the verb as well as the file.

**Docs to update:** `skills/plot-reconcile/SKILL.md`, the `plot-reconcile-scan.sh` row in `skills/plot/scripts/README.md`, and the header of `plot-desk-dirt.sh`.

**Tier reason:** the defect loses no work and decides nothing wrongly. The section says honestly that it did not evaluate, and the footer reads `desks=0`. It costs a person a permanent failure line on every run and a footer field that can only read 0, so it is Could.

**Proposed MoSCoW tier:** Could.
