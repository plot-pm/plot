## Implementation brief — plots-documents-describe-the-automation-that-runs (wave 1: Page)

- **Plan (canonical):** docs/plans/2026-11-21-plots-documents-describe-the-automation-that-runs.md on main
- **Approved:** 2026-11-29, jwloka, plan-PR #3631 merged
- **Branch:** `docs/automation-spectrum-page` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** the repository's `plot/review` status on the PR head

This is the first wave. Every other slice of the plan links the page, and the slices of plan #3633 that link the page, the quickstart or the README wait on it. Nothing waits on that plan.

### What to build

Two files: `docs/automation-spectrum.md` ("What runs by itself") and `test/reconcile/automation-spectrum.test.mjs`.

The failure it fixes: the README, the manifesto and the merge-queue skill say a person must merge and the fleet has no merger. On 2026-11-21, `app/plot-merger` merged 341 of the newest 400 merged PRs of this repository. A reader who trusts the documents learns the opposite of what runs. The page is the one place that maps each station, from an approved plan to a release, onto the key or command that decides whether a person or the fleet acts.

Page outline (the plan's "Page outline" is the specification; this is orientation):

1. The rule in three sentences.
2. `## Plot without a fleet` — first `##` section.
3. `## The fleet` — second `##` section. It holds the station table (14 rows, numbered 0 to 13) and then the two global levers (Scope, Back to a person).
4. `## Where the fleet hands back to you` — one line per hand-back event.
5. Where a setting lives, in precedence order: `.plot/state/fleet-controls.json`, then `## Plot Config`, then the code default; the unit flag `--start-agents`; the `PLOT_WORKER_BOUND`, `PLOT_CORRECTION_BUDGET` and `PLOT_CHECKS_WAIT_SECONDS` overrides.
6. One line per default on which readers disagree. `Checks wait` is 1800 in the worker loop and 3600 in fleetd.

The plan's station table is the draft, not the truth. **Read every cell from the source on the day you write it** and re-check each default. The plan itself says rows 4, 6, 8, 12 and 13 drifted between `532a0e6c6` and `2c7550d0b`, and `main` has moved since. Files and line numbers in the plan are anchors, so find each by its text.

### Decisions the plan settles — do not re-derive them

- **No switch is added and no default changes.** The page states that deliver, the fixer, the merge arm and the release tick have "no switch of their own while the supervisor runs". Do not invent a key to make a row look complete. A row with no key says so. A later switch is a plan of its own (`[decision-bundle-is-published]`, owner decision 2026-11-21).
- **Two tiers, and the page owns their definition.** Tier one needs "the plugin and a `## Plot Config` section, and no supervisor, role agent or `Worker command`". Tier two "needs a supervisor, role agents and an operator who runs them". Plan #3633's guide links these sections and restates neither. Give tier two no product name; use "the fleet" and "the supervisor".
- **Approval of a plan and the approval of a release stay with a person in both tiers.** Row 1 reads "a person always", and so does row 13.
- **Two scopes, not one.** Rows 8 and 12 act only on what the one active sprint names (`sprintScopeRef`, `sprint-scope.ts`). Rows 6 and 7 act on the fleet scope (`fleetScopeRow`, `rules/fleet-scope.ts`), and no sprint narrows it. The old name `fixer-scope.ts` is gone since `954030f91`. `grep -n "fixer-scope.ts" docs/automation-spectrum.md` must return nothing.
- **Bitbucket.** `mergeIdentity` answers `host` for every non-GitHub backend, so "on Bitbucket no key holds the merge arm". No Bitbucket end-to-end run is recorded, so word that cell as a reading of the rule. `plot/review` is unchecked where no `Review app` is declared. State that under row 8. Keeping the merge a person's act is a workaround and not a switch: leave `Merger app` undeclared on GitHub, or keep `Auto-review` off on Bitbucket.
- **Cite `CHANGELOG.md` entries by PR number, never by line.** `grep -rn "CHANGELOG.md:[0-9]" docs/automation-spectrum.md` must return nothing.
- **The column "Agent run and spend cap" names only keys that exist on `main`**: `Worker bound`, `Correction budget`, `Agent runner`, `Agent max spend`, `Slice max spend`, `Slice max runs`, `Slice max tokens`. For rows 0 and 2 read the bound from `auto-design.ts` and `brief-ask.ts`, or say that no key caps the run. A `command` run reports tokens and no price, so `Slice max tokens` is its spend cap.
- **The `Checks wait` readers disagree on purpose to document, not to fix.** Worker loop 1800, fleetd 3600, Plot's own 3600.
- **Plot's own column has two parts.** `CLAUDE.md` commits some keys. The machine-local `.plot/state/fleet-controls.json` is gitignored and decides the rest, so a checkout does not show it. Say so.
- **Page generation is not in scope.** `[question-page-drift]` is open. This slice keeps the page by hand and adds the contract test.

Rules this repository keeps re-learning: absent is not false (an absent key reads as off, and the page says "absent"); read the exit code, not the emptiness; write STE prose with one line per paragraph, list item or table row and no hard wraps.

### Done when

The plan's `## Acceptance` list is the specification. The lines this slice owns are the ones about `docs/automation-spectrum.md` and `test/reconcile/automation-spectrum.test.mjs`. The README, merge-queue, quickstart, `plot-config.sh` and manifesto lines belong to other slices. Lift these, because a naive page passes without them:

- **Both directions of the key test.** Page to code: every backticked key in the "Switch" and "Agent run and spend cap" columns occurs in `packages/fleet/src`, `packages/domain/src` or `skills/plot/scripts`. This catches a documented key that does not exist. Code to page: every key read by `readConfig`, `readConfigAsync`, `configKey` or `plot-config.sh get`, including a key passed as a constant (`RELEASE_HOLD_KEY`, `AUTO_DISPATCH_KEY`, `NOTIFY_COMMAND_KEY`) or through `LOOP_CONFIG_KEYS`, appears on the page and in the `plot-config.sh` header, unless `EXCLUDED_KEYS` names it with a one-line reason. This catches the 30 keys the header never documented. The header slice (`docs/plot-config-lists-every-key`) lands later, so the "missing from the header" half fails today. Make the test state that plainly: scope that half to the keys the page names, or list the 30 in `EXCLUDED_KEYS` with the reason "documented by `docs/plot-config-lists-every-key`", and say in the PR which one you chose. Do not leave a red test and do not skip it.
- **Default checks against constants.** Compare each documented default with its source: fleet-settings-store constants for `Auto-dispatch`, `Parallel agents`, `Machine override`, `Auto-review`, `Auto-verify`, `Auto-design`; worker-loop fallbacks for `Worker bound` 28800, `Checks wait` 1800, `Correction budget` 2; `auto-merge.ts` for `Checks wait` 3600 and `Release hold` `off`; `registryd-main.ts` for `Main repair bound` 3600; `DEFAULT_SLICE_MAX_RUNS` 12; `FIXER_ATTEMPTS_BUDGET` 2. Locate each by its text, not the plan's line number. A line-number lookup breaks on the next edit.
- **Row and cell count.** 14 rows, numbered 0 to 13, with no empty cell in "Switch", "Default", "Plot's own" and "Agent run and spend cap". This catches a row dropped or a cell left as a dash.
- **Fixed phrases**, each grepped in the right place: "needs the plugin and a `## Plot Config` section, and no supervisor, role agent or `Worker command`" in the first section; "needs a supervisor, role agents and an operator who runs them" in the second; "no switch of their own while the supervisor runs" and "on Bitbucket no key holds the merge arm" anywhere. Row 7 holds "HIGH", "red head" and "conflict". Row 8 holds "plot/main", "ruleset" and "release-waiting". Row 12 holds "waiting-scope" and "Release hold: auto". Row 13 holds "PLOT_BOARD_ORIGINS" and "Book as Released". The "Plot's own" cells of rows 7 and 8 name the fleet scope, `Merger app` and `Merge checks: validate`. Row 6 and the Scope lever name `fleetScopeRow`, and the Scope lever names `sprintScopeRef`.
- **Link check.** The test resolves each `](<relative path>)` target, with any `#anchor` removed, in `README.md`, `docs/automation-spectrum.md`, `docs/fleet-user-test.md`, `skills/plot/README.md`, `skills/plot/docs/quickstart.md` and `skills/plot/MANIFESTO.md`. Files that this plan's later slices create links to must not be in the failing set today: the page you write links only to files that exist on `main`.

Plus: no changeset (the slice touches only `docs/` and `test/`, which the default of `Shipped code paths` does not match). The board is unaffected, and `pnpm run build:board` produces no diff. The test lives in `test/reconcile/`, so it runs in the private `TMPDIR` of `owned-run.sh`; create no temp entry, or remove it by the exact name `mkdtempSync` returned. Write the new test helpers as arrow functions. Name the local checks command, `node skills/plot/scripts/board/plot-local-checks.mjs`; run it before each push and run what it prints. The suites in the `CI suites` key run in CI, and a failure there comes back as a correction. Do not run `test:e2e` locally. The slice touches no `.sh` file, so `scripts/check-shell-lines.sh` is not at stake.

### Bookkeeping

- When the PR exists, open it with `skills/plot/scripts/plot-open-pr.sh` (add `--draft` while the work moves). Do not run `gh pr create`.
- Append `→ #<number>` to this branch's line in the plan's `## Slices` section.
- Push the first real commit as soon as it exists.
- The PR description names each stale statement of the plan's "Motivation" that this slice changes. This slice changes none of them in other files; it adds the page that they link.

### Scope guard

This branch owns `docs/automation-spectrum.md` and `test/reconcile/automation-spectrum.test.mjs`, and nothing else. Do not edit `README.md`, `CLAUDE.md`, `AGENTS.md`, `skills/`, or `docs/fleet-user-test.md`. Those belong to the later slices of this plan.

In flight on origin, verified at dispatch (2026-11-29): `docs/config-comments-match-the-code` and `infra/root-entries-are-allow-listed` (the two waits of later wave slices, no file overlap with yours), and `docs/board-environment-and-remote-access` (a docs branch, no file overlap known). Plan #3633 (`docs/adoption-guide.md`) waits on you and writes none of your files.

If you find something the plan did not anticipate, report it rather than improvising outside scope. If a source cell contradicts the plan's table, the source wins: write what the code does, and name the difference in the PR.
