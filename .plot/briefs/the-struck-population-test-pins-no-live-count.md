## Implementation brief — the-struck-population-test-pins-no-live-count

- **Plan (canonical):** `docs/plans/2026-12-11-the-struck-population-test-pins-no-live-count.md` on `main`
- **Approved:** 2026-12-11, jwloka, plan-PR #4154 merged
- **Branch:** `bug/the-struck-population-test-pins-no-live-count` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** `Review: pr` — the PR is reviewed as code

This is the only slice of the plan. Nothing waits on it and it waits on nothing.

### What to build

`packages/domain/corpus/sprint-item.corpus.test.ts:290` asserts `expect(struck).toHaveLength(18)` over the repository's own sprint files. Each sprint scope change that strikes a line moves the number with no code change. It broke twice in two days: #4137 (6 to 15) failed every PR that selected the corpus tier, and #4150 (15 to 18) failed release PR #4116. Fixer attempts on #3943 and #4134 were spent on it.

Change the test, not the readers:

1. In `'resolves the struck-through population on BOTH sides'`, replace `toHaveLength(18)` with `expect(struck.length).toBeGreaterThan(0)` and keep the per-line loop (non-empty slug from both readers).
2. Move the "Measured 2026-09-29 / 2026-12-10 / 2026-12-11" lines out of the test body. The test comment states the new rule: the live estate asserts a floor and a resolution, and an exact count lives on a fixture. The footnote at the foot of the file keeps its measured counts as dated history; update its count of struck lines.
3. Add a fixture sprint estate with a known number of struck lines in several tiers, and a test that runs both readers over it and asserts the exact count and the slugs.

### Decisions the plan settles — do not re-derive them

- **A floor of one on the live estate, not a range.** A range is the same pin with a wider window. The fixture holds the exact count. The floor still fails when the estate reads as zero strikes, which means both readers stopped seeing `~~`.
- **The pin's purpose stays.** If both readers stopped seeing the strike, the slug test compares `''` with `''` and passes. The resolution loop (real slug on each side) is what carries that intent — do not delete it with the count.
- **Neither reader changes.** The corpus contract forbids adjusting a side to pass. `production.ts`, `plot-sprint-release.sh` and the TypeScript replica stay as they are.
- **The fixture count must be able to fail.** The fixture test must go red if the shell reader loses the `~~` form, even while the live estate still holds strikes the other reader sees. Check that by hand once (break the shell's `~~` handling locally, see it fail, restore it) and say so in the PR.

### Open question the plan left: the fixture's shape — measured answer

`[question-fixture-shape]` recommended pointing `Estate.root` at a checked-in fixture directory with its own `docs/sprints/`. **That does not work for the shell reader as written.** `skills/plot/scripts/plot-sprint-release.sh:22-23` runs `git rev-parse --show-toplevel` and `cd`s there, so a fixture directory inside this repository resolves to the real repo root and reads the live sprints. `production.ts` also takes the script from `${estate.root}/skills/plot/scripts/` (`scriptIn`), so a fixture root needs the scripts reachable under it.

So the fixture root must be its own git repository with `skills/plot/scripts` reachable. Build it at test time in a temp directory (`mkdtempSync`, remove by the exact name it returned, never a glob — `scripts/owned-run.sh` fails the run on a leaked entry): `git init`, symlink or copy `skills/plot/scripts`, copy the checked-in files from `packages/domain/corpus/fixtures/sprint-item-struck/docs/sprints/`, and pass that path as `Estate.root`. Keep `readSprintRelease`'s `Estate` seam; do not add a new reader. The plan's `<!-- builds: -->` path (`fixtures/sprint-item-struck/docs/sprints/`) stays valid for the checked-in sprint files. If a symlinked scripts directory does not satisfy `plot-config.sh`, copy it instead; amend `[question-fixture-shape]` in the plan only if the shape ends up different from this.

The existing `ROOT` and `estate` constants (`:42-43`) and the module-level `shellSide`/`tsSide` arrays are the live estate's. Do not make the fixture test share them.

### Done when

The plan's `## Slices` `<!-- tests: -->` line is the specification. Lifted assertions, each present because a naive change would pass without it:

- **Fixture exact count** — catches a reader that silently stops matching `~~`; the live floor alone passes while one reader still sees strikes.
- **Per-line non-empty slug on both sides, on the fixture too** — catches the `''` equals `''` case.
- **Manual check** — add a struck line to a live sprint file and confirm the corpus tier stays green; remove it again. Do not commit it.

Plus:

- Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Do not run `test:e2e` locally.
- The change is test and fixture only, so no `.sh` file is touched and `scripts/check-shell-lines.sh` has nothing to count. Add a changeset only if `plot-local-checks.mjs` or `check-changeset-packages.sh` asks for one; the description goes first and any `bumps:` block last.
- New helpers are arrow functions (`const f = (…) => …`), per the repo rule that follows the diff.
- Do not commit a rebuilt `board-server.mjs` or any generated bundle (`scripts/check-no-bundle-diff.sh`).

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves), which records `→ #<number>` in the plan. Never run `gh pr create` and never edit the plan by hand. Push the first real commit as soon as it exists. Commit with `plot: <description>`-style subjects per the repo convention.

### Scope guard

Owned by this branch: `packages/domain/corpus/sprint-item.corpus.test.ts` and `packages/domain/corpus/fixtures/sprint-item-struck/`. Do not touch `production.ts`, the sprint files under `docs/sprints/`, or any shell script. No other branch holds these paths; the other slices in flight in sprint `the-fleet-reads-what-it-delivered` do not touch the corpus tier's sprint-item test.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
