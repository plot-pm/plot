## Implementation brief — the-review-nits-of-october-are-fixed (slice: Shell, contract tests and CI)

- **Plan (canonical):** docs/plans/2026-12-10-the-review-nits-of-october-are-fixed.md on main
- **Approved:** 2026-12-10, jwloka, plan-PR #4111 merged
- **Branch:** `bug/the-review-nits-of-october-are-fixed-contracts` (base: `main`)
- **Ends as:** one PR to `main`. The PR body ticks the bullets under `Findings > Shell, contract tests and CI (slice 2)`. It says `Fixes #2702` only if no later slice carries the last open finding of that ticket (the plan's Notes: the last slice to merge for a ticket carries its `Fixes` line). Tickets #2699, #2690, #2652, #2637, #2555 and #1593 are partly covered: the PR names them without `Fixes`, except where the plan lists them as fully covered (#2555).
- **Review of the code:** per repo convention (`Review: pr`)

The board slice (`-board`, PR #4125) and the prose slice run in parallel with this one. The domain slice runs last and waits on PR #4097. None of them touches this slice's files.

### What to build

Twelve findings: one behaviour fix in `plot-plan-meta.sh`, five test repairs, and six comment corrections. Line numbers were read at `497e9cc1a`; find edit points by the quoted text, because open PR #4136 edits `plot-host.sh` (hunk near `:4852`) and `host.test.mjs` (hunk near `:1991`) and moves every line below it.

**The one behaviour change — `plot-plan-meta.sh` `keep_branch` (~`:1017`, #2702).** The line `if (!overlay || defer_note != "") deferred_why[n] = defer_note` writes a reason whenever `defer_note` is non-empty. A slice line that carries the plain text `moved:` therefore writes a reason for a branch with `is_deferred` false: in overlay mode it overwrites the reason a heading wrote, and in non-overlay mode it emits a reason beside `"deferred":false`, against the comment at `:1009-1011`. Replace it with:

```
if (!overlay || (is_deferred && defer_note != "")) deferred_why[n] = is_deferred ? defer_note : ""
```

It keeps the line count, which `scripts/check-shell-lines.sh` counts. The reason now follows `is_deferred` in both shapes.

**Five tests that pass without the code they name:**

1. `test/reconcile/host.test.mjs` (~`:10714`, #2699): the curl stub matches `*page-token*`, which never matches `nextPageToken=`. Match `*nextPageToken=*` so `secondPageBody` is served.
2. `test/reconcile/main-checkout-writers.test.mjs` (~`:222-223`, #2690): the assertion passes with `plot-open-pr.sh:238` (`url=$(bash "$script_dir/plot-host.sh" "${args[@]}")`) deleted, because `args=(pr-create` (`:236`) and the other `plot-host.sh` calls remain. Assert the call shape `plot-host.sh" "${args[@]}"`.
3. `test/reconcile/implement-brief-write-path.test.mjs` (~`:28`, #2652): `skill.slice(skill.indexOf(...), skill.indexOf(...))` with an unguarded `indexOf`. A missing heading gives `slice(-1, ...)` and an empty text. Assert both indices are at least 0.
4. `test/reconcile/cross-host-pr-reference.test.mjs` `runScript` (~`:140-143`, #2555): `env = { ...process.env, ... }` keeps an inherited `PLOT_HOST` and `PLOT_HOST_FORCE_REST`, which override the `Git host` key under test. `delete env.PLOT_HOST; delete env.PLOT_HOST_FORCE_REST;`, as the two `delete` lines beside them do.
5. Same file, `plot-deliver.sh` case (~`:186`, #2555): add `--dry-run`, or assert the effects of a real delivery. The file header (`:1-30`) carries a script line number (`plot-impl-status.sh:320`) and an authoring block; reduce it to the case and the stubs.

**Four comment corrections, no behaviour:**

- `plot-config.sh` (~`:23-25` and `:575`, #2702): `get-raw` does not strip "only the backticks"; it also drops everything after a leading backtick span. State what it does.
- `plot-host.sh` (~`:5190`, #2699): "A run of 16+ digits is outside that range" is wrong; signed 64-bit reaches 19 digits, and the refusal rests on the value exceeding 100. Comment only.
- `plot-host.sh` (~`:4981-4983`, #2637): `runWasNotAcquired` is `runWasTimedOut` (`packages/domain/src/rules/checks-verdict.ts:217`).
- `plot-boardctl.sh` (~`:65`, #1593): "never reads `plot-registryd`" names the old supervisor; it is `plot-fleetd`.
- `.github/workflows/ci.yml` (~`:1568-1569`, #2637): the "Install Playwright system packages" step copies the apt cache *in*; "Stage this run's apt packages for the cache" (~`:1668`) copies *out*. Say so.

A corrected comment states what the code does now. It carries no history, no line numbers of other files and no plan names (`[decision-comments-state-behaviour]`).

### Settled decisions — do not re-derive

- **Prove each fails-first test red on `origin/main` before you write the fix.** The panel ran no test in either round, so no one has run these yet. Delete or override the code the test names, watch it still pass, then fix the test. A test you only read is not proven.
- **The `moved:` marker in a fixture is spelled as plain text, not the literal marker.** With the literal `<!-- moved: -->` marker, `plot-plan-meta.sh` emitted the whole slice line as the non-deferred branch's `deferred_reason`. That is the `:1017` defect itself, so a fixture using the literal marker tests nothing (plan Notes). Write the word `moved` and a colon inside ordinary prose in the list item.
- **The `cross-host-pr-reference` assertion is on the `bb` stub, not the `gh` stub.** After the two deletions a clean `bb` miss falls through `rules/cross-repo-probe.ts` to `gh`, which answers the reference, so a `gh` assertion cannot tell the fix from the bug. With `PLOT_HOST=github` and `PLOT_HOST_FORCE_REST=1` in the inherited environment, the `bb` stub must log at least one call. Before the two deletions the inherited `PLOT_HOST` sends every call to `gh` and the `bb` stub logs nothing, so the assertion fails first. Both arms stay stubbed and must disagree (the file's header says why; keep that one sentence).
- **`--dry-run` or real effects, not neither.** Adding `--dry-run` to `plot-deliver.sh` keeps the test's outcome (acceptance of the merged slice); a real delivery would write plan files into the fixture repo and needs its effects asserted.
- **Shell grows by nothing.** The `:1017` replacement is one line for one line. The other shell edits are comments. `scripts/check-shell-lines.sh` refuses a pull request whose shell under `skills/` is longer than at its merge base; it counts commands, not lines, and joining statements with `;` or `&&` is not a payment. If you add a line anywhere under `skills/`, remove one elsewhere in the same change. The gate stores no number and has no override.
- **Function style.** Any function you write or rewrite is an arrow. Leave neighbouring `function` declarations alone, including `runScript` (change its body, keep its declaration form).
- **Rules carried over:** absent is not false; read exit codes, not emptiness.

### Done when

The plan's `Findings > Shell, contract tests and CI (slice 2)` bullets are the specification. Then the assertions that exist because a naive change passes without them:

- `plot-plan-meta` fixture A: a deferred heading carrying a reason, and a list item that carries the word `moved` and a colon as plain text. Assert `deferred` true with the heading's reason. It catches a fix that blanks the reason for every line without a marker.
- `plot-plan-meta` fixture B: a non-deferred branch line carrying the word `moved` and a colon as plain text. Assert `deferred` false with an empty reason. It catches the `:1017` defect in non-overlay mode.
- `host.test.mjs`: the second page is served and its rows appear in the answer. Revert the glob and the test fails.
- `main-checkout-writers.test.mjs`: delete `plot-open-pr.sh:238` and the test fails.
- `implement-brief-write-path.test.mjs`: rename the heading `### 4. Hand-off Brief` in a copy of the text and the test fails on the index assertion, not on an empty-text regex.
- `cross-host-pr-reference.test.mjs`: runs `runScript` with `PLOT_HOST=github` and `PLOT_HOST_FORCE_REST=1` set in the inherited environment, asserts the outcome as before and that the `bb` stub logged at least one call.

Plus the repo gates: the changeset is `plot`, patch, with `plot: patch` in the `bumps:` block, because the slice changes scripts under `skills/plot/scripts/`. Write the description first and the `bumps:` block last (a description under 20 characters or a `bumps:` block first is refused by `scripts/check-changeset-packages.sh`). Name the plan on a `plan:` line in the same trailing comment block. Do not commit a rebuilt `board-server.mjs` or any generated bundle (`scripts/check-no-bundle-diff.sh`). Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` key run in CI, and a failure there comes back as a correction. Run no full suite and no `test:e2e`.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (add `--draft` while the work moves). It records `→ #<number>` in the plan. Never run `gh pr create` and never edit the plan by hand. Push the first real commit as soon as it exists.

### Scope guard

This branch owns: `skills/plot/scripts/plot-plan-meta.sh` (the `keep_branch` line), the comments in `skills/plot/scripts/plot-config.sh`, `skills/plot/scripts/plot-host.sh` and `skills/plot/scripts/plot-boardctl.sh`, the comment in `.github/workflows/ci.yml`, `test/reconcile/host.test.mjs`, `test/reconcile/main-checkout-writers.test.mjs`, `test/reconcile/implement-brief-write-path.test.mjs`, `test/reconcile/cross-host-pr-reference.test.mjs`, a `plot-plan-meta` fixture test under `test/reconcile/`, and one changeset.

Other branches in flight on this plan: `-board` (PR #4125; `packages/board`), `-prose` (skills and docs; no file shared), `-domain` (`packages/domain`; waits on #4097). Verified at dispatch: open PR #4136 (`bug/fleetd-names-the-run-that-blocks-main`) edits `plot-host.sh` near `:4852` and `host.test.mjs` near `:1991`, with no hunk that overlaps this slice's lines; it only shifts them.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
