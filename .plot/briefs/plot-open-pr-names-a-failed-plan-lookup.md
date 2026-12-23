## Implementation brief — a-heading-slice-records-its-pr (slice: Lookup failure)

- **Plan (canonical):** `docs/plans/2026-12-08-a-heading-slice-records-its-pr.md` on `main`
- **Approved:** 2026-12-08, jwloka, plan-PR #4010 merged
- **Branch:** `bug/plot-open-pr-names-a-failed-plan-lookup` (base: `main`)
- **Ends as:** one PR to `main`, opened with `skills/plot/scripts/plot-open-pr.sh`
- **Review of the code:** per repo convention (PR review, `Review: pr`)

This is the plan's second slice. It waits on `Heading annotation` (`bug/a-heading-slice-records-its-pr`), which merged as #4051. Nothing waits on this slice.

### What to build

`plot-open-pr.sh` opens a PR with no plan title and the wrong cause when the plan lookup fails. `skills/plot/scripts/plot-open-pr.sh:91` runs `node "$script_dir/board/plot-plan-for-branch.mjs" "$branch" 2>/dev/null) || found=""`. The script checks that `board/plot-slice-pr.mjs` exists and never checks the lookup bundle. The bundle exits 1 both for "no plan names the branch" and for an unreadable clone (`packages/board/src/server/entry/plan-for-branch.ts`: `run` returns 1 for a failed `repoRoot`, for `source.kind === 'unknown'`, and for `found === undefined`). `findPlanForBranch` (`packages/board/src/server/entry/plan-lookup.ts:22-31`) reads a failed `listDir` or `readPlans` as an empty list. So a missing bundle, a module error, an unreadable plan directory or a failed parse all read as "no plan names the branch".

Build three changes, bottom up:

1. **`findPlanForBranch` answers three things: found, not found, unread.** It answers `unread` where `listDir` or `readPlans` fails. Keep `readText` failures per file as today (a plan that does not read cannot be told from one that does not mention the branch; the plan's test names only `listDir` and `readPlans`). Callers: `plan-for-branch.ts:77`, `record-pr.ts:86` and `:108`, `brief-book.ts:108`. Decide each caller's reading of `unread` explicitly; `record-pr.ts` and `brief-book.ts` must not start treating an unread plan directory as "no plan names" in a way that hides it. Do not change their refusal names beyond what the plan needs.
2. **`plot-plan-for-branch.mjs` exits 0 for found, 1 for no plan names the branch with nothing on stderr, and 2 with one stderr line for an unread clone, plan directory or parse.** The `1` exits in `run` for a failed `repoRoot` probe and for `planningCloneGit(...).read` answering `unknown` are unread, not "not found": they become exit 2 with a line. A `cloneLine` read failure (`cloneLine` returns `undefined` for `!files.ok` and `!records.ok`) is unread too; separate it from "no plan there names it". The usage error (`no branch`) already exits 2 and stays 2.
3. **`plot-open-pr.sh` refuses what it cannot read.** Check the bundle exists the way the script checks `plot-slice-pr.mjs` (`[ -f … ] || { echo "plot-open-pr: cannot find … — run 'pnpm build:board'." >&2; exit 1; }`). Capture the bundle's stderr and exit code instead of `2>/dev/null || found=""`. Exit 0 reads the line. Exit 1 reads "no plan names the branch" and proceeds as today. Every other non-zero code refuses with the code and the bundle's text, and opens nothing. Replace the four `cut` assignments at `:93-97` with one `IFS=$'\t' read -r`, which pays the added commands (see Done when).

Also update the docs the plan names: the module doc of `plan-for-branch.ts` (exit codes, the unread answer), its row in `skills/plot/scripts/README.md` (the `board/plot-plan-for-branch.mjs` row, exit codes; also say it prints a fourth column, the plan title — the row lists three), and the comment at `plot-open-pr.sh:74-89`, which still says `plot-plan-meta.sh` answers the lookup. The plan's `Docs to update` note is the list.

### Decisions the plan settles — do not re-derive them

**Three answers, decided in the plan as `[decision-three-answers]`.** A boolean lookup cannot tell "nothing names this branch" from "the read failed", and that is the defect: both exit 1 today. Do not add a stderr-text match in the shell to tell them apart — the script reads the exit code, never the emptiness of stdout or stderr. Exit 1 prints nothing on stderr, so a shell that kept `2>/dev/null` would also lose exit 2's one line.

**The script's exit codes carry the answer; the shell does not interpret the text.** "Absent is not false": a missing bundle, a module error and a failed parse all surface as exit codes other than 0 and 1 (node exits 1 for an uncaught module error too — hence the bundle-exists check first, and `endEntry` for a clean 2). Where node itself fails with 1 on a thrown error before `run`, the script cannot tell it from "not found". Name that as the residual in the PR rather than hiding it; do not invent a fourth code.

**`plot-open-pr.sh` refuses; it does not fall back.** The old `|| found=""` made the PR open with no plan title. Opening a PR on a failed lookup is the defect, so the new path stops with the code and the text and opens nothing. `--dry-run` takes the same path (the plan's test relies on it).

**The shell gate has no override.** `scripts/check-shell-lines.sh` refuses a pull request whose shell under `skills/` is longer than at its merge base, counts commands and not lines, and stores no number. Joining statements with `;` or `&&`, or folding `fi`/`done` onto a previous line, does not pay. The `IFS=$'\t' read -r` change removes three commands (four assignments become one); the bundle-exists check and the exit-code branch add some. Count before you push: run `./scripts/check-shell-lines.sh pr`. If the net is positive, remove shell elsewhere in the same change or move a decision into the bundle. A missing-bundle check that reuses the existing `[ -f … ]` refusal shape for both bundles in one loop is the cheapest payment.

**Carried over unchanged:** the plan DIRECTORY is searched, not the active index; only plans whose text contains the branch name are parsed (253 plans took 103 s against 0.6 s). `Plan source` declared means the plan is read at the planning clone's `origin/<default>` offline, with an empty base — keep that.

### Done when

The plan's `## Done when` is not a separate list in this plan; the slice's `tests:` comment is the specification. Write these tests first and watch them fail before the fix:

- `packages/board/test/unit/plan-lookup.test.ts`: a store whose `listDir` fails answers `unread`; a store whose `readPlans` fails answers `unread`. A store that lists plans where none names the branch answers not found (not `unread`). The existing `storeOver` helper answers every call; add a failing variant as a new arrow.
- `packages/board/test/unit/` (the entry's test, next to the existing `plan-for-branch` coverage if there is one; otherwise a new file): `run` exits 2 with one stderr line for an unreadable clone, plan directory or parse, and exits 1 with nothing on stderr when no plan names the branch. `run` takes a `write` callback for stdout only, so the stderr line needs an injected writer too; add one as a defaulted parameter, the same way `write` is.
- `test/reconcile/` (a new `*.test.mjs`, picked up by `node --test test/reconcile/*.test.mjs`): `plot-open-pr.sh --dry-run` with `board/plot-plan-for-branch.mjs` removed from a copied scripts dir exits 1 naming the missing bundle (fails before the fix: the dry run proceeds). With a stub bundle that prints `boom` on stderr and exits 2, the output carries `boom` and the exit code. Use the repo's sandbox helpers and `mkdtempSync` with removal by the exact returned name — the contract run fails on a leaked temp entry.

What each catches: the `listDir` test catches an implementation that only changes the exit code and leaves `findPlanForBranch` returning `undefined`; the stub-bundle test catches a shell that still redirects stderr to `/dev/null`; the missing-bundle test catches checking only `plot-slice-pr.mjs`.

Plus: the generated bundles (`skills/plot/scripts/board/*.mjs`) are built by `main` after merge — a PR's diff must carry none (`scripts/check-no-bundle-diff.sh`); run `pnpm build:board` only to test locally, then restore the generated paths. Add a changeset in `.changeset/` for package `plot`: description first, `bumps:` block last, optionally `plan: docs/plans/2026-12-08-a-heading-slice-records-its-pr.md`; run `./scripts/check-changeset-packages.sh`. Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints; the suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Do not run `pnpm run test:e2e` locally. A function you write is an arrow.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves), which records `→ #<number>` in the plan from a disposable worktree — never edit the plan by hand, and never run `gh pr create`. Push the first real commit as soon as it exists. Changing `plot-open-pr.sh` here means the opener you run on this branch is the old one until merge; that is fine.

### Scope guard

This branch owns: `packages/board/src/server/entry/plan-lookup.ts`, `packages/board/src/server/entry/plan-for-branch.ts` (and the callers `record-pr.ts`, `brief-book.ts` only as far as `unread` forces), `skills/plot/scripts/plot-open-pr.sh`, `skills/plot/scripts/README.md` (the two rows), their tests, and one changeset.

Not in this slice: `annotateSlicePr` and `slice-pr-annotation.ts` (slice 1, merged as #4051), the absolute `Plan directory` finding in `record-pr.ts`, the reproduction-test LOW, and the section-limit LOW (the plan's Notes name them as not planned). No other slice of this plan is in flight.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
