## Implementation brief — a-guide-leads-from-install-to-the-first-autonomous-run (wave "The guide")

- **Plan (canonical):** `docs/plans/2026-11-21-a-guide-leads-from-install-to-the-first-autonomous-run.md` on `main`
- **Approved:** 2026-11-29, jwloka, plan-PR #3633 merged
- **Branch:** `docs/adoption-guide-page` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** PR, per repo convention
- **Sprint:** `fleet-runs-safely-alone`

Waits cleared: `docs/automation-spectrum-page` (#3783) and `docs/readme-describes-what-runs` (#3784) are merged, and `docs/rollout-page-matches-the-ruleset` (#3785) is merged. `docs/automation-spectrum.md` exists on `main`. Slice `docs/readme-links-the-adoption-guide` waits on yours, and so does `docs/adoption-guide-second-operator`.

### What to build

Two files: `docs/adoption-guide.md` and `test/reconcile/adoption-guide.test.mjs`. Nothing else changes.

The failure: an operator who wants the loop the README describes assembles it from nine documents and from source, and no file lists the steps in the order a person performs them. The guide is that list: 14 numbered steps, each with a `Do:` line and a `Check:` line, in four levels under two tiers. The plan's `### Steps` section holds the text of all 14 steps with their sources. Write the guide from it; this brief adds orientation only.

### Settled decisions — do not re-derive them

- **The tiers belong to `docs/automation-spectrum.md`.** The guide names each tier at its boundary and links that page. It does not copy the tier definitions or the "What runs by itself" column, and an agent that pastes them creates a second owner. The page's first two `##` sections are "Plot without a fleet" and "The fleet"; link those.
- **One page owns each fact.** The guide owns the order and the checks. `docs/review-status-rollout.md` owns App permissions, key resolution and refusals. `skills/plot-fleet/SKILL.md` owns the supervisor's verbs. Link, do not repeat. Step 9 therefore says "set the permissions in the rollout page" and lists none.
- **Cite paths and headings, never line numbers.** The plan's own `file:line` citations are source notes for you. Four citations moved within two days, as the panel of 2026-11-23 measured. Resolve each to a heading or a symbol name before you write it into the guide.
- **Step 6 comes before `/plot-fleet --start`.** It states four facts: no spend cap with all spend keys blank (`Slice max tokens` is the cap for either runner; `Agent max spend` and `Slice max spend` bind the SDK runner only), bypass mode runs as the operator's user and can read the App keys, the macOS unit needs a logged-in session and a sleeping machine stops fleetd and the board, and `/plot-fleet --stop` is the way back. It gives no token number, because no file recommends one.
- **Step 12 (switch on review, prove the status writers, register the passkey) comes before step 13 (the ruleset).** A ruleset that requires a status with no running writer "blocks merges it was meant to admit" (`docs/review-status-rollout.md`). The acceptance list tests this order.
- **The guide names `plot/main` twice:** step 12 as a status fleetd writes with no key, step 13 as a required check that only a person adds.
- **Do not add the Merger App or the Review App to the bypass list.** A bypass-listed Merger App repeated incident #1730: a PR merged four seconds after it opened with no `validate` run and no `plot/review` status.
- **The guide is public.** No App id (the test refuses any number of six or more digits), no client, no person, no internal host. Use `<app id>` placeholders.
- **Scope is GitHub only.** The first paragraph says Bitbucket, Jira and Jenkins are out and links `README.md` "Which stacks Plot drives". Windows, WSL and Cursor are out.
- **First paragraph states the guide's status:** "not yet run end to end by a second person". Slice `docs/adoption-guide-second-operator` removes it.
- **Each open "Second operator" question appears as a blockquote starting `Open question:` at the step it concerns.** The plan lists 15 such questions (`question-path-duration` through `question-operator-roles`). The test compares the count of blockquotes to the count of open `- [ ]` boxes in that list, so when you place a question, check the count both ways. The "Maintainers" questions do not appear in the guide.

Invariants this repo keeps re-learning: read an exit code, not the emptiness of output; an absent key means "ask", never "no"; and a heading names its subject in one to four words.

### Done when

The plan's `## Acceptance` list is the specification. Lift these, each because a naive implementation passes without them:

- **The test must fail on drift, not only pass on the guide.** Write each check so that you can name the edit that breaks it, and try one: change the Node major, drop a `Check:` line, break a link. A check that cannot fail catches nothing.
- **Node major equals `.nvmrc`** (26 at `a48da18a5`). **The git floor equals the probe's floor**: `skills/plot/scripts/plot-board-probe.sh` states 2.42 in its header comment, so read it from there, and the guide states 2.42, not the merge queue's 2.38.
- **Every `/plot-*` command names a directory under `skills/`, and every `--flag` occurs in that skill's `SKILL.md`.** A guide that says `/plot-fleet --start` passes only while `skills/plot-fleet/SKILL.md` carries `--start`.
- **Every backticked `## Plot Config` key occurs in `skills/plot/scripts/plot-config.sh` or `packages/fleet/src/shared/fleet-settings-store.ts`.** Decide how the test tells a config key from other backticked text, and say so in a comment. A key such as `Slice max tokens` must pass; `PLOT_UNATTENDED=1` must not be taken for a key.
- **Every relative link resolves to a file,** including the links to `docs/automation-spectrum.md`, `docs/review-status-rollout.md` and `skills/plot-fleet/SKILL.md`.
- **Fourteen steps, each with `Do:` and `Check:`.** Count steps by number, not by heading, so that a split step fails.
- **Level headings in order:** plans only, the board, the fleet with a person merging, the full loop. A heading that names the start of tier two sits between levels 2 and 3.

Plus the repo gates. This slice changes no file under `skills/`, so it needs no changeset. Before each push, commit, then run `node skills/plot/scripts/board/plot-local-checks.mjs` and run what it prints; also run `node --test test/reconcile/adoption-guide.test.mjs`. The suites in the `CI suites` key run in CI, and a failure there returns as a correction. List no full suite, and do not run `pnpm run test:e2e`. The docs change makes `pnpm run build:board` produce no diff, so commit no bundle (`scripts/check-no-bundle-diff.sh`). Write any helper function in the test as an arrow function. The slice touches no `.sh` file, so `scripts/check-shell-lines.sh` is neutral.

### Bookkeeping

When the PR is created through `plot-open-pr.sh`, append `→ #<number>` to this branch's line in the plan's `## Slices` section. Push the first real commit as soon as it exists.

### Scope guard

This branch owns `docs/adoption-guide.md` and `test/reconcile/adoption-guide.test.mjs`. It does not edit `README.md` or `skills/plot/docs/quickstart.md` (slice `docs/readme-links-the-adoption-guide`), `docs/review-status-rollout.md` (merged in #3785), `docs/automation-spectrum.md` (merged in #3783), or the plan file apart from the `→ #<number>` annotation. Plan `github-refuses-a-merge-into-a-red-main` edits `docs/review-status-rollout.md` in its own slice; the guide only links that file.

If you find something the plan did not anticipate, report it rather than improvising outside scope. If a step's source has changed since `a48da18a5`, name the change in the PR and write the guide to match `main`.
