## Implementation brief — a-fleet-implements-a-plan-from-a-planning-repository (Docs)

- **Plan (canonical):** docs/plans/2026-12-02-a-fleet-implements-a-plan-from-a-planning-repository.md on main
- **Approved:** 2026-12-01, jwloka, plan-PR #3820 merged
- **Branch:** `docs/a-code-repository-implements-a-planning-repository` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** per repo convention (plan `Review: pr`)

This is the fifth and last slice of the plan. It waits on `feature/a-planning-repository-delivers-a-slice-built-elsewhere`, which merged as #3846 on 2026-12-02. Slices 1 to 4 are merged (#3823, #3834, #3846, #3851), so the docs describe shipped behaviour only. Nothing waits on this slice except the plan's delivery.

### What to build

The code now supports a `Plan source` key, and the hub skill does not mention it. Measured on `70caf6c08`: `skills/plot/SKILL.md` holds zero occurrences of `Plan source`; `skills/plot-init/SKILL.md` holds one section, `#### The plan source` (line 521, added by #3823 in `f933e014d`), which covers the key and the scan refusals and says nothing about where records land or who delivers. A reader of the hub skill still learns that a foreign slice is never claimed, and never learns that a fleet in the named code repository claims it.

One statement in the hub skill is now false. `## Slices in Another Repository` says `<repo>` "is free prose — the parser does not read it". `sliceForeignRepo` (`packages/domain/src/rules/slice-foreign-repo.ts`) reads an `owner/repo:` prefix at the start of the description, after the backticked branch, its comments and its separator. Prose that is not an `owner/repo:` prefix is still not read. Correct the sentence and keep the rest of the section.

Write two edits:

1. **`skills/plot/SKILL.md`, `## Slices in Another Repository`.** Add the Plan source behaviour to this section; do not add a new top-level section. Cover, each in a short paragraph or list item:
   - the `Plan source: <path to a local clone>` key in the code repository's `## Plot Config`, and what an absent key means (plans come from this repository, nothing changes);
   - the native rule: a line is native in the code repository where its `owner/repo:` prefix or its `owner/repo#N` reference names that repository; a line that places no repository belongs to the planning repository and is never started from the code repository; the same line is foreign in the planning repository and native in the code repository it names;
   - where records land: the `Started:` record, the brief and the `→ owner/repo#N` reference are written into the plan file in the planning clone and pushed to its default branch, or to its `State branch` where it declares one; the reference is always the long form, because a short `#N` in the planning repository names a pull request of the planning repository;
   - delivery: stays an action of the planning repository. The fleet runs `plot-deliver.sh` in the clone once every slice has merged, so the `State:` line carries that script's receipt there; a slice in a third repository that is still open keeps the plan out of delivery;
   - the refusals by name, as `rules/planning-clone.ts` words them: `clone-unreadable`, `no-origin`, `no-default-branch`, `not-fetched`, `fetch-failed`, `own-plans-unread`, `same-repository`, `two-homes`. An unreadable clone reads as *not known*, never as *this repository*: the fleet claims, delivers and records nothing.
2. **`skills/plot-init/SKILL.md`, `#### The plan source`.** Extend the existing section by the records and delivery paragraphs, and name the board: the code repository's board lists the plan source's plans and each card names the planning repository. Keep the section's first rule, *propose no `Plan source` key from the probe*. Say what stays out: a plan source on another machine or reached only through the host API, two plan sources in one fleet, and a repository that holds its own unfinished plans and a plan source at once (`two-homes`). Do not repeat what the section already says about the scan refusals; link to the hub skill's section instead.

Add one changeset (see Done when). Everything else is out of scope. The plan is canonical; this brief is orientation.

### The decisions the plan settles — do not re-derive them

**The fleet runs in the code repository, not in the planning repository.** The docs say so as the design, not as one option. The desk, the claim, the CI run, the pull request, the review and the merge live in the code repository; only the plan read and the record writes cross the boundary. The reverse direction moves six steps across the boundary and keeps one local. Write no sentence that offers both.

**A local clone path, not `owner/repo`.** Every reader is a git reader, and no port offers a host read of plan files. The docs name the key's value as a path (absolute, `~/`, or relative to the repository root) and never as `owner/repo`.

**No new line form.** The native rule reuses the `owner/repo:` prefix and the `→ owner/repo#N` arrow. Do not document `owner/repo@branch`, which the existing section already rejects, and do not invent a third spelling.

**Delivery is the planning repository's action and the host answers.** `plot-pr-merged.sh` reads `mergedAt` on the code repository's host. Do not describe a delivery decided from ancestry (`## One Answer To "Did This Land"` in CLAUDE.md).

**Rules carried over unchanged.** Absent is not false: a missing key, a missing plan and an unreadable clone each read as *not known* and start nothing. Plot is project-agnostic: use `acme/portal` and `acme/plans` as the example repositories, and name no `quatico/...` repository anywhere in the text, the examples or the changeset. Do not copy slice-1 wording that the code has since changed: read `planning-clone.ts`, `record-home.ts` and `delivery-home.ts` on `origin/main` before you write a sentence about them.

### Done when

The plan's `tests:` line is the specification: the plan-routes and helper-table gates pass. Both are structural (`scripts/check-plan-routes.sh`, `scripts/check-helper-table.sh`) and a prose slice passes them without effort, so they prove little. Assertions that exist because a naive implementation would pass without them:

- **No stale sentence remains.** `grep -n "free prose" skills/plot/SKILL.md` finds no claim that the parser reads no repository from a line. Catches a docs change that adds the new section and leaves the contradiction in the old one.
- **Each refusal name matches the code.** Every refusal word in the docs equals one of the eight in `PlanningCloneRefusal`. Catches a name from a plan draft that the code never shipped.
- **No `quatico/` name** in `skills/`, the changeset or the plan's docs. `git grep -n "quatico/" skills/plot skills/plot-init .changeset` returns nothing new.
- **The long reference is stated.** The text says that a short `#N` in a planning repository names a pull request of the planning repository. Catches the one mistake that makes a delivery read a slice as unmerged.
- **Prose is one line per paragraph and list item**, in the imperative for instructions and the present tense for behaviour. No hard wrap.

Plus the repo gates. Add one changeset with the description first and the `bumps:` block last, and the `plan:` line inside the block: package `plot`, `plot: minor` and `plot-init: patch` under `skills:`. Do not edit any version by hand. Run `./scripts/check-changeset-packages.sh`. Commit, then run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Do not run `test:e2e` locally. The slice touches no `.sh` file, so `scripts/check-shell-lines.sh` has nothing to count; if you find you need to change one, stop and report it. The slice adds no script, so `scripts/check-helper-table.sh` needs no new row. No Model Guidance table changes, because no step of a skill changes. Do not edit the root README skills table: no skill is added.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh`, which records `→ #<number>` in the plan. Never run `gh pr create` and never edit the plan by hand. Push the first real commit as soon as it exists, and use `--draft` while the work moves. A worker does not touch the plan's `## Slices` line for this branch.

### Scope guard

This branch owns `skills/plot/SKILL.md`, `skills/plot-init/SKILL.md`, and one new file under `.changeset/`. Do not touch `packages/`, `scripts/`, `skills/plot/scripts/`, `docs/plans/` or generated bundles. The other four slices of this plan are merged and no other branch of the plan is in flight. If you find that the code behaves differently from what the plan or this brief says, report it in the PR instead of documenting the plan's version.
