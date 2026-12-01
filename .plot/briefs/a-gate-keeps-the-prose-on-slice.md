## Implementation brief — the-shipped-prose-says-slice (slice: Gate)

- **Plan (canonical):** `docs/plans/2026-11-30-the-shipped-prose-says-slice.md` on `main`
- **Approved:** 2026-12-01, jwloka, plan-PR #3798 merged
- **Branch:** `docs/a-gate-keeps-the-prose-on-slice` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** PR review, per the plan's `Review: pr`

This slice sits last in heading order and carries `waits:` on the three prose slices (`docs/the-plan-templates-say-slice` #3809, `docs/reslice-and-pulse-say-slice` #3813, `docs/the-other-skills-say-slice` #3815). The gate fails on `main` while any of them is unmerged, so do not open the PR as ready before all three have merged. Rebase on `origin/main` after the last one lands and run the gate against the merged text.

### What to build

A new gate, `scripts/check-prose-says-slice.sh`, that refuses `wave` (case-insensitive substring, so `waves`, `Wave 3` and `wave-name` all count) in the two plan templates and in every `skills/*/SKILL.md`, except in three places: inline code spans, fenced code blocks, and a line carrying `<!-- cohort -->`. It names `file:line` and the line text for each offender, exits 1 on any, and exits 0 with one summary line otherwise. Files scanned: `skills/plot/templates/plan.md`, `.plot/templates/plan.md`, `skills/*/SKILL.md`. Files ignored: every `README.md`, `docs/plans/`, `MANIFESTO.md`, `intro-to-using-plot.md`, `templates/worker-prompt.*`.

The failure it prevents: before slices 1 to 3, the template taught authors to add `### Wave 3` and 13 `SKILL.md` files taught `wave` for what the binding spec calls a Slice. Slices 1 to 3 fix the text once. Nothing stops the next edit from writing the word again. Wiring it in (copy the shape of `2044b19f9`, which added `check-skill-script-paths.sh`):

- the gate script, with the header-comment style of `scripts/check-plan-headings.sh` and `scripts/check-skill-script-paths.sh` (a `[root]` argument defaulting to the repository, so the test can point it at a temp tree)
- a `Local checks` entry in `CLAUDE.md` (append `&& ./scripts/check-prose-says-slice.sh` to the `**` chain), then `./scripts/check-agents-md.sh --write` to regenerate `AGENTS.md`
- a step in `.github/workflows/ci.yml` next to *Skills name installable script paths*
- one contract test, `test/reconcile/prose-says-slice-gate.test.mjs`, in the shape of `test/reconcile/skill-script-paths-gate.test.mjs`
- one changeset (package `plot`), description first, `plan:` and `bumps:` block last. The slice changes no skill text, so the `bumps:` block may name only the hub (`plot: patch`) or be omitted; run `./scripts/check-changeset-packages.sh` to confirm

### Decisions the plan settles — do not re-derive them

- **The gate is a gate, not a rule.** The plan's own `[question-gate-timing]` recommends shipping it as the last slice, held by `waits:`, because a later plan leaves a window in which new prose adds the word. Do not split it out and do not weaken it to a warning.
- **The exemption is the line, the span and the fence, nothing else.** A cohort sentence carries `<!-- cohort -->` on its own line. There is no allowlist of files and no allowlist of words, the same position `check-skill-script-paths.sh` takes. A blockquote is not a fence: quoted prose is scanned.
- **Match the substring, not the word.** `grep -w wave` passes `waves`, `Wave-1` and `wave-name`. The plan measured 145 whole words but 154 substrings in `SKILL.md` files. Strip inline code spans first (`` `[^`]*` ``), then match `wave` case-insensitively. This is the same test slices 1 to 3 use, so the gate and the three tests agree on what counts.
- **Scan the frontmatter.** `description:` ships to every adopting repo and counts as prose.
- **Track fences by their marker.** A line starting with three backticks or three tildes toggles the state. A fence opened inside a template's fenced example closes at the next marker; handle an unclosed fence by treating the rest of the file as fenced and, to avoid a silent pass, print a note naming the file. Absent is not false: a file the gate cannot read fails the gate (`check-skill-script-paths.sh` does this for its templates); an empty scan set also fails.
- **Bash 3.2.** macOS runs the gate. `scripts/check-bash32-syntax.sh` is in `Local checks`, so no `mapfile`, no associative arrays, no `${var,,}`. Use `grep -i`/`awk` and `tr`.
- **A marker is not a free pass.** The gate does not count markers (the three prose slices' tests pin per-file counts). Do not add a count cap here. Do not put `<!-- cohort -->` on a line to make this gate pass on `main`; report an unclassifiable `wave` instead.
- **No wire key changes.** `plot-fleet-scan.sh` emits `waves`; `plot-plan-meta.sh` emits `waves[]`, `long_wave_names`, `unsliced_waves`. Prose naming one keeps it in backticks and the gate exempts it as a code span. This gate scans no script.
- **Rules carried over:** read the exit code, never the emptiness of the output, when the test shells out; absent is not false.

### Done when

The plan's slice line is the specification. The test file must show each of these, and each exists because a naive gate passes without it:

- **Refuses an unmarked wave and names file and line.** Assert the output contains `<relative path>:<line>:` for a temp tree holding `wave` in a `SKILL.md` and in each template path. Catches a gate that exits 1 with no location.
- **Matches `waves`, `Wave 3`, `wave-name` and `WAVE`.** Catches `grep -w`.
- **Passes a cohort-marked line, an inline code span and a fenced block.** One fixture per exemption. Catches a gate that over-refuses.
- **Refuses a blockquoted wave and a wave in the frontmatter `description:`.** Catches treating `>` as a fence and skipping the header.
- **Ignores `README.md` and `docs/plans/`.** Plant a `wave` in each and assert exit 0.
- **A missing scanned file fails, and exit codes are asserted, not output emptiness.**
- **Passes on this repository once slices 1 to 3 have merged.** One test runs the gate against the repo root. It fails on `main` until then, which is why this slice waits.
- **`check-agents-md.sh` passes** after `--write`, and the `Local checks` entry is in `CLAUDE.md` and `AGENTS.md`.

Plus: run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints; the suites in the `CI suites` key run in CI, and a failure there comes back as a correction. List no full suite and do not run `test:e2e` locally. `scripts/check-shell-lines.sh` refuses a pull request whose shell under `skills/` is longer than at its merge base. This slice adds a script under `scripts/`, not under `skills/`, so it adds nothing the gate counts; touch no `.sh` file under `skills/`. Keep the test to arrow functions.

### Bookkeeping

Push the first real commit as soon as it exists. Open the PR through `../plot/scripts/plot-open-pr.sh` (`--draft` while the slices above are unmerged), never `gh pr create`. When the PR exists, append `→ #<number>` to this branch's line in the plan's `## Slices` section. Commit prefix: `plot: <description>`. Do not edit `metadata.version` by hand.

### Scope guard

This branch owns `scripts/check-prose-says-slice.sh`, `test/reconcile/prose-says-slice-gate.test.mjs`, one changeset, the one-line additions to `CLAUDE.md`, `AGENTS.md` and `.github/workflows/ci.yml`. In flight beside it: the three prose slices above, which own the two templates and every `SKILL.md`. Touch none of those files, and edit none of slices 1 to 3's tests (`templates-say-slice.test.mjs`, `reslice-and-pulse-say-slice.test.mjs`, `the-other-skills-say-slice.test.mjs`).

If you find a `wave` in a scanned file that you cannot classify as slice or cohort, report it rather than editing the file or marking it.
