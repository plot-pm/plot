## Implementation brief — a-guide-leads-from-install-to-the-first-autonomous-run (wave "The links")

- **Plan (canonical):** `docs/plans/2026-11-21-a-guide-leads-from-install-to-the-first-autonomous-run.md` on `main`
- **Approved:** 2026-11-29, jwloka, plan-PR #3633 merged
- **Branch:** `docs/readme-links-the-adoption-guide` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** the repository's `plot/review` status on the PR head
- **Sprint:** `fleet-runs-safely-alone`

All waits are cleared: `docs/automation-spectrum-page` (#3783), `docs/readme-describes-what-runs` (#3784), `docs/stale-self-description-corrections` (#3786) and the guide page `docs/adoption-guide-page` (#3787) are on `main`. `docs/adoption-guide.md` exists, so both links below resolve. Slice `docs/adoption-guide-second-operator` waits on nothing here and edits the guide only.

### What to build

An operator who reads `README.md` or `skills/plot/docs/quickstart.md` finds no pointer to the one page that lists the steps in order. The plan's Motivation counts it: the README, the quickstart, the intro and the fleet skill link `docs/review-status-rollout.md` 0 times. This branch adds two links to the guide and changes nothing else.

- **`README.md`, section "Start here":** add one sentence with a link to `docs/adoption-guide.md` directly after the paragraph that ends "…a separate process from the board, with its own command." (the line that names `/plot-fleet --start`). Suggested text: "[From install to the first autonomous run](docs/adoption-guide.md) lists every step in the order a person performs them." Find the paragraph by its text, not its number.
- **`skills/plot/docs/quickstart.md`, section "Next":** add a bullet **below** the first bullet, which links `docs/automation-spectrum.md` and stays first. The path is relative to the file: the first bullet already uses `../../../docs/automation-spectrum.md`, so the new one is `../../../docs/adoption-guide.md`. Suggested text: "Follow [the adoption guide](../../../docs/adoption-guide.md) from install to the first autonomous run".
- **One changeset** in `.changeset/` for the quickstart, which sits under `skills/`: `'plot': patch`, with `plot: patch` in the `bumps:` block. Put the description first and the `bumps:` block last, as in `.changeset/config-comments-match-the-code.md`. `./scripts/check-changeset-packages.sh` refuses the other order and a description under 20 characters. Optionally add `plan: docs/plans/2026-11-21-a-guide-leads-from-install-to-the-first-autonomous-run.md` inside the comment block, above `bumps:`.

### Settled decisions — do not re-derive

**The README links the guide from "Start here" and from no other section.** PR #3631 already links `docs/automation-spectrum.md` from "Configuration". A second guide link in "Configuration", "Why" or "Skills" breaks the acceptance line "The README links the guide from "Start here" and from no other section". Check it after the edit: `awk '/^## Start here/,/^## Lifecycle/' README.md | grep -c "docs/adoption-guide.md"` returns 1, and `grep -c "docs/adoption-guide.md" README.md` returns 1.

**The quickstart's first "Next" link stays `docs/automation-spectrum.md`.** #3631 owns that bullet. Insert yours second, not first, and do not reword the first.

**Write each link relative to the file that holds it.** The README link is `docs/adoption-guide.md`. The quickstart link is `../../../docs/adoption-guide.md`. `test/reconcile/automation-spectrum.test.mjs` resolves relative link targets, so a link written as `docs/adoption-guide.md` inside `skills/` fails it.

**Do not edit the guide, its test, the rollout page or any other `skills/` file.** Slice `docs/adoption-guide-page` (#3787) owns `docs/adoption-guide.md` and `test/reconcile/adoption-guide.test.mjs`. The README's "Start here" text stays otherwise as it is: the guide does not replace `/plot-init`, the first-plan block or the intro link.

**Do not state the guide's status in the README.** The guide says itself that a second person has not yet run it end to end, and slice `docs/adoption-guide-second-operator` removes that sentence. A README that repeats it goes stale the day that slice merges.

Rules carried over from related work: absent is not false; read the exit code, not the emptiness; find a line by its text and not by its number.

### Done when

The plan's `## Acceptance` list is the specification. The lines this branch makes true:

- `grep -c "docs/adoption-guide.md" README.md` returns 1, and that line sits between `## Start here` and `## Lifecycle`. A grep on the whole file alone passes a link placed in the wrong section; the `awk` range above catches it.
- `skills/plot/docs/quickstart.md`: in the "Next" section the first bullet links `docs/automation-spectrum.md` and a later bullet links `docs/adoption-guide.md`. `awk '/^## Next/,0' skills/plot/docs/quickstart.md | grep -n "adoption-guide\|automation-spectrum"` prints the spectrum line before the guide line.
- Both link targets exist: resolve each from its file's directory.
- `./scripts/check-changeset-packages.sh` passes with the new changeset.
- `node --test test/reconcile/automation-spectrum.test.mjs` and `node --test test/reconcile/adoption-guide.test.mjs` pass.

Plus the repository gates: run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` key run in CI, and a failure there comes back as a correction. List no full suite, and do not run `test:e2e`. `scripts/check-shell-lines.sh pr` refuses growth of shell under `skills/`; this branch edits no `.sh` file, so it stays equal. `scripts/check-no-bundle-diff.sh` refuses a generated bundle in the diff; commit no `pnpm build:board` output. Run `./scripts/check-agents-md.sh` only if you touch `CLAUDE.md`, which this branch does not.

### Bookkeeping

Open the PR with `../plot/scripts/plot-open-pr.sh` (`--draft` while the work moves), never `gh pr create`. When the PR exists, append `→ #<number>` to this branch's line in the plan's `## Slices` section. Push the first real commit as soon as it exists. Commit messages follow `plot: <description>`.

### Scope guard

This branch owns the section "Start here" of `README.md`, the section "Next" of `skills/plot/docs/quickstart.md` and one new file in `.changeset/`. It owns nothing else.

In flight: `docs/adoption-guide-second-operator` owns `docs/adoption-guide.md` and the plan's Notes, and waits on a second operator's run. The README's "Configuration" section (#3631) and the line ranges of `docs/manifesto-names-the-merge-arm` stay untouched.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
