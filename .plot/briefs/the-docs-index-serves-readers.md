## Implementation brief — one-person-one-agent-path (slice: Docs serve readers)

- **Plan (canonical):** `docs/plans/2026-12-19-one-person-one-agent-path.md` on `main`
- **Approved:** 2026-12-19, jwloka, plan-PR #4306 merged
- **Branch:** `docs/the-docs-index-serves-readers` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** the `plot/review` gate (`Review: pr`)

This slice has no `waits:` marker and sits sixth in `## Slices`. The five slices above it have merged: #4319, #4323, #4325, #4332 and #4333. The sibling plan `the-docs-say-each-thing-once` (same sprint) waits on this slice and on `docs/the-readme-leads-with-the-path`: it builds `docs/internal/docs-map.md`, `docs/guide.md` and `docs/reference/` on the layout this slice creates. Keep every path named below exactly, so that plan does not re-derive it.

### What to build

`docs/` mixes reader documentation with internal material. Measured on `origin/main` on 2026-12-20: 127 files outside `docs/plans/`, `docs/sprints/` and `docs/stories/`, of which 7 are reader pages (`adoption-guide.md`, `automation-spectrum.md` and the like) and the rest are release test lists, session logs, run sheets, research notes and design specs. A first-time reader has no index and opens a directory listing in which `docs/sessionlogs/2026-02-07-plot-import.md` sits beside the adoption guide. Build four changes:

1. **`docs/README.md`.** One page that indexes the reader documentation (the adoption guide, `automation-spectrum.md`, `plot-in-the-pipeline.md`, `review-status-rollout.md`, `docs/releases/`) with one line each on what a reader finds there. Add a **Contributing** section that links `docs/domain/`, `docs/shell-and-domain.md` and `docs/definition-of-done.md`. Read each page before you describe it; do not describe it from its file name. `board-domain-model.md` and `board-entity-properties.md` are contributor material: list them under Contributing, not in the reader index, and leave them in place.
2. **The moves.** Every loose internal file moves to `docs/internal/` with `git mv` (history stays): the `release-2.*-test-list.md` files and `release-2.7.0-acceptance.md`, `sessionlogs/`, `runs/`, `research/`, `notes/`, `prompts/`, `superpowers/`, `fleet-user-test.md`, `model-provenance.md` and any other loose file the plan's "and the rest" covers. Keep each subdirectory name (`docs/internal/sessionlogs/`, and so on) so a reference changes by one path segment. Stay in place: `docs/releases/` (the default `Release directory`), `docs/plans/`, `docs/sprints/`, `docs/stories/`, `docs/domain/`, `docs/shell-and-domain.md`, `docs/definition-of-done.md` and the reader pages from change 1. Decide each file you are unsure of by who reads it, and say in the PR body where you decided so.
3. **Every reference follows the move.** The sweep on `origin/main` finds these live (non-panel, non-plan) references; fix each and re-run the grep for the old paths until it returns nothing outside the dated records below:
   - `test/reconcile/automation-spectrum.test.ts:340` names `docs/fleet-user-test.md` in `LINKED_FILES`; the plan names this test as a gate.
   - `scripts/ci-job-map.jq:43` selects the `delivery` job from `docs/superpowers/specs/2026-11-16-delivery-tab-mockups`, and `test/reconcile/ci-selection-jobs.test.ts:507` asserts it. Update both to `docs/internal/superpowers/...`. If you update only the test, the Delivery job stops running on a mockup change and nothing fails.
   - `skills/challenge-the-plan/README.md:28` (`docs/research/...`), `skills/plot-board-setup/README.md:6` (`docs/superpowers/specs/...`), `CLAUDE.md:91` and `AGENTS.md:91` (`docs/review-status-rollout.md`, which stays; check the link still resolves) and the comment at `scripts/check-marketplace-paths.sh:62` (`docs/runs/`, `docs/superpowers/`).
   - `AGENTS.md` is generated from `CLAUDE.md`: change `CLAUDE.md`, then run `./scripts/check-agents-md.sh --write`.
   - Leave alone: `skills/plot/scripts/plot-detect-repo.sh:213` and `skills/plot-init/SKILL.md:710` (they detect a *consumer's* `docs/sessionlogs/`, not this repository's), the `docs/notes.md` and `docs/notes/x.md` strings in `ci-selection*.test.ts`, `scan.test.ts` and `state-gate.test.ts` (fixtures), `docs/plans/`, `docs/stories/`, `.plot/panels/`, `.plot/briefs/` and every `CHANGELOG.md` (dated records; a rewritten record says something its date did not).
4. **Two page rewrites.** `docs/automation-spectrum.md` describes the planning core: its opening already says 3.1.0 ships the planning core only, so read the whole page and cut or reword every statement that presents a fleet, `fleetd` or the Delivery tab as something this repository provides. `docs/adoption-guide.md` follows the five-step path (`/plot-init` with the board, `/plot-idea`, `/plot-approve`, `/plot-implement`, the board shows the plan in Development), keeps naming Node 22.18 (it does at line 17 today), and resolves #4301: the guide names one merge route per tier, says which identity merges, and says what a reader without a `plot/review` writer does at step 10. The README rewrite is the next-but-two slice (`docs/the-readme-leads-with-the-path`), not this one; do not touch `README.md` beyond a link to `docs/README.md` if a gate needs it.

### Settled decisions — do not re-derive

- **`docs/internal/`, not deletion.** The internal files are dated records; the plan moves them and deletes none. `git log --follow` must still reach each one.
- **`docs/releases/` stays.** `Release directory` defaults to it (plan, Panel amendments). A move would break every adopter's default.
- **`docs/fleet-user-test.md` moves, and its test link moves with it.** The plan names it; the one reader of the path is `automation-spectrum.test.ts:340`.
- **No public text may name the multi-agent runtime** (plan, Kept behaviour). `docs/README.md`, the adoption guide and `automation-spectrum.md` name Claude Code, Codex, `gh`, git, Node and this plugin, and nothing the runtime moved. Internal files under `docs/internal/` are records and keep their text.
- **The gate that reads moved paths is a list, not a grep.** `scripts/check-marketplace-paths.sh` scopes `docs/adoption-guide.md` only; moving internal files out of `docs/` root changes nothing it reads, but run it.
- **Absent is not false.** A link check that finds no links passes for the wrong reason. Assert the check read a non-zero number of links per file before it asserts none broke.
- **Arrow functions.** A function you write in the link-check test is an arrow (`const f = (…) => …`).

### Done when

The plan's `tests:` list for this slice is the specification: a link check over `README.md`, `docs/`, `skills/`, `test/`, `CLAUDE.md` and `AGENTS.md` finds no broken relative link; `automation-spectrum.test.ts` and the helper-table and plan-heading gates pass. Lifted, with what each catches:

- **The link check is a committed test**, not a one-off run. Put it under `test/reconcile/` (for example `docs-links.test.ts`), so a later move breaks CI instead of a reader. It resolves each relative markdown link (`[t](path)` and `[t](path#anchor)`, ignoring `http(s):`, `mailto:` and pure `#anchor` links) against the linking file's directory. It catches the moves done by `git mv` with no reference update.
- **Scope of the link check.** Skip `docs/plans/`, `docs/stories/`, `docs/sprints/`, `.plot/` and `CHANGELOG.md` files: they are dated records and carry links that were right on their date. State the skip list in the test. A test that walks them fails on history, and you will be tempted to rewrite history to make it pass; do not.
- **The check fails first.** Run it after the moves and before the reference fixes and record the broken-link count in the PR body, then run it green. It catches a check that cannot fail.
- **`docs/README.md` indexes every reader page.** Assert that every `.md` file directly under `docs/` (not under `internal/`, `plans/`, `sprints/`, `stories/`, `domain/`, `releases/`) is linked from `docs/README.md`. It catches a reader page added later with no entry, which the sibling plan's docs map then has to repair.
- **Nothing loose remains.** Assert that `docs/` root holds only the files and directories the index names. It catches a half-finished move.

Plus the repository's gates. Run `node <plot scripts>/board/plot-local-checks.mjs` (the path is `skills/plot/scripts/board/plot-local-checks.mjs` from the repository root) before each push and run what it prints. The suites in the `CI suites` config key run in CI, and a failure there comes back as a correction; list no full suite and do not run `pnpm run test:e2e` locally. Run `./scripts/check-agents-md.sh`, `./scripts/check-helper-table.sh`, `./scripts/check-plan-headings.sh` and `./scripts/check-marketplace-paths.sh` directly: they are cheap and the plan names two of them.

This slice is docs and a test, so it adds no shell under `skills/`; `scripts/check-shell-lines.sh` refuses a pull request whose shell is longer than at its merge base, and the gate stores no number and has no override. Write nothing in shell here.

Add one changeset (`.changeset/<name>.md`) with the description first and the `bumps:` block last: `'plot': patch`, skills block `plot-init`/`plot-board-setup` only if you edit their text (a README path edit is not a skill behaviour change; then declare no skill bump). The plan's single minor changeset belongs to `docs/the-readme-leads-with-the-path`; do not add a second minor.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (add `--draft` while the work moves). It records `→ #<number>` on this slice's line in the plan. Never run `gh pr create`, and never edit the plan by hand. Push the first real commit as soon as it exists. A `git mv` sweep is one commit, and the reference fixes are another, so a reviewer reads renames as renames.

### Scope guard

This branch owns:

- everything under `docs/` outside `docs/plans/`, `docs/sprints/` and `docs/stories/`, including `docs/README.md` and `docs/internal/`
- the reference fixes named in change 3 (`test/reconcile/automation-spectrum.test.ts`, `scripts/ci-job-map.jq`, `test/reconcile/ci-selection-jobs.test.ts`, `skills/challenge-the-plan/README.md`, `skills/plot-board-setup/README.md`, `CLAUDE.md`, `AGENTS.md`, `scripts/check-marketplace-paths.sh` comment)
- the new link-check test under `test/reconcile/`

Other branches in flight, read from `origin/main` on 2026-12-20: `docs/the-30-minute-path-is-measured` writes its record to `docs/internal/path-measurements/2026-12-21.md`, so create `docs/internal/` without a conflicting file there; `docs/the-readme-leads-with-the-path` owns `README.md`, `skills/plot/intro-to-using-plot.md` and `.claude-plugin/`; `docs/the-docs-have-a-map` (plan `the-docs-say-each-thing-once`) owns `docs/internal/docs-map.md` and waits on this slice. If another branch has moved or added a file under the old `docs/` paths before you merge, `git mv` it too and say so in the PR body.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
