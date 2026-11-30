## Implementation brief — plots-documents-describe-the-automation-that-runs (wave 5: Manifesto)

- **Plan (canonical):** docs/plans/2026-11-21-plots-documents-describe-the-automation-that-runs.md on main
- **Approved:** 2026-11-29, jwloka, plan-PR #3631 merged
- **Branch:** `docs/manifesto-names-the-merge-arm` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** the repository's `plot/review` status on the PR head

This branch is the last slice of the plan. `docs/automation-spectrum.md` is on `main`, so every link below resolves. No slice waits on this branch.

### Condition: a recorded go from both maintainers

The plan's open question `[question-manifesto-go]` is unchecked on the plan text this brief was written from. The slice starts only after both maintainers (jwloka and eins78) record a go, in a comment on the slice's PR or in the plan's PR. Before the first edit, search the plan's PR and the open PRs for that go. Where it is absent, write a `PLOT-BLOCKED` marker that names `[question-manifesto-go]`, open no edit, and stop. Do not infer a go from the approval of the plan: approval covers the plan, and the plan states that this slice needs its own go. If the go covers part 1 only, do part 1 and not part 2.

### What to build

The manifesto and one README section still say that a person merges and that the fleet has no autonomous merger. Since v2.30.0 (#2961) fleetd merges one slice PR per pass, and since v2.31.0 (#3085) it merges as the Merger App. On 2026-11-21, `app/plot-merger` is the merger of 341 of the newest 400 merged PRs of this repository. A reader who trusts these lines learns the opposite of what runs. This branch corrects them and changes no behavior and no default.

Edit these places and no others. Find each line by its text, because line numbers drift.

- `skills/plot/MANIFESTO.md` (about `:180`), part 1. Replace the paragraph that begins "This is why the fleet has no autonomous merger." with: "This is why every part of the fleet — claiming, dispatching, reaping, ordering, merging — is a thing a human could do by hand with `git push`, `git worktree add`, `gh pr merge` and a list. The tooling makes that faster. Whether it also makes it automatic is a team's choice, station by station."
- The same file, directly after that paragraph: a dated note in the format of the existing `> **Corrected 2026-08-21.**` note (about `:37-41`). It starts with `> **Corrected <merge date of this PR>.**`, quotes the replaced sentence *"This is why the fleet has no autonomous merger."*, says that since v2.30.0 fleetd merges a slice PR whose `plot/review` passes on its current head, inside the active sprint's scope, as the Merger App, and names `docs/stories/archived/the-fleet-delivers-a-scope-alone/DESIGN-delivery-loop.md` ("Only the release waits for a person"). It states that the principle stands (every step stays possible by hand) and that a repository that declares no Merger app on GitHub keeps merging as a person's act. It links `docs/automation-spectrum.md` with the path that resolves from `skills/plot/`. The quoted sentence is the only place where "no autonomous merger" may remain, and the line must start with `>`.
- The same file (about `:205`): "Plot is experimental. The version in `package.json` reflects what works for the teams that use it, but conventions may change". The text "1.0.0-beta" goes. Keep the rest of the sentence that the plan does not replace.
- Part 2, only where both maintainers approve it: append "by default" to the two bullets at about `:175` and `:176`, and name the switch. "Fanning one out is human-paced by default (`Auto-dispatch` is off until a team switches it on)." and "Merging is human-paced until a team lets the fleet merge (`Merger app` declared on GitHub)." Part 2 changes the stated pacing posture from a rule to a default, so it needs the maintainers' answer on that point and not only a go for part 1.
- `README.md` (about `:138-148`), the section `### Why merging stays yours`. Rename it `### Who merges, and who does not`. Keep the three-speed table. Move "fanning out a fleet" and "merging" out of the row "Never accelerate" into a new row "Your choice, off by default"; keep "Approving a plan" and "deciding to release" in "Never accelerate". Replace the paragraph that begins "Merging sits in the third row" with two sentences: the merge arm merges only after a passing review on the head, inside the sprint's scope, as the Merger App; a repository that declares no Merger app on GitHub keeps merging as a person's act. Name the `plot/main` status and that a person adds it to the ruleset. Link `docs/automation-spectrum.md` with the path that resolves from the repository root. Keep the closing link "Working several branches at once".
- One changeset in `.changeset/` with `'plot': patch`. The description comes first and the `bumps:` block comes last, as in `.changeset/readme-describes-what-runs.md`; `./scripts/check-changeset-packages.sh` refuses the other order. Name the plan in a `plan:` line inside the comment block, after the description.

### Settled decisions — do not re-derive

**Do not edit any other README line.** The README slice (`docs/readme-describes-what-runs`, #3784) owns every other README line, and `README.md:25` and the Configuration link are on `main` already. Two slices touch `README.md` and the line ranges are disjoint by design. Re-read `README.md` on `origin/main` before the edit: it changed since the plan was approved (the section sat at `:140-148` at the time of this brief).

**The README section moved into this slice on purpose.** It restates the manifesto's principle, so it needs the same go as the manifesto. The plan decided this in panel round 1, 2026-11-23, with three jurors agreeing (`[question-readme-merging-section]`). One go covers both. Do not move the section back, and do not split it into a separate PR.

**Do not claim the merge arm runs everywhere, and do not say the fleet merges with no condition.** On GitHub the arm needs the `Merger app` key and holds `merger-app-missing` without it. On Bitbucket no key holds it (`docs/automation-spectrum.md`, station 8). A sentence that says "the fleet merges" with no scope (the active sprint) and no condition (`plot/review` passing on the head) is the same error in the other direction. Link the page for the conditions instead of restating them.

**Do not say the queue drives the merge.** `/plot-merge-queue` computes an order and merges nothing; the merge arm selects the lowest PR number and does not read the queue (`mergeArm` in `packages/domain/src/rules/slice-pr-next.ts`, `auto-merge.ts`). The README's old sentence "automating the landing would remove the last checkpoint" is the claim being retired, so it does not survive in a reworded form.

**The principle stays.** "Every step must be executable by a human with basic git knowledge" is the manifesto's meta-principle, and the correction keeps it. The manifesto states principles, so the change is the smallest one that makes the sentence true. Do not rewrite other sections, and do not touch the dated notes that exist.

**Out of scope:** a change of any default or behavior; a switch for deliver, the fixer, the merge arm or the release tick; the archived design and other archived stories and plans; every other plan prose.

Rules carried over from related work: absent is not false; read the exit code, not the emptiness; find a line by its text and not by its number.

### Done when

The plan's `## Acceptance` list is the specification. The lines that this branch makes true:

- `grep -n "no autonomous merger" skills/plot/MANIFESTO.md` returns only a line that starts with `>`, inside the dated note. A naive edit of the paragraph alone, with no note, returns nothing and fails the next line.
- `skills/plot/MANIFESTO.md` holds a note that starts with `> **Corrected` and the merge date of this slice, quotes the replaced sentence, and links `docs/automation-spectrum.md`.
- `grep -n "1.0.0-beta" skills/plot/MANIFESTO.md` returns nothing.
- `grep -n "Why merging stays yours" README.md` returns nothing, and `grep -n "Your choice, off by default" README.md` returns one line.
- `awk '/^### Who merges, and who does not/,/^##[^#]/' README.md | grep -c "docs/automation-spectrum.md"` returns at least 1. A link written as `docs/automation-spectrum.md` inside `skills/plot/MANIFESTO.md` fails the link check; write each link relative to the file that holds it.
- `grep -rn "no autonomous merger" README.md skills/plot-merge-queue docs/fleet-user-test.md docs/automation-spectrum.md CLAUDE.md AGENTS.md` returns nothing.
- `node --test test/reconcile/automation-spectrum.test.mjs` passes. It resolves every relative link target in `README.md` and `skills/plot/MANIFESTO.md`, with any `#anchor` removed.

Plus the repository gates: run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` key run in CI, and a failure there comes back as a correction. List no full suite, and do not run `test:e2e`. This branch edits no `.sh` file, so `scripts/check-shell-lines.sh pr` stays equal. Commit no generated bundle (`scripts/check-no-bundle-diff.sh`). A repository `AGENTS.md` mirror needs no change unless you edit `CLAUDE.md`, which this branch does not.

The plan's definition of done also holds: each stale statement of "Motivation" in these two files is either changed or named in the PR description as deliberately kept. Name any manifesto sentence you kept and say why (for example, the parts of the "Merging stays human-paced" bullet that part 2 does not touch).

### Bookkeeping

Open the PR with `../plot/scripts/plot-open-pr.sh` (`--draft` while the work moves), never `gh pr create`. When the PR exists, append `→ #<number>` to this branch's line in the plan's `## Slices` section. Push the first real commit as soon as it exists. Commit messages follow `plot: <description>`. The date in the dated note is the day the PR merges; if the PR merges on a later day than you write it, correct the date before the merge.

### Scope guard

This branch owns `skills/plot/MANIFESTO.md`, the README section `### Why merging stays yours` and one file under `.changeset/`. Other slices of the plan are merged or in flight: `docs/automation-spectrum-page` (page), `docs/readme-describes-what-runs` (#3784), `docs/stale-self-description-corrections` (#3786) and `docs/plot-config-lists-every-key`. They own the page, every other README line, `CLAUDE.md`, `AGENTS.md`, `skills/plot-merge-queue/SKILL.md`, `docs/fleet-user-test.md` and `skills/plot/scripts/plot-config.sh`. Plan #3633 (`a-guide-leads-from-install-to-the-first-autonomous-run`) links its guide from README "Start here" only; do not touch that region.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
