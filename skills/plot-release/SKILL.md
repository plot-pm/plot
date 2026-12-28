---
name: plot-release
description: Checks that the delivered plans are ready to release, then guides the release through the version, the changelog and the tag.
globs: []
license: CC0-1.0
metadata:
  author: eins78
  repo: https://github.com/plot-pm/plot
  version: 1.14.8
compatibility: Designed for Claude Code and Cursor. Requires git. Host operations (PRs, default branch) go through plot-host.sh (GitHub or Bitbucket).
---

# Plot: Cut a Release

Create a versioned release from delivered plans. This workflow can be run manually (using git and the git-host CLI), by an AI agent interpreting this skill, or via a workflow script (once available).

**Input:** `$ARGUMENTS` is optional. Can be:
- `rc` — cut a release candidate tag and generate a verification checklist
- A version number (e.g., `1.2.0`) or bump type (`major`, `minor`, `patch`) — cut the final release

`--ignore-sprint` may accompany any of these: it clears the sprint gate in step 0 and nothing else.

Examples: `/plot-release rc`, `/plot-release minor`, `/plot-release 1.2.0`, `/plot-release 2.5.2 --ignore-sprint`

<!-- keep in sync with plot/SKILL.md Setup -->
## Setup

Add a `## Plot Config` section to the adopting project's `CLAUDE.md`:

    ## Plot Config
    <!-- Optional: uncomment if using a GitHub Projects board -->
    <!-- - **Project board:** owner/number (e.g. eins78/5) -->
    - **Branch prefixes:** idea/, feature/, bug/, docs/, infra/
    - **Plan directory:** docs/plans/
    - **Active index:** docs/plans/active/
    - **Delivered index:** docs/plans/delivered/

## Model Guidance

| Steps | Min. Tier | Notes |
|-------|-----------|-------|
| 0. Sprint Gate | Small | `plot-release-gate.sh` decides; this step reads its exit code and prints its sentence. The Should-Have question needs a person, not a bigger model |
| 0. Jira Release drift | Small | `plot-sprint-release-gate.sh` and the domain rule decide; this step reads the JSON verdict and prints the matching line — reporting only, no judgement, never a refusal |
| 0b. Verification Findings | Small | Reads each Delivered feature/bug plan's `Verified:` record and `## Verification` claim lines, sorts them into refuted and unverified as `verificationOf` does, and prints both lists; no judgment, no question asked |
| 1. Determine Version | Mid | Heuristic: plan types → bump suggestion; the open-RC-round check is a mechanical `RC:` line test |
| 2A. RC Path | Small | Git tag; in-place edit of an existing checklist plus one plain item per delivered feature/bug plan it does not name, or template generation where none exists |
| 2B. Release Notes | Mid | Discovery logic, changelog collection |
| 3. Cross-check Notes | Frontier (orchestrator) + Small (subagents) | Orchestrator compares; small subagents can gather commit messages and plan changelogs in parallel. A merged spike's changeset pairs with its Design plan |
| 4-5. Hand-off, RC cleanup | Small | Template list, no-ops; step 4 prints the lines `evals/path/release-check.ts` names, where it exists; step 5's rename is a mechanical `git mv` of any `vnext-checklist.md` |
| 5b. Record the Release in the Plans | Small | The finish also books Delivered plans outside the sprint that a shipped changeset names or whose slice merges first shipped in the tag, and names the other Delivered plans it left with a reason: a slice after the tag, a squash or rebase merge with no merge subject, or a slice in another repository; read those lines back, and read `.plot/state/release-finish/v<version>.json` for the last finish's outcome and refusal reason. The release is approved on the board with a passkey (`POST /api/release-approve`); `plot-ask.mjs release-approve` refuses `person-unproven`. `release-approve` already tells the tracker for each plan it books, as part of booking it Released. This step covers what that pass missed: one `plot-deliver.sh --release` call per plan still at `State: Delivered` (or `POST /api/release` where a board runs); the script resolves the version, writes the record, and tells the plan's tracker in the same call. Mechanical read-back of each call's own outcome — exit code + `summary:` line, or `GET /api/release/<slug>` polled to a terminal state — prints one line per plan that did not release. Gate on the sweep's real footer |
| 5c. Sprint Override Record | Small | One line into `## Notes`, from facts step 0 already collected |
| 6. Summary | Small | Formatting |

> **User interaction:** Use `AskUserQuestion` (Claude Code) / `ask_question` (Cursor) for all questions, proposals, and confirmations.
>
> **No user present?** If `PLOT_UNATTENDED=1` is set, do not call the question tool — each question below declares what to do instead, and every skipped question is named in the output. See [Running unattended](../plot/docs/unattended.md).

### 0. The Sprint Gate

**Run this before anything else.** A release that has been tagged cannot be
un-cut, so the sprint's claim is checked while refusing is still cheap.

**ASK THE GATE. IT DECIDES; THIS STEP REPORTS WHAT IT SAID.**

```bash
../plot/scripts/plot-release-gate.sh [--candidate] [--ignore-sprint] [--unattended]
```

It collects the sprint's facts and asks `workflows/release.ts` for its verdict.
The rule lives there — which tiers refuse, what `disputed` counts as, whether a
`withdrawn` item gates — and this skill states none of it. **A rule restated here
is a second copy that can drift from the one that fires.**

Pass `--candidate` for `/plot-release rc`, `--ignore-sprint` when the operator
gave it, and `--unattended` under `PLOT_UNATTENDED=1`.

**Exit 0 the sprint permits the cut; exit 1 it refuses; exit 2 the facts could
not be read**, which is a broken installation and not a sprint's state.

The verdict is JSON on stdout:

```json
{"pass":false,"reason":"must-haves-open",
 "detail":"1 unfinished Must Have(s): [one-place-for-what-a-row-can-do] — not delivered (sprint the-board-tells-the-truth). Deliver them, move them to Deferred, or pass --ignore-sprint.",
 "openShoulds":["plot-board-setup"],"openCoulds":[],"withdrawn":[]}
```

#### On a refusal, stop and print the sentence

**Print `detail` whole.** It names every open Must, the sprint each came from,
whether the item is undelivered or checked-but-not-delivered, and what clears it.
A message reading *"the sprint refuses"* throws away the half a person acts on.

```
plot-release: sprint the-board-tells-the-truth targets 2.5.2 and has
              1 unfinished Must Have:
                [one-place-for-what-a-row-can-do] — Approved, not delivered
              Deliver it, move it to Deferred, or pass --ignore-sprint.
```

**Change nothing and cut nothing.** The refusal is the end of the action.

#### On a pass, report what it named

`withdrawn` lists items whose plan is `Rejected` or `Superseded`, in every tier.
They do not gate, and **naming them is the point**: a cutter reading this sees
that something the sprint promised was dropped and can open the plan to find who
dropped it and why.

```
Withdrawn from this sprint:
  [the-board-answers-while-it-scans] — must, plan withdrawn (sprint the-board-tells-the-truth)
```

`openCoulds` goes in the step 6 summary if it is non-empty. Nothing more.

#### Should Haves are the operator's question, and it is asked here

**The gate reports `openShoulds` and refuses on none of them.** There is no flag
for this tier, deliberately: a hard gate on stretch goals is one operators learn
to force past, and a flag typed reflexively has stopped being a gate. But silence
is the failure this step exists to fix — a release cut with three Should Haves
open is a decision, and a decision made without being asked is one nobody made.
**The confirmation is the record that a person looked.**

So when `openShoulds` is non-empty, **ask** — naming them — and take yes or no in
the moment:

```
Sprint the-board-tells-the-truth targets 2.5.2. All Must Haves are done.
3 Should Haves are open:
  [the-board-answers-agents] — slice 1 delivered, slice 2 open
  [plot-board-setup] — not delivered
Cut 2.5.2 anyway?
```

**Answering no cuts nothing** — stop, changing no files.

Under `PLOT_UNATTENDED=1` the prompt becomes a warning: name the open items,
state that nobody was asked, and proceed. `PLOT_UNATTENDED` answers *may I ask?*
and never *may I proceed?* — **the Must-Have gate still refuses, in both modes**,
which is the gate's own behaviour and not this skill's to soften.

#### `--ignore-sprint` is the named escape

It is passed to the gate and clears the Must-Have refusal. **It clears that and
nothing else** — not the phase guardrails, not the delivered-plan checks, not
step 5b's sweep. If you find yourself reaching for it to get past something else,
that is a different problem.

A gate with no exit is one people route around by never declaring a release at
all, which would cost the field its adoption.

**When it is used, remember the open Musts the gate named** — step 5c writes them
into the sprint file, after the tag exists. Until then no version has been
released, and a note claiming one is the same defect step 5b guards against. If
the release is abandoned between here and the tag, nothing was written and
nothing needs undoing.

#### The operator's approval is separate, and it stays

A pass is the sprint's answer and not a release. **A release is the one action
nobody can undo** — a tag is public and a published package cannot be recalled —
so the version is still named by a person, and step 4 still hands off to the
project's own release process. This gate is the refusal in front of that
approval, never a replacement for it.

#### Jira Release drift, where the tracker is Jira

**Run alongside the Must-Have gate above, same step, same cheap-to-refuse
moment.** Where a sprint names a `Release:` target and this repository's
`Tracker` is Jira, the sprint's Must-haves and the Jira Release (fixVersion)
they name can drift apart in either direction — a Must-have whose issue the
Release does not carry, or a Release issue no Must-have names.

```bash
../plot/scripts/plot-sprint-release-gate.sh
```

**This exits 3 (`externalOwner`) only when this repository's sprints are not
plot-owned at all** — the same `sprintOwner()` refusal step 0's Must-Have gate
never needed to ask about, because that gate reads the sprint file directly.
On exit 3, print the gate's stderr sentence as a note, report no drift, and
continue the release: exit 3 refuses the drift read, never the cut.
A `--ignore-sprint` cut still runs this call: the flag clears the Must-Have
refusal and nothing else, and drift reporting is not a refusal to clear.

Read the `sprints[]` entry whose `sprint` matches this release's sprint:

| `verdict` | Report |
|---|---|
| no `sprints[]` entry for this sprint | nothing — no `Release:` target, or a tracker with no Release to read |
| `checked: false, unreachable: true` | `⚠ Release <version>: <reason>` — print the gate's own `reason`; a wrong `Release:` field and an unreachable Jira are different facts the cutter acts on differently |
| `checked: true`, both lists empty, `notCompared` empty | nothing — in sync, no news to report here |
| `checked: true`, `missingFromRelease` non-empty | `⚠ <n> Must Have(s) not in Jira <version>: <issue, …>` — **this never refuses the cut**; it is drift to show the operator, the same way `openShoulds` is asked rather than gated |
| `checked: true`, `missingFromSprint` non-empty | `⚠ Jira <version> carries <n> issue(s) this sprint does not list: <key, …>` |
| `checked: true`, `notCompared` non-empty | `⚠ <n> Must Have(s) named no Jira key, not compared: <text, …>` — never refuses the cut, and never folded into `missingFromRelease`: naming no key is not evidence the Release lacks the item |

**Neither direction gates.** The brief and this gate both treat the Jira
comparison as reporting, not refusal — the Must-Have gate above is the one
thing in step 0 that can stop the cut. Drift goes into the step 6 summary
alongside `openCoulds`.

### 0b. Report Verification Findings

**Before determining a version, look at what verification found.** The plans hold the answer, not the checklist: a checkbox in `vnext-checklist.md` records a person's test, and an unchecked box says nothing about verification. For each plan at `State: Delivered` whose `Type` is `feature` or `bug`, run `../plot/scripts/plot-plan-meta.sh <plan file>` and read `delivered_raw`, `verified_raw` and `tracer`, then read the plan's `## Verification` section. These are the readings the domain's `verificationOf` takes (`packages/domain/src/rules/verification-record.ts`), and it decides the two lists:

- **Refuted plans:** `verified_raw` names `delivery <date> at <sha>` with the date of `delivered_raw`, and `## Verification` holds a `Claim-<n> refuted` line. Name each plan with each refuted claim and the issue reference its line ends with. **`/plot-reject` is the remedy** — it moves a prematurely delivered plan back to Approved. Point at it; do not run it.
- **Unverified plans:** `tracer` is true, `verified_raw` is empty, or the record is stale — its delivery date differs from `delivered_raw`, `delivered_raw` is empty, or `## Verification` holds no claim line. Name each. These are informational — nothing here blocks the release on its own; the sprint gate in step 0 already decided what blocks.
- **Neither list has entries:** print nothing extra and continue straight to step 1.

Print both lists to the person cutting the release, before step 1 runs — this is the only place either list surfaces, and a person deciding whether to proceed should see it before being asked for a version.

This step names findings; it changes no files and asks no question of its own.

### 1. Determine Version

Check for the latest git tag:

```bash
git tag --sort=-v:refname | head -1
```

If `$ARGUMENTS` is `rc`:
- Determine the target version (same rules as below — check delivered plans, suggest bump type)
- Check for existing RC tags for this version: `git tag --list "v<version>-rc.*"`
- Next RC number: if no existing RCs, use `rc.1`; otherwise increment
- Proceed to **step 2A (RC path)**

If `$ARGUMENTS` specifies a version (e.g., `1.2.0`):
- Use it directly (validate it's valid semver)
- Proceed to **step 2B (final release path)**

If `$ARGUMENTS` specifies a bump type (`major`, `minor`, `patch`):
- Calculate the new version from the latest tag
- Proceed to **step 2B (final release path)**

If `$ARGUMENTS` is empty:
- Check for an open RC round: a `docs/releases/vnext-checklist.md` or `docs/releases/v*-checklist.md` file that carries an `RC:` line. A `vnext-checklist.md` with no `RC:` line is not an open round — the verify workflow writes that file as plans deliver, before any RC exists, and it carries no version to propose
- If an open round's checklist has all items checked: propose cutting the final release for that version (read from its `RC:` line)
- If no open round: look at delivered plans since the last release to suggest a bump type:
  - Any features → suggest `minor`
  - Only bug fixes → suggest `patch`
  - Breaking changes noted in changelogs → suggest `major`
- If unable to determine bump type from plan metadata, ask the user to specify the version directly
- Propose the version and confirm with the user

> **Unattended (`PLOT_UNATTENDED=1`):**
> - Bump type **derivable** from the delivered plans' types — proceed with it. That is a reading of recorded facts, not a choice.
>   `PLOT-UNASKED: Release v<version> (<bump> from <n> delivered plans)? — default — proceeding`
> - Bump type **not derivable** — stop. There is no safe default for a version number, and guessing one tags a repo permanently.
>   `PLOT-UNASKED: What version should this release be? — stopped — plan types were inconclusive; nothing tagged`

> **Smaller models:** Skip the automatic bump type suggestion. Instead, list the delivered plans with their types and ask the user: "What version should this release be? (major/minor/patch or exact version)" Let the human decide.

### 2A. RC Path — Cut Release Candidate

**Tag the RC:**

```bash
git tag -a v<version>-rc.<n> -m "Release candidate v<version>-rc.<n>"
git push origin v<version>-rc.<n>
```

**Generate or carry forward the verification checklist:**

**Where `docs/releases/vnext-checklist.md` already exists** (the verify workflow writes it as plans deliver, one item per verified plan — see the fleet's verify docs), this RC round does not regenerate it from scratch. It edits the existing file **in place**: add the `RC:` tag line and the version heading, and keep every item the verify workflow already wrote, and the `## Refuted` section where one exists, exactly as recorded.

**Then complete the file from the delivered plans.** The verify workflow writes an item only for a plan whose verification run recorded, so a plan with no run — `Auto-verify` off, a tracer plan, a failed or halted run, a plan delivered after the file's `RC:` line — has no item. Collect the delivered plans since the last release tag as the fallback below does. For each delivered feature or bug plan whose slug no item in the file names, add `- [ ] <slug> — <changelog summary>` under `## Verification`, with no verification tail. Where the file has no `## Automated Tests` or `## Sign-off` section, add it as the template below shows, with the sign-off lines empty.

```markdown
# Release Checklist — v<version>

RC: v<version>-rc.<n> (YYYY-MM-DD)

## Verification
...
```

(the `...` is the file's own existing body, untouched)

**Only where no `vnext-checklist.md` exists** does this step fall back to generating one from scratch — today's behavior, for a project that has not wired up verify-time checklist writing: collect all delivered plans since the last release (via `docs/plans/delivered/` — check the Delivered date in each plan's Status section against the last release tag date). For each delivered feature or bug plan, extract the `## Changelog` section and create a checklist item. If a plan has a `Sprint: <name>` field, include the sprint name alongside the checklist item for context. Whether the sprint blocks the release is decided in step 0, from its `Release:` field — not here.

```bash
mkdir -p docs/releases
```

Write `docs/releases/vnext-checklist.md`:

```markdown
# Release Checklist — v<version>

RC: v<version>-rc.<n> (YYYY-MM-DD)

## Verification

- [ ] <feature/bug slug> — <changelog summary>
- [ ] <feature/bug slug> — <changelog summary>

## Automated Tests

- [ ] CI passes on RC tag

## Sign-off

- [ ] All items verified by: ___
- [ ] Final release approved by: ___
```

> **Unattended (`PLOT_UNATTENDED=1`):** the RC tag and checklist are mechanical — cut them. But **never fill a sign-off line**, and never treat an unsigned checklist as passed. Those two blanks are the record of a person taking responsibility; an agent writing into them forges it.
> `PLOT-UNASKED: Who verified / approved this release? — refused — sign-off is a person's to give; the lines are left blank`

```bash
git add docs/releases/vnext-checklist.md
git commit -m "release: v<version>-rc.<n> checklist"
node ../plot/scripts/board/plot-state-cut.mjs --land
```

`plot-state-cut.mjs --land` merges the default branch into HEAD and pushes the record at the default branch through `plot-push-main.sh`, which takes the push lock and pushes as the `Writer app` on a GitHub origin where one is declared. Where `State branch` is declared in `## Plot Config`, it also merges the state ref and pushes the record at the state ref instead. This commit is made on a default-branch checkout; `--land` refuses with exit 1 where HEAD is on any other branch. A non-zero exit means nothing landed, and the reason is on stderr.

**Summary (RC):**
- RC tag: `v<version>-rc.<n>`
- Checklist: `docs/releases/vnext-checklist.md`
- Plans included: list of slugs
- Progress: `[ ] Draft > [ ] Approved > [x] Delivered > [*] Released (RC)`
- Suggested next actions:
  1. Test against the checklist items
  2. If bugs found: fix via `bug/` branches, merge, then `/plot-release rc` for next RC
  3. When all items pass: `/plot-release` to cut the final release

### 2B. Final Release Path — Generate Release Notes

Check for project-specific release note tooling, then either run it or fall back to manual collection.

**Discover tooling** — check in this order:

1. **Changesets:** Does `.changeset/config.json` exist? If so, the project uses `@changesets/cli`.
2. **Project rules:** Read `CLAUDE.md` and `AGENTS.md` for release note instructions (e.g., custom scripts, specific commands).
3. **Custom scripts:** Check `package.json` for release-related scripts (e.g., `release`, `version`, `changelog`).

**If tooling is found:** remind the user to run it (e.g., `pnpm exec changeset version` for changesets). Do not run release tooling automatically — the user controls when and how versions are bumped. Then proceed to step 3 (cross-check).

**If no tooling is found:** collect changelog entries from delivered plans and present them to the user:

```bash
# Get the date of the last release tag (exclude RC tags)
LAST_TAG=$(git tag --sort=-v:refname | grep -v '\-rc\.' | head -1)
if [ -n "$LAST_TAG" ]; then
  LAST_RELEASE_DATE=$(git log -1 --format=%ai "$LAST_TAG" | cut -d' ' -f1)
else
  LAST_RELEASE_DATE="1970-01-01"
fi

# Find delivered plans newer than the last release
ls docs/plans/delivered/ 2>/dev/null
```

For each delivered plan since the last release:
1. Read the `## Changelog` section
2. Read the `## Status` section for the **Type** (feature/bug/docs/infra)
3. Collect the changelog entries

Only include feature and bug plans in the release notes (docs/infra are live when merged — they don't need release).

Present the collected entries to the user and suggest they add them to `CHANGELOG.md`. Do not write to `CHANGELOG.md` directly.

### 3. Cross-check Release Notes

> **Model tiers for this step:**
> - **Frontier (e.g., Opus):** Full cross-check — compare changelog entries against delivered plans and commit messages. Can delegate data gathering (reading plans, collecting commit messages) to small subagents. Flag significant gaps (missing features, phantom entries). Don't nitpick wording.
> - **Mid (e.g., Sonnet):** Compare changelog entry count against delivered plan count. Can delegate plan reading to small subagents. Flag obvious mismatches (plan with no corresponding entry, entry with no corresponding plan). Skip semantic content comparison.
> - **Small (e.g., Haiku):** Skip gap detection. Present the generated release notes and ask: "Do these release notes look complete?" Human review is the final gate.

Whether generated by tooling or manually constructed, compare the changelog against the actual work:

1. Collect the list of delivered plans and commit messages since the last tag
2. Compare against the generated changelog entries
3. **Only flag significant gaps or errors** — e.g., a delivered feature completely missing from the changelog, or a changelog entry that doesn't match any actual work
4. Don't nitpick wording or minor omissions — offer improvements only if there are clear, meaningful gaps
5. If gaps are found, show them to the user and ask whether to fix before proceeding

**A merged spike's changeset is *a spike of a Design plan*, not an orphan.** A Design plan that records `Spike approved:` has one spike branch, and that branch's PR carries a changeset like any slice. The plan is still in Design when a release is cut in that window, so it has no delivered record. Pair the changeset with that plan and list it as *a spike of a Design plan*. Do not flag it as a changeset with no corresponding delivered plan.

**A changeset that names its plan is read, not matched.** A changeset body may carry a `plan:` line beside its `bumps:` block:

```markdown
The description, which is what the changelog publishes.

<!--
plan: docs/plans/2026-09-06-a-changeset-names-its-plan.md
bumps:
  skills:
    plot: patch
-->
```

Where that line is present, the changeset's plan is a **lookup** — pair them directly and spend no judgement on it. Where it is absent, match semantically as above. Both paths run in one release: the link is a fast path over the same cross-check, never a replacement for it.

**The link is optional and its absence is not a finding.** A changeset written by hand, or by a contributor working without a plan, is valid without one — do not report a missing `plan:` line as a gap.

**Never suggest moving the `plan:` line above the description.** Changesets publishes the first non-empty line after the frontmatter, so a reference written first becomes the release note: the failure that printed a bare comment marker as the whole description in 19 of 169 published entries. `check-changeset-packages.sh` refuses it.

> **Unattended (`PLOT_UNATTENDED=1`):** proceed with the notes as generated, and list every gap found in the output — the gaps are the finding, and a person reads them after the fact.
> `PLOT-UNASKED: Fix <n> changelog gaps before proceeding? — default — proceeded; the <n> gaps are listed above`

This cross-check is the primary value of `/plot-release` — verifying that release notes accurately reflect delivered work.

### 4. Hand-off to Project Release Process

The remaining mechanics — updating `CHANGELOG.md`, bumping the version, tagging, pushing — belong to **the project's own release process**, not to `plot-release`. Plot's job ended with the cross-check in step 3.

**Plot's own repository holds a path eval check.** Where `evals/path/release-check.ts` exists, run `node evals/path/release-check.ts` before the hand-off. It names each path skill whose `SKILL.md` changed after that skill's baseline row set in `evals/path-results.md`, the newest row set that measured one of the skill's cases, and prints nothing when none changed. Print each line it names, and tell the operator to run `node evals/path/record.ts` and commit its row set. The check holds nothing: no release reads a rate. The manual path measurement stays, once per minor release. `RELEASING.md` § Pipeline holds the full rule.

Different projects release differently: some use changesets (`pnpm exec changeset version` + a "Version Packages" PR), some run a CI release workflow triggered by a tag, some do it manually. `plot-release` is a participant in that flow, not the driver.

For reference — if the project has no release tooling and the user asks for the manual sequence, it typically looks like:

1. Update `CHANGELOG.md` with the entries collected in step 2B
2. Bump version (e.g. `pnpm version <version> --no-git-tag-version`)
3. Commit: `git commit -am "release: v<version>"`
4. Tag: `git tag -a v<version> -m "Release v<version>"`
5. Push: `git push origin main && git push origin v<version>`

Do **not** execute these on the user's behalf. Point them at their release tooling (or the list above if there is none) and stop.

### 5. Clean Up RC Artifacts

If RC tags exist for this version, they remain in git history (don't delete them — they're part of the release record).

**Rename the checklist at every final release.** Where `docs/releases/vnext-checklist.md` exists, its items name the plans this release ships, whether or not an RC round opened it. Rename it with `git mv` to `docs/releases/v<version>-checklist.md`, change a `# Release Checklist` title to `# Release Checklist — v<version>`, and commit, so it stays as documentation of what was verified. A bare file that stayed in place would carry this version's plans into the next RC. The next verify run starts a new `vnext-checklist.md`. A plan the renamed file names that this release does not ship — delivered after the tag, so step 5b leaves it at Delivered — gets its item again from the next `/plot-release rc` (step 2A completes the file from the delivered plans).

### 5b. Record the Release in the Plans

The release exists; the plans it shipped do not know it. Until this step, no
plan in this repo's history had ever reached `State: Released` — not once across
sixteen versioned releases — because step 4 hands off to the project's release
process and nothing came back afterwards.

**The release is approved on the board with a passkey.** The board's *Approve release with passkey* button (opened at `http://localhost:<port>`) asks Touch ID, and `plot-ask.mjs release-approve` carries no assertion, so it refuses `person-unproven`. Register the passkey once with *Register passkey*; the panel shows the credential id and time, and the action receipt records the id.

**`release-approve` already runs this for every plan it books.** It books the
sprint's scope plans and any Delivered plan outside the sprint that a changeset
shipped under the tag names on its `plan:` line. It also books every Delivered plan whose slices first shipped in the tag: each slice's `→ #N` PR has a merge commit on the default branch or on an `origin/sprint/*` branch whose subject is the host's merge subject for that PR, and the tag is the first release tag that contains every such merge. That reading uses local git only and makes no host call. Its first note names every booked plan with its source: `sprint`, `sprint, unproven by the tag`, `changeset` or `tag`. It names every other Delivered
plan outside the sprint and every named plan it skipped (not Delivered, or no
file), and prints `shipped-unread` where it could not read the release merge's
changesets and `range-unread` where it could not read the slice merges. The note `in the tag and not booked` names each plan the tag touched and left, with its reason:

- `slice-after-tag`: a slice merged after the tag, so the next release books the plan.
- `no-merge-subject`: a slice has no `→ #N` PR, or its PR was squash- or rebase-merged and left no merge subject.
- `slice-foreign`: a slice shipped in another repository.
- `not-delivered` or `already-released`: the plan's state excludes it.

Run `plot-deliver.sh --release` for a plan it named and you accept.

**A Delivered sprint plan books only from its tag.** The finish reads the same slice merges for each Delivered sprint plan with no `Released:` record. A plan whose every slice first shipped in the tag books with the source `sprint`. A plan with a slice after the tag, or with no slice in the tag, is not booked: the note `in the sprint and not in the tag: <slug> (<reason>)` names it with `slice-after-tag` or `outside`, and the next release's finish books it from its own tag. A plan with no merge subject, a slice in another repository, or no slice that is not deferred books on sprint membership with the source `sprint, unproven by the tag`. A sprint plan with no reading, and every sprint plan where the slice merges could not be read, books on membership.

**An unfinished sprint plan does not stop the booking.** A sprint plan with no file, or in a phase other than `delivered`, `released`, `superseded` or `rejected`, is unfinished. The finish books the Delivered plans and names each unfinished one in the note `not booked, unfinished in sprint <slug>: <slug> (<tier>, phase <phase>)`. The same note names each unticked item with no plan, of every tier, as `[<text>] (<tier>, no plan, unticked)`. It closes the release's open sprint unless a Must plan of that sprint is unfinished or a Must item with no plan is unticked; a Should or a Could does not hold it, a ticked item does not hold it, and a superseded or rejected Must does not hold it. A held sprint stays open with the note `sprint <slug> left open: <n> Must item(s) unfinished: <names>; close it with /plot-sprint close`, where `<n>` counts plans and items and `<names>` lists each plan's slug and each item as `[<text>]`. No later finish closes it, so close it with `/plot-sprint close` once its Musts are decided. Where nothing remains to book and the sprint is held, the finish answers `already-released` and names each unfinished Must plan as `<slug> (phase <phase>)` and each unticked Must item as `[<text>] (no plan, unticked)`.

**The board shows what the finish left.** After a click on *Book as Released*, the board prints the booked plans followed by the finish's notes, or, for `already-released`, the finish's detail with the unfinished Musts. The board's Release view names `sprint <slug> held open` on the unbooked release where unfinished Must plans hold the release's open sprint. Where no plan is owed and the sprint is held, *Book as Released* is disabled with the reason `sprint <slug> held open by unfinished Must: <slugs>; close it with /plot-sprint close`.

The sprint booking pass tells the plan's tracker as part of booking it Released, the same
`plot-issue-status.sh` / `plot-plan-state.sh --phase released` pair this step
runs by hand below. This step is the repair path: a plan still sitting at
`State: Delivered` after a release went out is one `release-approve` missed —
`plot-deliver.sh --release <version> <slug>` writes that one plan's record and
tells its tracker, without re-running the whole booking pass.

**Each finish leaves a record of its outcome.** `release-approve` and `release-finish` write `.plot/state/release-finish/v<version>.json` under the state home on this machine: the outcome (`booked`, `refused` or `already-released`), the refusal's reason, the booked slugs, the notes of a `booked` or `already-released` finish, and the closed sprint. A later finish of the same version replaces it. The board's Release view shows `last finish: <reason>` on the unbooked release after a refused finish. Read that file first when a release still owes plans: it names why the last finish refused. It decides nothing; the plans' `State:` lines remain the answer to what is owed.

**Only run this once the tag exists.** A plan marked before the tag is cut
claims a version nobody released. Verify with `git tag --list v<version>` before
writing anything.

For each plan currently at `State: Delivered`:

1. **Skip docs/infra plans.** `/plot-deliver` already told their authors they are
   live on merge; marking them Released contradicts a message Plot itself sends.
2. **Call the controller, through its script. Do not do this by hand:**

   ```bash
   ../plot/scripts/plot-deliver.sh --release <version> <slug>
   ```

   Where a board is running, `POST /api/release {"slug":"<slug>","version":"<version>"}`
   does the same thing — this is the route this step calls directly; there is
   no board button wired to it.

   This performs steps 2-4 below as one write: it reads the plan's last `→ #N`
   annotation, asks `plot-host.sh pr-state <N>` for its merge commit, resolves
   the FIRST `vX.Y.Z` tag (by version, never by `git tag --contains`'s
   unordered listing) that contains it, and writes `State: Released` and
   `Released: <tag date>, <version>` together with its own receipt.
   `plot-state-gate.sh` clears on that receipt now — `setPlanPhase` existing was
   this gap's blocker, and it does, through the `release` verb in
   `transitions/plan.ts`. The escape this step used to reach for
   (`plot-state-receipt.sh --unowned`) is no longer needed for this write.

   **It also tells the plan's tracker — no separate step runs this by hand.**
   Once the record lands, the same call runs `plot-issue-status.sh` and then
   `plot-plan-state.sh --phase released` against the issues the released plan
   names, skipping any issue another still-unfinished plan also names (that
   issue stays open — it closes only when the LAST plan naming it releases).
   A write that fails is reported and never undoes or repeats the release
   record. The summary line's `tracker=<outcome>` vocabulary is unchanged;
   a second line, `summary: issues closed=<N> left-open=<M> (<reason>=<count> …)`,
   reports the per-issue outcome. A released plan whose own issues cannot be
   read writes no tracker: the call prints `tracker: skipped — could not read
   the released plan's issues`, runs neither script for that plan, and counts
   it once as `unreadable`.

3. **Read back what the call actually did — a call sent is not a plan
   released.** A sweep over many plans issues one call per plan and moves on;
   what tells the operator whether each one worked is the call's own outcome,
   never the count of calls sent. The two call shapes report it differently:

   - **No board:** `plot-deliver.sh --release` runs in the foreground and returns when the plan is done. Read its exit code first, then its output. Exit 0 prints two footer lines: `summary: phase=<…> record=<…> index=skipped sprint=none push=<…> tracker=<outcome>` and `summary: issues closed=<N> left-open=<M> (<reason>=<count> …)`. Exit 1 means the plan was left alone or the release did not reach the default branch. A refusal prints `plot-deliver: <reason>` on stderr and no `summary:` line. A push that every retry lost prints `plot-deliver: the release is committed on '<booking branch>' but could not reach <default branch>.` on stderr and `summary: … push=rejected tracker=skipped` on stdout. Exit 2 means the launcher found no bundle and prints `plot-deliver: cannot find <bundle> — …` on stderr.
   - **A board is running:** read the POST's own HTTP status first. Poll `GET /api/release/<slug>` only after a `202`; every other status means no run started for this call.

     | POST status | Body | What it means |
     |-------------|------|---------------|
     | `202` | `{slug, version, log}` | The route started the release script. Poll the GET below. |
     | `400` | `{error}` | The body is not JSON, the slug is not a plan slug, or the version is not a version such as `1.2.3` or `v1.2.3`. Nothing started. |
     | `403` | `{error}` or `{ok:false, slug, reason, detail}` | The request is cross-origin (`error`), or the board refused a passkey proof the body carried (`reason` and `detail` name the failed check). Nothing started. |
     | `409` | `{ok:false, slug, reason:"already-running", detail}` | A release of this slug is still running. `detail` reads ``a release for `<slug>` is already running — wait for it to finish; see <log>``. Nothing started; poll the GET for the run that holds the slug. |
     | `500` | `{error}` | The board cannot open the run's log (`cannot open <log>: …`). Nothing started. |

     After a `202`, poll `GET /api/release/<slug>` every 5 seconds for at most 10 minutes. The GET answers `{state, message, log}`, the same idiom the board's approve card polls against `GET /api/approve/<slug>`:

     | GET `state` | What it means |
     |-------------|---------------|
     | `running` | The release script still runs. Poll again. |
     | `done` | The script exited 0. The plan released. |
     | `failed` | The script exited non-zero, or ended while no board observed it. `message` is the last three non-empty lines of the run's log, cut to its last 400 characters, or ``the release command exited <code>`` where the log is empty. A run that ended while no board observed it reads ``the release command ended while no board observed it, so no exit code was recorded — see <log>``. |
     | `unknown` | The board finds neither the run's log nor its state file. Report it as a failure, naming the `log` path, and do not keep waiting: no run the board can read exists for this slug. |

     Where 10 minutes pass and the GET still reads `running`, stop polling and report the plan as not released, with the text `still running after 10 minutes — see <log>`. Do not send a second POST for that slug: it answers `409 already-running` while the first run lives.

   **Print one line per plan that did NOT release, carrying that plan's own message — never a bare count.** A sweep where 3 of 53 plans failed names those 3 slugs and what each one said: the POST's `error` or `detail` where no run started, and the GET's `message` where a run ended `failed`:

   ```
   Not released:
     some-plan     plot-deliver: plan 'some-plan' names no '→ #N' annotation on a slice that was not deferred — the version cannot be resolved from a merge commit that does not exist.
     other-plan    409 already-running: a release for `other-plan` is already running — wait for it to finish; see <log>
     third-plan    the release command ended while no board observed it, so no exit code was recorded — see <log>
   ```

   **Back-to-back `POST /api/release` calls across a sweep are safe.** Each slug has its own log and its own state file, so one plan's run never truncates another plan's record. Within one slug, `handleRelease` checks the `already-running` guard before it removes the state file and truncates the log: a second POST for a slug that still runs answers `409` and leaves the first run's log and state as they were. A sweep can therefore send the next plan's call before the previous one has answered.

4. **Four refusals, each on stderr, and each a repair rather than a guess:**
   no `→ #N` annotation or no merge commit (the PR never merged, or the host
   gave no answer — nothing was written, annotate or verify and re-run); no tag
   at all contains the commit (cut the release that ships it first); a tag
   exists but does not contain the commit (the version named did not ship this
   plan); the first tag that DOES contain it is a different version (this plan
   shipped earlier than the version named — release it as THAT tag instead).
   **A refusal is reported and the plan is left alone** — report it as
   unresolvable rather than guessing a version nobody re-checks.
5. **The symlink does not move.** `delivered/` means "no longer active", not
   "phase is exactly Delivered" — unlike `/plot-deliver`, this step moves
   nothing, and the script does not touch it either.

**Idempotent:** a plan already at Released with a record for this version is a
no-op — same exit 0, no new commit. Re-running after a partial failure
converges, the same property `/plot-approve` documents for its own script.

The script commits and pushes on the default branch itself, through the same
disposable-branch mechanic `/plot-approve` uses (including its
branch-protection fallback) — there is nothing left for this step to commit by
hand.

**Then the gate.** This is a multi-file write followed by a push, the shape that
half-lands — and worse than delivery's, because it touches N plans, so a partial
write leaves some released and some not with nothing to say which. Run the sweep
and show its **real output**:

```bash
../plot/scripts/plot-reconcile-scan.sh 2>/dev/null | tail -1
```

`unreleased_delivered=0` clears the gate. Any other number is a hard stop: show
section 6's findings and fix them before proceeding.

**Report what you did NOT mark, with the reason.** A silently skipped plan looks
identical to a plan with nothing to do — precisely the confusion that hid this
for sixteen releases:

```
Released as v2.3.0:
  fleet-agent-view          docs/plans/2026-08-15-fleet-agent-view.md
Not marked:
  some-docs-plan            docs plan — live when merged
  older-plan                unresolvable: no PR annotation
summary: … unreleased_delivered=0 …
```

#### 5c. Record a Sprint Override

If step 0 was cleared with `--ignore-sprint`, **now** write the line it held
into the sprint file's `## Notes` — the tag exists, so the version is finally a
fact rather than an intention. Format and placement are in step 0.

Nothing to write if `--ignore-sprint` was not used, or if no sprint declared a
`Release:`. Idempotent: a note already present for this version is left alone.

### 6. Summary

**Orient, don't enumerate** (Manifesto Principle 11): open the summary
with where the work now stands, what falls out next, and why — the
mechanical details follow.

Print:
- Version: `v<version>`
- Plans included:
  - `<slug>` — <type>
  - `<slug>` — <type>
- Cross-check result: complete / gaps found
- Sprint gate: passed / not applicable / **cleared with `--ignore-sprint`**, and
  for the last, the Must Haves that were open and the sprint note written
- Withdrawn from the sprint: each item whose plan is Rejected or Superseded,
  with its tier — a promise the sprint dropped is a fact this release made, and
  the summary is where the cutter reads it
- Jira Release drift (where the tracker is Jira and a verdict was `checked`):
  Must-haves not in the Jira Release, and Jira Release issues the sprint does
  not list — reported, never a reason the cut was refused
- Plans marked Released: `<slug>` → `<version>` for each, and every plan **not**
  marked with its reason (docs/infra, or unresolvable)
- Tracker: each marked plan's `tracker=` value from step 5b, with the `<issue>` lines of any `failed` write
- Release-recorded gate: paste the sweep's actual `summary:` footer from step 5b
  — the objective artifact, not the word "verified"
- RC iterations: <count> (if any)
- Progress: `[ ] Draft > [ ] Approved > [ ] Delivered > [x] Released`
- Plot verification complete — hand off to the project's release process (changesets, CI, or manual) for version bump, tag, and push.
- Suggested next actions:
  1. Run the project's release tooling (or the manual sequence from step 4 if none exists)
  2. Run `/plot` to verify clean state
  3. Start next cycle: `/plot-idea` or `/plot-sprint`
