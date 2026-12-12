# The sprint-member gate reads plans and not their links

> `checkSprintMembers` treats every staged `.md` path under the plan directory as a plan, including the `docs/plans/active/` and `docs/plans/delivered/` symlinks, and reads a symlink's target text (`../2026-12-11-<slug>.md`) as plan content; that text has no `Sprint:` field, so every merge that brings in a new sprint plan is refused. The check takes only files directly in the plan and sprint directories, as its callers' `list` already does, and a merge that stages a plan, its index symlink and a sprint file listing it passes while a plan that really lacks the `Sprint:` field still refuses.

## Status

- **State:** Released
- **Type:** bug
- **Sprint:** the-fleet-reads-what-it-delivered
- **Issue:** #4187
- **Assignee:** jwloka
- **Review:** pr
- **Impl:** own branches
- **Approved:** 2026-12-12, jwloka, plan-PR #4188 merged
- **Started:** 2026-12-12, Jan Wloka, `bug/the-sprint-member-gate-reads-plans-and-not-their-links`
- **Delivered:** 2026-12-12
- **Released:** 2026-12-12, v2.47.0

## Changelog

- `checkSprintMembers` selects changed plans and changed sprints only from files directly in the `Plan directory` and `Sprint directory`. A staged `docs/plans/active/*.md` or `docs/plans/delivered/*.md` symlink is never read as a plan.
- A merge of `origin/main` that brings in new sprint plans, their index symlinks and the sprint file that lists them passes the gate. A plan whose `Sprint:` field disagrees with a sprint line it appears in still refuses.
- The changeset states that agents run the gate from the installed plugin, so the fix reaches them with the next release.

<!-- Board impact: none on the plan format, the template, the board or the `docs/plans` layout. The change touches one gate function and its test; the board reads no output of it. -->

## Motivation

Issue #4187 measured on 2026-12-12: merging `origin/main` into `bug/a-refless-slice-asks-its-named-pr` (PR #4172) was refused 11 times, once per plan of sprint `the-fleet-reads-what-it-delivered`, with `sprint-member: docs/sprints/2026-W50-the-fleet-reads-what-it-delivered.md lists '<slug>' under must, but the plan's field reads empty`. Every named plan carries its `Sprint:` line in the merged tree and `./scripts/check-sprint-members.sh` exits 0. A slice agent cannot bring main into its branch while main carries newly added sprint plans, and the fixer spent both attempts on #4172's conflict for this reason.

Verified on `origin/main` at `dd36ff7bf` on 2026-12-12; no merged PR since 2026-12-10 touches the gate, and no open plan names it:

- **The filter admits nested paths.** `inDir` (`packages/board/src/server/entry/sprint-member-check.ts:26`) is `path.startsWith('<dir>/') && path.endsWith('.md')`, so `docs/plans/active/<slug>.md` matches the plan directory. `changedPlans` (`:47`) and `changedSprints` (`:46`) use it on the caller's changed paths.
- **The symlink's text becomes plan content.** For a changed path, `reader.after` returns the staged blob, and a symlink's blob is its target string. `checkSprintMembers` pushes `{file, content}` into `plans` (`:67-74`) and `sprintMemberRefusals` reads the field of that text as empty.
- **The callers' `list` already filters direct children.** `gate.ts:616` and `sprint-member.ts:354` both apply `!p.slice(dir.length + 1).includes('/')`. Only the `changed` input skips the filter, so `checkSprintMembers` is the one place that disagrees with its own listing.
- **Both entries share the function.** The PreToolUse gate (`gate.ts:618`, reached through `plot-gates.sh` and `board/plot-gate.mjs`) and `plot-sprint-member.mjs check` (`sprint-member.ts:348`, reached through `scripts/check-sprint-members.sh`) call `checkSprintMembers` with the changed paths. One fix covers both.
- **Test coverage lacks the shape.** `test/reconcile/sprint-member-gate.test.mjs` and `sprint-members-gate.test.mjs` hold the gate and CI cases; none stages an index symlink beside a new plan.

## Design

### Approach

- **`[decision-direct-children]` The check selects changed files by direct child.** `inDir` becomes a rule that a path is a `.md` file whose parent directory is exactly the directory, in `sprint-member-check.ts` or in `packages/domain/src/rules/sprint-member-gate.ts` if a second reader needs it. `changedSprints` and `changedPlans` use it. The `list` callers keep their own filter, and the check no longer relies on it for `changed`.
- **`[decision-no-link-reads]` A symlink is never read.** The check does not ask `reader.after` for a path it excluded, so a symlink's target text reaches no rule. The fix selects by path and does not inspect file modes, because `TreeReader` has no mode and every symlink Plot writes sits in a subdirectory of the plan directory.
- **`[decision-fails-first-test]` The test stages the merge shape.** A merge commit stages a new plan file, its `docs/plans/active/` symlink and a sprint file that lists the plan. It passes the gate and the CI check. The same tree with the plan's `Sprint:` field empty still refuses, and so does a sprint line against a plan whose field names another sprint.
- **`[decision-release-reach]` The fix reaches agents with a release.** Agents run the gate from the installed plugin, not from the checkout, so the changeset says that a session on plugin 2.46.1 or earlier keeps refusing until it updates. The plan adds no workaround to the gate, and a person who meets the refusal before the release merges with the check unaffected (`./scripts/check-sprint-members.sh` already exits 0 on that tree).
- **`[decision-changeset]` One changeset names the gate.** The changeset follows the description-first order with a `bumps:` block, names this plan on its `plan:` line, and says in its description that agents get the fix through the installed plugin.

### Open Questions

- [ ] `[question-symlink-mode]` Does the check also refuse to read a path of git mode `120000` that sits directly in the plan directory? A direct-child symlink does not occur today. Recommendation: no; select by path as `[decision-no-link-reads]` states, and revisit only if `TreeReader` gains a mode.
- [ ] `[question-notices]` `sprintFieldNotices` reads `planChanges` from the same `changedPlans`, so the direct-child rule also removes notices for symlinks. Recommendation: confirm in the slice that no test expects a notice for a nested path.

## Slices

### The gate selects plans by direct child

- `bug/the-sprint-member-gate-reads-plans-and-not-their-links` — `checkSprintMembers` takes changed plans and sprints only from files directly in their directories, so a staged index symlink is never read as a plan; one changeset states that the fix reaches agents with the next release <!-- builds: the direct-child selection in packages/board/src/server/entry/sprint-member-check.ts replacing `inDir`, the regenerated board bundles only by CI, one changeset naming this plan --> <!-- tests: tests that fail before the change. test/reconcile/sprint-members-gate.test.mjs: a merge commit staging a new plan, its docs/plans/active symlink and a sprint file listing it passes check-sprint-members (fails before: 'the plan's field reads empty' once per plan); the same commit with the plan's Sprint field empty refuses by name; a plan whose Sprint names another sprint refuses. packages/board/test/unit: checkSprintMembers over a fake TreeReader whose changed paths include docs/plans/active/<slug>.md and docs/plans/delivered/<slug>.md never calls reader.after for them (fails before: the call is made). test/reconcile/sprint-member-gate.test.mjs: the PreToolUse gate allows the same staged shape --> → TBD → #4189

## Notes

Created on 2026-12-12 from issue #4187. The sprint file is unchanged and `Sprint:` stays empty until a person assigns it.

The slice stays one branch: the selection rule, its two entry points and the changeset change together, and the tests share one fixture.

The fix reaches an agent only after a release, because agents run `plot-gates.sh` and its bundle from the installed plugin. Until then a slice agent that must merge `origin/main` while main carries new sprint plans keeps the refusal; a person merges the pull request and runs `./scripts/check-sprint-members.sh`, which passes.

**Docs to update:** the TSDoc of `checkSprintMembers` and `TreeReader.list` state that `changed` and `list` select direct children.

**Proposed MoSCoW tier:** Should, because the defect stalls every slice agent that must merge a main carrying new sprint plans and misleads a person into reading a correct `Sprint:` field as empty; it loses no work and merges or deletes nothing wrongly.
