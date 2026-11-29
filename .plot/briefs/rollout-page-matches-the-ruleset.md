## Implementation brief — a-guide-leads-from-install-to-the-first-autonomous-run (wave 1: Corrections)

- **Plan (canonical):** docs/plans/2026-11-21-a-guide-leads-from-install-to-the-first-autonomous-run.md on main
- **Approved:** 2026-11-29, jwloka, plan-PR #3633 merged
- **Branch:** `docs/rollout-page-matches-the-ruleset` (base: `main`)
- **Ends as:** one PR to main
- **Review of the code:** the repository's normal PR review (`plot/review` status, CI `validate`)

This is the only slice in wave 1 and it waits on nothing. The guide slice (`docs/adoption-guide-page`) waits on the other waves, and it cites the sources this slice corrects. Slice `docs/the-repository-requires-plot-main` of plan `github-refuses-a-merge-into-a-red-main` edits the same rollout page, and this slice must land before it.

### What to build

Seven stale statements in docs and comments disagree with `main`. Correct them and add nothing else.

1. `docs/review-status-rollout.md`, "What writes the status today" (about lines 8-24). The text says the release step has no call site that writes `plot/review`. fleetd's release tick starts the review of the release head through `startReview` and writes the status (`packages/fleet/src/shared/release-tick.ts`, 2.30.0). It also does so while the sprint holds an undelivered plan (stage `waiting-scope`, #3754). With `Auto-review` off, the step logs `skipped: auto-review-off` and starts nothing. Add the release row to the table above the "Gap" paragraph and delete the "Gap, reported rather than closed" paragraph.
2. `docs/review-status-rollout.md`, step 6 of "One-time setup" (about lines 84-92). The "Open question, not yet resolved" block asks whether a required status check can be pinned to an App. The live ruleset answers it: `gh api repos/plot-pm/plot/rulesets` shows `plot/review` pinned to the Review App's integration id. Replace the block with that fact, as a statement, with no App id.
3. `docs/review-status-rollout.md`, "For this repository" (about lines 131-141). The text says the ruleset rule is "deliberately **not yet added**". `Review required since: 2026-10-15T02:17:59Z` in `CLAUDE.md` (`## Plot Config`) and the live ruleset show it required since 2026-10-15. Rewrite the paragraph in the present tense.
4. `skills/plot/units/README.md:33` and `:96`: "the daemon needs Node 24" becomes "Node 26".
5. `skills/plot-board/SKILL.md:15`: "Node >= 20" becomes "Node 26" (the `.nvmrc` major).
6. `skills/plot-board-setup/SKILL.md:146`: the example "Detected: Node 24" becomes "Node 26".
7. Comments in `skills/plot/scripts/plot-fleetctl.sh:158` and `skills/plot/scripts/plot-board-probe.sh:103`: the `engines` blocks read `>=26`, not `>=24`.

The line numbers above were read at `e140f2039`. Locate each passage by its text.

### Settled decisions — do not re-derive

- **Do not touch "The `plot/main` check" section or any other passage of the rollout page.** That section merged on 2026-11-26 (#3738). Merge or rebase onto `origin/main` first, so the edit sits on that text. A wider edit collides with `docs/the-repository-requires-plot-main`.
- **The pin is answered by the live ruleset and not by documentation.** Run `gh api repos/plot-pm/plot/rulesets` once and read `plot/review` and its integration id before writing item 2. The page must carry no App id. The guide's test refuses any number of six or more digits, and the guide copies from this page.
- **The Node pin is 26.** `.nvmrc` holds it, and every `package.json` `engines` block says `>=26`. Do not write "24", ">= 20" or a range in any of the seven places.
- **Do not rewrite the table's other rows or add a column.** One new row, for the release step.
- **Rules carried over:** absent is not false. A missing config or key never reads as "off" in prose. Documentation states current behaviour, with no history of earlier drafts.

### Done when

The plan's Acceptance list is the specification. The assertions of this slice:

- `docs/review-status-rollout.md` contains none of "deliberately **not yet added**", "has no instrumentable call site" and "Open question, not yet resolved". Run `grep -c` for each phrase. A partial rewrite that keeps one of them fails here.
- The page states that fleetd's release step writes `plot/review` on the release head, and that the ruleset pins `plot/review` to the Review App.
- `grep -rn "Node 24\|Node >= 20\|>= 20\.\|>=24" skills/plot/units/README.md skills/plot-board/SKILL.md skills/plot-board-setup/SKILL.md skills/plot/scripts/plot-fleetctl.sh skills/plot/scripts/plot-board-probe.sh` returns nothing. `skills/plot/units/README.md` says Node 26 in both install blocks.

Plus the repository gates. Add one changeset, `.changeset/<slug>.md`, with `'plot': patch`, the description first and the `bumps:` block last, naming `plot`, `plot-board`, `plot-board-setup` and `plot-fleet` skills only where you change their SKILL.md (`plot-board` and `plot-board-setup` change; the two scripts and the units README belong to `plot`). Run `./scripts/check-changeset-packages.sh`. Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` key run in CI, and a failure there comes back as a correction. Do not run `test:e2e` locally. Two comment edits touch `.sh` files, and `scripts/check-shell-lines.sh` counts commands, so a comment change adds none. Do not add a command line.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` and never with `gh pr create`. Append `→ #<number>` to this branch's line in the plan's `## Slices` section. Push the first real commit as soon as it exists. Run `pnpm run build:board` only to confirm no diff, and commit no generated bundle.

### Scope guard

This branch owns `docs/review-status-rollout.md` (three passages), `skills/plot/units/README.md`, `skills/plot-board/SKILL.md`, `skills/plot-board-setup/SKILL.md`, `skills/plot/scripts/plot-fleetctl.sh`, `skills/plot/scripts/plot-board-probe.sh` and its changeset. Branches in flight, read from `origin` at dispatch:

- `docs/board-environment-and-remote-access` edits `skills/plot-board/SKILL.md` too. Keep your edit to the one `compatibility` line, so a merge conflict stays small.
- `docs/config-comments-match-the-code` edits `skills/plot/scripts/plot-fleetctl.sh`. Keep your edit to the one comment at line 158.
- `docs/automation-spectrum-page` touches no file of this slice.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
