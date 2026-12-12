## Implementation brief — every-plot-entry-runs-the-installed-plugin (slice: Launchers name the installed plugin)

- **Plan (canonical):** `docs/plans/2026-12-12-every-plot-entry-runs-the-installed-plugin.md` on `main`
- **Approved:** 2026-12-12, jwloka, plan-PR #4193 merged
- **Branch:** `bug/launchers-name-the-installed-plugin` (base: `main`)
- **Ends as:** one PR to `main`, opened with `plot-open-pr.sh`
- **Review of the code:** per repo convention (`plot/review`)

Order: slice 1 (`bug/the-install-rule-answers-through-one-bundle`, #4194) is merged and supplies `plot-plugin-install.mjs` and the `version` field. Slice 2 (`bug/dispatch-and-hooks-ask-the-install-bundle`, #4195) is open and touches `plot-dispatch.sh` and `plot-install-hooks.sh`. Slice 4 (`bug/a-gate-refuses-marketplace-paths`) waits on this slice and lands last.

### What to build

Three launchers still run or report code that is not the applicable install:

- **The fleetd unit bakes the path of the copy that ran `--start`.** `plot-fleetctl.sh:136` sets `fleetd="$script_dir/board/plot-fleetd.mjs"` and the fill step writes it into `__FLEETD__` of `skills/plot/units/com.plot-pm.fleetd.plist`. A start from `cache/<marketplace>/plot/2.39.0/` writes that versioned directory, and nothing re-reads the registry, so the unit keeps launching 2.39.0 after `/plugin update`. Make `--start` ask `board/plot-plugin-install.mjs` for `installPath` and fill `__FLEETD__` from `<installPath>/skills/plot/scripts/board/plot-fleetd.mjs` where the registry answers `installed` and that file exists. For every other word, fill from `$script_dir` as today and print the registry word. Add a `--status` line for a loaded unit whose path is not the applicable install. `--start` on a loaded unit reloads it, as it does for a changed label.
- **`plot-verify` trusts the running bundle's directory.** `installRootOf` (`packages/board/src/server/entry/verify.ts:304`) is three levels above the running scripts directory, so a run started from `marketplaces/` reports the checkout's version as the installed Plot's. Keep `installRootOf` as the root of the running bundle. Add the applicable install's version and path to the `installed` report, read through the slice 1 port (`ports/plugin-registry.ts`) and `pluginInstall`, and add the line `running bundle is not the applicable install: <running> vs <applicable>` where the two roots differ.
- **A Plot script started from `marketplaces/` runs as if it were the install.** Add `runningFromMarketplace(scriptDir, pluginRoot)` to `packages/domain/src/rules/plugin-install.ts` (arrow function, factual TSDoc) and call it from the launcher prologue. The refusal prints `plot: running from the marketplace checkout <path>; run <installPath>/skills/plot/scripts/<name> (plot@<marketplace> <version>, <scope> scope)` and exits non-zero.

### Settled decisions — do not re-derive

- **Refuse, do not re-exec** (`[decision-marketplaces-refuse]`). A re-exec starts a second process with a different `$script_dir` under the same operator command and hides the cause. `[question-reexec]` is open for the maintainer but proposes refuse; build refuse.
- **The refusal holds for registry word `installed` only.** The plan names `unread`, `no-install` and `install-missing-artifact` as the words that do not refuse. Slice 1 added a fourth word, `other-install` (the registry holds `plot@` records, none for this repository), which the plan text predates. A machine with no applicable install has only the checkout, so `other-install` does not refuse either. Test it.
- **`unread` keeps the current behaviour.** A missing bundle or an unread registry reads `unread`, and the caller proceeds as it does today. Do not add a second default; the launcher reads the bundle and nothing else.
- **No shell registry reader.** `plot-dispatch.sh` and `plot-install-hooks.sh` lose theirs in slice 2. Do not write a `jq` or `awk` read of `installed_plugins.json` here: the bundle is the one reader, and `decodePrIndex`-style duplication is what slice 1 removed. A shell script that runs once per operator command (`--start`, a launcher start) may call the bundle (cost: about 39 ms, *A Shell Script Asks The Domain*).
- **Put the prologue call where every launcher already passes.** Twelve scripts source `plot-desk-root.sh`; the plan leaves the shared prologue open ("names at build time"). Read which sourced helper the launchers share, pick ONE, and name it in the PR. Do not paste the check into each launcher.
- **Do not edit slice 2's files.** `plot-dispatch.sh` and `plot-install-hooks.sh` are in flight on #4195; if the prologue must reach them, it goes through the shared helper and adds no line to either.
- **Open questions are not yours to settle.** `[question-unit-upgrade]` proposes no automatic reload after `/plugin update`: `--status` names the stale path and the operator runs `--start`. Build that and nothing that restarts a supervisor from a hook.

### Done when

The plan's slice tests are the specification. Each fails before the change:

- `test/reconcile/fleetctl-unit-path.test.mjs`: `--start --dry-run` from a copy under `cache/<marketplace>/plot/2.39.0/` with a registry naming `2.46.0` prints the 2.46.0 fleetd path (catches a unit still baked from `$script_dir`); with an `unread` registry it prints its own path and the word `unread`.
- `packages/board/test/unit/verify-install-report.test.ts`: a running scripts directory that is not the applicable install adds the mismatch line (catches `installRootOf` standing in for the install).
- `packages/domain/test/plugin-install.test.ts`: `runningFromMarketplace` is true under `<plugins>/marketplaces/<m>/` and false under `cache/` and for a plain checkout.
- `test/reconcile/marketplace-refusal.test.mjs`: a launcher copied under `marketplaces/` with a registry answering `installed` exits non-zero naming the installed path; with `no-install` (and `other-install`) it runs.

Plus: a patch changeset for `plot` (description first, `bumps:` block last; `./scripts/check-changeset-packages.sh`), no committed generated bundle (`scripts/check-no-bundle-diff.sh`; run `pnpm build:board` only to test, then restore), and a row or changed text in `skills/plot/scripts/README.md` and `skills/plot/units/README.md` for the unit path. Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints; CI runs the suites in `CI suites`, and a failure there comes back as a correction. Do not run `test:e2e` locally.

Shell gate: `scripts/check-shell-lines.sh` refuses a pull request whose shell under `skills/` is longer than at its merge base. This slice edits `plot-fleetctl.sh` and a launcher prologue, so each added command is paid for in the same change: remove shell elsewhere, or write the rule in the domain and ask it through the bundle (the refusal text and the `runningFromMarketplace` test belong in TypeScript). The gate counts commands, so joining statements with `;` or `&&` pays nothing, and it has no override.

### Bookkeeping

Open the PR with `plot-open-pr.sh` (never `gh pr create`); it records `→ #<number>` in the plan. Push the first real commit as soon as it exists. Where the plan's `→ TBD` for this slice stays, that is the opener's to fill.

### Scope guard

This branch owns: `skills/plot/scripts/plot-fleetctl.sh`, the chosen shared launcher prologue helper, `packages/board/src/server/entry/verify.ts`, `packages/domain/src/rules/plugin-install.ts`, the four tests above, the two READMEs and one changeset.

Other branches in flight: #4195 holds `plot-dispatch.sh`, `plot-install-hooks.sh` and their two tests; `bug/a-gate-refuses-marketplace-paths` (not started) holds `scripts/check-marketplace-paths.sh`, `ci.yml` and the `Local checks` value. Touch none of these. This slice adds no `marketplaces/` path to shipped scripts, so slice 4's gate passes on the tree once both land.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
