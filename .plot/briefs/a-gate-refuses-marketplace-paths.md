## Implementation brief — every-plot-entry-runs-the-installed-plugin (slice: A gate keeps marketplace paths out of shipped scripts)

- **Plan (canonical):** docs/plans/2026-12-12-every-plot-entry-runs-the-installed-plugin.md on main
- **Approved:** 2026-12-12, jwloka, plan-PR #4193 merged
- **Branch:** `bug/a-gate-refuses-marketplace-paths` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** `Review: pr` — the PR gets the `plot/review` status like every slice PR

This is slice 4 of 4 and lands last. It waits on `bug/the-install-rule-answers-through-one-bundle` (#4194), `bug/dispatch-and-hooks-ask-the-install-bundle` (#4195) and `bug/launchers-name-the-installed-plugin` (#4196): the gate's first run must pass on a tree those slices left clean. Nothing waits on it.

### What to build

Slices 1 to 3 move every Plot entry onto the installed plugin. Nothing stops a later change from building a path from `~/.claude/plugins/marketplaces/…` again, which is how the five entries in the plan's Motivation came to read the marketplace checkout. Build `scripts/check-marketplace-paths.sh`: it fails when a shipped script or skill builds a path from `marketplaces/`, and names the file and line.

Mechanism, on top of what exists:
- Model it on `scripts/check-bundle-resolution.sh`: a declared allowlist, a header that states what it counts and why, comments and prose handled explicitly, exit 1 with `file:line` per hit. Its test is `test/reconcile/bundle-resolution-gate.test.mjs`; write `test/reconcile/check-marketplace-paths.test.mjs` in the same shape.
- Scope: shipped code and docs that an operator or agent runs from — `skills/**` (scripts and `SKILL.md`/`README.md`, excluding the generated bundles under `skills/plot/scripts/board/*.mjs`), `docs/adoption-guide.md`, `scripts/`, and the `units/` templates. Excluded: `docs/plans/`, `docs/stories/`, `docs/runs/`, `docs/superpowers/` (dated records, not shipped instructions), and `test/`, `packages/*/test/` (fixtures name the path on purpose).
- Allowlist, declared in the script with the reason for each entry: `packages/domain/src/rules/plugin-install.ts` (the rule that classifies a `marketplaces/` copy), `packages/board/src/server/entry/plugin-artifact.ts` (the probe's last-resort fallback), and `skills/plot/scripts/plot-board-probe.sh` (reports provenance; its comments explain why the checkout is searched last). Measured on `origin/main` at `969bb4df5`: outside those three, the live hits are `docs/adoption-guide.md:36` and `skills/plot-fleet/SKILL.md:142,145` — slice 1 removes them; re-run the grep before you start and if a hit remains in a file no slice-1-to-3 branch owns, fix it here and say so in the PR.
- Wire it in: a step in `.github/workflows/ci.yml` beside "Bundles resolve beside their script" (`ci.yml:2158`), the entry in the `Local checks` value of `CLAUDE.md`, then `./scripts/check-agents-md.sh --write` to regenerate `AGENTS.md`. Add a row to `skills/plot/scripts/README.md` only if the gate is a helper there; `scripts/check-helper-table.sh` says whether it is required.

### Settled decisions — do not re-derive them

- **Block by path build, not by the bare word.** A prose sentence that explains what the marketplace checkout is (`docs/adoption-guide.md`'s explanatory sentence) names `marketplaces/` and is allowed; a path that is `~/.claude/plugins/marketplaces/<x>/skills/…`, `$HOME/.claude/plugins/marketplaces/…` or a variable composed with `marketplaces` is not. A bare grep for `marketplaces/` fails the explanatory sentence the plan keeps ("outside the sentence that explains the checkout"); an allowlist of anchors, as `check-bundle-resolution.sh` does, cannot know which sentence explains. So match the path-building forms, and give the docs test the one explanatory sentence as its declared exception.
- **The probe's fallback stays, so the gate allowlists it.** `[question-fallback-marketplace]` proposes the checkout stays the search's last resort; the gate follows slice 1's choice. If a person answers that question the other way, the allowlist shrinks — it is not this slice's decision.
- **Last, not first.** Landing the gate before slices 1 to 3 fails CI on their own removal work. Do not start before all three are merged (`/plot-pulse` shows it).
- **No count, no override.** Like the other `check-*.sh` gates: a hit fails, the allowlist is the only exception and each entry carries its reason. A ratchet number would let the count grow.
- **Rules carried over:** read exit codes, not emptiness; absent is not a pass — the gate fails with its own message if it scans zero files, so a path change cannot turn it into a no-op that reports green. Shell added under `skills/` is counted by `scripts/check-shell-lines.sh`; this script lives in `scripts/` and is outside that count, and the slice adds no shell under `skills/` except an optional README row.

### Done when

The plan's slice 4 test list is the specification:
- `test/reconcile/check-marketplace-paths.test.mjs`: a fixture script holding `~/.claude/plugins/marketplaces/x/skills/plot/scripts` fails the gate and names the file and line (fails before: no gate); a fixture holding only the allowlisted rule passes; the gate passes on this repository's tree.

Lift these, each because a naive implementation passes without it:
- A fixture with the path in a comment or an explanatory sentence passes, and a fixture composing it from `$HOME` or `${PLUGINS}/marketplaces/` fails — a gate that only matches the literal `~/.claude` form passes the second.
- The gate fails when the scan set is empty (wrong cwd, renamed directory).
- The generated bundles under `skills/plot/scripts/board/*.mjs` are not scanned; they embed the rule's TSDoc and would make the gate fail on every build.

Plus: a patch changeset for `plot` with the description first and the `bumps:` block last, and a `plan:` line naming the plan inside it (`./scripts/check-changeset-packages.sh`). Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints; the suites in the `CI suites` key run in CI, and a failure there comes back as a correction. List no full suite, and do not run `test:e2e` locally. Leave generated bundles uncommitted (`scripts/check-no-bundle-diff.sh`).

### Bookkeeping

Open the PR with `../plot/scripts/plot-open-pr.sh` (`--draft` while the work moves), which records `→ #<number>` in the plan. Never run `gh pr create` and never edit the plan by hand. Push the first real commit as soon as it exists.

### Scope guard

This branch owns: `scripts/check-marketplace-paths.sh`, `test/reconcile/check-marketplace-paths.test.mjs`, the `ci.yml` step, the `CLAUDE.md`/`AGENTS.md` `Local checks` entry, an optional `skills/plot/scripts/README.md` row, and its changeset.

Other slices in flight, which own what the gate scans: #4194 (`plugin-install.ts`, `plugin-artifact.ts`, `gate-contract-file.ts`, `docs/adoption-guide.md`, `skills/plot-fleet/SKILL.md`), #4195 (`plot-dispatch.sh`, `plot-install-hooks.sh`), #4196 (`plot-fleetctl.sh`, `verify.ts`, the launcher prologue). Do not edit those files here beyond removing a hit they left; if a hit remains in one, wait for or report it on that PR.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
