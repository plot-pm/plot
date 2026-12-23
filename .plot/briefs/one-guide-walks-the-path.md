## Implementation brief — the-docs-say-each-thing-once (slice: One guide)

- **Plan (canonical):** `docs/plans/2026-12-19-the-docs-say-each-thing-once.md` on main
- **Approved:** 2026-12-19, jwloka, plan-PR #4312 merged
- **Branch:** `docs/one-guide-walks-the-path` (base: `main`)
- **Ends as:** one PR to `main`, opened with `plot-open-pr.sh`
- **Review of the code:** the plan's `Review: pr` — the PR is reviewed as code

The slice above it, `docs/the-docs-have-a-map`, merged as #4337 and its `waits:` slice `docs/the-readme-leads-with-the-path` merged as #4375. `docs/one-reference-lists-commands-and-keys` waits on the same README slice and is independent of this one. `docs/how-plot-fits-ci-and-review` and the last slice come after.

### What to build

A reader meets the lifecycle three times in three wordings: `docs/adoption-guide.md` (289 lines), `skills/plot/intro-to-using-plot.md` (246) and `skills/plot/docs/quickstart.md` (127), plus the README's "Lifecycle" section. Measured 2026-12-19, and nothing says which one is current. This slice writes `docs/guide.md`, the one home of the path in depth and the everyday use of Plot, and turns the three sources into pointers.

- `docs/guide.md` is the merge, each topic told once. Take its spine from `docs/adoption-guide.md`: "Prepare the machine", "The five steps" and "Finish the plan" (the `Do:` and `Check:` lines, 47 of them, stay). Add what only the intro holds: creating and approving a plan, implementing, working several branches at once, slices (tracer, implementation, merging what comes back, if something goes quiet), delivering and releasing, sprints, Plot and GitHub issues, handy advice. Add what only the quickstart holds that the README does not (the other ways to install). Then the review gate as tier two, and the Bitbucket section, both from the adoption guide.
- The three sources become pointers: each keeps its title and one or two lines naming `docs/guide.md` and nothing else. `skills/plot/SKILL.md:27` loads `intro-to-using-plot.md` as its human-facing tutorial, so that file stays and points; it is not deleted.
- The README's "Lifecycle" and "New to Plot?" content link to the guide (README.md:163 and :198 name the adoption guide and the intro by path and anchor). Keep the five-step path and positioning as `one-person-one-agent-path` wrote them; this slice moves detail out, not the path.
- Update `docs/internal/docs-map.md`: add the `docs/guide.md` row, mark the three sources as pointers, and name `docs/guide.md` the one home of the lifecycle and of the install. Update `docs/README.md` to link the guide.

### Settled decisions — do not re-derive them

- **The intro is a pointer, not a deletion.** `skills/plot/SKILL.md:27` names it, and an installed plugin's skill loader reads that path. Deleting it breaks a link an agent follows. The plan says so in "Approach".
- **Told once means a heading exists in one file only.** The last slice adds a duplicate-topic check on headings; a guide that copies the intro's "Delivering and releasing" next to the adoption guide's "Finish the plan" would fail it. Merge those into one section rather than concatenating.
- **Site-ready markdown.** Plain CommonMark, no raw HTML, no front matter, relative `.md` links between reader docs (panel on PR #3994, `.plot/panels/2026-12-07-docs-site/panel.md`). `test/reconcile/docs-map.test.ts` already fails on a `<div>`, on front matter and on a root-absolute link or a link into this repository on GitHub, so write the guide to pass it as it stands.
- **No runtime promise and no name of the repository the multi-agent runtime moved to.** Plot 3.1.0 ships the planning core. Where the sources promise a fleet, a supervisor or a worker, describe only what this repository ships, or drop the sentence.
- **Writing rules.** ASD-STE100, one line per markdown paragraph (never hard-wrap prose), headings that name their subject in one to four words, imperative for instructions, present tense for descriptions.

**Constraints the old files carry that must move with the text** (each one fails a test if the text moves and the test does not):

- `test/reconcile/installed-plugin-docs.test.ts` reads `docs/adoption-guide.md` twice: no `marketplaces/` path outside the sentence "the marketplace's git checkout", and the `PLOT_SCRIPTS=~/.claude/plugins/cache/plot-marketplace/plot/<version>/skills/plot/scripts` line. Point `DOCS` and the second test at `docs/guide.md`, and keep both sentences in the guide.
- `scripts/check-marketplace-paths.sh:65` lists `docs/adoption-guide.md` in `ROOTS`. Add `docs/guide.md` so the gate keeps covering the page that now holds the text. `test/reconcile/check-marketplace-paths.test.ts` uses the old path as its fixture; leave the fixture, and add one case for the new path.
- `test/reconcile/skills-say-slices.test.ts` lists `skills/plot/intro-to-using-plot.md` in `TEACH_SLICES` and asserts it says `## Slices`, never `## Branches`, and (line 101) that the intro holds the sentence `A slice is not a wave.`. After the move the pointer file holds neither. Retarget both assertions at `docs/guide.md` and keep the sentence in the guide, stated once, two lines before waves are introduced.

### Done when

The plan's slice line is the specification: the link check passes, the docs-map test names `docs/guide.md` as the one home of the lifecycle, and a test fails where a pointer file holds more than its pointer. Lift these, which a naive implementation passes without:

- **The pointer test fails first.** Write it before the pointer files: it reads the three files and fails where one holds more than its title and a link to `docs/guide.md` (set a line bound and assert the one link, so a pointer that quietly keeps a section fails). Put it in `test/reconcile/docs-map.test.ts` or a sibling, and add a fixture case that fails for a pointer with a retained section.
- **The one-home assertion reads headings, not words.** The docs-map test asserts that `docs/guide.md` holds the lifecycle and install headings and that no other reader-facing file does. It catches a guide that was added beside the old text without removing it.
- **Every inbound link resolves.** After the move, grep the tree for `adoption-guide`, `intro-to-using-plot` and `quickstart` and confirm each remaining hit is a pointer, a test that names the path on purpose, or a dated record under `docs/plans/`, `docs/stories/`, `docs/internal/` or `.plot/`. Anchors matter: README.md:198 links `intro-to-using-plot.md#working-several-branches-at-once`, and that anchor does not exist in a pointer. Relink it to the guide's heading.
- **Absent is not clean.** The link check reads the three pointer targets; a pointer to a path that does not exist must fail, not pass for lack of a link.

Plus the repo gates. Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints; the suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. List no full suite, and do not run `test:e2e` locally. Add a changeset for `plot` with the description first and the `bumps:` block last (`scripts/check-changeset-packages.sh`); the slice edits `skills/plot/intro-to-using-plot.md` and `skills/plot/docs/quickstart.md`, so name `plot` in `bumps:` at patch level. Do not edit versions by hand. `scripts/check-agents-md.sh` applies only if you touch `CLAUDE.md`, which this slice does not need to.

`scripts/check-shell-lines.sh` refuses a pull request whose shell under `skills/` is longer than at its merge base. The one script edit here is the `ROOTS` value in `scripts/check-marketplace-paths.sh`, which changes a word and adds no line. Write any new test helper as an arrow (`const f = (…) => …`).

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves), never `gh pr create`. The opener records `→ #<number>` in the plan; do not edit the plan by hand. Push the first real commit as soon as it exists.

### Scope guard

This branch owns `docs/guide.md`, the three pointer files, the README's links into them, `docs/README.md`, `docs/internal/docs-map.md`, the pointer and one-home tests, the three tests named above, the `ROOTS` line in `scripts/check-marketplace-paths.sh`, and the changeset.

Do not touch what other slices own: `docs/reference/` (`docs/one-reference-lists-commands-and-keys`; the README's "Skills" and "Configuration" sections stay as they are), the `description` lines of the skills (`docs/the-skill-descriptions-say-what-each-command-does`), and `docs/automation-spectrum.md`, `docs/plot-in-the-pipeline.md`, `docs/review-status-rollout.md` and the README section "Who merges, and who does not" (`docs/how-plot-fits-ci-and-review`). The tier-two review-gate steps of the adoption guide overlap with `how-plot-fits`: carry them into the guide as the plan's slice line says, and link to the three automation pages where they already say it; do not copy their content. `docs/one-reference-lists-commands-and-keys` is not yet dispatched and edits the README in other sections, so a merge conflict there is possible; keep this slice's README edits to the lines named above.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
