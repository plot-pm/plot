---
name: plot-deliver
description: >-
  Verify all implementation is done, then deliver the plan.
  Part of the Plot workflow. Use on /plot-deliver.
globs: []
license: CC0-1.0
metadata:
  author: eins78
  repo: https://github.com/plot-pm/plot
  version: 1.14.5
compatibility: Designed for Claude Code and Cursor. Requires git. Host operations (PRs, default branch) go through plot-host.sh (GitHub or Bitbucket).
---

# Plot: Deliver Plan

Verify all implementation is done, then deliver the plan. This workflow can be run manually (using git and the git-host CLI), by an AI agent interpreting this skill, or via a workflow script (once available).

For docs/infra work, this is the end — live when merged. For features/bugs, `/plot-release` follows when the team is ready to cut a versioned release.

**Input:** `$ARGUMENTS` is the `<slug>` of a plan on main, or `--branch <name> <slug>` for a plan that lives on the integration branch `<name>`. With `--branch`, read the plan with `git show origin/<name>:<plan file>` in step 2, and record the delivery with `plot-deliver.sh --branch <name> <slug>` (see *A sprint with an integration branch* below).

Example: `/plot-deliver sse-backpressure`

**`--verify <slug> [--at <sha>]`** judges a plan that is already Delivered instead of delivering one. See [Verify mode](#verify-mode); steps 1-9 do not run in it.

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
| 1-4. Parse through Verify PRs | Small | Git/gh commands, helper script, state checks; discovery and existence read each plan's declared phase via `plot-plan-meta.sh` — the index is never asked |
| 5. Verify Completeness | Frontier (orchestrator + jurors) + Small (the gate) | Orchestrator extracts deliverables and reads the panel's moderation; `/plot-panel` fans out one juror per lens, each running `gh pr diff` across the plan's PRs; the two commitment checks are one script call each |
| 6. Release Note Check | Small | File existence checks |
| 7-8. Deliver and Board Status | Small | In a person's session step 7 calls `plot-deliver-command.mjs`; an unattended run calls `plot-deliver.sh`. The fleet delivers a proven tracer plan on the pass after its first dependent reads delivered, never in the same pass; a proven tracer plan with no dependent is a person's `/plot-deliver <slug>`, and its dependent check reads `waits_on` from `plot-plan-meta.sh` for each plan. File ops, git commands, board sync; the phase edit plus the `Delivered:` record are the transition, the index write is best-effort; the issue status write is one script call inside `plot-deliver.sh`, reported and never gating |
| 7b. Delivery-Landed Gate | Small | Run the reconcile scan, grep for the delivered plan; gate progression on the real grep result |
| 9. Summary | Small | Template formatting |
| Verify mode | Frontier (orchestrator + jurors) + Small (the preflight, the gate, the record) | Judging each numbered claim as supported or refuted is the same judgment as step 5's panel; the phase and tracer refusals, `plot-verify.mjs` and the per-label `check` calls are script calls an exit code decides |

Step 5 is the prime example of subagent delegation: a frontier orchestrator handles the judgment (extracting deliverables, consolidating Done/Partial/Missing), while the jurors handle the evidence in parallel. Without subagents, the frontier model does everything sequentially.

**Step 5 delegates the fan-out itself to [`/plot-panel`](../plot-panel/SKILL.md).** The jurors are Frontier because judging a delivery against a plan is the whole task; the two commitment checks are Small because an exit code decides them. A run without `skills/plot-panel/` falls back to step 2b's per-PR refutation and is reported as a delivery no lens questioned.

> **User interaction:** Use `AskUserQuestion` (Claude Code) / `ask_question` (Cursor) for all questions, proposals, and confirmations.
>
> **No user present?** If `PLOT_UNATTENDED=1` is set, do not call the question tool — each question below declares what to do instead, and every skipped question is named in the output. See [Running unattended](../plot/docs/unattended.md).

### 1. Parse Input

If `$ARGUMENTS` is empty or missing:
- List deliverable plans — every plan in the plan directory whose **declared
  phase** is `Approved`, not whatever is linked in `active/`:

  ```bash
  for f in docs/plans/*.md; do
    ph=$(../plot/scripts/plot-plan-meta.sh "$f" | python3 -c 'import json,sys; print(json.load(sys.stdin).get("phase",""))')
    [ "$ph" = approved ] && echo "$f"
  done
  ```

  A file whose phase does not parse is not a plan (`docs/plans/` also holds
  decision logs and worker reports) — the parser's own answer decides, so the
  skill never becomes a second implementation of the plan format.
- If exactly one exists, propose: "Found plan `<slug>`. Deliver it?"
- If multiple exist, list them and ask which one to deliver

> **Unattended (`PLOT_UNATTENDED=1`):** stop unless `$ARGUMENTS` named the slug.
> `PLOT-UNASKED: Which plan should be delivered? — stopped — <n> candidates; none delivered`
- If none exist, explain: "No plans with `State: Approved` found in
  `docs/plans/`."

Extract `slug` from `$ARGUMENTS` (trimmed, lowercase, hyphens only).

### 2. Verify Plan Exists

Resolve the slug to a plan **file**, then judge the file's own phase. The
dated file first, then the two index directories — the same precedence
`plot-fleet-scan.sh`, `plot-approve.sh` and `plot-dispatch.sh` already use, so
a slug resolves identically whoever is asking:

```bash
for cand in docs/plans/*<slug>.md docs/plans/active/<slug>.md docs/plans/delivered/<slug>.md; do
  [ -e "$cand" ] && { PLAN_FILE="$cand"; break; }
done
```

- If no candidate exists: "No plan found for `<slug>`."
- Read the resolved file's **Phase** field. If already `Delivered` (or
  `Released`): "Already delivered." If `Draft`: stop — an unapproved plan is
  not deliverable.

> **The phase decides, not the directory.** This step asked
> `ls docs/plans/active/<slug>.md` until 2026-08-20 and treated a miss as *no
> plan*. A plan written directly rather than through `/plot-idea` carries no
> symlink, so a valid, approved, pushed plan was undeliverable — and the
> message said it did not exist. Three plans in this repo were in exactly that
> state on the day this changed, and `active/` no longer decides anything a
> reader asks (`feature/the-scan-derives-its-plan-list`, #254). An index that
> can only ever make a plan invisible is not a check; it is a second source of
> truth about a fact the file already states.

### 3. Read and Parse Plan

Read the plan file (`$PLAN_FILE`, resolved in step 2) and find the section listing the plan's slices (matches `## Slices`, `## Branches`, `## Implementation Branches`, `### Implementation Branches`, or any heading containing the word "Slices" or "Branches"). Parse it for PR references. If the plan has a `Sprint: <name>` field in its Status section, extract it for the summary.

Expected format once PRs exist (annotated at PR creation or back-filled above):
```markdown
- `feature/name` — description → #12
```

A slice completed by a direct push to the default branch has no PR. Its line names the commits instead: `→ commit abc1234` (several: `→ commit abc1234, def5678`; another repository: `→ owner/repo@abc1234`). Such a slice is done when every named commit is reachable from the default branch of this repository, and one commit that is not there keeps it open. A commit in another repository cannot be read from here, so that slice stays open. See "Slices Completed by a Direct Push" in the plot skill.

### 4. Verify All PRs Merged

Run the helper:

```bash
../plot/scripts/plot-impl-status.sh <slug>
```

**Annotations are a convenience here, not a precondition.** The helper reads the
`## Slices` section per BRANCH: a line carrying `→ #N` (or a cross-repo
`→ owner/repo#N`) resolves by that number, and a line WITHOUT one falls back to
matching the branch NAME against the heads of merged PRs — the same derivation
`plot-reconcile-scan.sh` uses in section 2, so the verification works on a plan
whose worker never annotated. All host access stays inside `plot-host.sh` (one
`pr-list --state merged` call naming every unresolved branch by `--branch`,
then a per-PR `pr-state`); nothing here calls `gh`/`bb` directly.

**The helper reads PRs only.** A slice line that names commits (`→ commit abc1234`) has no PR, so the helper omits it from `prs`, and a plan made of such slices prints `{"prs": []}` — that is not a failure. Check those slices with `../plot/scripts/plot-deliver.sh --dry-run <slug>`: it fetches the default branch, asks git whether each named commit is reachable from `origin/<default>`, and refuses naming every slice whose commit is not.

Matching does NOT weaken the gate: a branch with no merged PR head and no
annotation resolves nothing — it is never fabricated as merged — so a plan with
an unmerged branch still fails this step and is named in 4b below.

**Optionally back-fill the annotations you resolved.** The `→ #N` annotations
persist the mapping for the next reader (and for tools that read the plan file
rather than the host, like `plot-reconcile-scan.sh`'s release check). This is
housekeeping, not a gate: for each un-annotated branch line the helper
resolved, append `→ #<number>` and commit the plan update. Delivery proceeds
whether or not you do.

Or for each PR number found in the Branches section:

```bash
../plot/scripts/plot-host.sh pr-state <number>   # {"number","state","draft","url"}
```

- If all are `MERGED`: proceed to step 5
- If any are `OPEN`:
  - If any open PRs have `draft: true`, list them and mark each one ready for review (`gh pr ready` / `bb pr edit --ready`) — this is part of the delivery flow, not optional
  - Split-home plans (`Impl: other repo`): the PR references carry a repo prefix (`owner/repo#N`) and `plot-impl-status.sh` resolves them in that repo via the host adapter — delivery works unchanged; only the merge itself happens over there
  - List all remaining open PRs and ask the user: "These PRs are still open. Merge them first, or deliver anyway?"

> **Unattended (`PLOT_UNATTENDED=1`):** **refuse.** "Deliver anyway" over open
> implementation PRs is one of Plot's four phase guardrails, and it stays a
> refusal in both modes — delivering work that is not merged records something
> untrue in the plan. List the open PRs and change nothing.
> `PLOT-UNASKED: Merge the <n> open PRs first, or deliver anyway? — refused — gate; phase unchanged`
  - If user declines, stop and list the unfinished PRs
- If any are `CLOSED` (not merged): warn — these need manual attention

### 4b. Verify All Plan Branches Accounted For

Re-read the plan's branches section (heading containing "Branches"). For each branch listed (skipping branches marked with a deferred annotation):

**Deferred annotation format:** `<!-- deferred: <reason> -->` — must begin with exactly `<!-- deferred:` (case-sensitive, with colon and space). Appears at end of a branch line. Branches without this exact prefix are NOT considered deferred.

For each non-deferred branch:

0. If its line names commits (`→ commit abc1234`), the commits decide: the branch is accounted for when `plot-deliver.sh --dry-run` finds every one on the default branch, and unaccounted for otherwise. Skip the PR checks below for it.
1. Check if a merged PR exists for that branch: `gh pr list --state merged --head <branch-name> --json number`
2. If no merged PR exists for the exact branch name, check if another merged PR covers that branch's scope (e.g., branches were consolidated into fewer PRs)
3. If a branch has no merged PR AND no consolidation evidence, it is **unaccounted for**

**If any branches are unaccounted for:**
- List them with their descriptions from the plan
- Ask: "These plan branches have no merged PRs. Were they consolidated into other PRs, deferred, or not yet implemented?"
- If deferred or not implemented: **stop delivery** — "Cannot deliver: N branches have no implementation. Build them first, or update the plan to remove/defer them."
- If consolidated: user confirms which PR covers the scope, proceed

**This is a hard gate.** Do not proceed to Step 5 if branches are unaccounted for.

**A non-claim list item naming a branch is its own refusal, with no override.** `plot-deliver.sh` reads `slices-unread` from the domain before the unaccounted-for-branch check above, and reports it unchanged — this skill offers no "deliver anyway" for it, because an unread item is not a judgement call about scope, it is a line in `## Branches` that names a branch and that no claim line resolves. The refusal names each item's slice (or `(no slice)`), the branch, and the line itself, with the remedy inline: rewrite it as a claim (`` - `branch` — owner/repo: ... → owner/repo#N ``) or defer it (`<!-- deferred: <reason> -->`). Fix every item it names and re-run; there is no flag or confirmation that proceeds past it.

### 5. Verify Plan Completeness

> **Model tiers for this step:**
> - **Frontier (e.g., Opus):** Full deliverable extraction, the lens panel through `/plot-panel` (each juror reads the plan's merged diffs and runs what the deliverables claim), reading the moderation into a Done/Partial/Missing checklist.
> - **Mid (e.g., Sonnet):** Extract deliverables and run the panel with fewer lenses, or check PR titles/descriptions and skip the diff review. Present a simplified checklist based on PR metadata rather than code changes. Ask user to verify.
> - **Small (e.g., Haiku):** Skip entirely. Verify all PRs are merged (step 4), then ask: "All implementation PRs are merged. Ready to deliver this plan?" Human judgment is the final gate.
>
> **The commitment checks are Small at every tier** — `plot-panel.mjs check` is one script call per label per juror and an exit code decides it. A tier that skips the panel is reported as a delivery no lens questioned, never as a clean one.

Compare what the plan promised against what was actually delivered.

1. **Extract deliverables** from the plan file. Look for actionable items in sections like `## Design`, `## Slices`, or bulleted lists that describe what should be built. Number each deliverable for reference.

2. **Question the delivery with a panel, through [`/plot-panel`](../plot-panel/SKILL.md).**

   This step **calls the mechanism and implements none of it.** The fan-out, the
   commitment gate and the reconciler belong to `/plot-panel`. If you find
   yourself launching `Task` agents here or parsing a verdict file, stop: that is
   the mechanism's job, and a second copy drifts from it.

   > **If `skills/plot-panel/` is absent, this step cannot run as a panel.** That
   > is a broken or partial installation, **not a clean delivery** — say so, fall
   > back to the per-PR refutation in step 2b, and record that the delivery went
   > unquestioned by lenses. **Absent is not false.**

   **Ask them to *refute*, not to confirm** (Principle 12): an agent asked "which
   deliverables does this PR cover?" pattern-matches its way to yes, while one
   asked "show me this was NOT delivered" has to go and look. That is the rubric
   for every lens below.

   #### The subject, and how lenses compose with the PRs

   **The subject is the PLAN — one panel per delivery, never one per PR.** The
   lenses read *all* the plan's merged PRs; the PR is not the subject.

   Two reasons, and the first is the mechanism's rule. `/plot-panel` takes **one
   plan file** and refuses a cohort, because *"four personas asked to interrogate
   a scheduling cohort produce four answers with no shared subject"* — and a
   per-PR panel makes the PR the subject, which a plan's deliverables cross.
   A deliverable implemented across two PRs is invisible to a juror holding one.

   The second is the blast radius. `readPanel` refuses **the whole panel** on any
   single hedge — *"a juror that hedged has not dissented, it has not reviewed"*
   — so the cost of one refusal is the panel's size. Measured 2026-09-12 over 268
   plans: **214 carry at least one merged PR, and 191 of those (89%) carry one to
   three.** A per-PR panel would spend N panels to read one plan and re-run a
   whole panel per hedge; per-plan spends one panel of L jurors whatever N is.

   ```
   subject:  docs/plans/<the plan>.md     ← ONE plan, the panel's subject
   evidence: every merged PR the plan names ← what the jurors read
   ```

   **The per-PR fan-out is not deleted; it is what a juror does.** Each juror
   still runs `gh pr diff` across the plan's PRs — the fan-out moved inside the
   lens instead of being the only axis.

   #### The lenses

   **These are this caller's and do not transfer from the Draft panel.** An
   estate lens asking *does this already exist?* is meaningless here, where the
   thing is built. Four is not a target — `/plot-panel` takes N.

   | Lens | The reading position |
   |---|---|
   | **Deliverable** | Does every deliverable the plan named appear in a merged diff? Read the plan's claims against the PRs, not the PR titles. |
   | **Behaviour** | For each deliverable that names a behaviour — a command works, a flag is honoured, a refusal fires — run it. Report what the command printed. |
   | **Changelog** | Does the `## Changelog` describe what the diffs actually do? This is the shape step 5 exists for: an entry written at planning time that describes intent nobody built. |

   **Brief each juror to look, not to agree.** A juror told *"you are the
   behaviour lens"* and asked what it finds is doing the job; one told *"find
   unimplemented behaviour"* will find some whether or not it is there.

   **Prose quality is deliberately not a lens** — a juror reporting awkward
   wording beside a missed deliverable dilutes both.

   #### The commitment: two lines, and what each one gates

   ```
   Position: supported | refuted
   Evidence: executed | read
   ```

   **Two commitment lines rather than one, and this is the slice's one real
   design decision — so here is what it does and does not catch.**

   Step 5 asked in prose for the distinction that matters: *"State separately
   what you EXECUTED versus what you only READ."* That is a rule in CLAUDE.md's
   sense — a juror can answer *"did I state that?"* with yes without it being
   true, and the run still goes green.

   **A command appended to the position line does not fix it.** Measured
   2026-09-12 against the shipped bundle: `readJuror` splits the claimed line at
   the first whitespace and discards the remainder (`panel.ts:149-153`), so

   ```
   Position: supported (ran pnpm test:contracts)   → committed  supported
   Position: supported ran-nothing-at-all          → committed  supported
   Position: supported                             → committed  supported
   ```

   all three pass identically. The command text is never validated.

   So the distinction gets **its own commitment line with its own vocabulary**,
   checked by a second `check` call. Measured the same day: a file missing the
   `Evidence:` line exits **3** and names it, and `executed`/`read` become words
   the gate reads rather than prose it cannot.

   **What this still does not catch, stated plainly:** the gate checks that a
   juror *claimed* `executed`, not that the command it names ran or that its
   output matches. Naming the command stays prose in the body, and the
   moderator's judgement carries it — `/plot-panel` step 5 already asks for
   *"what each juror actually looked at."* A juror that writes `Evidence:
   executed` having run nothing defeats this, and only a person reading the
   verdict will see it.

   **This uses the mechanism as designed and changes nothing in it.**
   `Commitment { label, positions }` is a parameter, so two labels are two calls
   — no domain change, and `readJuror` learns no delivery vocabulary.

   #### Running it

   Hand `/plot-panel` its four parameters — Subject, Lenses, Commitment, Rubric
   — and let it fan out, gate every verdict and reconcile. The rubric is
   **identical across lenses**; only the persona line differs. If you are writing
   a second rubric for a second lens, the lens is doing work the rubric should.

   Both labels are gated, once per juror:

   ```bash
   node ../plot/scripts/board/plot-panel.mjs check "Position" "supported,refuted" "$LENS" < "$PANEL/$LENS.md"
   node ../plot/scripts/board/plot-panel.mjs check "Evidence" "executed,read"     "$LENS" < "$PANEL/$LENS.md"
   ```

   **Read the exit code, not the emptiness.** `0` is a commitment, `3` a refusal,
   `2` unusable arguments. A missing bundle means the panel ran **ungated** rather
   than clean, and a delivery with no panel record is **unquestioned, not clean**.

   > **Unattended (`PLOT_UNATTENDED=1`):** run the panel. Fanning out, gating and
   > reconciling all have defined behaviour with nobody watching, and this is the
   > case the panel exists for. Acting on the result is step 5.4's decision and
   > still stops.
   > `PLOT-UNASKED: Run the delivery panel, or fall back to the per-PR refutation? — default — panel run, moderation written, nothing delivered`

2b. **Without the panel: the per-PR refutation, unchanged.** This is the fallback
   when `skills/plot-panel/` is absent — and it is reported as a delivery nobody
   questioned by lenses, never as a clean one.

   Launch one Task agent per merged PR, in parallel, with this shape of brief:

   > Deliverable N claims: "<text from the plan>". Try to establish it was NOT
   > delivered by PR #M. Run `gh pr diff <M>` and read `gh pr view <M> --json
   > title,body,files`. Report one of: REFUTED (with the evidence that it is
   > absent), or SUPPORTED (naming the specific file/hunk that implements it).
   > **State separately what you EXECUTED versus what you only READ** — a
   > deliverable confirmed by reading a PR body rather than a diff is not
   > confirmed.

   A deliverable that names a behaviour (a command works, a flag is honoured)
   is only SUPPORTED when someone *ran* it. "The diff appears to add it" is a
   reading, and readings are how a promise that was never implemented survives
   review.

3. **Consolidate results.** Read the panel's moderation at
   `.plot/panels/<subject>/panel.md` — the reconciliation is the mechanism's
   artifact, and this step acts on it rather than re-deriving it. Without the
   panel, merge the step 2b per-PR reports instead.

   For each deliverable, mark it:
   - **Done** — a juror found the specific implementing change, could not refute
     it, and committed `Evidence: executed` where the deliverable names a
     behaviour
   - **Partial** — some work done but not fully matching the plan
   - **Missing** — no evidence found in any PR, or every attempt to support it
     came back `Evidence: read` rather than `executed`

   **A divided panel is not a tie to average.** `/plot-panel` reports `divided`
   with each position and who holds it; carry that into the checklist as the
   disagreement it is, naming the lens. A number replaces the one thing the user
   needs to decide.

   **A refused panel is not a finding of nothing.** `readPanel` refuses the whole
   panel on any hedge, and a refusal means the delivery was **not reviewed** —
   report it as such rather than as a clean checklist.

   **Watch for the shape this catches:** a changelog entry written at planning
   time that describes intent nobody built. It reads as delivered because the
   plan says so — the diffs are the only place the truth lives.

4. **Present the checklist** to the user and **ask to confirm** the plan is complete enough to deliver.
   - If all items are done: "All deliverables verified. Proceed with delivery?"
   - If any are partial/missing: list them and ask "Deliver anyway, or hold off?"

> **Unattended (`PLOT_UNATTENDED=1`):** stop. Whether partial work counts as
> delivered is a judgement about the plan's intent, and it has no safe default
> in either direction. Name what is partial or missing and leave the phase alone.
> `PLOT-UNASKED: Deliver with <n> partial/missing items, or hold off? — stopped — phase unchanged`
   - If the user declines, stop — do not deliver.

### 6. Check for Release Note Entries

For feature and bug plans, check whether release note entries exist:

**Discover release note tooling** — check in this order, stop at first match:

1. **Changesets:** Does `.changeset/config.json` exist? If so, the project uses `@changesets/cli`. Check if `.changeset/*.md` files (excluding README.md) exist on main.
2. **Project rules:** Read `CLAUDE.md` and `AGENTS.md` for release note instructions (e.g., custom scripts, specific commands).
3. **Custom scripts:** Check `package.json` for release-related scripts (e.g., `release`, `version`, `changelog`).

If no tooling is found, skip this step.

If tooling was found but no release note entries exist for this plan's work, **warn** the user: "No release note entries found for this feature. Consider adding one before releasing."

This is a warning, not a blocker — proceed with delivery regardless.

Skip this step entirely for docs/infra plans (they don't need release notes).

### 7. Deliver Plan

The plan file stays in place. **The phase edit and the `Delivered:` record
are the transition**; moving the symlink is convenience for human browsing and
cannot fail the delivery.

Run the delivery helper — it performs all mechanical writes (phase flip, record,
index symlink, sprint annotation, push) and is idempotent. In a person's session call `../plot/scripts/board/plot-deliver-command.mjs <slug>` (or `--branch <integration-branch> <slug>`): it needs no board, leaves no receipt, refuses `PLOT_UNATTENDED=1` and refuses `--release`. An unattended run, and every `--dry-run` or `--release` call, keeps `plot-deliver.sh`:

```bash
../plot/scripts/plot-deliver.sh <slug>
```

The script:
- Refuses if the plan is not `Approved` or if any non-deferred branch is unmerged
  (the gate step 4 already verified, so this is a safety check)
- Flips `State: Approved` → `Delivered` and fills the `Delivered:` record
- Moves the `active/` → `delivered/` symlink (best effort, cannot fail the delivery)
- Checks the sprint item's box
- Pushes via `plot-push-main.sh`, retrying a rejected push up to five times
- After the push lands, writes the status of each issue the plan's `Issue:` line names, through `plot-issue-status.sh` and the tracker port
- After that, reflects the plan's `delivered` phase on the same issues, through `plot-plan-state.sh` and `Tracker.planStateWrite`

Output is one `step:` line per operation, then a `summary:` line:

```
step: verified 3 branch(es) merged, 1 deferred
  push: clean — plot/deliver-slug → main
summary: phase=flipped record=written index=moved sprint=updated push=clean plan-state=none tracker=none
```

The push status (`clean`, `bypassed`, `unknown`, `rejected`) comes from
`plot-push-main.sh`, read after the delivery's own retry loop: up to five
attempts, re-fetching the default branch and re-applying the write each time.
`rejected` means every attempt was refused — land the booking branch by hand,
or re-run the delivery once the push works.

**A sprint with an integration branch records the delivery on that branch.** When the sprint's code reaches the default branch only through the sprint PR at sprint close, run:

```bash
../plot/scripts/plot-deliver.sh --branch <integration-branch> <slug>
```

With `--branch <name>`, the script fetches `origin/<name>` and reads the plan, the index directories and the sprint file from that copy. The Approved-phase check reads the same copy. The booking worktree is cut from `origin/<name>`, and the commit is pushed to `<name>` with the same retry loop. The default branch receives the delivery when the sprint PR merges. A branch that origin does not hold refuses by name before anything is written. `--dry-run --branch <name>` prints `step: would record the delivery on <name>`. The slice check is unchanged: a slice PR merged into the integration branch carries `mergedAt`, so it reads as merged. After the push, the issue status and plan-state writes run as on the default branch, so the plan's issues read *delivered* while the default branch still holds the plan as Approved. `--release` does not take `--branch` and refuses the combination by name.

`POST /api/deliver {"slug":"<slug>","branch":"<name>"}` takes the same branch. The route refuses a name that is not a ref name or starts with `-` (400), a branch with no `origin/<name>` ref in the clone (`branch-not-on-origin`), a slug with no plan file on `origin/<name>` (`plan-unreadable`), and a plan already Delivered or Released there (`already-delivered`). It reads no pulse for such a plan, because the pulse reads plans on the default branch only. The agent it starts runs `/plot-deliver --branch <name> <slug>`, and the merge check is `plot-deliver.sh`'s own.

The `tracker=` field reports the issue status write:

| Value | Meaning |
|-------|---------|
| `none` | No write was owed: the plan names no issue, or `Tracker delivered status` is not set |
| `written` | The status reached the tracker |
| `already` | The issue already holds the wanted status, compared without regard to case, so no write was made |
| `no-target` | The tracker is reachable and has nowhere to put the status (a GitHub tracker has no issue status; a number is no Jira key) |
| `unreachable` | No transition the tracker offers on the issue reaches the wanted status, so the status stays as it was |
| `unaskable` | The repository declares no `Tracker` |
| `failed` | The write broke; the `tracker:` lines above the summary name why |
| `skipped` | The push was rejected, so the delivery did not land and no status is owed |

**A `failed` tracker write is reported to the operator and never re-runs the delivery.** The plan is delivered; the tracker holds a copy of one fact about it. The status word comes from the `Tracker delivered status` config key and is never a literal. The script closes no issue and creates none; the tracker port's `issueOpen` write belongs to the verify workflow and delivery never calls it.

The `plan-state=` field reports the plan-state write through `plot-plan-state.sh`: a `plan:delivered` label and Plot's one marked comment on each issue, edited in place. It takes the values `none`, `written`, `no-target`, `unaskable` and `failed`, each with the meaning the table above gives, and `skipped` where the push was rejected. A run that exits non-zero, or prints no `summary: tracker=` line, reads `failed`. A `failed` write, including a run that exits non-zero, prints its reason on the `plan-state:` lines above the summary and never re-runs the delivery.

> **Why the index writes are best-effort.** A repo with no `active/` link (a plan
> written directly), no `delivered/` directory (a fresh adopter), or a read-only
> checkout still delivers, because nothing downstream reads these links to
> decide anything.

> **The `Delivered:` record is load-bearing, not provenance.**
> `plot-fleet-scan.sh` shows delivered plans for a rolling window and reads
> that window from `delivered_raw` — the record itself. Measured 2026-08-20
> while writing e2e flow e: a plan flipped to `State: Delivered` with no
> record was filtered out of the terminal group entirely, so the scan reported
> **zero** plans for it. A phase flip without the record trades a missing
> symlink for a missing field — the same invisibility one level in. Write both,
> in the same commit.

### 7b. Delivery-Landed Gate

Delivery is a multi-step write (flip phase, write the `Delivered:` record, commit, push) — the biggest drift source in practice is a delivery that half-lands. The index move is no longer one of the steps that can half-land it: it is best-effort, and the scan's index-drift section reports its absence as convenience rather than drift. This step is a **gate, not a rule**: the objective, checkable condition is *the reconcile scan's own output shows no drift for the plan you just delivered*. You cannot answer "did the delivery land?" without running the scan and reading its result — so run it, and **show the real output**. Do not declare delivery complete (do not proceed to the Summary) on a self-asserted claim; proceed only on the pasted evidence below.

Run the scan and capture both its `summary:` footer and the targeted grep:

```bash
../plot/scripts/plot-reconcile-scan.sh 2>/dev/null | tee /tmp/plot-deliver-gate.txt | grep "YYYY-MM-DD-<slug>.md"
tail -1 /tmp/plot-deliver-gate.txt   # the summary: footer — paste this as the gate artifact
```

Grep the **findings that block**, not every mention of the plan. The scan emits a `== blocking sections end ==` line between the two kinds: above it are the defects that stop a delivery, below it the shapes somebody fixes — uncut slices, prose slice names, the three sprint-membership findings, stale tallies, the convenience index, double claims, stale rounds, and the release question. A delivered plan that never had a symlink appears below the line by design, and so does an uncut slice: neither is a half-landed delivery.

**The release question is below the line, and it prints last while still numbered 6.** `Delivered but already released` asks which release contains a plan, not whether that plan's delivery landed. It sat above the marker until 2026-09-18, where a host whose `pr-state` carries no merge commit sent every delivered plan to its `cannot resolve` arm — 45 findings and `unreleased_delivered=82` on the repository that reported #943, so this gate could never clear there. **Read the marker and never the number**: the section kept its number precisely because the number is a label.

**Read to the marker, not to a section number.** The gate used to stop at `== 7.`, which meant *the first non-blocking section* and said *seven*; the scan has been renumbered twice, and each time somebody had to notice that a section inserted below 7 would silently shrink this gate. The marker moves with the boundary because it IS the boundary:

```bash
sed -n '/^== blocking sections end ==/q;p' /tmp/plot-deliver-gate.txt | grep "YYYY-MM-DD-<slug>.md"
```

Read the **grep's exit result**, which is the gate condition. (Until issue #1340's fix, this line read "the scan fetches first, so it sees the delivery push" — true only because `plot-deliver.sh` leaves the local checkout one commit behind and the scan's own section 2 used to glob that stale working tree. Section 2 now reads a plan's phase from `origin/$MAIN` via `git show`, the same ref the scan's own `git fetch` just updated, so the delivery push is visible even on a checkout nobody pulled.)

- **grep printed a line (exit 0) → the delivery half-landed.** This is a hard stop. Show the finding and its printed `fix:` command, apply it (with confirmation), then **re-run the scan and grep** — repeat until the grep is empty. Only an empty grep on a real run clears the gate.

  **Before each re-run, ask whether the estate actually moved.** The scan is the most expensive step in this skill — measured on the plot repo 2026-08-31, `--offline` took **279.9 s** — and the re-run reads an estate the previous run already measured. When the applied fix changed nothing the scan reads, the second run is the same question asked twice:

  ```bash
  ../plot/scripts/plot-estate-changed.sh /tmp/plot-deliver-estate.txt \
    && ../plot/scripts/plot-reconcile-scan.sh 2>/dev/null | tee /tmp/plot-deliver-gate.txt \
    || echo "estate unchanged — the previous scan's result stands"
  sed -n '/^== blocking sections end ==/q;p' /tmp/plot-deliver-gate.txt | grep "YYYY-MM-DD-<slug>.md"
  ```

  **This changes how often the gate asks, never what it decides.** The grep, the boundary marker and both exit conditions are exactly as above; only a scan whose inputs are byte-for-byte unchanged is skipped, and the held output is re-grepped rather than assumed clean.

  **It is a measurement, not a timer.** The guard hashes what the scan reads — every remote ref's SHA and every plan file's content — so the gate's own fix is always seen: a phase flip changes plan bytes, and the push that follows moves a ref. Nothing expires; an estate that changed produces a second scan every time.

  **It fails toward scanning.** Every path that cannot take a measurement — no git, no plan directory, an unwritable state file — exits 0 and the scan runs. A guard that failed the other way would turn this gate back into a rule.

  Delete `/tmp/plot-deliver-estate.txt` when the gate clears: the guard cannot see a PR merged on the host, so its state must not outlive this run.
- **grep printed nothing (exit 1) → gate cleared.** Carry the actual `summary:` footer line forward as the Summary's gate evidence.

Two expected non-failures (neither trips the gate — the grep does not match branch lines):

- The plan may appear in the **index-drift section** — no symlink in either index. Since the phase grouping is derived from plan content this blocks nothing, which is why that section sits below the boundary marker the gate grep stops at. Do not treat it as a half-landed delivery and do not create the symlink to silence it.
- The plan may appear in the **uncut-slices section** — a `### ` slice heading carrying more than one branch. That is a shape `/plot-reslice` can repair, not a delivery fault; it is non-blocking and the gate grep already excludes it. Do not treat it as a half-landed delivery.
- The plan may appear in the **prose-slice-names section** — a slice heading written as a sentence rather than a label. That is a shape to fix by renaming the heading in the plan, not a delivery fault; it is non-blocking and the gate grep already excludes it. Do not treat it as a half-landed delivery.
- The just-merged **impl branches** may now show in section 3 as deletion candidates — that is normal post-delivery housekeeping, not a failed delivery. Mention it in the summary as optional cleanup (the printed `git push origin --delete <branch>` commands), don't act unasked.
- If the scan is genuinely unavailable (older plot install, or it errors — e.g. `jq` missing, which the scan now reports on stderr and exits non-zero), you cannot clear the gate by asserting success. Skip the step **explicitly**, and say so in the Summary in place of the gate evidence: `Delivery-landed gate: SKIPPED — scan unavailable (<reason>)`. The delivery itself is unaffected, but the reader must see the check did not run.

### 8. Update Board Status

If `## Plot Config` includes a project board (`owner/number`), update all implementation PRs to "Done":

For each merged implementation PR from the Branches section:

```bash
../plot/scripts/plot-update-board.sh <impl-pr-url> "Done" <owner> <number>
```

If no project board is configured, skip this step.

### 9. Summary

**Orient, don't enumerate** (Manifesto Principle 11): open the summary
with where the work now stands, what falls out next, and why — the
mechanical details follow.

Print:
- Delivered: `<slug>`
- Plan file: `docs/plans/YYYY-MM-DD-<slug>.md` (unchanged location)
- Transition: `State: Delivered` + `Delivered:` record on main (this is the
  delivery — report the index move, if it happened, as a separate convenience
  line, and say so plainly if it was skipped)
- All implementation PRs: merged
- Tracker: the `tracker=` value from step 7's summary, and each `tracker:` line when it is not `none`
- Delivery-landed gate: paste the **actual** `summary:` footer line the scan produced in step 7b (the objective artifact — not the words "verified" or "clean"), e.g. `summary: drift=0 merged_not_delivered=0 stale=… claims=… attention=0 concurrent=… unreleased_delivered=… unsliced_waves=… prose_wave_names=… index_drift=… pr_source=… main=…`. If the gate was skipped, print `Delivery-landed gate: SKIPPED — scan unavailable (<reason>)` instead. Add any optional branch-cleanup commands the scan suggested.
- If the plan has a Sprint field: show sprint progress ("N/M sprint items delivered")
- Progress: `[ ] Draft > [ ] Approved > [x] Delivered > [ ] Released`
- Type reminder:
  - If feature/bug: "Run `/plot-release` when ready to cut a versioned release."
  - If docs/infra: "Live on main — no release needed."
- Tip: Run `/plot` to see overall status and what to do next

## Delivering a tracer plan

A plan with `Tracer: yes` whose every non-deferred slice merged reads `proven` on the board, not `deliverable`. The status only keeps the **automatic** path from delivering it alone. The fleet does not name a proven tracer plan in the pass that delivers a plan that `waits:` on one of its branches. It names the tracer plan on a later pass, after that dependent reads delivered, and retries it from there.

A proven tracer plan with no undelivered dependent is delivered by a person (`[decision-person-delivers-lone-tracer]` in the Decisions table of the archived story `plot-works-in-five-phases`). After step 2 resolves `$PLAN_FILE` and before step 3, list the plans that wait on this plan, with their phases:

```bash
own=$(../plot/scripts/plot-plan-meta.sh "$PLAN_FILE" | python3 -c 'import json,sys; print("\n".join(b["branch"] for w in json.load(sys.stdin)["waves"] for b in w["branches"]))')
for f in docs/plans/*.md; do
  [ "$f" = "$PLAN_FILE" ] && continue
  ../plot/scripts/plot-plan-meta.sh "$f" 2>/dev/null | OWN="$own" F="$f" python3 -c 'import json,os,sys
own=set(os.environ["OWN"].split())
d=json.load(sys.stdin)
if any(set(b.get("waits_on",[])) & own for w in d.get("waves",[]) for b in w["branches"]): print(d.get("phase",""), os.environ["F"])' || true
done
```

Each output line is one dependent plan: its phase, then its file. If a line shows a phase other than `delivered` or `released`, stop: the tracer plan ships with that dependent, and the fleet delivers it after the dependent. Print `Tracer plan <slug> waits for its dependent <file> (<phase>); deliver the dependent first.` With no line, or with every line `delivered` or `released`, run `/plot-deliver <slug>` as for any approved plan with every slice merged. The manual command ignores the `proven` status. The domain rule `hasUndeliveredDependent(plan, plans)` gives the same answer over the pulse's plans.

## Verify mode

`/plot-deliver --verify <slug> [--at <sha>]` judges the claims of a plan that is already Delivered, at the commit that delivered it or at `--at`, and records the result. It delivers nothing, releases no ref and touches no `State:` line. The fleet starts the same run through `Verify command`. Both read this section and run the tools from the **tools root** that `prepare` prints, never from the pinned tree. The tools root is the tools tree at `origin/<default branch>` where that branch holds Plot's bundles at the running bundle's own path (`vendored`), and the installed Plot that runs `prepare` where it does not (`installed`).

Steps 1-9 do not run in Verify mode. Two of them are reused with different inputs: step 2's phase check runs inverted (below) and step 5's panel runs with a per-claim commitment list.

### V1. Check the phase

Resolve the slug to its plan file as step 2 does, then read the file's phase with `plot-plan-meta.sh`. Step 2 refuses everything but Approved; this step refuses everything but Delivered:

- `Approved`: stop. "Not delivered yet. Run `/plot-deliver <slug>`."
- `Draft` or earlier: stop. "Not approved. Run `/plot-reject <slug>` first if it was delivered in error."
- `Released`: continue for a person's run. Under `PLOT_UNATTENDED=1`, stop: the fleet verifies Delivered plans only.
- `Delivered`: continue.

### V2. Refuse a tracer plan

A plan with `Tracer: yes` is never verified (`[decision-tracer-is-a-full-plan]` and `[decision-person-delivers-lone-tracer]`); `verificationOf` reads it as `unverified` whatever it carries. Stop here, before `prepare`, so the preparer does not make the same check a second time:

```bash
../plot/scripts/plot-plan-meta.sh "$PLAN_FILE" | python3 -c 'import json,sys; sys.exit(0 if json.load(sys.stdin).get("tracer") else 1)' && echo "tracer: not verified"
```

### V3. Prepare the trees

```bash
node ../plot/scripts/board/plot-verify.mjs prepare <slug> [--at <sha>]
```

`prepare` builds `pin/` under `.plot/state/verify/<slug>/`, installs dependencies in `pin/`, and prints a `summary:` line with the judged commit and a `tools-root:` line. For a `vendored` run it also builds `tools/` there, and `tools-root:` names that tree. For an `installed` run it builds no `tools/`, and `tools-root:` names the installed Plot's root. Keep the `tools-root:` path as `<tools root>` for V4 to V6. Exit 1 is a refusal that names its reason (`fetch-failed`, `tools-unavailable`, `pin-not-found`, `install-failed`); stop and report it. `tools-unavailable` names the path it checked in the tools tree and the path it checked in the installed Plot. `prepare` moves the juror files of an earlier run, `.plot/panels/<slug>/verify-*.md`, to `verify-<n>-*.md`, and `fold` reads no file named that way, so the record holds only this run's judgement. From here every command comes from `<tools root>`. `--at <sha>` changes the judged commit, and the record's "judged at" field names it.

### V4. Read the claims

```bash
node <tools root>/skills/plot/scripts/board/plot-verify.mjs claims <slug> <judged sha>
```

The command prints one numbered line per claim. N is the number of lines. A plan with no claims stops the run: there is nothing to judge.

### V5. Run the panel

Read the tools' `/plot-panel` text, `<tools root>/skills/plot-panel/SKILL.md`, by its absolute path, and run the panel it describes. Do not use a `/plot-panel` from another place. Give it the plan as Subject, the step 5 lenses, the step 5 rubric, and **Prefix `verify-`**. The Commitment is a list of labels:

```
Position, Evidence, Claim-1, Claim-2, …, Claim-N
```

`Position` takes `supported|refuted`, `Evidence` takes `executed|read`, and each `Claim-<n>` takes `supported|refuted`. Each juror commits to every label in its file, runs from the `pin/` tree, and judges each claim by trying to refute it. `/plot-panel` gates the list with one `check` call per label per juror and sends a refused juror back once; this step implements none of that. If that file does not exist, the run stops and names the file: a verification no lens questioned records nothing.

> **Unattended (`PLOT_UNATTENDED=1`):** run the panel. The daemon path exists for this.
> `PLOT-UNASKED: Run the verification panel? — default — panel run, record written`

### V6. Record

```bash
node <tools root>/skills/plot/scripts/board/plot-verify.mjs record <slug>
```

`record` folds the juror files into one verdict per claim, books the `Verified:` line and the `## Verification` section through a booking worktree, and removes the trees. A juror file that names no position for a claim refuses the fold and writes no record. Print the `summary:` line it produced, which names the number of claims and the number refuted.

A record that a person's run writes also clears the plan's failure record and a fleet halt: the supervisor's next pass reads the record at `origin/<default branch>` and counts it as a successful run.

Verify mode opens no issue for a refuted claim; that is a later step of the estate.
