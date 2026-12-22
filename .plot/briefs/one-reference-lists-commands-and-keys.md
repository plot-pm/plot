## Implementation brief — the-docs-say-each-thing-once (slice: One reference)

- **Plan (canonical):** `docs/plans/2026-12-19-the-docs-say-each-thing-once.md` on main
- **Approved:** 2026-12-19, jwloka, plan-PR #4312 merged
- **Branch:** `docs/one-reference-lists-commands-and-keys` (base: `main`)
- **Ends as:** one PR to `main`, opened with `plot-open-pr.sh`
- **Review of the code:** the plan's `Review: pr` — the PR is reviewed as code

The slice above it, `docs/one-guide-walks-the-path`, merged as #4376. Its `waits:` slice, `docs/the-readme-leads-with-the-path`, merged as #4375. `docs/the-skill-descriptions-say-what-each-command-does` comes after this slice and makes `docs/reference/commands.md` and the `description` lines agree, so this slice reads the lines as they are. `docs/how-plot-fits-ci-and-review` and the last slice are independent of this one.

### What to build

A reader who asks "what does command X do" or "what does key Y mean" finds three answers that differ. The README "Skills" table has 13 rows plus four companions in prose. The README "Configuration" section sends the reader to the header comment of `skills/plot/scripts/plot-config.sh`, which is 602 lines with about 60 documented keys, written for a maintainer. `docs/automation-spectrum.md` lists the automation keys with defaults. Nothing lists every command with its flags, and nothing lists every key with its default. Measured 2026-12-21 on `origin/main`. This slice writes the two reference pages and shrinks the README.

- `docs/reference/commands.md` lists every public command, one row per skill directory under `skills/` (17 directories: the hub, 12 lifecycle and board commands, `challenge-the-plan`, `story-tracking`, `tracer-bullets` and `feature-shapes`). Each row holds the command, what it does and its key flags. Read what it does from the `description` in the skill's `SKILL.md` front matter. The descriptions are folded YAML (`description: >-` over several lines), so parse the front matter and join the lines; do not grep one line. Read the flags from each skill's own `SKILL.md` ("Input" and its flag lines, for example `--brief-only`, `--branch`, `--at` in `plot-implement`, `--start`, `--stop`, `--status` in `plot-board`).
- `docs/reference/configuration.md` lists every `## Plot Config` key that public code reads, with its default and its meaning. Take the meaning and the default from the `plot-config.sh` header and from the reader's code (`packages/board/src/server/config-reader.ts`, the `plot-config.sh get` callers under `skills/`). Include the "Which stacks Plot drives" table (`Git host`, `Tracker`, `CI` and what an undeclared value does) from the README, because the README keeps only a pointer and that table is the one place the refusal behaviour is stated. Mark the keys an installed extension reads, as the plan says (see the first settled decision).
- The README sections "Configuration" and "Skills" shrink: "Configuration" keeps the one-paragraph orientation, the pointer to `docs/reference/configuration.md` and the "Which stacks Plot drives" table (the plan says the README keeps the stack table); "Skills" keeps a pointer to `docs/reference/commands.md` and the companions line, with the 13-row table removed. "Other ways to install" stays (`docs/guide.md` links it, and `docs/internal/docs-map.md` says so).
- Update `docs/internal/docs-map.md`: add the two reference rows (audience `reader` for commands, `operator` for configuration) and change the overlap bullet "What each command and each config key does" to say the slice merged them. Link both pages once from `docs/README.md`. Update the README row's topic in the map, because it no longer lists "configuration and the skill list" in full.

### Settled decisions — do not re-derive them

- **Public code reads a key, or it is not a row of its own.** The plan's test line is the rule: a key that `plot-config.sh` is asked for in public code has a row. Compute that set from the tree (`plot-config.sh get "<key>"` in `skills/` and `scripts/`, and the key names in `packages/*/src`); do not copy the 60 header entries. The header also documents fleet keys (`Worker bound`, `Agent registry`, `Worktree root`, the `... command` keys) that the multi-agent runtime reads. Mark each such key "read by an installed extension" in one fixed column or phrase. Name no repository, plugin or product for that extension: the plan's writing rules forbid the name of the repository the runtime moved to, and `docs/guide.md` follows the same rule. A key that this repository's public code reads and an extension also reads stays a normal row.
- **The reference reads sources; it does not copy a second list.** A hand-kept 60-row table drifts the day a key is added. The contract test (below) computes both sets from the tree, so a new skill or a new key without a row fails. This is the same shape as `test/reconcile/docs-map.test.ts`, which computes the reader-facing set and compares it with the first column of the map.
- **`plot-config.sh` keeps its header.** The README said the reference "lives in `plot-config.sh` so it cannot drift". That claim is why the header is long. Do not remove or shorten the header in this slice: the shell gate and other comments cite it, and `scripts/check-shell-lines.sh` counts commands in `skills/`, so a script edit costs lines elsewhere. Say in the reference page that `plot-config.sh` is the parser and the reference page is the list; do not claim the page and the header are one source.
- **`commands.md` reads the front matter as it is today.** The next slice rewrites the descriptions and adds the test that each description equals its `commands.md` row. If this slice copies a description by hand into a row, that later test would fail on any change. Generate the check, not the copy: the test here asserts a row exists for each skill and that its command column names the skill, and leaves the description text to the next slice.
- **Site-ready markdown.** Plain CommonMark, no raw HTML, no front matter, relative `.md` links between reader docs (panel on PR #3994, `.plot/panels/2026-12-07-docs-site/panel.md`). `test/reconcile/docs-map.test.ts` fails on a `<div>`, on front matter, on a root-absolute link and on a link into this repository on GitHub, and `test/reconcile/docs-links.test.ts` checks the relative links. Write both pages to pass them as they stand.
- **Writing rules.** ASD-STE100, one line per markdown paragraph, one table row per line, headings that name their subject in one to four words, imperative for instructions, present tense for descriptions. No runtime promise: describe only what this repository ships.

**Constraints the README text carries that must move with it** (each fails a test if the text moves and the test does not):

- `test/reconcile/readme-path.test.ts` reads the README by section title. Run it after the shrink and retarget any assertion that expected the removed table or the old pointer wording; keep the five-step path and positioning untouched.
- Search the tree for inbound links to the removed text: `README.md#skills`, `README.md#configuration`, and any `plot-config.sh` link that says "full reference". Relink each to the reference page. A dated record under `docs/plans/`, `docs/stories/`, `docs/internal/` or `.plot/` stays as written.
- `docs/automation-spectrum.md` lists the automation keys with defaults. Link to it from `configuration.md` for the stations; do not copy its table. The slice `docs/how-plot-fits-ci-and-review` merges that page later.

### Done when

The plan's slice line is the specification: a test fails where a skill under `skills/` has no row in `commands.md`, or where a key that `plot-config.sh` is asked for in public code has no row in `configuration.md`. Lift these, which a naive implementation passes without:

- **The test fails first.** Write it before either page and watch it fail on the missing pages. A test that only checks the files exist passes with two empty tables.
- **Both sets come from the tree.** The skill set is the directories under `skills/` that hold a `SKILL.md`; the key set is every literal key in `plot-config.sh get "<key>"` calls in public code. A test that lists 17 skills or N keys by hand passes forever after a skill is added. Add a fixture case for each direction: a skill with no row fails and a key with no row fails, and the failure names the skill or the key.
- **A row whose subject is gone fails too.** A row for a skill directory or a key that no code reads is stale; the test names it. This is the `a map row whose file is gone is named` case in `docs-map.test.ts`.
- **An extension-read key is marked, not dropped.** The test asserts each key the header documents and public code does not read is either marked as read by an installed extension or absent, and never a plain row. That catches a page that lists the whole header as if this repository read it.
- **Absent is not clean.** A missing `docs/reference/` directory fails; it does not pass for lack of rows.
- **The README pointer resolves.** The shrunk "Skills" and "Configuration" sections link to the two pages, and the link check passes.

Plus the repo gates. Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints; the suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. List no full suite, and do not run `test:e2e` locally. Add a changeset for `plot` with the description first and the `bumps:` block last (`scripts/check-changeset-packages.sh`); the slice touches only reader docs and tests, so a patch on `plot` with no skill in `bumps:` is enough unless you edit a `SKILL.md`. Do not edit versions by hand. `scripts/check-agents-md.sh` applies only if you touch `CLAUDE.md`, which this slice does not need to.

`scripts/check-shell-lines.sh` refuses a pull request whose shell under `skills/` is longer than at its merge base. This slice needs no shell edit; if you add a helper to read the key set, write it in TypeScript in the test, as an arrow (`const f = (…) => …`), not as a script.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves), never `gh pr create`. The opener records `→ #<number>` in the plan; do not edit the plan by hand. Push the first real commit as soon as it exists.

### Scope guard

This branch owns `docs/reference/commands.md`, `docs/reference/configuration.md`, the README's "Configuration" and "Skills" sections, `docs/README.md`, `docs/internal/docs-map.md`, the new contract test (a sibling of `test/reconcile/docs-map.test.ts`, or a new case in it), any assertion in `test/reconcile/readme-path.test.ts` that the shrink breaks, and the changeset.

Do not touch what other slices own: the `description` lines of every `skills/*/SKILL.md` and the plugin and marketplace descriptions (`docs/the-skill-descriptions-say-what-each-command-does`, which waits on this slice's page), `docs/automation-spectrum.md`, `docs/plot-in-the-pipeline.md`, `docs/review-status-rollout.md` and the README section "Who merges, and who does not" (`docs/how-plot-fits-ci-and-review`), and `docs/guide.md` apart from relinking a reference it holds. No other slice is in flight on a README section this slice edits: `docs/one-guide-walks-the-path` has merged. Verified at dispatch on `origin/main` 635107b56.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
