## Implementation brief — plots-documents-describe-the-automation-that-runs (wave 2: README)

- **Plan (canonical):** docs/plans/2026-11-21-plots-documents-describe-the-automation-that-runs.md on main
- **Approved:** 2026-11-29, jwloka, plan-PR #3631 merged
- **Branch:** `docs/readme-describes-what-runs` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** the repository's `plot/review` status on the PR head

This branch waits on `docs/automation-spectrum-page`, which is on `main` (PR #3783): `docs/automation-spectrum.md` exists, so every link below resolves. The slices of plan #3633 that link the README wait on this branch.

### What to build

Four documents say that a person must merge or that Plot never merges. Since 2.30.0 (#2961) fleetd merges one passed slice PR per pass, and since 2.31.0 (#3085) it merges as the Merger App. On 2026-11-21, `app/plot-merger` is the merger of 341 of the newest 400 merged pull requests of this repository. A reader who trusts the four documents learns the opposite of what runs. This branch corrects them, and each replacement says what runs and links `docs/automation-spectrum.md`. Read each line again at your base before you edit: the line numbers below are from `55a461c43`, and you find each line by its text.

Edit these places and no others:

- `README.md:25`: a slice merges only when its PR carries a passing `plot/review` on its current head. A team chooses who lands it, a person or the fleet inside the active sprint's scope. Add that GitHub refuses a merge into a red main, a person's merge included, where the repository's ruleset requires the `plot/main` status that fleetd writes (#3695).
- `README.md:79`: "agents work; you or the fleet land what comes back".
- `README.md:114`: append "unless you switch on `Auto-dispatch`, which is off by default". The sentence describes `/plot-dispatch`, which stays a command.
- `README.md:156` (section "Configuration"): add "The keys that switch automation on are listed with their defaults in `docs/automation-spectrum.md`." This is the link the plan assigns to this slice. Plan #3633 links its guide from "Start here" only.
- `README.md:166` and `:168`: the `CI` row of the table reads `github-actions`, `jenkins`, and its third cell no longer says "jenkins included … reaches nothing". Replace the paragraph `**CI: jenkins has no connector yet.**` with one sentence: "`CI: jenkins` reads builds through the Jenkins client, in process in fleetd and through `jen` in the shell scripts; `Jenkins instance` names the instance." `buildFor` routes `jenkins` to `buildJenkins` (`packages/domain/src/adapters/build/build-resolve.ts:45-46`). Check the claim about `jen` and the key `Jenkins instance` against the source before you write it.
- `skills/plot-merge-queue/SKILL.md:26`: keep "It merges nothing". Replace "The human still merges" with: a person merges from the list, or the fleet's merge arm does; it merges one pull request per pass, the lowest number first, pinned to the head, and waits for the default branch to settle between merges; it does not read this queue. Add that where the ruleset requires `plot/main`, GitHub refuses either merge while main is red. `:84-85` becomes "Report the order and stop. This command never merges."
- `skills/plot/intro-to-using-plot.md:179`: "It does not merge anything. You merge in the order it gives, re-running it after each merge, or you let fleetd merge (see `docs/automation-spectrum.md`)." Use the relative path that resolves from that file.
- `docs/fleet-user-test.md`: a banner under the title: "This protocol is dated 2026-08-14. Since then `/plot-pulse` took the report that `/plot-fleet` gave, `## Branches` became `## Slices`, and the plugin ships the fleet. Treat the commands in section 0 as the manual route, and read `docs/automation-spectrum.md` for what runs by itself." The row "No merge automation" becomes "No merge by a worker | Workers open a pull request and stop; the merge is a person's, or fleetd's merge arm (`docs/automation-spectrum.md`)". The rest of the file stays, including its other stale lines.
- One changeset in `.changeset/`: `plot-merge-queue: patch` and `plot: patch`. The description comes first and the `bumps:` block comes last, as in `.changeset/config-comments-match-the-code.md`. `./scripts/check-changeset-packages.sh` refuses the other order.

### Settled decisions — do not re-derive

**Do not edit `README.md:138-148`, the section "Why merging stays yours".** It states the principle "merging stays yours" and restates the manifesto, so it needs the same recorded go from both maintainers as the manifesto. The plan moved it into the slice `docs/manifesto-names-the-merge-arm` (`[question-readme-merging-section]`, panel round 1, 2026-11-23, three jurors agree). One go covers both. This branch starts free of that go because it leaves the section alone. Do not touch the heading, the three-speed table or the row "Never accelerate". `grep -n "Why merging stays yours" README.md` still returns one line after this branch, and that is correct.

**Do not edit `skills/plot/MANIFESTO.md`.** The same slice owns it.

**Keep "It merges nothing" in the merge-queue skill.** The queue computes an order and merges nothing; the fleet's merge arm does not read the queue. A rewrite that says the queue drives the merge is wrong. Measured against the source: `mergeArm` (`packages/domain/src/rules/slice-pr-next.ts`) and `auto-merge.ts` select the lowest PR number, and none of them reads `plot-merge-queue`.

**Do not claim the merge arm runs everywhere.** On GitHub it needs the `Merger app` key and holds `merger-app-missing` without it; on Bitbucket no key holds it (`docs/automation-spectrum.md`, station 8). A sentence that says "the fleet merges" with no scope (the active sprint) and no condition (`plot/review` passing on the head) is the same error in the other direction. Link the page for the conditions instead of restating them.

**Change no default and add no switch.** The plan's out-of-scope list holds: no behavior change, and no switch for deliver, the fixer, the merge arm or the release tick.

**Leave the stale lines of `docs/fleet-user-test.md` that the plan keeps** (`:7` "134 unit tests", `:19`, `:96-99`, `:127`). The banner covers them. A rewrite of the file is out of scope (`[question-fleet-user-test-retire]`).

Rules carried over from related work: absent is not false; read the exit code, not the emptiness; find a line by its text and not by its number.

### Done when

The plan's `## Acceptance` list is the specification. The lines that this branch makes true:

- `grep -rn "no autonomous merger" README.md skills/plot-merge-queue docs/fleet-user-test.md` returns nothing.
- `grep -n "The human still merges\|Merge authority stays with the human" skills/plot-merge-queue/SKILL.md docs/fleet-user-test.md` returns nothing. A naive edit of `:26` alone passes the first half and leaves `:84-85`; the grep catches it.
- `grep -n "no connector yet" README.md` returns nothing.
- `awk '/^## Configuration/,/^## Skills/' README.md | grep -c "docs/automation-spectrum.md"` returns at least 1.
- `docs/fleet-user-test.md` opens with a banner that names the date 2026-08-14 and links `docs/automation-spectrum.md`.
- `node --test test/reconcile/automation-spectrum.test.mjs` passes. It resolves every relative link target in `README.md`, `docs/fleet-user-test.md` and the other files the plan names, so a link written as `docs/automation-spectrum.md` inside `skills/` fails it. Write each link relative to the file that holds it.

Plus the repository gates: run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` key run in CI, and a failure there comes back as a correction. List no full suite, and do not run `test:e2e`. `scripts/check-shell-lines.sh pr` refuses growth of shell under `skills/`; this branch edits no `.sh` file, so it stays equal. `scripts/check-no-bundle-diff.sh` refuses a generated bundle in the diff; run no `pnpm build:board` commit.

Per the plan's definition of done, each stale statement of "Motivation" in these four files is either changed or named in the PR description as deliberately kept. Name `README.md:138-148`, `MANIFESTO.md` and the kept lines of `docs/fleet-user-test.md` there.

### Bookkeeping

Open the PR with `../plot/scripts/plot-open-pr.sh` (`--draft` while the work moves), never `gh pr create`. When the PR exists, append `→ #<number>` to this branch's line in the plan's `## Slices` section. Push the first real commit as soon as it exists. Commit messages follow `plot: <description>` for cross-cutting changes.

### Scope guard

This branch owns `README.md` (every line except `:138-148`), `skills/plot-merge-queue/SKILL.md`, `skills/plot/intro-to-using-plot.md`, `docs/fleet-user-test.md` and one new file in `.changeset/`.

Other slices of the plan hold the rest: `docs/stale-self-description-corrections` owns `CLAUDE.md`, `AGENTS.md`, `skills/plot/README.md` and `skills/plot/docs/quickstart.md` (it waits on `infra/root-entries-are-allow-listed`). `docs/plot-config-lists-every-key` owns `skills/plot/scripts/plot-config.sh` (it waits on `docs/config-comments-match-the-code`). `docs/manifesto-names-the-merge-arm` owns `skills/plot/MANIFESTO.md` and `README.md:138-148`. The only shared file is `README.md`, and the line ranges above are disjoint. Plan #3633 edits the README section "Start here" and waits on this branch.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
