## Implementation brief — the-docs-say-each-thing-once (slice: Docs map)

- **Plan (canonical):** `docs/plans/2026-12-19-the-docs-say-each-thing-once.md` on `main`
- **Approved:** 2026-12-19, jwloka, plan-PR #4312 merged
- **Branch:** `docs/the-docs-have-a-map` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** the `plot/review` gate (`Review: pr`)

This is the first slice in `## Slices`, so nothing above it waits. Its one `waits:` prerequisite, `docs/the-docs-index-serves-readers` of the plan `one-person-one-agent-path`, has merged (`plot-host.sh pr-merged` answers `merged`, 2026-12-20). Every later slice of this plan reads the map this slice builds: keep the path `docs/internal/docs-map.md` exactly, and keep the map's format simple enough that those slices add rows and do not restructure it.

### What to build

Plot's reader documentation has no list of itself. Measured on `origin/main` on 2026-12-20: the README, `docs/README.md`, 4 reader pages and 4 contributor pages directly under `docs/`, 3 pages in `docs/domain/` plus `docs/domain/model/README.md`, and 5 pages under `skills/plot/` (`MANIFESTO.md`, `README.md`, `intro-to-using-plot.md`, `docs/quickstart.md`, `docs/unattended.md`) tell the story of Plot, and nothing says which file is the home of which topic. The lifecycle is explained in the README, `docs/adoption-guide.md`, `skills/plot/intro-to-using-plot.md` and `skills/plot/docs/quickstart.md`, in four wordings. The later slices of this plan merge those texts; this slice writes down the starting position and builds the test that holds it. Build two things:

1. **`docs/internal/docs-map.md`.** One table with a row per reader-facing file: its path, its audience (`reader`, `operator` or `contributor`) and its one topic. Under the table, a list of each overlap the later slices remove, each naming the files that hold the same topic and the slice that merges them (the plan's `## Design` table names the five homes and what each comes from: guide, reference, how-plot-fits, README, contributing). Read each page before you give it a topic; do not infer the topic from the file name. Link from the map with relative `.md` links only (`../../README.md`, `../adoption-guide.md`).
2. **A contract test under `test/reconcile/`**, named for what it holds (`docs-map.test.ts`). It reads the map and the repository and fails on three things: a reader-facing file the map does not name, a reader-facing file that holds raw HTML or front matter, and a link between reader-facing files that is absolute. `test/reconcile/docs-links.test.ts` already walks the repository's markdown and strips fenced blocks and code spans (`prose`, `linksOf`, `resolves`); reuse its approach and read it before you write another walker. Do not edit it.

### The decisions the plan settles — do not re-derive them

- **A reader-facing file is a decision the test owns, and it must be a list, not a guess.** Name the set in the test: `README.md`; `docs/*.md`; `docs/domain/*.md` and `docs/domain/model/README.md`; the `skills/plot/*.md` and `skills/plot/docs/*.md` a reader opens. Do not walk `docs/internal/`, `docs/plans/`, `docs/sprints/`, `docs/stories/` or `.plot/`: they are records, and `docs-links.test.ts` already skips the same directories. `skills/*/README.md` stay developer notes beside their skill and are outside the set (the plan's Kept behaviour). A test that walks "all markdown" fails on the first dated record it meets and teaches the next author to add an exemption.
- **`docs/releases/` is one entry, not one row per file.** `/plot-release` writes a new checklist there every release; a row per file would make every release edit the map and fail the test between two releases. Name the directory once.
- **`skills/plot/SKILL.md` and every skill's `SKILL.md` carry front matter by design.** The loader reads it. A test that bans front matter in all `.md` files under `skills/` bans the skills. Decide whether `skills/plot/SKILL.md` is reader-facing (it is an agent's file, not a person's) and say in the PR body where you decided so; the recommendation is to leave every `SKILL.md` out of the set and to say so in the map, because `skills/plot/intro-to-using-plot.md` is the file `SKILL.md:27` loads as the human tutorial.
- **Measure the HTML rule before you write it.** A regex for `<tag>` over the raw text counts `<branch>` inside a code span as HTML. With fenced blocks and code spans stripped first (the same `prose` rule), measured on `origin/main` 2026-12-20: no reader page holds an HTML comment; `README.md` holds 3 real tags (`<p align="center">`, `<img ...>`, `</p>` for the logo); `docs/adoption-guide.md` holds 1 (`<version>` in running text); `docs/review-status-rollout.md` holds 6 (`<app id>`, `<owner>`, `<repo>`, `<id>`); the other 13 files of the 16 I measured hold none (`docs/README.md`, `docs/shell-and-domain.md` and `docs/domain/model/README.md` were not part of that measurement: measure them first). `<app id>` parses as a tag with an attribute, so a CommonMark renderer swallows it. The test therefore fails on the real tree the moment you write it, and that is the first red run. Fix the placeholders by moving each into a code span, a one-line edit each, in the same PR. **Do not edit `README.md` here**: `docs/the-readme-leads-with-the-path` owns it and has not merged (`pr-merged` answers `not-merged`), and its rewrite touches the logo lines. List `README.md` in the test as a named, dated exception with the reason and the slice that removes it, so the test passes today and fails on a second use of the exception. The later slice that rewrites the README deletes that entry.
- **The `<!-- waits: -->`-style markers in plans are not reader docs.** Plans are outside the set, so no rule bans their HTML comments.
- **An absolute link is a target that starts with `/`, or an `http(s)://` URL that points into this repository's own files** (`github.com/plot-pm/plot/blob/...`). An external URL to another site is not a violation. `docs-links.test.ts` already skips targets with a scheme; this check reads the same targets and the opposite half. Measured 2026-12-20: 0 absolute links among the 16 files measured, so this rule passes today and holds the later slices.
- **No second copy of the file list.** The map is the one list of reader pages. The test reads the map's table (the first column's links) and compares it to the set it computes from the tree; it does not carry a hand-kept array of the same paths. A hardcoded list in the test and a list in the map is the same duplicated knowledge the plan is removing.

Carried over from related work, so they are not re-learned by breaking them: read the exit code, not whether the output is empty; an absent file reads `absent` and never `empty`; the check asserts it read at least one file, so a walker that finds nothing fails instead of passing (`docs-links.test.ts` does this per scope with `links.length > 0`).

### Done when

The plan's slice line is the specification: the map lists every reader-facing file with audience and one topic and names each overlap the later slices remove, and the contract test fails on a reader-facing file missing from the map, on raw HTML or front matter in one, and on an absolute link between two. The assertions that exist because a naive implementation would pass without them:

- **Fails first.** Run the test before the map exists and record that output in the PR body. A test written after the map and only ever run green does not show it can fail (the slice's `tests:` marker says the same).
- **One fixture per failure, in a temp directory.** Build a tiny tree in `mkdtempSync` with a file the map omits, a file with `<div>` outside code, a file with front matter, and a file with a `/docs/x.md` link; assert each is named in the failure. Remove the directory by the exact name `mkdtempSync` returned, never by a glob. Without the fixtures a walker that skips a file passes and nothing says so.
- **The set is non-empty and complete.** Assert the computed reader-facing set holds at least the 19 files named above, so a walker that reads nothing fails. Assert every map row's path exists, so a renamed page cannot linger in the map.
- **The code-span case.** One fixture holds `` `<branch>` `` in a code span and one holds `<branch>` bare: the first passes, the second fails. Without it the HTML rule either flags every placeholder in the docs or flags none.

Plus the repo gates. Run `node skills/plot/scripts/board/plot-local-checks.mjs` after you commit and before each push, and run what it prints; the suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Do not run `test:e2e` locally. The slice touches no `.sh` file, so `scripts/check-shell-lines.sh` has nothing to count. Add one changeset (`'plot': patch`, description first, no `bumps:` block needed: no skill changes) and run `./scripts/check-changeset-packages.sh`. If the one-line placeholder fixes change a file a bundle or a skill reads, `plot-local-checks.mjs` names the suites. The map and the test stay in `.ts`; write helpers as arrow functions, as everywhere a function is written or rewritten.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves), which records `→ #<number>` in the plan. Do not run `gh pr create` and do not edit the plan by hand. Push the first real commit as soon as it exists. The PR body states where you decided each file's audience and any file you left out of the set.

### Scope guard

This branch owns:

- `docs/internal/docs-map.md`
- the new contract test under `test/reconcile/` (and its temp fixtures)
- the one-line placeholder fixes in `docs/adoption-guide.md` and `docs/review-status-rollout.md`
- one changeset under `.changeset/`

Leave alone: `README.md`, `skills/plot/intro-to-using-plot.md` and `.claude-plugin/` (owned by `docs/the-readme-leads-with-the-path`, in flight, not merged on 2026-12-20), `docs/README.md` (the index; the plan's last slice edits it), `test/reconcile/docs-links.test.ts` and `test/reconcile/automation-spectrum.test.ts` (the `how-plot-fits` slice edits the second), and `docs/internal/path-measurements/` (written by `docs/the-30-minute-path-is-measured`). `docs/internal/` exists on `main` since the index slice merged: add one file there and move none.

Later slices that depend on this one, so the format stays stable for them: `docs/one-guide-walks-the-path`, `docs/one-reference-lists-commands-and-keys` and `docs/how-plot-fits-ci-and-review` each add or retarget map rows; `docs/the-docs-say-each-thing-once` adds the duplicate-topic check to this same test file. Write the test so a second `describe`-level block can sit beside the first without a rename.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
