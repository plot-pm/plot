# A same-branch plan works after the path

> On the route `/plot-idea` recommends for a first small plan (review `in-session`, implementation on the same branch), the plan lives only on its work branch until that branch merges, and `plot-open-pr.sh`, the PR record and `plot-ask.mjs shape-drift` read it from the default branch only; and in an adopting project with no `Local checks` key, `plot-local-checks.mjs` names no command. Both readers take what the project has: the plan from its work branch, and the checks from the `Definition of Done` key.

## Status

- **State:** Draft
- **Type:** bug
- **Sprint:**
- **Issue:** #4361, #4362
- **Assignee:** jwloka
- **Review:** pr
- **Impl:** own branches

## Changelog

- `plot-open-pr.sh` opens the PR of a plan with `Impl: same branch` that exists only on its work branch, instead of refusing with "does not read on origin/main".
- The opener records `→ #N` in that plan on its work branch.
- `plot-ask.mjs shape-drift` answers for a same-branch plan that exists only on its work branch, instead of `unaskable plan-not-found`.
- In a project with no `Local checks` key, `plot-local-checks.mjs` prints the commands the `Definition of Done` key names, run through the project's package manager, and lists no untracked file.

<!-- Board impact: none on the plan format, the template or the `docs/plans` layout. The board reads plans from the default branch and is unchanged; a same-branch plan gains its `→ #N` record before it merges, which the board shows once the branch merges as before. The helper scripts `plot-open-pr.sh`, `plot-record-pr.sh` and `plot-local-checks.mjs` change behaviour and keep their arguments. -->

## Motivation

The second measured run of the five-step path on 2026-12-21 (`docs/internal/path-measurements/2026-12-21-second.md`) took the route `/plot-idea` recommends for a one-slice plan: review `in-session`, implementation on the same branch. The plan `one-person-one-agent-path` names that route the measured path. After the five steps, the implementing session in the adopting project met two defects, filed as #4361 and #4362.

Verified on `origin/main` at `63f889ebf` on 2026-12-21. No commit since 2026-12-10 touches the cited code.

**#4362, the plan is read from the default branch only:**

- **`plot-open-pr.sh` refuses.** It asks `board/plot-plan-for-branch.mjs`, which finds the plan in the caller's tree and then asks `planBaseFor` (`packages/board/src/server/entry/plan-lookup.ts:79`) for the plan's home. `planBaseFor` checks `origin/<default>` and the `origin/sprint/*` tips only (`:85-102`). A plan held on neither gets home `''`, so `readSliceBase` (`packages/domain/src/workflows/slice-base-reader.ts:42`) reads the file on `origin/main`, finds nothing, and `planBaseFor` answers `unread` with "`<file>` does not read on origin/main" (`plan-lookup.ts:115`). `plot-open-pr.sh:118-120` refuses on that exit code. The session opened the PR through `plot-host.sh pr-create` instead.
- **The PR record is not written.** `record-pr.ts` `planHome` (`packages/board/src/server/entry/record-pr.ts`) asks the same `planBaseFor` and refuses on `unread`, so the opener's last step at `plot-open-pr.sh:254` prints "PR #N is open and its plan does not record it".
- **`shape-drift` answers `unaskable plan-not-found`.** `shapeDriftAnswerOf` (`packages/board/src/server/entry/main.ts:297`) lists the plan directory on `origin/<default>` only (`:301-309`).
- **The phase gate behaves as designed.** It reads `origin/<default>` and `origin/<branch>` (`packages/domain/src/rules/phase-gate.ts:191`, `:274-277`) and read the Draft copy on `origin/<branch>` until the approval was pushed. The approval was local until then, so the gate read the shared state correctly. This plan does not change it.

**#4361, the local checks name no check in an adopting project:**

- **No fallback to the `Definition of Done`.** `run` in `packages/board/src/server/entry/local-checks.ts:304` reads `Local checks`, `Local checks limit` and `CI suites` (`:353-355`) and maps changed paths to test files through them. `/plot-init` writes `Definition of Done` (`packages/domain/src/rules/adoption.ts:1098-1102`) and no `Local checks` key. Nothing outside `adoption.ts` reads `Definition of Done`. With no `Local checks`, the answer has no command, and `render` (`local-checks.ts:202`) prints every changed path as `# untested here, CI runs it: <path>`.
- **Untracked files reach the list.** `workingChanges` runs `git status --porcelain --untracked-files=all` (`packages/domain/src/adapters/refs/refs-git.ts:795-796`), so another tool's untracked `.omc/` files were printed as changed paths.
- **The brief sends every session there.** `skills/plot-implement/SKILL.md:306-311` tells the brief to name `plot-local-checks.mjs` and to list no full suite, so in an adopting project the session has no named check and falls back to its own judgement (`npm test` in the measured run).

## Design

### Approach

- **`[decision-home-is-the-work-branch]` A same-branch plan's home is its work branch while no shared ref holds it.** `planBaseFor` reads one more place before it answers `unread`: where neither `origin/<default>` nor a sprint tip holds the plan file, and the plan record says `Impl: same branch`, its home is the branch its one slice names, when `origin/<that branch>` holds the file. The decision is a domain rule over readings (`planBaseOf` or a sibling in `packages/domain/src/rules/slice-base.ts`), so it takes the `impl` value and the branch reading as values and is unit-tested without git. The slice base stays the default branch: the PR goes to `main`, and only the home moves.
- **`[decision-open-pr-follows]` `plot-open-pr.sh` needs no change of its own.** It reads `planBaseFor` through `plot-plan-for-branch.mjs`, so a home it can read lets the lookup exit 0 and the open proceed with the default branch as base.
- **`[decision-record-in-the-checkout]` The PR record of a same-branch plan goes into the work branch.** `record-pr.ts` today cuts a disposable worktree from `origin/<home>` and pushes there. For a home that is the slice's own work branch, that push puts a commit on the branch under the person's checkout and makes their next push non-fast-forward. The record therefore follows the precedent of `needs-design.ts:122` (`Impl: same branch` writes in the caller's checkout): where the caller's checkout is on that branch, the record is committed there and pushed with the branch; elsewhere it uses the disposable worktree as today. The checkout path reads the plan text it writes onto from the checkout itself, so CLAUDE.md "A Booking Decides On The Text It Writes Onto" holds; if the path still calls `commitAndPush`, its entry in `test/reconcile/booking-callers.test.ts` is updated in the same slice.
- **`[decision-shape-drift-reads-the-home]` `shape-drift` reads the plan on its home.** Where `origin/<default>` holds no plan file for the slug, `shapeDriftAnswerOf` looks for a same-branch plan with that slug on the remote branches and reads both readings (first `Approved:` commit and now) on that branch's first-parent history. A slug that matches no file anywhere still answers `unaskable plan-not-found`.
- **`[decision-checks-fall-back]` With no `Local checks` key, the local checks print the `Definition of Done`.** A domain rule `definitionOfDoneChecks` in `packages/domain/src/rules/local-checks.ts` takes the `Definition of Done` value and the package manager reading and answers one command per named gate: `npm test` and `npm run <gate>`, or the `pnpm`, `yarn` or `bun` equivalents. The entry reads the package manager from `package.json`'s `packageManager` field, then from the lockfile present (`pnpm-lock.yaml`, `yarn.lock`, `bun.lockb`, `package-lock.json`), and defaults to `npm`. A `Local checks` key that is set wins, so Plot's own output is unchanged.
- **`[decision-no-path-list-in-the-fallback]` The fallback prints no path list.** The `Definition of Done` commands run whatever changed, so the `# untested here` lines carry nothing in that mode and are not printed. Untracked files are therefore not listed in an adopting project.
- **`[decision-phase-gate-unchanged]` The phase gate is unchanged.** It reads the shared refs and answered correctly for an approval that was not pushed yet.

### Open Questions

- [ ] `[question-shape-drift-lookup]` How does `shape-drift <slug>` find the work branch of a plan that only that branch holds? Options: list `refs/remotes/origin/*` blobs under the plan directory and keep the tips that hold `<date>-<slug>.md` with `Impl: same branch`; or take an optional `--branch <name>`. Recommendation: the listing, bounded to branches under the configured `Branch prefixes`, with `--branch` added only if the listing measures slow.
- [ ] `[question-record-push]` Does the record in the caller's checkout push, or wait for the person's next push? `needs-design` pushes nothing. Recommendation: commit and push the branch when the checkout is clean and tracks `origin/<branch>`; otherwise commit only and print that the record rides the next push.
- [ ] `[question-untracked-in-plot]` Should untracked files leave the path list in Plot's own mode too? A new, untracked test file in this repository selects its own run today, so removing untracked paths there loses a selection. Recommendation: no; ignore them only in the fallback, as `[decision-no-path-list-in-the-fallback]` does.
- [ ] `[question-dod-not-a-script]` What does the fallback print for a `Definition of Done` entry that is not a `package.json` script (for example a CI job name)? Recommendation: print it as a `# Definition of Done names <entry>; no script runs it here` line, and run nothing for it.

## Slices

### The plan is read on its work branch

- `bug/a-same-branch-plan-is-read-on-its-branch` — `planBaseFor` answers the work branch as the home of an `Impl: same branch` plan that only that branch holds, so `plot-open-pr.sh` opens its PR; the PR record lands on that branch; `shape-drift` answers for it <!-- builds: the same-branch home rule in packages/domain/src/rules/slice-base.ts and its reading in planBaseFor (packages/board/src/server/entry/plan-lookup.ts), the checkout record path in packages/board/src/server/entry/record-pr.ts, the home lookup in shapeDriftAnswerOf (packages/board/src/server/entry/main.ts), TSDoc of each --> <!-- tests: tests that fail before the change. packages/domain/test: the home rule answers the slice branch for impl same-branch when that branch holds the file, '' when the default branch holds it, the sprint carrier when one holds it, and nothing for impl own-branches (fails before: the export is missing). test/reconcile: in a sandbox repository whose default branch lacks the plan and whose work branch holds an Impl: same branch plan, plot-open-pr.sh --dry-run exits 0 with the plan title and base main (fails before: "does not read on origin/main"); plot-record-pr.sh records → #N in the plan on that branch and the caller's next push is fast-forward (fails before: refused); plot-ask.mjs shape-drift <slug> answers clean (fails before: unaskable plan-not-found) -->

### The local checks name the Definition of Done

- `bug/local-checks-run-the-definition-of-done` — with no `Local checks` key, `plot-local-checks.mjs` prints one package-manager command per `Definition of Done` gate and no path list <!-- builds: definitionOfDoneChecks and the package manager reading in packages/domain/src/rules/local-checks.ts, the fallback in run in packages/board/src/server/entry/local-checks.ts, the brief wording in skills/plot-implement/SKILL.md if it names Local checks --> <!-- tests: tests that fail before the change. packages/domain/test: definitionOfDoneChecks answers ["npm test"] for "test" with npm, ["pnpm run lint", "pnpm test"] for "lint, test" with pnpm, and nothing where Local checks is set (fails before: the export is missing). test/reconcile: in a fixture project with Definition of Done: test, a package-lock.json, no Local checks and an untracked .omc/ file, plot-local-checks.mjs prints npm test and no line naming .omc/ (fails before: no command and an untested line per path); in this repository's config the output is unchanged -->

## Notes

Created on 2026-12-21 from issues #4361 and #4362, both found in the second measured run of the five-step path. The sprint file is unchanged and `Sprint:` stays empty until a person assigns it.

The two slices are independent and touch different files; either merges first.

The phase gate part of #4362 is not planned: the gate read the shared refs and the approval was not pushed yet (`[decision-phase-gate-unchanged]`).

**Docs to update:** `skills/plot/scripts/README.md` rows for `plot-open-pr.sh`, `plot-record-pr.sh` and `plot-local-checks.mjs`; the CLAUDE.md paragraph on the local checks command, which names only Plot's own selection.

**Proposed MoSCoW tier:** Should. Neither defect loses work, merges or deletes wrongly, or blocks the fleet: the session opened the PR through `plot-host.sh pr-create`, `/plot-deliver` back-fills the PR record, and it ran `npm test` by its own judgement. Both stall the recommended route in an adopting project and mislead the person and the agent: the command meant for the step refuses or names nothing.
