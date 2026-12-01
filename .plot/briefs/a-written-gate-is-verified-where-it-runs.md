## Implementation brief — a-written-gate-is-verified-where-it-runs (wave 1: Verify the written path)

- **Plan (canonical):** `docs/plans/2026-11-30-a-written-gate-is-verified-where-it-runs.md` on `main`
- **Approved:** 2026-12-01, jwloka, plan-PR #3799 merged
- **Branch:** `bug/a-written-gate-is-verified-where-it-runs` (base: `main`)
- **Ends as:** one PR to `main`, opened with `skills/plot/scripts/plot-open-pr.sh`
- **Review of the code:** per repo convention — the PR is reviewed as code; CI is the authority for e2e

One slice, one wave. Nothing waits on it and it waits on nothing. Sprint: `fleet-runs-safely-alone`; issue #3793.

### What to build

`plot-install-hooks.sh --verify` printed `verified` and exited 0 for a project whose `.claude/settings.json` names `"$CLAUDE_PROJECT_DIR"/skills/plot/scripts/plot-gates.sh` while the project has no `skills/` directory. Measured in the 2026-11-30 simulated second-operator run (`docs/runs/2026-11-30-adoption-guide-simulated-run.md:57`, step 3): the plugin came from an archive copy, the installer ran from that copy, and the hook command named a file that does not exist. Claude Code reads a missing script as non-blocking, so the repository had no gate and was told it had one.

Two changes in `skills/plot/scripts/plot-install-hooks.sh`:

1. **Read side.** `gate_path` (`:252-259`) drives the written path where that file exists, else the sibling `$script_dir/<gate>`. The sibling is the installer's own copy, so a copied plugin always finds one. Replace the fallback: where the written script does not exist, the gate reads `missing <path>` in the report, the overall verdict is `unverified`, and the exit is 3 — whatever the sibling holds. The sibling is driven only for a gate whose written entry is `${CLAUDE_PLUGIN_ROOT}`-rooted (see the first decision below).
2. **Write side.** Before the write at the end of the script, test `$root/skills/plot/scripts/<gate>` for each gate it would register. Where every script exists, write as today. Where one does not, write nothing, print one line that names the plugin route (`/plugin install`, whose `hooks/hooks.json` registers the gates) and the vendoring path, and exit 3 with the word `present`. `--check` reports the same refusal in place of `absent`, so `/plot-init` can show it before it asks.

Then `skills/plot-init/SKILL.md:758-790` states that the installer writes a repository-relative gate only for vendored skills, and that a plugin install takes its gates from the plugin. The skill's version bump goes in the changeset `bumps:` block, not in the frontmatter.

The plan is canonical; this is orientation.

### Decisions the plan settles — do not re-derive them

The plan's four open questions carry a recommended answer each, and the plan was approved with them. Build the recommendations. If one proves wrong against the code, report it; do not pick a fifth answer.

**The sibling reading is removed for a written entry, not kept as a fallback.** The 2026-09-25 fix (`:205-226`) added the written reading and kept the sibling so a plugin install stays green, because `${CLAUDE_PLUGIN_ROOT}` is unset when the installer runs by hand. That fix is the bug: a copied plugin has the same shape (written path absent, sibling present) and cannot be told apart from an installed one by the file system. What tells them apart is a record, which is the next decision.

**`[question-plugin-route]` — a marketplace install is recognised by a record, never by a guess.** A `${CLAUDE_PLUGIN_ROOT}`-rooted written entry, or no written entry at all, reads `unprobed` with the reason "registered by the plugin's hooks/hooks.json, which a settings.json probe cannot prove" — and only where the installer's plugin root equals an `installPath` in `~/.claude/plugins/installed_plugins.json`. Elsewhere an unregistered gate stays `unverified` (`:378-381`). A copied plugin has no such record, so it can never read as a plugin install. The rejected alternative is the old comment's "both readings named, neither chosen" (`:205-226`): it keeps the sibling as a pass and so reports a copied plugin as gated.

**`[question-outcome-word]` — the refused write prints `present`, exit 3.** The vocabulary is `plot-install-commit-record.sh`'s (`:11-14` of the installer), borrowed verbatim for the reason its header gives: a second set of words for the same answers is drift. A fourth word for "not written" is the rejected alternative. The line names both routes.

**`[question-missing-word]` — `missing` is a per-gate word, not a reason.** The report line reads `missing     plot-gates.sh — <path> does not exist`. The overall verdict stays `unverified`, so the three verdict words (`verified`, `unverified`, and the `unprobed` per-gate word) are unchanged.

**`[risk-existing-entries]` — inert entries that adopters already hold read `missing`, which is the true answer.** The line names the entry to remove. The installer removes nothing it did not write in this run (`:352` comment: "Plot removes nothing it did not write").

Rules carried over, unchanged:

- **Absent is not false; read the exit code, not the emptiness.** `--verify` stays read-only. It writes nothing, and the scratch repository teardown stays on the exit handler (`plot_tmpdir`).
- **An unregistered gate and a registered-but-permitted gate stay failures** (verdict comment above `:432`). `missing` joins them; nothing here turns any of them into `unprobed`.
- **`unverified` is never `installed`.** The `/plot-init` prose already says a failed verification does not fail the adoption; keep that sentence.
- **The one-hook form.** A gate listed by `plot-gates.sh` is resolved through `$via` (`:~385`), so the `missing` path is `plot-gates.sh`'s, not the listed gate's. Keep that.

### Done when

The plan's `## Slices` entry is the specification: contract tests in `test/reconcile/install-hooks.test.mjs` that

- a project with no `skills/plot/scripts/` and a written entry reads `missing` with the path and exits 3, although the sibling holds the gate;
- the install and `--check` write nothing there and name the plugin route;
- a vendored project still reads written and verified;
- a `${CLAUDE_PLUGIN_ROOT}` entry follows `[question-plugin-route]`.

Assertions that exist because a naive implementation passes without them:

- **Replace `--verify still verifies a plugin install, where only the sibling holds the script` (`install-hooks.test.mjs:557-572`).** It pins the bug: written absent, sibling present, exit 0. A change that adds `missing` and leaves this test green has not removed the sibling fallback. The test must now expect `missing` and exit 3, and a second test must cover the installed-plugin case through a fixture `installed_plugins.json` whose `installPath` equals the installer's plugin root.
- **The `splitInstall({ siblingBundle: true })` test just above it (`:540-555`)** asserts the old `unverified` line names both `inert` and `vendor`. That text goes. Update its assertions to the `missing <path>` line; do not keep the "both readings named" wording to make it pass.
- **The installed-plugin fixture must point `HOME` at a scratch directory.** A test that reads the operator's real `~/.claude/plugins/installed_plugins.json` passes on this machine and fails in CI. The suite already runs under a private `HOME` (`scripts/owned-run.sh`); assert it by writing the fixture file under that `HOME`, not by relying on it.
- **A copied plugin must fail even when `installed_plugins.json` exists and holds other plugins.** A check that reads "the file exists" instead of "an `installPath` equals the plugin root" passes the headline case and misreads the copy.
- **The write refusal tests assert the settings file is byte-identical afterwards**, and `--check` is asserted to write nothing the same way. A refusal that creates an empty `.claude/` directory counts as a write.

Plus the repo gates. Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints; the suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. `nvm use` first (Node 26, per `.nvmrc`), and `pnpm install` if `node_modules` is missing. Add one changeset, description first and `bumps:` last, naming `plot` and `plot-init` (`CLAUDE.md` › Versioning); run `./scripts/check-changeset-packages.sh`.

**The shell gate applies.** `scripts/check-shell-lines.sh` refuses a pull request whose shell under `skills/` is longer than at its merge base. This slice adds shell to `plot-install-hooks.sh` (the vendoring check, the refusal line and `missing` handling). Pay for it in the same change: delete shell elsewhere, or put the rule in the domain and ask it through a bundle. The gate counts commands, not lines, so joining statements with `;` or `&&` or folding `fi` or `done` onto the previous line is not a payment. The gate stores no number and has no override. The two long comment blocks at `:205-226` and the dead sibling code path are the first place to look: removing the fallback removes shell as well as adding it. Measure with `scripts/check-shell-lines.sh pr` before you push.

### Bookkeeping

- Push the first real commit as soon as it exists.
- Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while it moves). Never `gh pr create`.
- When the PR exists, write its number into this slice's heading in the plan's `## Slices` section on `main`: `### Verify the written path (Branch: bug/a-written-gate-is-verified-where-it-runs, PR: #N)`. The trailing `→ #N` form parses as no PR for a waves plan.

### Scope guard

This branch owns:

- `skills/plot/scripts/plot-install-hooks.sh`
- `test/reconcile/install-hooks.test.mjs`
- `skills/plot-init/SKILL.md` (lines `758-790` and the `--verify` report text only) and its `README.md` if it names the old behaviour
- the row for `plot-install-hooks.sh` in `skills/plot/scripts/README.md`, if its description names the sibling reading
- one `.changeset/*.md`

Board impact: none. Do not touch the board, `hooks/hooks.json`, `plot-gates.sh`, the gate bundles or `plot-install-commit-record.sh`.

Other branches in flight, verified 2026-12-01 at brief time: no remote branch touches `plot-install-hooks.sh`, `install-hooks.test.mjs` or `plot-init/SKILL.md`. The other three plans in sprint `fleet-runs-safely-alone` (`the-board-reads-an-operator-stop`, `the-shipped-prose-says-slice`, and the skill-path plan) are separate branches; `the-skills-name-script-paths-that-exist` edits skill prose and may touch `plot-init/SKILL.md` — whichever lands second rebases.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
