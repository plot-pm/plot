# Definition of Done

What "done" means for a change to Plot. The mechanical items are gated in CI
(`.github/workflows/ci.yml`); the judgment items are conventions the author and
reviewer uphold.

## Every change

Before a push, run the checks `skills/plot/scripts/board/plot-local-checks.mjs` prints for the change. CI runs every suite below on every pull request, so a local run of a full suite repeats CI's work.

- [ ] Skills parse and frontmatter validates (`pnpm test`, `pnpm run validate`).
- [ ] Contract tests pass (`pnpm run test:contracts`) — the helper estate and
      the CI gates are specified by fixtures, the plan-format contract
      (`plot-plan-meta.sh`) among them; a format change updates a fixture in
      the same commit.
- [ ] Every hand-written source and test file is TypeScript (`.ts`), which
      Node runs by type stripping. `scripts/check-js-allowlist.sh` refuses an
      added `.js`, `.mjs` or `.cjs` file outside the generated bundles under
      `skills/plot/scripts/board/` and `.changeset/changelog-functions.js`, and
      `pnpm typecheck` runs `scripts/tsconfig.node-ts.json` over the tests,
      tools and shipped `.ts` scripts.
- [ ] A changeset is present when skills changed (`pnpm changeset`), and the
      plugin version is bumped per `CLAUDE.md` › Versioning.

## The board must keep working

The Kanban board (`@plot-pm/board`, shipped as
`skills/plot/scripts/board/board-server.mjs`) is a first-class part of Plot, not
an experiment. A change is not done if it breaks the board.

- [ ] Board typechecks (`pnpm run typecheck`).
- [ ] Board tests pass (`pnpm run test:board`).
- [ ] The shipped artifact is fresh: `pnpm run build:board` produces no git diff.
      CI rebuilds and byte-diffs it, so a stale check-in fails the build.

### Resolving a board artifact conflict

`pnpm build:board` emits 36 bundles into `skills/plot/scripts/board/`, and
every one of them is generated output — minified, a few lines of many thousands
of characters each. Git merges line by line, so **every** board change lands in
the same handful of enormous lines: two branches touching entirely disjoint
sources still collide there, and the diff cannot be read.

`.gitattributes` marks all 36 `-merge`, so git keeps one version whole and
reports the conflict **without writing conflict markers into it**. The file
stays valid JavaScript through the conflict, and the resolution is to **restore
from the merge base the commit will have, never to commit a rebuild**: `main` builds and pushes its
own bundles after every merge, so a PR's diff must carry none of them
(`scripts/check-no-bundle-diff.sh`), and a commit staging one is refused at
commit time too.

```bash
git restore --staged --worktree --source="$(git merge-base origin/main HEAD MERGE_HEAD)" -- <each conflicting generated path>
```

During a merge in progress, `MERGE_HEAD` makes that base `origin/main`, so the
restore takes main's copy. A `git merge-base` over `HEAD` and `origin/main`
without `MERGE_HEAD` resolves the base from before the merge and leaves a path that
differs from the commit's real base; the bundle-commit gate refuses it again.
Outside a merge, drop `MERGE_HEAD`. The command names the resolved sha, so a
`git fetch` between the two steps moves nothing under it. The gate allows a
staged generated path exactly when its mode and content equal that base, which
is what `scripts/check-no-bundle-diff.sh` reads after the commit.

**Run `pnpm build:board` only to test the result locally.** The build is useful
to confirm your source changes still work; its output must not be staged or
pushed. If the gate ever refuses a staged generated path, the refusal prints
this exact restore command with the paths filled in — run it, then continue.
On a branch behind `origin/main` with no merge in progress, the refusal adds a
line telling you to run `git merge origin/main` first.

**Do not read the diff, and do not think about which side to take.** The merge
base's version is what the gate compares against regardless of which side a
conflict marker names, and `main` rebuilds every bundle from source again after
the merge lands — so neither side's committed copy survives the next build
either way.

The no-bundle-diff gate above is what keeps this honest: a generated path left
in the diff, from either side, fails the PR rather than only a stale one.

**The marked set is derived, never remembered.** `.gitattributes` named
`board-server.mjs` alone until 2026-09-06 while `build.ts` grew to 36
outputs, and not one of the others arrived here on its own. Measured on one
rebase, 2026-09-05: the marked file took zero conflict markers, `plot-ask.mjs`
took five and `plot-registryd.mjs` (since renamed `plot-fleetd.mjs`) took three, spliced into generated output
that is committable, pushable, and not JavaScript.
`scripts/check-bundle-attributes.sh` now reads the build's own
`shippedX = path.join(…)` declarations and fails when one is unmarked, so
adding an output marks it or fails CI.

**`plot-monitor.mjs` is tracked and is not marked.** It appears in no `outfile`,
so nothing rebuilds it — and the deterministic rebuild is the entire licence for
`-merge`, since *take either side, then rebuild* is safe only where the rebuild
overwrites what was kept.

**`plot-merge-queue` still flags board pairs, and that is expected.** `-merge`
changes how git *resolves* the file, not whether it *reports* a conflict, so
`git merge-tree` goes on predicting one for any two board branches. The
prediction is now over-cautious rather than wrong: what it names is a conflict
that costs a rebuild, not an afternoon of reading.

Verified by `test/reconcile/artifact.test.ts`, which asserts among other things
that a merge and a rebase commit byte-identical artifacts, that the strategy
works in a clone that configured nothing, and that `merge-tree` still predicts
the conflict.

## Board impact is a planning item

The board reads plans through `plot-plan-meta.sh`, so changes to the **plan
format, the plan template, the helper scripts, or the `docs/plans` layout** can
change what the board shows. Any plan that touches those must state its board
impact — a one-line **Board impact: none** is a perfectly good answer. The plan
template carries a `Board impact:` prompt for this.

This half is a convention, not a gate: a linter can check that a line exists,
not that impact was actually considered. It lives here so it is part of how we
plan, and so reviewers look for it.
