## Implementation brief — reconcile-asks-no-desk-rule

- **Plan (canonical):** docs/plans/2026-12-19-reconcile-asks-no-desk-rule.md on main
- **Approved:** 2026-12-19, jwloka, plan-PR #4310 merged
- **Branch:** `bug/reconcile-asks-no-desk-rule` (base: `main`)
- **Ends as:** one PR to main, opened with `plot-open-pr.sh`
- **Review of the code:** the Review app on the PR, per the repo's `Auto-review: true`

One slice, nothing above it, no `waits:`. Issue #4307.

### What to build

`/plot-reconcile` prints `(not evaluated — the desk rule could not be asked)` for section 21 on every run since 3.1.0. The scan pipes one row per worktree to `node board/plot-reconcile.mjs --desk-rows "$MAIN"` (`plot-reconcile-scan.sh:2710`). The bundle refuses that verb with `plot-reconcile: --desk-rows is not answered: no desk rule is read` and exit 2 (`packages/board/src/server/entry/reconcile.ts:205-208`). The desk rule left the planning core in 3.1.0, so the question has no answerer. The fix removes the question: section 21 leaves the scan, the `desks=` footer field leaves with it, the entry drops its `--desk-rows` branch, the skill text follows, and a contract test refuses a scan line that asks a bundle for a file or verb the repository does not ship.

The plan is canonical. This brief records what must not be rebuilt.

### Decisions the plan settles — do not re-derive them

- **Remove the section; do not replace it.** A worktree report with no verdict is the board's and `git worktree list`'s job, and a report that names a removal command needs the rule that left. The scan must not decide a desk's fate in shell (`CLAUDE.md`, "A Shell Script Asks The Domain"). `[question-report-worktrees]` recommends "no"; take that, and say so in the PR if you read it differently.
- **Other sections keep their numbers.** Tests, skill text and plans cite `14a` and `22`. Print no `== 21.` heading and renumber nothing in the scan. Only the README's section count (`skills/plot/scripts/README.md:45`) drops by one.
- **The footer drops `desks=` and does not print `desks=0`.** A field that can only read 0 reads as *no desks have drifted*, the lenient direction the scan's own comment (`:2586-2591`) forbids. The usage comment at `:27` lists the field too. Update it.
- **`--desk-rows` becomes an ordinary unknown argument in `run`.** `run` then reads stdin as one JSON request, as for any other argument. Remove `packages/board/test/unit/reconcile-desk-rows.test.ts`. Add one case to the entry's existing tests: an extra argument does not change the answer.
- **`plot-desk-dirt.sh` stays sourced** (`:401-402`). `real_commits` at `:727` (section 20) and `adapters/trees/trees-git.ts:292` read it. Only its header (`:8-16`) and the `keep` comment at `scripts/planning-core-removals.txt:578` change, because both name section 21 as a reader. Per `[question-desk-dirt-scope]`, check each of `desk_dirt`, `bundle_paths` and `exclude_bundle_paths` for a remaining reader and remove only an export with none. `check-shell-lines.sh` counts such a removal in your favour.
- **The comment at `:680-688`** names section 21 as a reader of the merged-PR list. Name the readers that remain.
- **The bundle ships; the verb is refused.** The issue says the bundle is missing. It is not: `skills/plot/scripts/board/plot-reconcile.mjs` exists. So the contract test checks the verb as well as the file.
- **Rules carried over:** read the exit code, not the emptiness of stdout. An empty answer is not a negative one. A refusal is the end of the action, not advice.

### Done when

The plan has no `## Done when` section: its `## Changelog` and the slice's `tests:` comment are the specification. Lift these, each of which a naive change would pass without:

- `test/reconcile/scan-asks-shipped-bundles.test.ts` (new) reads every `node "$script_dir/board/<name>.mjs" <verb>` call in `plot-reconcile-scan.sh`. It fails where `<name>.mjs` is not under `skills/plot/scripts/board/`. It runs each fixed first argument against the bundle with empty stdin and fails where stderr says the argument is not answered. **Write it first and watch it fail on `--desk-rows`.** A test that was never red does not prove the scan asks no refused verb.
- A scan of a fixture holding a worktree under `Worktree root` prints no `could not be asked` line and no `== 21.` heading. This catches a fix that only mutes the failure line while keeping the section.
- The footer holds no `desks=` field. `test/reconcile/scan.test.ts:307` loses it, and `test/reconcile/desk-finding.test.ts` is replaced by the fixture case above. A fix that leaves `desks=0` passes every other check.
- `skills/plot-reconcile/SKILL.md:126-128` drops item 10 "Desks" and the "A tree it cannot classify" paragraph, and the list renumbers. Update the Model Guidance table if a step changes. Update the `plot-reconcile-scan.sh` row in `skills/plot/scripts/README.md`.

Plus: one changeset, package `'plot': patch`, description first and the `bumps:` block last (`plot-reconcile: patch`), with a `plan:` line inside the comment block. Run `./scripts/check-changeset-packages.sh`. Do not edit versions by hand. Do not commit a rebuilt `board-server.mjs` or any generated bundle (`scripts/check-no-bundle-diff.sh`). Run `pnpm build:board` only to test locally and restore the generated paths before you push. `plot-reconcile.mjs` is a generated bundle: edit `entry/reconcile.ts` only.

For tests, run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` key run in CI, and a failure there returns as a correction. Do not run `pnpm run test:e2e` locally.

`scripts/check-shell-lines.sh` refuses a PR whose shell under `skills/` is longer than at its merge base. This slice removes shell, so it passes. Do not add shell elsewhere in the same change. The gate counts commands, not lines.

New functions in tests or the board are arrows (`export const f = (…) => …`).

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (add `--draft` while the work moves). It records `→ #<number>` in the plan. Do not run `gh pr create` and do not edit the plan by hand. Push the first real commit as soon as it exists. Commit subject: `plot-reconcile: <description>`.

### Scope guard

Owned by this branch: `skills/plot/scripts/plot-reconcile-scan.sh`, `skills/plot/scripts/plot-desk-dirt.sh` (header only unless an export has no reader), `skills/plot/scripts/README.md`, `skills/plot-reconcile/SKILL.md`, `scripts/planning-core-removals.txt` (the one comment), `packages/board/src/server/entry/reconcile.ts`, `packages/board/test/unit/reconcile-desk-rows.test.ts` (removed), `test/reconcile/{scan,desk-finding,scan-asks-shipped-bundles}.test.ts`, one changeset.

No other branch of a plan touching these files is in flight: `git ls-remote --heads origin 'bug/reconcile*'` returned nothing at dispatch (2026-12-19, `origin/main` at `21a097796`).

If you find something the plan did not anticipate, report it rather than improvising outside scope. A report-worktrees section is out of scope.
