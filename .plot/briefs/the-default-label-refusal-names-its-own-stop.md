## Implementation brief — the-default-label-refusal-names-its-own-stop

- **Plan (canonical):** `docs/plans/2026-12-10-the-default-label-refusal-names-its-own-stop.md` on `main`
- **Approved:** 2026-12-10, jwloka, plan-PR #4105 merged
- **Branch:** `bug/the-default-label-refusal-names-its-own-stop` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** the repository's review channel (`Review: pr`)

The plan has one slice. Nothing waits on it and it waits on nothing. Sprint: `bitbucket-costs-what-it-reads`; the sprint file is unchanged.

### What to build

The failure: `plot-fleetctl.sh --start` with a configured `Fleet label` refuses while a supervisor serving this checkout holds the default label `com.plot-pm.fleetd`. The refusal says "To restart it: /plot-fleet --stop, then /plot-fleet --start". `--stop` reads `$LABEL`, the configured label, so it finds no job, prints `supervisor was not loaded` (`plot-fleetctl.sh:1466`), stops every dispatched agent of this checkout, and leaves the default-label supervisor loaded. The next `--start` refuses again. The operator loses the running agents and sees no error.

The change: `startRefusalText` (`packages/board/src/server/entry/old-label.ts:118`) takes the verb and prints its own `this` text for `start-default`:

- Keep the first line: `'<label>' is already loaded, serving THIS repository (<path>)`.
- Replace the two advice lines with `PLOT_FLEET_LABEL=<label> plot-fleetctl.sh --stop`, the form `--status` already prints (`plot-fleetctl.sh:427`), then `/plot-fleet --start`.
- On `launchd`, add a line between the stop and the start: remove `~/Library/LaunchAgents/<label>.plist`, because its `RunAtLoad` loads the job again at the next login. Name the file and print no delete command. Print the line on neither `systemd` nor `none`.
- One further line names the cost: the stop also stops the dispatched agents of this checkout (`skills/plot-fleet/SKILL.md:44`).
- The text contains neither `--restart` nor `--stop, then`.

Also in this slice:

- The refusal-table row at `skills/plot-fleet/SKILL.md:177` names the default-label case and its repair.
- A changeset of package `plot` with `plot-fleet: patch` (description first, `bumps:` block last).
- The two stacked JSDoc blocks above `stubPlatform` in `test/reconcile/fleetctl.test.mjs` (`:2053-2100`) become one block.

The plan is canonical; this is orientation.

### Decisions the plan settles — do not re-derive them

**`start` keeps its text.** For `start`, the loaded label is the resolved label and `--stop` acts on it, so the advice is correct. `startRefusalText` branches on the verb; it is an arrow function, and its TSDoc (`old-label.ts:111-112`) and the file-header doc state which verb prints which text. `another` and `unknown` never refuse for `start-default`, so they need no new text. The `label` argument already carries the default label, because the shell shadows `LABEL` before it asks (`plot-fleetctl.sh:1127`).

**The `PLOT_FLEET_LABEL` form only, no `systemctl` line.** `unit_name` maps the default label to `plot-fleetd` (`plot-fleetctl.sh:118-125`), so the form selects the right unit on both platforms. The launchd unit-file line is the only platform-specific addition. A "known limit plus follow-up issue" for the plist was rejected: the operator who follows the advice would meet the refusal again after the next login.

**The skill table changes here, not in a follow-up.** Correctness and operator panel jurors found the row; factory-fit did not, and that view lost, because an agent reads the table to choose the repair.

**Do not claim the wrong `--stop` writes the stop marker.** It does not. The marker is written only where the unload succeeds (`plot-fleetctl.sh:1450`); the `supervisor was not loaded` branch (`:1466`) writes none. State the measured behaviour in any text you write.

**The comment typo from the review no longer holds.** `grep 'this \\\*' skills/plot/scripts/plot-fleetctl.sh` finds nothing. Do not hunt for it.

**The changeset's package is `plot`.** Names other than `plot` and `@plot-pm/board` abort `changeset version` for the whole release (`./scripts/check-changeset-packages.sh`).

**`stubPlatform` needs an `unloadOnBootout` option, because no existing stub fits.** Measured by two jurors: the label-keyed arm answers `print` loaded for the default label on every call, exits 113 on every other subcommand and records nothing, so the printed `--stop` waits out its bound, prints `supervisor did NOT unload`, and the next `--start` refuses `start-default` again. `stubUnload` (`:2178`) answers loaded for every label, so the first `--start` refuses `start` and never reaches `start-default`. `holdOldLabelOnly` (`:3074`) hard-codes `com.plot-pm.registryd`. With `unloadOnBootout`, a `bootout` or `disable` of the keyed label appends the call to a record file and writes a gone file; `print` of that label then exits 113. Pass the option through `startAndReadLabel` and document it in the merged JSDoc block.

**Rules carried over:** read the exit code and not the emptiness of output; an unread answer is not an answer of "none". The refusal text prints only what the shell asked about.

### Done when

The plan's `## Done when` list, as it appears in the slice's `<!-- tests: -->` marker, is the specification:

- The test at `test/reconcile/fleetctl.test.mjs:3958` ("same text as start") gets a new title. `askOldLabel('this /repos/a', 'start-default', LABEL_ARGS)` prints stderr matching `PLOT_FLEET_LABEL=com.plot-pm.fleetd plot-fleetctl.sh --stop` and containing neither `--restart` nor `--stop, then`. **It fails before the change** because the text is the `start` text. With platform `launchd` the stderr names `~/Library/LaunchAgents/com.plot-pm.fleetd.plist`; with `systemd` it does not. The same call for `start` keeps the old advice lines, which catches a change that rewrites both verbs.
- Assert that the `PLOT_FLEET_LABEL` value in the printed command equals the label the bundle was asked about. A hard-coded default would pass the first assertion and break a bundle asked about another label.
- Extend the end-to-end test at `:2758` through `startAndReadLabel`: run `PLOT_FLEET_LABEL=com.plot-pm.fleetd plot-fleetctl.sh --stop --wait 1` against the stub with `unloadOnBootout`, assert the stub recorded `bootout gui/<uid>/com.plot-pm.fleetd`, then run `--start` with the configured label and assert its output carries no `start-default` refusal and `com.example.configured.plist` is filled. Exit 1 at the sandbox's guarded `launchctl bootstrap` is expected; do not assert exit 0. A string test cannot show that the advice unloads the job, which is the defect, so this test is required.

Plus: run `pnpm build:board` before a local run and restore the generated bundle (`skills/plot/scripts/board/plot-old-label.mjs`) before the push. A PR diff carries no generated bundle (`scripts/check-no-bundle-diff.sh`); `main` builds it after the merge. Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Do not run `test:e2e` locally.

`scripts/check-shell-lines.sh` refuses a pull request whose shell under `skills/` is longer than at its merge base. This slice needs no change to a `.sh` file. If you find you want one, the growth is paid for in the same change, and the gate counts commands and not lines.

`./scripts/check-agents-md.sh` and `./scripts/check-changeset-packages.sh` run in the local checks; the changeset description comes first and the `bumps:` block last.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves), which records `→ #<number>` in the plan. Never run `gh pr create` and never edit the plan by hand. Push the first real commit as soon as it exists. Commit message prefix: `plot-fleet: <description>`.

### Scope guard

This branch owns:

- `packages/board/src/server/entry/old-label.ts` (`startRefusalText`, its TSDoc, the file-header doc, the call site at `:200`)
- `skills/plot-fleet/SKILL.md` (the refusal-table row at `:177`)
- `test/reconcile/fleetctl.test.mjs` (the `stubPlatform` JSDoc and option, the tests at `:2758` and `:3958`)
- one new file under `.changeset/`

Do not edit `skills/plot/scripts/plot-fleetctl.sh`, `packages/domain/src/rules/old-label-migration.ts` or the generated bundle. The plan claims no behaviour change in the shell or the rule. Measured 2026-12-10: no remote branch name mentions `fleetctl`, `old-label` or `plot-fleet`, so no collision is known at dispatch.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
