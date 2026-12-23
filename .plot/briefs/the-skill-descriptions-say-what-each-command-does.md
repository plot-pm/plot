## Implementation brief — the-docs-say-each-thing-once (slice: Skill descriptions)

- **Plan (canonical):** `docs/plans/2026-12-19-the-docs-say-each-thing-once.md` on main
- **Approved:** 2026-12-19, jwloka, plan-PR #4312 merged
- **Branch:** `docs/the-skill-descriptions-say-what-each-command-does` (base: `main`)
- **Ends as:** one PR to `main`, opened with `plot-open-pr.sh`
- **Review of the code:** the plan's `Review: pr` — the PR is reviewed as code

The slices above it have merged: `docs/the-docs-have-a-map` (#4337), `docs/one-guide-walks-the-path` (#4376) and `docs/one-reference-lists-commands-and-keys` (#4377). `docs/how-plot-fits-ci-and-review` and `docs/the-docs-say-each-thing-once` come after this one and share no file with it. No branch in flight touches a `SKILL.md`: the open remote branches on 2026-12-21 are `docs/the-30-minute-path-is-measured-again` and `feature/board-origins-config`.

### What to build

The one-line `description` in each of the 17 `skills/*/SKILL.md` front matters is what a person and an agent read in the command list, and it is a third wording of what `docs/reference/commands.md` already says in its "What it does" column. Measured 2026-12-21: the 17 descriptions run from 101 to 475 characters, the 17 rows from 76 to 264; 13 of the descriptions end in "Part of the Plot workflow. Use on /<command>." or hold a trigger list, the rows hold neither; `plot-reject` says "Reverse a premature delivery — move plan from Delivered back to Approved" where its row says "Moves a plan that was delivered too early from Delivered back to Approved." The plugin text drifts the same way: `.claude-plugin/plugin.json` ends "— idea, approve, deliver, release", `.claude-plugin/marketplace.json` line 11 ends ": idea, approve, deliver, release", `package.json` has no list, and the marketplace's own header says "Plot — git-native planning for software development".

This slice makes one text. The description in each `SKILL.md` is the source, `docs/reference/commands.md` copies it, and a test says the two agree.

- Rewrite each description to say what the command does for one person and their coding agent, in the words the `commands.md` row already uses. Start from the row text: it was written under the writing rules and read against the README. Where a description holds a fact the row lacks and an agent needs to choose the skill (a trigger phrase of a companion), see the decision below.
- Check each description for a command or component this repository does not ship. Plot 3.1.0 ships the planning core and the board; a description names no fleet, supervisor, worker or runtime, and no name of the repository the multi-agent runtime moved to. `skills/plot/SKILL.md` today names its "Spoke commands" by list; every command in it must be a directory under `skills/`.
- Align the plugin and marketplace descriptions with the same one-line positioning: `.claude-plugin/plugin.json`, `.claude-plugin/marketplace.json` (both its header and its plugin entry) and `package.json`. Use the README's opening sentence as the source. Do not edit a version number by hand.
- Edit the "What it does" cell of each `commands.md` row only where the description now differs from it; after the rewrite the two are the same string.

### Settled decisions — do not re-derive them

- **The description is the source; the row copies it.** The plan says "`docs/reference/commands.md` reads these lines". A row is a table cell a person reads and a description is front matter a harness reads, and only the description changes what an agent does, so the harness-read text leads and the page follows. The test fails on any difference.
- **A description is one line of plain prose.** `story-tracking` is quoted YAML with escaped quotes today and `challenge-the-plan` runs 475 characters. A folded or quoted scalar makes the test parse YAML; write each as a plain single-line scalar and read it with the same front-matter reader `test/reconcile/` already uses (search it before writing a second one). If a description needs a colon-space inside it, the YAML breaks: measure with the parser, do not eyeball.
- **The length bound is a number the test holds, and the slice sets it from a measurement.** The plan says "the length the command list shows" and names no value. The longest row is 264 characters (`/plot-idea`); take the bound from the longest description you keep, state it once as a constant in the test with a comment giving that measurement and the date, and do not leave it as "short". A bound with no measurement is the shape that gets raised the first time a description does not fit.
- **The lifecycle commands lose "Use on /<command>.".** A person runs them by name, so the sentence adds nothing to selection and 13 descriptions repeat it. The four companions (`challenge-the-plan`, `story-tracking`, `tracer-bullets`, `feature-shapes`) and `plot` are the exception to test: an agent picks them from the user's wording, not from a typed name. If you move a trigger clause out of a description, say in the PR which phrases left and why the skill still triggers. The test compares the part of the description before a `Use when` or `Triggers:` clause with the row, so the row never carries the trigger list; this is the one point where the slice may choose, and the PR names the choice.
- **"Names a command or component this repository does not ship" is checked against the tree.** The test reads every `/<word>` in a description and every skill name it mentions, and fails where `skills/<word>/SKILL.md` does not exist. It lists no allowed names in the test file: the set of shipped commands comes from the tree, the way `test/reconcile/docs-reference.test.ts` computes `skillSet`. Absent is not clean: a description the reader cannot parse fails, it does not pass for lack of a name.
- **Rules carried over:** one line per markdown paragraph, ASD-STE100 (present tense for what a command does, one fact per sentence, no idiom), no runtime promise, plain CommonMark in the reference page. A command that is read-only says so (`/plot-reconcile` prints commands and runs none); a command that stops short says so (`/plot-approve` records and stops, `/plot-implement` never implements). Those two limits are what stop an agent from running the next step on its own.

### Done when

The plan's slice line is the specification: a test fails where a skill's description names a command or component this repository does not ship, exceeds the length bound, or differs from its row in `commands.md`. Lift these, which a naive implementation passes without:

- **The test fails first.** Write it before the rewrite and run it on the unchanged tree: it must fail on the "Part of the Plot workflow" tails, on the 475-character description and on at least the `plot-reject` row difference. A test written after the rewrite and green on its first run proves nothing.
- **A fixture per failure.** Build three trees in `mkdtempSync` directories, as `docs-reference.test.ts` does, and remove each by the exact name `mkdtempSync` returned: a description naming `/plot-wave` fails, one over the bound fails, one differing from its row by a single word fails. It catches a check that reads the real tree and never fails.
- **Every skill has a row and a description.** The test compares the skill set from the tree with the rows of `commands.md`, so a new skill with a description and no row fails here as well as in `docs-reference.test.ts`.
- **The plugin text agrees.** One assertion reads the `description` of `.claude-plugin/plugin.json`, the marketplace plugin entry and `package.json` and fails where they are not the same string; the marketplace header may differ and is excluded by name. It catches the three-way drift measured above.
- **The harness still reads each file.** `pnpm test` (`skills add . --list`) lists all 17 skills with their new descriptions; run it once and read the list. A description the loader cannot parse drops the skill from the list.

Plus the repo gates. Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints; the suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. List no full suite, and do not run `test:e2e` locally. Add a changeset for `plot` with a `bumps:` block that names every skill whose description changed at `patch` (wording), description first and the block last, and run `./scripts/check-changeset-packages.sh`. Do not edit a `metadata.version` by hand.

`scripts/check-shell-lines.sh` refuses a pull request whose shell under `skills/` is longer than at its merge base. This slice edits no `.sh` file. Write any new test helper as an arrow (`const f = (…) => …`).

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves), never `gh pr create`. The opener records `→ #<number>` in the plan; do not edit the plan by hand. Push the first real commit as soon as it exists.

### Scope guard

This branch owns the `description` line of each `skills/*/SKILL.md` (and nothing else in those files), the "What it does" cells of `docs/reference/commands.md`, the `description` fields of `.claude-plugin/plugin.json`, `.claude-plugin/marketplace.json` and `package.json`, the new description test under `test/reconcile/`, and the changeset. Add the test's row to `docs/internal/docs-map.md` only if it lists tests; it lists reader files, so it most likely needs no edit.

Do not touch what other slices own: `docs/how-plot-fits.md` and its three sources (`docs/how-plot-fits-ci-and-review`), the docs index links and the duplicate-topic check (`docs/the-docs-say-each-thing-once`), `docs/guide.md`, and the README's path and positioning (`one-person-one-agent-path`; the README is the source of the wording, not a file this slice edits). A skill's body, its Model Guidance table and its `README.md` stay as they are.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
