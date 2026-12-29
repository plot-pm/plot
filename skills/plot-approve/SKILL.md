---
name: plot-approve
description: Records the approval of a plan through its declared review channel. It merges the plan pull request, records an approval given in the session, or counts a ballot. Then it stops.
globs: []
license: CC0-1.0
metadata:
  author: eins78
  repo: https://github.com/plot-pm/plot
  version: 2.12.3
compatibility: Designed for Claude Code and Cursor. Requires git. Host operations go through plot-host.sh (GitHub or Bitbucket).
---

# Plot: Approve Plan

Record a plan's approval — and only that. Approval makes a plan *ready*;
starting the work is `/plot-implement`'s job (Manifesto: approval and
implementation start are two events). This command ends with the plan in
phase Approved, a transition record in the file, and an offer to chain
into `/plot-implement` for the fast-paced case.

**Input:** `$ARGUMENTS` is the `<slug>` of an existing plan, and optionally `--spike` and `--branch <integration-branch>` (step 3).

Example: `/plot-approve sse-backpressure`, or `/plot-approve sse-backpressure --spike` to approve the spike of a Design plan alone (step 3c).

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
| 1. Parse Input | Small | Slug lookup via helper scripts |
| 2. Determine Review State | Small | plot-plan-meta.sh reports the channel |
| 2b. Suggest Tracer Bullet | Mid | Heuristic evaluation of plan design. For a Design plan, read the spike annotation instead and name the fix of a `spike-unmerged` or `slices-unpushed` refusal |
| 3. Effect and Record (`pr`) | Small | One call to `plot-approve-command.mjs` in a person's session (`plot-approve.sh` under `PLOT_UNATTENDED=1`); read back its summary |
| 3. `Review: in-session` | Small | One call: `plot-approve-command.mjs --who <handle>`; read back its summary |
| 3b. Record by hand (`ballot` only) | Mid | The tally, then the same records without a script |
| 3c. Spike approval (`--spike`) | Small | One call: `plot-approve-command.mjs --spike --who <handle> <slug>`; read back its summary. Stop if a spike approval was asked for and the call has no `--spike` |
| 4. Summary | Small | Orientation template |

**What this skill judges and what the script collects.** Manifesto
Principle 3: scripts collect and report, skills interpret and adapt.
Under `Review: pr` every mechanical step — merging, flipping the phase,
filling `Approved:`, clearing the holds, the sprint annotation, the
push — belongs to `../plot/scripts/plot-approve.sh`, and this skill
calls it rather than re-describing it. What stays here is what needs a
reader: whether a draft is *ready*, the in-session walkthrough, the
ballot tally, the two ceremony questions on a pre-Plot-2 plan, and the
tracer-bullet suggestion.

The same script is the board's `Approve` button. One implementation of
the mechanics, two entrances — without that, a project declaring an
`Approve command` would get a second path to the same outcome, free to
drift.

> **User interaction:** Use `AskUserQuestion` (Claude Code) / `ask_question` (Cursor) for all questions, proposals, and confirmations.
>
> **No user present?** If `PLOT_UNATTENDED=1` is set, do not call the question tool — each question below declares what to do instead, and every skipped question is named in the output. See [Running unattended](../plot/docs/unattended.md).

### 1. Parse Input

If `$ARGUMENTS` is empty or missing:
- Find Draft plans: parse `docs/plans/active/*.md` with `../plot/scripts/plot-plan-meta.sh`, plus open idea-branch PRs via `../plot/scripts/plot-host.sh pr-list`
- If exactly one candidate exists, propose: "Found plan `<slug>`. Approve it?"
- If multiple exist, list them and ask which one to approve
- If none exist, explain: "No plans awaiting approval. Create one first with `/plot-idea <slug>: <title>`."

> **Unattended (`PLOT_UNATTENDED=1`):** stop unless `$ARGUMENTS` named the slug.
> Picking a plan to approve is a choice with no safe default, and "there was
> only one candidate" is not consent to approve it.
> `PLOT-UNASKED: Which plan should be approved? — stopped — <n> candidates; none approved`

Extract `slug` from `$ARGUMENTS` (trimmed, lowercase, hyphens only). If `$ARGUMENTS` carries `--spike`, steps 2 to 3b do not apply: do step 3c, then step 4.

### Batch Mode

If the user asks to approve multiple plans at once ("approve all", or lists multiple slugs): loop the single-plan flow for each slug and print a combined summary. No special syntax needed.

### 2. Determine Review State

Read the plan (`../plot/scripts/plot-plan-meta.sh <plan-file>`) — its
recorded `Review:` answer decides what "approve" means. If the field is
missing (pre-Plot-2 plan on an idea branch), treat it as `pr`.

**`Review: pr`** — the mechanical half is `plot-approve.sh`'s (step 3). A plan in the Design phase takes the `in-session` path instead: a person names themselves with `--who`.

**A Design plan with a spike has two approvals.** When the first slice holds one branch marked `<!-- spike -->` and the plan has no `Spike approved:` record, ask the person which approval they give: the spike alone (step 3c), or the whole plan (step 3). The whole-plan approval moves the plan to Approved and clears the hold of every branch. Never pick the whole-plan approval because the person did not say `--spike`.
It reads the PR state itself and refuses a closed or an absent PR with the reason on stderr. It marks an open draft plan PR ready for review as part of the approval, so a draft PR needs no hand step. Do **not** pre-check the PR here — a second copy of those preconditions is exactly the duplication this split removes. What this step still owns is the judgement the script cannot make: **is this draft plan ready to approve?** Read the plan, surface open points, and stop if it is not.

**`Review: in-session`** — the reviewer is the human in this session.
If the plan hasn't been walked through yet, do it now (section by
section, surfacing open points). The approval is their explicit go —
never infer it from silence or from "looks good" about something else.
Once given, the mechanical half is `plot-approve.sh --who`'s (step 3) —
it refuses an unnamed or undeclared reviewer itself, so do not
pre-check that here either.

**`Review: ballot`** — check the collected ballot files against the
expected reviewers (plan Notes or the user). All in → report the tally.
Missing ballots → report who's outstanding and stop (no partial
approvals unless the user explicitly rules).

> **Unattended (`PLOT_UNATTENDED=1`):** this is the shape's clearest case, and
> it splits by where the approval already lives.
>
> - **`Review: pr`** — the approval is the person's go in this session or a reviewed plan PR. `plot-approve.sh` reads the PR state for itself and marks an open draft plan PR ready as part of approving. Proceed; the script's own refusals are unchanged. **Exception: a plan in the Design phase.** A person approves a
>   Design plan on every channel: the fleet writes its spec, and approval stays
>   a person's act (`[decision-fleet-writes-design-specs]` in the archived
>   story `plot-works-in-five-phases`). So `Review: pr` refuses like
>   `in-session`: `plot-approve.sh` needs `--who <handle>` and refuses under
>   `PLOT_UNATTENDED=1`.
>   `PLOT-UNASKED: Approve <slug> in Design phase? — refused — a person approves a Design plan; phase unchanged`
> - **`Review: ballot`** — the approval is the ballot files, also facts. Tally
>   them and proceed only on a complete tally. A missing ballot stops in both
>   modes, exactly as it does now.
> - **`Review: in-session`** — **refuse.** The reviewer is a human in a session
>   that, by definition, has nobody in it. There is no artefact to read and
>   nothing to infer from; the step above already forbids inferring a go from
>   silence, and an empty room is the emptiest silence there is.
>   `PLOT-UNASKED: Approve <slug> in-session? — refused — in-session review needs a reviewer; phase unchanged`
>
> **The gates do not move.** A closed PR, an absent PR, an incomplete ballot, a non-Draft phase — each refuses identically in both modes. `PLOT_UNATTENDED` says nobody can be asked; it never says a check may be skipped.

### 2b. Suggest Tracer Bullet (optional)

Before approving, check if a tracer bullet might be valuable. This is a suggestion, never a hard gate.

**For a Design plan, this step reads the spike annotation, not the `### Tracer` heading.** A Design plan with one branch marked `<!-- spike -->` is approved whole only after two facts hold, whether or not it records `Spike approved:`. The approval refuses by name when either does not:

- `spike-unmerged` — the host reports no merged PR for the spike branch, or the host could not be asked. The refusal names the spike branch. Wait for the spike's PR to merge, then run `/plot-approve <slug>` again. If the spike should not gate the plan, remove the `<!-- spike -->` annotation from the plan, push the plan to the default branch, and run it again.
- `slices-unpushed` — the plan file in this checkout does not match the copy on the default branch. The refusal names the step. For uncommitted edits, commit them and push them. For commits that the default branch does not hold, push them. For a checkout that is only behind, pull the default branch and read the slices again.

The merge reading is the host's `mergedAt` for the spike branch. A merge subject on the default branch and git ancestry do not answer it. The spike is read from the copy of the plan on the default branch. A Draft plan, an Approved plan, and a Design plan with no `<!-- spike -->` annotation or with more than one do not meet either refusal.

For a Draft plan, read the plan file and check for a `### Tracer` subsection under `## Slices`:

- **If `### Tracer` exists with `Status: Complete`:** proceed normally. Mention in summary: "Tracer bullet validated."
- **If `### Tracer` exists but incomplete:** warn: "This plan has an incomplete tracer bullet. Consider finishing it with the `tracer-bullets` skill before approving. Proceed anyway?"
- **If no `### Tracer` subsection:** apply suggestion heuristics:
  - **Strongly suggest** when the `## Design` section describes unfamiliar technology, experimental approaches, or patterns without established docs/tutorials
  - **Strongly suggest** when the plan has 3+ branches AND they show a natural core-plus-extras decomposition
  - If heuristic triggers: "Consider using the `tracer-bullets` skill to validate the architecture first. Add a `### Tracer` subsection to the plan, or proceed without one?"
  - If heuristic does not trigger: proceed silently

> **Unattended (`PLOT_UNATTENDED=1`):** proceed. This step says of itself that
> it is a suggestion and never a hard gate, so its documented default is to
> continue — but say the suggestion went unheard rather than dropping it.
> `PLOT-UNASKED: Add a tracer bullet before approving? — default — proceeded; the suggestion stands unread`

> **Smaller models:** Skip heuristic evaluation. Only check for an existing `### Tracer` subsection. If present and incomplete, warn. Otherwise proceed silently.

### 2c. The panel verdict gate

**A juror returning `reject` refuses the approval. A panel that ran and found
nothing refuses nothing. A plan nobody has questioned approves exactly as it does
today.**

**The gate fires on a verdict, never on a ritual**, and that is the whole design.
Measured 2026-09-12: **268 plans, 73 carrying a `Rounds:` field — 27.2%.** A gate
that refused an unquestioned plan would make 72.8% of this estate unapprovable
overnight, and a gate people turn off protects nothing. This is
`a-merged-pr-carried-work`'s call, made again here.

**Absent is not false.** A plan with no panel record is *unquestioned*, not
*questioned and clean*. Both approve; only one of them was reviewed, and the
difference is recorded in `Rounds:` rather than enforced here.

Read the panel's moderation for this plan:

```bash
SUBJECT=$(basename "$PLAN" .md)
PANEL=".plot/panels/$SUBJECT"
```

| What is there | What this step does |
|---|---|
| No `$PANEL` directory | **Proceed.** Unquestioned, which is approvable. |
| Verdicts, none `reject` | **Proceed.** The panel found nothing that holds. |
| Any juror holds `reject` | **Refuse.** Name the lens and its finding. |

**A `reject` is cleared by a later round that no longer rejects — never by an
override.** There is no waiver flag, no `--force`, and no recorded reason, by
design. The plan is amended and re-questioned; approval unblocks when the newest
round holds no `reject`. An override is a claim about a conversation nobody else
saw; **a round is re-derivable by anyone who reads the plan later.**

So the refusal names the way out, and the way out is work rather than a flag:

```
plan 'the-slug' is held by a panel reject.

  estate — "packages/domain/src/rules/free.ts already answers this"

  A reject is cleared by a later round that no longer rejects. Amend the plan
  and re-run /challenge-the-plan; approval unblocks when no juror rejects.
  There is deliberately no override.
```

**Read the newest round only.** An older `reject` that a later round did not
repeat is already cleared — that is what "cleared by a later round" means, and
re-reading a superseded verdict would make the gate unclearable by its own rule.

**Read the exit code, not the emptiness.** `plot-panel.mjs` exits `3` for a
refusal and `2` for unusable arguments. **A missing bundle is a broken
installation, not a clean panel** — if the mechanism cannot be asked, say the
verdict went unread rather than reporting no reject.

> **Unattended (`PLOT_UNATTENDED=1`):** apply the gate unchanged. It reads files
> and needs nobody: a `reject` refuses, everything else proceeds. `PLOT_UNATTENDED`
> says nobody can be asked; it never says a check may be skipped.
> `PLOT-UNASKED: Approve over a panel reject? — refused — no override exists; amend and re-question`

**Why this lives in the skill and not in `plot-approve.sh`.** The script knows
nothing of a panel: it reads the plan's mechanical gates (the phase, the
review channel, the slice headings) and, under `in-session`, the reviewer and
the `People` directory — none of those can see whether `/challenge-the-plan`
left a `reject` on the newest round. `Review: ballot` still has no script at
all — *"a script cannot stand in for a human reviewer or read a ballot"* — so
it reaches this gate through step 3b, by hand. The skill is where all three
channels converge, so the panel gate is here regardless of which one a plan
declares.

### 3. Effect and Record the Approval

**Which command.** In a person's session, call `../plot/scripts/board/plot-approve-command.mjs` with the arguments shown below for `plot-approve.sh`. It needs no board, leaves no receipt, and refuses `PLOT_UNATTENDED=1`. An unattended run keeps the `plot-approve.sh` call. `--dry-run` calls stay on `plot-approve.sh`.

**`Review: pr` — one call. Do not do this by hand:**

```bash
../plot/scripts/plot-approve.sh <slug>
```

That performs all seven mechanical steps and reports each one. Under `Review: pr`, `none` or `ballot`, `plot-approve.sh` marks an open draft plan PR ready, writes the approval status, and merges it pinned to the reviewed head (`--match-head-commit`); `--dry-run` prints `step: would mark PR #<n> ready for review`. Under `Review: in-session` or `Impl: same branch` it readies and merges nothing (`merged=skipped-in-session`, `merged=skipped-same-branch`). A run under `Review: pr` reads:

```
step: plan docs/plans/2026-08-17-<slug>.md — phase=draft review=pr impl=own-branches pr=#42(OPEN)
step: merged PR #42
  push: clean — plot/approve-<slug> → main
summary: merged=yes phase=flipped record=written holds=2 sprint=updated push=clean
```

| Field | Means |
|---|---|
| `merged` | `yes` \| `already` \| `skipped-same-branch` |
| `phase` | `flipped` \| `already` |
| `record` | `written` \| `already` |
| `holds` | how many `.plot/hold` entries were cleared (`0` is normal) |
| `sprint` | `updated` \| `already` \| `none` \| `missing` |
| `push` | `clean` \| `bypassed` \| `unknown` \| `local` \| `nothing-to-commit` |
| `carried` | present only where this run merged a PR that carried other plans: their slugs, comma-separated |

**The plan PR is the PR that adds or changes the plan file.** "Changes" is measured against the PR's merge base with the default branch: what merging the PR would bring, not how its head differs from the default branch's tip. The script asks the host for the PR of `idea/<slug>` first. Where that branch has no PR and the default branch does not hold the plan file, it lists the open PRs (one host call, at most 100) and asks git which heads change the file, so a batch PR on `idea/batch-<first-slug>` is found by the plan file it adds. Where the default branch holds the plan file, no open PR is the plan PR: the script reads the merge commit on the default branch that added the file, and asks the host for the PRs of that merge's second parent (one host call, at any age). The plan PR is the merged PR whose head is that second parent and whose merge commit is that merge. Where the host has no answer by commit (`unaskable`), the script lists the newest 100 merged PRs instead, and the host confirms the matching PR merged at that commit. `unaskable` means either that no host credential is set for the in-process transport, or that Bitbucket answered HTTP 202 (it is indexing the commit; a later run answers) or HTTP 404 (it has not indexed the commit). Where a merge added the plan and neither read names its PR, the script refuses `pr-merge-unnamed` and names the merge commit. A host failure on the commit read refuses as a host failure. A plan that reached the default branch by squash or by a direct push has no such merge, and the script refuses it as having no PR. A same-branch plan the default branch holds takes the same merge route, so a plan PR merged from any head is found. Where a slice of a plan not on `Impl: same branch` names the plan PR's head branch, the script refuses `slice-on-plan-branch` before it merges or writes anything, and an in-session plan the default branch holds asks the host once for the PR of its adding merge to make the same check. On the `idea/<slug>` route, an open PR with a differing copy of the plan file refuses `pr-copies-differ`. On the open route, any second PR that changes the plan file refuses `pr-ambiguous`.

**A plan the checkout does not hold is read from where it is.** The board runs the script in the default branch's checkout, where a plan on an unmerged plan PR does not exist. The script then reads the plan from the default branch as fetched, or from the head of the plan PR that carries it, and prints a `step:` line naming the source. A checkout copy that differs from that head refuses `checkout-copy-differs`.

**A batch PR merges once and approves one plan.** Approving one slug of a batch PR merges the PR, flips only that plan, and names the other plans in `carried=` — they land on the default branch in their own phase, `Draft`. Approve each by its own slug: the PR is then already merged, so the run reports `merged=already` and flips that plan.

**A sprint with an integration branch records the approval on that branch.** When the plan PR is based on the sprint's integration branch, run:

```bash
../plot/scripts/plot-approve.sh --branch <integration-branch> <slug>
```

With `--branch <name>`, the script fetches `origin/<name>` and reads the plan, the plan PR's changed files and the spike copy against that branch where it would read the default branch. It merges the plan PR only where the host names its base as `<name>`; any other base, or no named base, refuses before the merge. The booking worktree is cut from `origin/<name>`, and the commit is pushed to `<name>` with the same retry loop. The default branch receives the approval when the sprint PR merges. A branch that origin does not hold refuses before anything is merged or written. `--dry-run --branch <name>` prints `step: would record the approval on <name>`. `--spike` takes `--branch`; `Impl: same branch` refuses it by name. Without `--branch`, a plan PR whose base the host names as another branch than the default refuses before the merge and names `--branch <base>`. `POST /api/approve` does not take a branch.

**Carry `push: bypassed` into the summary verbatim.** It means the
commit landed but branch protection was waived, and it names the rules
stepped over and the checks that did not run. Nothing needs undoing —
but a missing CI run must not be a mystery later.

**On a refusal (exit 1), report the script's own words and stop.** It refuses a plan that is not Draft, a `Review:` it cannot act on, a PR that is closed or absent, and a plan that two open PRs both change (naming the differing copy). It refuses an open plan PR that a person holds as `person-hold`, naming who holds it, since when and why, and a hold record that cannot be read as `pr-hold-unreadable`. Both refuse before the PR is marked ready, merged or written to, and name the lift: `plot-ask.mjs pr-hold-lift <pr>`, or the board's Lift control. A draft PR is not a refusal. Do not work around a refusal.

**Under `Shape gates` (`on`, `disagree` or `all`) the script also refuses a plan by its shape**, before it reads any PR and before the review channel, so `--who` lifts none of these. It refuses `shape-gates-unrecognised`, `shape-juror-ambiguous`, `shape-juror-unreadable` and `shape-h` first. Then it reads the plan's letter (the author's, or the juror's where the author names none) and the `<!-- shape: X -->` slice letters on the branch lines, and refuses the first of:

- `shape-i-slices` — an `I` plan with more than two slices. Merge the slices to two, or change the letter and run the shape round again.
- `shape-slice-letter-on-i` — an `I` plan with a slice letter. Remove the slice letter, or change the plan's letter.
- `shape-slice-letter-invalid` — a slice letter that is not `A` or `O`, or equals the plan's letter. Write `A` or `O`, or remove it.
- `shape-slice-exception-not-first` — a slice letter on any branch line but the first. Move the lettered slice first, or split the plan.

A slice is one branch line, so the count and the first slice follow the branch lines in file order. `Shape gates: off` and an Approved plan read no letter.

**Under `Shape gates: disagree` or `all`, a plan whose author letter and juror letter differ needs a person.** It takes the person arm on any review channel but `ballot`, and with no `--who` the script refuses `review-human` with the cause in its detail: `plan '<slug>' reads author V, juror O on <sha> — a person approves it. Name the reviewer with --who.` A missing letter reads `no author letter` or `no juror letter`. Ask the person, then run again with `--who <handle>`; a handle the `People` key does not declare refuses `reviewer-undeclared`.

**Under `Shape gates: all`, a plan whose author letter, juror letter or any slice letter is O needs a person too**, also where the letters agree. The cause reads `plan '<slug>' reads author O, juror O on <sha> — a person approves it, and the plan names a domain expert and domain examples. Name the reviewer with --who.`, and each O slice adds `slice <branch> O`. After the person is named, and before any PR reading or write, the script refuses the first of:

- `shape-o-expert-unnamed` — `## Status` names no domain expert. Add `- **Domain expert:** <name>` to `## Status`.
- `shape-o-examples-absent` — `## Design` holds no domain examples. Add a `### Domain examples` section to `## Design` with a scenario or an example table.

**It is idempotent, and re-running it is the repair.** Step 2 merges the
PR — the one irreversible write — so an interruption after it can leave
the PR merged while the plan still reads `State: Draft`. Every step
tests the source it would have written, so a second run completes
whatever the first left undone and changes nothing that was already
done. If a run dies halfway, **run it again**.

`Impl: same branch` is handled inside the script: the PR is left open
(it carries plan + code and merges once, at the end) and the records go
on the work branch. If `## Plot Config` includes a project board, also
update the plan PR status to "Done":
`../plot/scripts/plot-update-board.sh <plan-pr-url> "Done" <owner> <number>`

**`Review: in-session`** — ask for the explicit go, then call the SAME script
with the reviewer's name. Do not do this by hand:

```bash
../plot/scripts/plot-approve.sh --who <handle> <slug>
```

`<handle>` is the reviewer who just gave the go — a handle the project's
`People` config key declares, never a default: there is no git-identity
fallback for this channel, because a default would let the machine name the
reviewer for a review that exists because a human is in the room. The script
performs the same seven mechanical steps the `pr` flow gets, skipping the
plan-PR steps (there is none to merge), and records `Approved: <date>,
<handle>, in-session`. Under `Impl: same branch`, where the default branch
does not hold the plan, it commits the record on the work branch in this
checkout and pushes nothing, and `--dry-run` names that branch; a plan that
neither this checkout nor the default branch holds refuses before any write
and names the branch to check out. It refuses an empty or undeclared handle with its own
reason, and it refuses outright under an unattended run — there is nobody to
name. **There is no `--reviewer`**: `--who` is the one flag, the same flag the
`pr` flow's default chain already reads.

**`Review: ballot`** — the tally is the approval; the channel value is
e.g. `ballot 3/3`. Then write the records by hand (step 3b) — the one channel
with no script, because a script cannot read a ballot.

### 3b. Record by hand — `ballot` only

Only this channel gets here. **Under `Review: pr` and `Review: in-session`
the script already did all of this** — repeating it by hand is how the paths
drift.

The record lives in the plan file — the file is the truth in every flow;
a merge commit merely coincides with it in the `pr` flow.

1. Change `**State:** Draft` → `**State:** Approved`, then declare the write:

   ```bash
   bash ../plot/scripts/plot-state-receipt.sh --unowned <plan file> Approved \
     "Review: ballot — a script cannot read a ballot"
   ```

   **`plot-state-gate.sh` refuses a `State:` line changed by anything but the
   script that owns it**, and `ballot` has no script: `plot-approve.sh` refuses
   it by name, because a script cannot read a tally. The line above is the
   named escape, and it is recorded — each use counts a routing gap rather than
   turning the gate off. Under `Review: pr` and `Review: in-session` you are
   not here at all; the script did this write and left its own receipt.
2. Set the `Review:`/`Impl:` Status fields if they're missing (ask the
   two ceremony questions — see `/plot-idea` step 4 — rather than
   guessing; pre-Plot-2 plans land here)
3. Fill the `Approved:` transition record in `## Status` — the **empty
   placeholder**, above `Started:` and `Delivered:`, never appended
   after the list:

   ```markdown
   - **Approved:** <YYYY-MM-DD>, <who>, <channel>
   ```

   `<who>`: the approving human's name. `<channel>`: `ballot <n>/<m>`.
4. Keep/insert the `## Approval` section with `- **Assignee:** <who>`
   (the board reads the assignee from there).
5. Remove the `.plot/hold` entry for **each branch the plan names** —
   the file is keyed by branch, not by plan, and an entry for a branch
   this plan does not name belongs to someone else's review.
6. Commit where the plan lives — the work branch (`same branch`) or the
   current branch (direct flow). Both channels record locally; there is
   no push at the default branch to classify.

### 3c. Approve the spike alone — `--spike`

A plan in the Design phase can mark one branch `<!-- spike -->`. That branch must be the only branch of the first slice. The spike approval licenses that one branch: the fleet can dispatch it while the rest of the plan stays in Design. A person approves the spike on every review channel, `Review: ballot` included.

Get the explicit go from the person, then make one call. Do not do this by hand:

```bash
../plot/scripts/plot-approve.sh --spike --who <handle> <slug>
```

`<handle>` is the person who gave the go, and the `People` config key must declare it. The script does these steps:

1. Under `Review: pr`, `none` or `ballot`, it takes an open draft plan PR out of draft and merges it pinned to the reviewed head (`--match-head-commit`). Under `Review: in-session`, under `Impl: same branch`, or when the plan PR is already merged, it merges nothing.
2. It writes `- **Spike approved:** <date>, <handle>, <channel>, <branch>` in `## Status`, naming the spike branch it licenses. It replaces an existing record line and leaves one, and a state receipt under `<plan path>#Spike approved`.
3. It removes the `.plot/hold` entry of the spike branch only. The holds of the other branches stay.
4. It commits `plot: approve spike of <slug>` and pushes it to the default branch.
5. It appends a row to `.plot/state/in-session-approvals.tsv` whose fifth column is `spike`.

The phase stays Design, and no `Approved:` record is written. Carry the script's `step:` lines and `summary:` line into the summary of step 4.

**Without `--spike`, the same script approves the whole plan.** On a Design plan it moves the phase to Approved and clears the hold of every branch. If the person asked for the spike approval, check that the command line carries `--spike` before you run it. `--spike --dry-run` shows what the script would write, and merges, writes and pushes nothing.

**On a refusal (exit 1), report the script's own words and stop.** It refuses:

- `state-wrong` — the plan is not in the Design phase.
- `spike-approved` — the plan's `Spike approved:` record already licenses the marked branch. A record with no branch, or one that names a branch the plan no longer marks, licenses nothing; re-run the command to replace it.
- `spike-none` — no branch is marked `<!-- spike -->`, or more than one is.
- `spike-not-first` — the spike is not the only branch of the first slice.
- `spike-unmerged` and `slices-unpushed` — the whole-plan approval of a Design plan with a spike (step 2b). They do not apply to `--spike`.
- `review-human` — `--who` is missing or empty.
- `reviewer-undeclared` — `People` does not declare the handle.
- `pr-closed`, `pr-absent` or `pr-ambiguous` — the plan PR is closed, missing, or not the only open PR that changes the plan file.
- `person-hold` or `pr-hold-unreadable` — a person holds the open plan PR, or its hold record cannot be read. Nothing is merged or written. Lift the hold with `plot-ask.mjs pr-hold-lift <pr>`, or the board's Lift control, then re-run.
- `pr-merge-unnamed` — a merge on the default branch added the plan file, and the host named no PR for it. The refusal names the merge commit and one of three causes. Where the host stated why it had no answer by commit, the refusal prints that reason, and it asks for a host credential only where the reason says none is set; for a Bitbucket HTTP 202 it says a later run answers. Where the host stated no reason, it says the host could only search the newest 100 merged PRs. Where the listing held the PR and the host's answer for it was not MERGED at that merge, it names the PR and what the host answered.
- `slice-on-plan-branch` — a slice names the plan PR's head branch, so the plan PR's merge reads as that slice landing. The refusal names the branch and the PR; rename the slice's branch in the plan and re-run.
- `pr-copies-differ`, `pr-head-unheld`, `pr-carries-no-plan` or `checkout-copy-differs` — a rival PR carries a different copy of the plan file, git does not hold the named PR's head, the named PR's head does not change the plan file, or the checkout's copy differs from the plan PR's head.

Do not work around a refusal, and do not write the `Spike approved:` line by hand: `plot-state-gate.sh` refuses a commit that adds, changes or removes it without the script's receipt.

The board's *Approve spike* button sends `POST /api/approve {"slug":"<slug>","spike":true,"who":"<handle>"}`, which runs the same script with `--spike`.

> **Unattended (`PLOT_UNATTENDED=1`):** refuse. A person approves a spike on every channel, and the script refuses `--spike` under `PLOT_UNATTENDED=1`; nothing merges and nothing is written.
> `PLOT-UNASKED: Approve the spike of <slug>? — refused — a person approves a spike; nothing written`

After a spike approval, step 4 says that the spike branch can now be implemented with `/plot-implement`, and that the plan stays in Design until a person approves it whole after the spike merges.

### 4. Summary — orient, then offer to chain

The plan is approved and **nothing is in flight** — say so, and say what
falls out next and why:

> Plan `<slug>` approved (<channel>) — it's now Ready. Nothing starts
> until you (or anyone picking it up, today or next week) run
> `/plot-implement <slug>`: that re-checks the plan against what moved
> since approval, sets up the branch per the plan's recorded answers, and
> hands the implementer a brief.

Then offer — once, not pushily — to chain: "Start now?" If yes, invoke
`/plot-implement <slug>` directly (the fast-paced case keeps its
one-step feel).

Progress: `[ ] Draft > [x] Approved > [ ] Delivered > [ ] Released`
