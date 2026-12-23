## Implementation brief — the-sprint-member-gate-reads-plans-and-not-their-links

- **Plan (canonical):** [docs/plans/2026-12-12-the-sprint-member-gate-reads-plans-and-not-their-links.md](../../docs/plans/2026-12-12-the-sprint-member-gate-reads-plans-and-not-their-links.md) on `main`
- **Approved:** 2026-12-12, jwloka, plan-PR #4188 merged
- **Branch:** `bug/the-sprint-member-gate-reads-plans-and-not-their-links` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** per repo convention — standard PR review

The plan has one slice. Nothing waits on it and it waits on nothing.

### What to build

Fix `checkSprintMembers` in `packages/board/src/server/entry/sprint-member-check.ts` so it takes changed plans and changed sprints only from files directly in the `Plan directory` and `Sprint directory`.

The observed failure (issue #4187, 2026-12-12): merging `origin/main` into `bug/a-refless-slice-asks-its-named-pr` (PR #4172) was refused 11 times, once per plan of sprint `the-fleet-reads-what-it-delivered`, with `sprint-member: … lists '<slug>' under must, but the plan's field reads empty`. Every named plan carries its `Sprint:` line in the merged tree, and `./scripts/check-sprint-members.sh` exits 0 on that tree. The fixer spent both of its attempts on #4172's conflict for this reason.

The mechanism: `inDir` (`sprint-member-check.ts:26`) is `startsWith('<dir>/') && endsWith('.md')`, so `docs/plans/active/<slug>.md` and `docs/plans/delivered/<slug>.md` match the plan directory. Those are symlinks. `reader.after` returns a symlink's blob, which is its target string (`../2026-12-11-<slug>.md`), and `checkSprintMembers` pushes that string into `plans` as plan content. `sprintMemberRefusals` finds no `Sprint:` field in it. The two callers already filter `list` to direct children (`gate.ts:616`, `sprint-member.ts:354`, both `!p.slice(dir.length + 1).includes('/')`). Only the `changed` input skips the filter, so this function disagrees with its own listing.

Replace `inDir` with a rule that a path is a `.md` file whose parent directory is exactly the directory. Apply it in `changedSprints` and `changedPlans`. Update the TSDoc of `checkSprintMembers` and `TreeReader.list` to say that `changed` and `list` select direct children. The plan is canonical; this is orientation.

### Decisions the plan settles — do not re-derive them

- **Select by path, not by file mode.** `TreeReader` has no mode, and every symlink Plot writes sits in a subdirectory of the plan directory. Do not extend `TreeReader` with a mode and do not call `git ls-files -s`. The open question `[question-symlink-mode]` is answered "no": a direct-child symlink does not occur today.
- **An excluded path is never read.** The check must not call `reader.after` for `docs/plans/active/<slug>.md` or `docs/plans/delivered/<slug>.md`. A fix that reads the blob and then discards it passes the merge test and fails the unit test below.
- **One fix covers both entries.** The PreToolUse gate (`gate.ts:618`, through `plot-gates.sh` and `board/plot-gate.mjs`) and `plot-sprint-member.mjs check` (`sprint-member.ts:348`, through `scripts/check-sprint-members.sh`) both call `checkSprintMembers`. Do not patch either caller.
- **No workaround in the gate.** Agents run the gate from the installed plugin, so a session on plugin 2.46.1 or earlier keeps refusing until it updates. The plan adds nothing to the gate for that and says so in the changeset instead. A person who meets the refusal before the release merges the pull request, because `./scripts/check-sprint-members.sh` exits 0.
- **Notices lose the nested paths too.** `sprintFieldNotices` reads `planChanges` from the same `changedPlans` (`[question-notices]`). Confirm that no test expects a notice for a nested path. A test that does is a test of the defect, so change it and say so in the PR.
- **Carried rules.** Absent is not false: `reader.after` answers `null` for a missing path, and the check skips it. A plan whose `Sprint:` field really is empty, or names another sprint than the sprint line, still refuses by name. Do not weaken either refusal to make the merge shape pass.

### Done when

The plan's `## Slices` entry is the specification. The tests below fail before the change; write them first and watch each fail for the stated reason.

- `test/reconcile/sprint-members-gate.test.mjs`: a merge commit staging a new plan, its `docs/plans/active/` symlink and a sprint file listing the plan passes `check-sprint-members`. It fails before with `the plan's field reads empty`, once per plan. Create the symlink with `ln -s` or `fs.symlinkSync` so the blob is a real mode-120000 entry; a regular file holding the target text proves less.
- Same file: the same commit with the plan's `Sprint:` field empty refuses by name, and a plan whose `Sprint:` names another sprint refuses. These catch a fix that stops reading plans altogether.
- `packages/board/test/unit/`: `checkSprintMembers` over a fake `TreeReader` whose changed paths include `docs/plans/active/<slug>.md` and `docs/plans/delivered/<slug>.md` never calls `reader.after` for them. It fails before because the call is made. This catches a fix that reads and discards.
- `test/reconcile/sprint-member-gate.test.mjs`: the PreToolUse gate allows the same staged shape.

Plus one changeset, `plot: patch`, with the description first and the `bumps:` block last, `plan: docs/plans/2026-12-12-the-sprint-member-gate-reads-plans-and-not-their-links.md` inside the block, and `skills: plot: patch`. The description states that agents get the fix through the installed plugin with the next release. Run `./scripts/check-changeset-packages.sh`.

Before each push, commit, then run `node skills/plot/scripts/board/plot-local-checks.mjs` and run what it prints. The suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Run no full suite and no `test:e2e`. Do not commit a regenerated bundle: CI refuses a PR diff that carries one (`scripts/check-no-bundle-diff.sh`).

`scripts/check-shell-lines.sh` refuses a pull request whose shell under `skills/` is longer than at its merge base. This slice touches no `.sh` file and must not.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves), which records `→ #<number>` in the plan. Never run `gh pr create` and never edit the plan by hand. Push the first real commit as soon as it exists.

### Scope guard

This branch owns `packages/board/src/server/entry/sprint-member-check.ts`, `packages/board/test/unit/` (one new or extended test file), `test/reconcile/sprint-members-gate.test.mjs`, `test/reconcile/sprint-member-gate.test.mjs` and one file under `.changeset/`. It does not touch `gate.ts`, `sprint-member.ts`, `packages/domain/src/rules/sprint-member-gate.ts` unless a second reader needs the new rule, the plan, the sprint file or any bundle. No other slice in flight names the gate: verified at dispatch against `origin/main` at `7fcabd386`, where no open plan names it and no remote `bug/*sprint-member*` branch exists.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
