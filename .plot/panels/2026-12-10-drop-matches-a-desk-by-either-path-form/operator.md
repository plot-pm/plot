# Operator juror

Position: amend

Lens: what a person at the board sees when they press Drop on a desk, before and after; the refusal and success wording; whether a failure reads as success; rollback.

## (a) Defect stated truly

Yes, with stale line references. On `origin/main` at `f2cf27e5f`, `packages/board/src/server/drop.ts:165` matches with `list.find((wt) => wt.path === entry.worktree)` and `:170` falls back to `entry.branch`. The docblock at `drop.ts:155-160` carries the "without that module's realpath fallback" sentence. `packages/fleet/src/shared/registry.ts:895-898` (`branchOf`) tries the listed path, then `realpathOrUndefined(entry.worktree)`, then `entry.branch`; the map is keyed by the listed path only (`registry.ts:872`), so the reverse form misses, as the plan says. `drop.test.ts:121-142` forwards `worktrees` only when a case sets it (`:138`), and the default at `drop.ts:312` runs `gitWorktrees`. The plan cites `registry.ts:903-906` for `branchOf`; the code sits at `:895-898`, and `git diff 13bfe341f origin/main` over the three files is empty, so the reference was wrong at the verified sha too.

What the operator sees today: for a merged desk whose manifest branch was cleared and whose manifest path differs in form from git's listing, the board's row reads the desk as finished (the registry's fallback hits), and Drop answers `cannot drop a waiting worker — the agent is still running` (`drop.ts:318`). The two surfaces disagree, and the refusal names a cause that is false. The plan's Effect paragraph describes this correctly. The refusal is the safe direction: nothing is hidden, only an orphaned manifest stays.

## (b) Approach fixes it without a new defect

Mostly yes. Matching either form against either form makes the drop resolve the same branch the registry resolves, and the refusal stops for the merged case. The safety of the change for the operator rests on `mergedDeskState` (`packages/domain/src/rules/merged-desk.ts`): a merged branch turns `waiting` into `finished` only when `workerAlive` is false, and `pidAlive(entry.worktree)` reads the manifest's own path, which the symlink does not disturb. So a wider match cannot drop a live worker by itself. The plan states none of this, and no test in the slice pins it at the drop level (see (c)).

One part of the Approach is not implementable as written. `[decision-one-resolver]` says "the registry exports the readings it already builds so the drop does not build a second set". The drop is a separate HTTP request (`handleDrop`, `drop.ts:256`); it has no registry read in memory and calls its own lister (`drop.ts:312`). It must build its own readings for one entry. The plan must name what is exported instead: the `realpathOrUndefined` helper (`registry.ts:432`, module-private today), or a small builder that turns a `WorktreeInfo[]` and an entry into the `deskBranch` input. Otherwise the implementer either invents a shared cache or writes a second realpath helper in the board, and the second is the drift the plan sets out to remove.

Residual operator gap, not introduced by the plan: `gitWorktrees` returns `[]` on a failed listing (`registry.ts:1225-1229`) rather than throwing, so the `catch` in `resolveCheckedOutBranch` never runs for a git failure, and a failed listing on a cleared manifest still answers "the agent is still running". `deskBranch` returns a bare string, so the drop cannot say whether the branch came from the listing or the manifest. This stays a safe refusal and I do not make it a condition; a follow-up could let the refusal name the branch it asked about.

Rollback: one slice, no file format, no persisted state, no new endpoint. A revert of the one PR restores today's behaviour. The board payload does not change (`<!-- Board impact -->` comment, plan line 21), which matches the code: the registry already resolves the forward case.

## (c) Slices and tests

The positive cases are fails-first and named: the domain module is missing, and the drop case fails today with the "still running" refusal. Both form directions are covered at the domain, drop and registry levels, and the fixture uses a real symlink so Linux CI fails too (`[decision-test-fixture]`).

Three gaps:

1. No drop-level negative case for the symlinked desk. The change widens when the drop finds a merged branch; the case the operator must never see is a live worker dropped and hidden from the board (`drop.ts:22-25`). The slice must hold a case with the symlinked manifest path, the real listed path, the branch merged in the index and `pidAlive: () => true`, asserting `dropped: false`, the reason `/still running/`, and the manifest file still present.
2. The success case asserts `dropped`, but the slice does not say it asserts the reason. The operator reads `manifest removed — agent was finished` (`drop.ts:368`); pinning that wording shows the desk dropped as finished via the merge refinement, not via the `unknown`-and-gone path (`drop.ts:338`), which would also answer `dropped: true` if the fixture's symlink target went missing.
3. "One case pins the default lister" does not say what it asserts. `repo()` (`drop.test.ts:45-46`) makes a directory under `os.tmpdir()`; the issue's own point is that a `TMPDIR` inside a checkout lists that checkout. The pin must state its subject and an assertion that holds on any host, for example that the default lister is `gitWorktrees` over `repoRoot` and that an empty or failed listing falls back to `entry.branch`.

"A case with no `worktrees` option starts no `git` process" is checkable only by injecting a counting lister into the helper's default or spying on the default; the slice should say which, so the test is not a tautology over its own helper.

## (d) Amendments before approval

1. Add to the slice's tests a drop case: symlinked manifest path, real listed path, merged branch in the index, `pidAlive: () => true`; assert `dropped: false`, reason matching `/still running/`, manifest file present.
2. In the drop success cases (both form directions), assert the reason `manifest removed — agent was finished`, not only `dropped: true`.
3. Rewrite `[decision-one-resolver]` to name what the registry exports for the drop (the realpath helper, or a reading builder over one entry and a `WorktreeInfo[]`), and drop "the readings it already builds", which the drop request cannot reach.
4. State in the slice what the default-lister pin asserts, in a form independent of where `TMPDIR` lives, and how the "starts no `git` process" case observes the absence.
5. Correct `registry.ts:903-906` to `registry.ts:895-898` in Motivation.

## Evidence

Read: the plan at `docs/plans/2026-12-10-drop-matches-a-desk-by-either-path-form.md` in the plan worktree; on `origin/main` (`f2cf27e5f`): `packages/board/src/server/drop.ts` (whole file), `packages/fleet/src/shared/registry.ts` lines 425-440, 830-920, 1225-1250, `packages/domain/src/rules/merged-desk.ts`, `packages/board/test/unit/drop.test.ts` lines 40-50, 100-145, 520-600. I did not read the other juror's file.

Ran (read-only): `git rev-parse origin/main`; `git show origin/main:<path>` for the files above; `git grep -n "realpathOrUndefined\|branchOf\|deskManifest\|deskBranches\|worktreeReal" origin/main -- packages/`; `git grep -n "export.*gitWorktrees\|export interface WorktreeInfo" origin/main -- packages/fleet/src`; `git log --oneline -1 13bfe341f`; `git diff --stat 13bfe341f origin/main -- packages/fleet/src/shared/registry.ts packages/board/src/server/drop.ts packages/board/test/unit/drop.test.ts` (empty). No tests run.
