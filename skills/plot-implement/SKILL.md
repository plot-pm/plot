---
name: plot-implement
description: Starts or resumes the implementation of an approved plan. It checks the plan for staleness, sets up the branches that the plan's ceremony answers ask for, and writes a hand-off brief and a `Started:` record. It does not write the implementation.
globs: []
license: CC0-1.0
metadata:
  author: eins78
  repo: https://github.com/plot-pm/plot
  version: 1.12.2
compatibility: Designed for Claude Code and Cursor. Requires git. Host operations go through plot-host.sh (GitHub or Bitbucket).
---

# Plot: Implement

Start — or resume — implementation of an approved plan. This command
**prepares and records; it never implements**: it ends by handing a brief
to whatever does the coding (your implementation workflow, a fresh
session, a remote agent).

**Why it exists:** approval and implementation start are two events
(Manifesto, Lifecycle). Under human pacing, days can pass between "this
plan is right" and "someone picks it up" — and the world moves in
between. Starting is therefore its own step, with its own check.

**Input:** `$ARGUMENTS` = `<slug>` (optional if only one approved plan is
ready — propose it per smart defaults), plus the optional flags
`--brief-only`, `--branch <name>` and `--at <sha>`.

**`--brief-only`** runs step 1 (locate), step 2 (preflight), step 4 (brief) and step 5 (`Started:`), and **skips step 3 entirely**: no checkout, no `git push -u` of the slice branch, and no work branch. It is what the board's Implement route asks for (`composeImplementPrompt`), because the run prepares the slice and nobody works on a branch that the run pushes. The person who implements the slice creates and pushes the branch in their own session or worktree. Without the flag, step 3 runs.

**`--branch <name>`** names the integration branch the plan lives on, such as `sprint/<sprint>`. The board's Implement route adds it where only `origin/<name>` holds the plan file and `origin/<default branch>` does not (`originPlanHome`). With it, step 1 reads the plan from `origin/<name>` (`git fetch origin <name>`, then `git show origin/<name>:<plan file>`), and step 4 cuts its booking worktree from `origin/<name>` and pushes to `<name>`.

**`--at <sha>`** names the commit to read the plan from. A caller adds it where the run works in a checkout whose working tree can hold an older plan text than that commit. With it, step 1 runs `git cat-file -e <sha>` first and stops where the commit is missing: "Commit `<sha>` is not in this clone — run `git fetch origin` and retry." Then step 1 reads the plan with `git show <sha>:<plan file>` and runs its phase test on that text, never on the working tree. Steps 2 to 6 are unchanged.

## Model Guidance

| Steps | Min. Tier | Notes |
|-------|-----------|-------|
| 1. Locate Plan | Small | plot-plan-meta.sh lookup; under `--at <sha>`, `git cat-file -e` and `git show <sha>:<plan file>` give the text the phase test reads; the Design spike exception is one call, `plot-ask.mjs spike <slug>`, branched on its exit code (0 licensed, 1 unlicensed, 2 unaskable) |
| 2. Staleness Preflight | Mid–Frontier | Comparing plan assumptions against repo drift is judgment; shape drift is one call, `plot-ask.mjs shape-drift <slug>`, branched on its first word and exit code (0 `clean`, `drift` or `no-reading`, 2 unaskable) |
| 3. Branch Setup | Small | Git commands per recorded answers; the first eligible slice in heading order is a reading of the plan and `plot-host.sh pr-merged`, and the ref push claims it — no judgment needed. **`--brief-only` skips this step**: no checkout and no claim push |
| 4. Hand-off Brief | Frontier | Interpretation, not extraction: naming which alternatives a plan rejected and which assertions a naive implementation would pass without is judgment. Smaller tiers fill the header fields and the plan's own `Done when`, then say which sections they could not write. **Under `--brief-only`, booking the composed brief is Small** — the disposable worktree, the presence checks, the commit and the push are git commands; the judgment is in composing the brief |
| 5. Record Started | Small | One Status line + commit; optional board status is a single shell command. **Under `--brief-only`, step 4's booking commit already holds the `Started:` line**, so nothing here writes again |
| 6. Summary | Small | Orientation template |

> **User interaction:** Use `AskUserQuestion` (Claude Code) / `ask_question` (Cursor).
>
> **No user present?** If `PLOT_UNATTENDED=1` is set, do not call the question tool — each question below declares what to do instead, and every skipped question is named in the output. See [Running unattended](../plot/docs/unattended.md).

### 1. Locate the Plan

Parse all plans (`../plot/scripts/plot-plan-meta.sh docs/plans/*.md`) and
find `<slug>`. Under `--at <sha>`, run `git cat-file -e <sha>`, find the plan file with `git ls-tree --name-only <sha> docs/plans/`, write `git show <sha>:<plan file>` to a scratch file, and parse that file instead. Under `--branch <name>` without `--at`, read `origin/<name>` the same way. Requirements:

- **Phase must be `approved`.** Draft or Design → stop, except for the approved spike below: "Plan isn't
  approved yet — review it and run `/plot-approve <slug>` first."
  (Design is the transitional phase before Approved — a spike or tracer
  bullet still answering whether the approach works; implementation only
  ever references an *approved* plan, so it waits.) Delivered/Released →
  nothing to start.
- **One exception: the approved spike of a Design plan.** For a Design plan, ask the bundle which branch its `Spike approved:` record licenses: `node ../plot/scripts/board/plot-ask.mjs spike <slug>`. Under `--at <sha>` or `--branch <name>`, pass the scratch file as a second argument: `plot-ask.mjs spike <slug> <scratch file>`. Branch on the exit code, never on whether stdout is empty. The answer is one line of words:
  - **Exit 0, `licensed <branch> <date>`:** name `<branch>` as the branch to start, in step 3 and in the brief. If `PLOT_BRIEF_BRANCH` or `--next` names any other branch of the plan, stop: "Only the approved spike `<branch>` may start while `<slug>` is in Design — `<other branch>` waits for `/plot-approve <slug>`."
  - **Exit 1, `unlicensed spike-record-absent -`:** the plan has no `Spike approved:` record. Stop with the Draft-or-Design message above.
  - **Exit 1, `unlicensed <reason> <date>`** for any other reason: stop with "The `Spike approved:` record of `<slug>` licenses no branch (`<reason>`) — re-approve the spike with `node ../plot/scripts/board/plot-approve-command.mjs --spike --who <handle> <slug>`." Print `<reason>` as the bundle wrote it.
  - **Exit 2, `unaskable <why>`:** the plan did not read. Stop and name `<why>`; never read it as "no spike".
- If no slug given and exactly one approved plan has no `Started:`
  records, propose it. Several → list them (Ready first) and ask.

> **Unattended (`PLOT_UNATTENDED=1`):** stop unless `$ARGUMENTS` named the plan.
> `PLOT-UNASKED: Which plan should implementation start on? — stopped — <n> candidates listed; no branch created`
- If the plan already has `Started:` records, this is a **resume**: same
  preflight, then re-orient ("branch X exists, PR #N open, plan section 3
  remains") instead of re-creating anything.

### 2. Staleness Preflight

The plan was approved at a point in time; check whether time has broken
it. Gather mechanically, judge with care:

- **Age:** days since the `Approved:` record (parsed field
  `approved_raw`). For the spike of a Design plan, take the date from the third field of step 1's `licensed <branch> <date>` answer instead.
- **Base drift:** has the default branch moved over the plan's territory?
  `git log --oneline <approved-date>.. -- <paths the plan touches>` —
  the plan's Design/Branches sections name the areas.
- **Reference drift:** tickets/issues the plan cites — status changed?
  (Ask the user if you can't check the tracker.)
- **Assumption drift:** re-read the plan's Design assumptions against the
  current code — do the named files/functions/versions still exist?
- **Shape drift:** ask the bundle whether the plan's shape letters changed after approval: `node ../plot/scripts/board/plot-ask.mjs shape-drift <slug>`. It compares the author letter, the juror letter of the newest shape round and every slice letter at the commit that wrote the `Approved:` line against `origin/<default>`, whatever `Shape gates` reads. Branch on the first word and the exit code, never on whether stdout is empty:
  - **Exit 0, `drift <changes>`:** report it as drift, naming each change as the bundle printed it (`author V->O`, `juror V->H`, `slice <branch> none->V`). Under `PLOT_UNATTENDED=1`, stop with the `PLOT-UNASKED` line below.
  - **Exit 0, `clean`:** no shape drift. It does not stop the preflight.
  - **Exit 0, `no-reading`:** the plan held no shape letter at its approval commit, such as a plan approved before shape letters existed. It keeps its approval, and `no-reading` does not stop the preflight, attended or unattended.
  - **Exit 2, `unaskable <why>`:** git did not read the plan or its history. Name `<why>` as a gap in the preflight; never read it as `clean`.

Verdict, per the guidance principle (name the signal, advise):

- **Clean** → say so in one line and proceed.
- **Drift found** → present what changed and its impact, then advise: a
  targeted re-validation of the affected sections (a mini-challenge, not
  a full re-review), a plan amendment, or — if the ground shifted —
  back to `/plot-idea`. The user decides; record material amendments in
  the plan before starting.

> **Unattended (`PLOT_UNATTENDED=1`):** on drift, stop and report — do not
> pick one of the three options and proceed. Which re-validation the drift
> needs is a verdict, not a default, and there is nobody here to give it.
> Name what moved so a person can act on it, then leave the plan and the
> worktree untouched.
> `PLOT-UNASKED: How should this plan's drift be handled? — stopped — drift reported; no branch created and no amendment written`

> **Smaller models:** gather the mechanical signals (age, commit list on
> touched paths), present them, and ask the user for the verdict.

### 3. Branch Setup — per the plan's recorded answers

**`--brief-only` skips this whole step.** Go straight to step 4. Create no branch and push no slice branch. The brief names the branch from the plan's `## Slices` section: the first slice in heading order whose every earlier slice has merged and whose `waits:` prerequisites have landed, read without claiming it. When `PLOT_BRIEF_BRANCH` is set, the brief names that branch instead of resolving one. The person who implements the slice creates and pushes the branch.

A branch this step pushes holds the slice with nobody working on it: every remote branch reads as a claim. The `brief-push` gate refuses that push for a `--brief-only` run.

`/api/implement` runs this skill's agent directly in the operator's main checkout, with no worktree of its own. **Under `--brief-only`, steps 4 and 5 never write to that checkout**: step 4 books the brief and the `Started:` record in a disposable worktree cut from `origin/<default branch>`, or from `origin/<name>` with `--branch <name>`. `startImplement` restores the branch the checkout was on before the run once the run ends, as a backstop for a run that deviates from this step — not licence to check out a branch under `--brief-only`, and not the mechanism either step relies on to keep the checkout clean. A run that ends while an implement run for another plan holds the checkout leaves it where it is; a brief run or a detached board run never restores the checkout, so it does not count. A run that started while another run held the checkout restores the default branch instead of its starting branch. The run appends one `checkout:` line to its log that names the branch it found and what it did. The board also logs every path the run added to the main checkout and did not commit or remove. Three runs on 2026-10-26 wrote the brief and the `Started:` line directly into the main checkout and left byte-identical leftovers there that made `git merge --ff-only origin/main` refuse — the restore does not undo a write to tracked content, and it removes nothing.

**Without the flag, this step runs.** A person who runs `/plot-implement` by hand is about to work the branch, so the claim is legitimate, and it belongs to the session that pushed it.

Read the plan's `Impl:` answer (field `impl` from plot-plan-meta.sh).
Never re-decide it; if it's missing (pre-Plot-2 plan), ask the two
ceremony questions now and record the answers first.

- **`own-branches`** — create the branches named in the plan's
  `## Slices` section from the default branch (worktree-safe):

  ```bash
  DEFAULT_BRANCH=$(../plot/scripts/plot-host.sh default-branch)
  git fetch origin "$DEFAULT_BRANCH"
  git checkout -b <branch> "origin/$DEFAULT_BRANCH"
  ```

  **If a branch already exists** (local or remote — check
  `git ls-remote --heads origin <branch>`), do not recreate it: treat
  that branch as already started (plans approved under pre-Plot-2 flows
  arrive here with branches but no `Started:` records) — check it out,
  record `Started:` if missing, and re-orient as a resume.

  **Which branch, and claiming it.** When the plan lists its branches as slices (`### ` subheadings under `## Slices`), take the first slice in heading order that is eligible. A slice is eligible when it has not merged itself, every non-deferred slice **above** it has merged, and every branch its `waits:` line names has landed. Ask the host whether a slice merged: `../plot/scripts/plot-host.sh pr-merged <branch>` prints `merged`, `not-merged` or `unknown`. Read `unknown` as not eligible, and never read ancestry for it. Where no slice is eligible, stop: there is nothing to start, which is a normal state and not an error.

  Heading order is the order rule, so this never hands you work that builds on an unproven seam. Two slices of one plan never run at once.

  Then **claim the branch before doing any work**:

  ```bash
  CLAIM=$(git commit-tree "origin/$DEFAULT_BRANCH^{tree}" -p "origin/$DEFAULT_BRANCH" \
    -m "plot: claim $BRANCH" -m "claim-id: $(uuidgen)")
  git push --force-with-lease="refs/heads/$BRANCH:" origin "$CLAIM:refs/heads/$BRANCH"   # ← THE CLAIM
  git checkout -b "$BRANCH" --track "origin/$BRANCH"
  ```

  The push is the claim, and it is the whole locking mechanism. The claim is
  an empty commit on top of the default branch, with the subject
  `plot: claim <branch>` and a `claim-id:` nonce. `Refs.claimBranch`
  (`packages/domain/src/adapters/refs/refs-remote-git.ts`) builds the same
  commit. The empty lease (`--force-with-lease=<ref>:`) tells the remote that
  the branch must be absent, so a push to a branch that already exists is
  rejected, whatever commit the branch points at. A second claim is a
  different commit, because its nonce differs, so it cannot pass as the first
  claim pushed again. Two sessions racing for the same branch cannot both win.
  The loser takes the rejection, reads the next eligible slice, and moves on.
  There is no lock manager and none is wanted.

  **Claim first, work second.** Claiming after an hour of work means two
  agents duplicate that hour before discovering the collision.

  Optionally reflect the claim in the plan file for humans and the board:

      - `feature/x` — description <!-- claimed: <ISO-8601>, <session> -->

  This is a *reflection*, never the claim itself. Where the annotation and
  git disagree, **git wins**.

  **Giving a branch up.** If the work turns out to be unnecessary, wrongly
  cut, or blocked, annotate the plan (`deferred:` / `split-from:` /
  `moved:`) and **leave the ref in place** — never delete a remote ref
  another session may be reading. `/plot-reconcile` owns cleanup and uses
  that annotation to tell deliberate abandonment from a dead worker.

  Eligible slices of different plans may run in concurrent sessions,
  each claiming its own branch; within one plan, one slice is eligible at
  a time.
- **`same-branch`** — the plan already rides the work branch; just check
  it out (or confirm you're on it). No new branches.
- **`other-repo`** — no branches here. The hand-off brief (step 4) is the
  artifact that travels; the implementation repo's session creates its
  own branch. If the `Implementation home` repos are checked out locally,
  offer to open the brief there.
- **`none`** — knowledge-only plan; nothing to set up. Skip to step 5.

### 4. Hand-off Brief

Produce the brief that lets the implementing session start without
re-asking mechanics the plan already answers — and without plot.

**Write it to `.plot/briefs/<branch-suffix>.md`** (the branch name after
its last `/` — `feature/x` gives `.plot/briefs/x.md`, never `feature-x.md` —
or the plan slug for a `same-branch` plan) and commit
it where the plan lives. A brief that exists only in the dispatching
session's scrollback dies with that session; an agent that is resumed,
replaced or restarted reads the file instead of asking a human to
reconstruct it.

**Under `--brief-only`, book the brief and step 5's `Started:` record in one commit, in a disposable worktree.** Never write into the checkout the run works in. Compose the brief first. Then book it:

```bash
DEFAULT_BRANCH=$(../plot/scripts/plot-host.sh default-branch)
TARGET=${NAME:-$DEFAULT_BRANCH}       # NAME: the --branch <name> value, if any
git fetch origin "$TARGET"            # immediately before this commit
WT=$(mktemp -d)
git worktree add -q --detach "$WT" "origin/$TARGET"
```

**Pass `--branch <name>` when the plan lives on an integration branch.** A sprint plan merged into `sprint/<sprint>` is absent from `origin/<default branch>` until the sprint merges. With `--branch sprint/<sprint>`, cut the worktree from `origin/sprint/<sprint>` and push to that branch. Where `$ARGUMENTS` carries `--branch <name>`, use that name. Otherwise read the plan's location from where its file exists: on `origin/<name>` and not on `origin/<default branch>`.

In the worktree:

1. Find the plan file in the plan directory whose `## Slices` section names `<branch>`. Where no plan names it, remove the worktree and stop with "no plan names branch `<branch>` on `origin/<target>`".
2. Check whether `origin/<target>` already holds a brief at `.plot/briefs/<branch-suffix>.md`. Where it does, do not write the brief again.
3. Check whether the plan's `## Status` already holds a `Started:` line that names `` `<branch>` ``. Where it does not, add the `Started:` line that step 5 shows to `## Status`, with today's date and `<who>` from `git config user.name`. Where the plan has no `## Status` section, remove the worktree and stop: there is nowhere to record the start.
4. Where neither check wrote a file, both are already on `origin/<target>`. Write no second commit, remove the worktree, and report success.
5. Otherwise stage the written files and commit them: `git -C "$WT" commit -m "plot: book the brief and plan start for <slug>"`.
6. Push with a named refspec: `git -C "$WT" push origin "HEAD:$TARGET"`.
7. Remove the worktree: `git worktree remove "$WT"`.

The main checkout is never opened, so a stale or dirty operator checkout changes nothing about the outcome: `git status --porcelain`, `HEAD` and the checked-out branch on that checkout stay as the run found them, whether the booking succeeds or stops. A brief already on `origin/<target>` for this slice is success, not failure. Treat step 5 below as already done once this booking succeeds under `--brief-only`.

**Without `--brief-only`,** write and commit the brief directly in the
checkout you are already working in (the branch from step 3):

**Fetch `origin/<default branch>` immediately before this commit, not only
back at step 2.** Step 2's staleness preflight is about the *plan's*
assumptions drifting since approval; this fetch is about the checkout's own
`HEAD` drifting during this run — a different kind of staleness, checked at
the point it can bite: the commit. `git fetch origin "$DEFAULT_BRANCH"`,
then compare against the `HEAD` you are about to commit on.

**Check after the fetch, before writing anything: if `origin/<default
branch>` already holds a brief at `.plot/briefs/<branch-suffix>.md` (the
same path named above), write no second commit for this branch.** A check
run before the fetch would read a stale ref and miss a brief another run
just pushed — the exact gap this paragraph exists to close. A brief
already on the remote means some other run finished this step first, and
a second commit for the same slug is the exact defect this paragraph
exists to prevent (`origin/main` held a brief for a slug at 22:09; a
second one for the *same* slug, committed on a `HEAD` 8 commits behind,
followed six minutes later because nothing had fetched first). Finding
the brief already there is success, not failure — stop, and let step 5
proceed on the existing commit.

**A rejected push is recovered by re-cutting in a disposable worktree, never by a `git reset`.** If `HEAD` was stale, the push after this commit is rejected (non-fast-forward) rather than silently stranding anything. Re-fetch `origin/<default branch>`, then redo the commit in a fresh disposable worktree cut from the new tip: `git worktree add -q --detach "$WT" "origin/$DEFAULT_BRANCH"`, write and commit the brief there, push with `git -C "$WT" push origin "HEAD:$DEFAULT_BRANCH"`, then remove the worktree. It is the same shape the `--brief-only` booking above runs on every call. Under `--brief-only`, a rejected push follows the same recovery: remove the worktree, re-fetch, and run the booking again from step 1. **Never** recover with a `git reset` that moves `HEAD` without `--hard`, `--keep` or `--merge`, `--soft` included: it leaves the working tree behind `HEAD`, so a later commit in that checkout records the reversal of every commit the reset skipped past. The main-checkout gate refuses that reset outright, and allows `git reset -- <path>` to unstage a file; the point here is to never need the refusal, by recovering a way that was always going to work.

**The brief is interpretation, not extraction.** A summary of the plan is
worth nothing to a reader who can open the plan. What the brief adds is
the decisions that are *settled* — each with the alternative it rejected
and the measurement that killed it — so an implementer does not spend the
first hour re-deriving a mechanism the plan already disproved. A plan
records what will be built; the brief records what must not be rebuilt.

Write these sections. They are what a brief is incomplete without, not a
form to fill:

```markdown
## Implementation brief — <slug>[ (slice: <slice name>)]

- **Plan (canonical):** <path or URL to the plan file> on <default branch>
- **Approved:** <approved_raw>
- **Branch:** `<branch>` (base: `<default branch>`)
- **Ends as:** <one PR to <base> | merge to <base> | PR in <other repo>>
- **Review of the code:** <per repo convention / plan Notes>

<If this slice has a slice above or below it, or a `waits:` line, one line
on what waits on it or what it waits on — the ordering the implementer would otherwise have to infer.>

### What to build

<The change in the implementer's terms, not the plan's: which mechanism,
on top of what that already exists. Lead with the concrete failure it
fixes — the observed one, with its numbers — because that is what tells a
reader whether their fix is the fix. Close by pointing at the plan: it is
canonical, this is orientation.>

### <The decisions the plan settles — do not re-derive them>

<One subsection or bolded paragraph per settled decision. Each names the
obvious alternative and the measurement that killed it: "X cannot answer
this, because …", "measured at N ms", "grep returns nothing". Without the
measurement it reads as preference and gets re-litigated; with it, it
ends the question. This is the section that makes the brief longer than
the plan's summary, and it is the reason the brief exists.>

<Also record the rules carried over unchanged from related work — the
invariants this repo keeps re-learning (absent is not false; read the exit
code, not the emptiness) — so they are not re-discovered by breaking them.>

### Done when

The plan's `## Done when` list is the specification. <Then lift the
assertions that exist *because a naive implementation would pass without
them*, and say for each what it catches.>

Plus: <the repo's gates — build artifacts, changeset, platform
constraints>. For tests, name the local checks command,
`node <plot scripts>/board/plot-local-checks.mjs` with the path resolved from
this skill's directory, and say: run it before each push and run what it
prints; the suites in the `CI suites` config key run in CI, and a failure there
comes back as a correction. List no full suite.

Name the shell gate in the same paragraph: `scripts/check-shell-lines.sh`
refuses a pull request whose shell under `skills/` is longer than at its
merge base. When the slice touches a `.sh` file, say that growth is paid for
in the same change — remove shell elsewhere, or write the rule in the domain
and ask it through a bundle. The gate counts commands, not lines: joining
statements with `;` or `&&`, or folding `fi` or `done` onto the line before, is
not a payment. The gate stores no number and has no override.

### Bookkeeping

<Open the PR with `plot-open-pr.sh`, which records `→ #<number>` in the plan
(see below) — never edit the plan by hand. Push the first real commit as soon
as it exists.>

### Scope guard

<The files and directories this branch owns. Then the other branches in
flight and what they hold — verified at dispatch, not guessed — so a
collision is a known fact rather than a surprise at merge time.>

If you find something the plan did not anticipate, report it rather than
improvising outside scope.
```

Length follows the work: a one-file change needs no rejected alternatives
because none were rejected. What must never happen is a brief that only
restates the plan's headings — that is the shape that gets skipped, and a
skipped brief is why the mechanics get re-asked.

The brief also carries the bookkeeping duties for the implementing session.
**The PR is opened through the controller:**

```bash
../plot/scripts/plot-open-pr.sh          # the current branch
../plot/scripts/plot-open-pr.sh --draft  # while the work is still moving
```

It reads which plan names the branch and opens the PR with that plan's slice
heading as the title, the plan and the brief in the body, and a notice where
the branch carries nothing outside a `PLOT-BLOCKED` marker. It refuses a
branch no plan names, a plan naming it under no heading, a branch a PR
already carries — by number — and a branch holding no commit its base does
not. `--dry-run` prints the decision and opens nothing.

**Do not run `gh pr create`.** Measured 2026-09-08, three slice PRs were
opened that way because no command offered it, and each took its title from
the last commit subject; the sprint before, fifteen branches carried finished
work nobody could see because no PR was raised at all.

**The opener records the PR in the plan.** Once the PR exists, `plot-open-pr.sh` runs `plot-record-pr.sh`, which appends `→ #<number>` (`→ <owner>/<repo>#<number>` where `Plan source` names a planning repository) to this branch's line in the plan's `## Slices` section. Where the plan's home is the default branch or a sprint branch, the record is committed and pushed from a disposable worktree cut from that home. A one-slice `Impl: same branch` plan lives on its work branch: there the record is committed in the checkout of that branch and pushed to `origin/<branch>`, and it reaches the default branch when the PR merges. That record refuses `checkout-dirty` where the checkout holds a modified or staged file, `checkout-untracked` where the branch does not track `origin/<branch>`, and `push-rejected` where the push fails, which undoes the record commit. A refused record prints its reason and the opener still exits 0 with the line `run plot-record-pr.sh <branch> <pr> once the refusal above is fixed`. Where a
project board is configured, the same moment sets the new PR to "Ready"
(step 5) — it is the only point at which the PR both exists and has not
yet been worked on.

For `same-branch`, note that the end-PR body must carry the plan link and
mirror its approval record (the file is the truth; the PR body is the
reviewer-facing mirror). For `other-repo`, the brief plus the plan URL is
everything the other repo sees — plans do not travel (reference, never
copy).

Implementation-side skills must not re-ask what the brief answers (e.g.
"merge, PR, or cleanup?" — the brief's **Ends as** line already says).

### 5. Record Started

**Under `--brief-only`, this step is already done.** Step 4's booking commit holds the `Started:` record beside the brief. Nothing here writes again; go straight to step 6.

**Without `--brief-only`,** add one line to the plan's `## Status` per
started branch:

```
- **Started:** <YYYY-MM-DD>, <who>, `<branch>`
```

Commit it where the plan lives (same branch in `same-branch` flow;
default branch in direct flows — see `/plot-approve` step 4 for the
exact push mechanics and the branch-protection fallback; the plan's
branch otherwise). The `brief-push` gate refuses a `git push` of the
branch the run briefs. Where the run names no brief branch, the gate
refuses every push except one of the default branch, and refuses every
push where the default branch does not read. Name the refspec: the gate
refuses a bare `git push` in a directory the command does not name. The board derives **Ready** (approved, no
`Started:`) vs **In progress** from exactly this record.

**This commit follows step 4's fetch-first and rejected-push mechanics
too.** Fetch `origin/<default branch>` immediately before writing this
commit, the same as the brief's; a `Started:` record is written to the
same checkout the brief just was, and a `HEAD` that went stale between
the two steps strands it exactly the same way. Recover a rejected push by
re-cutting in a disposable worktree — never by resetting.

If `## Plot Config` includes a project board (`owner/number`), set each
started branch's PR to "Ready" once it exists:

```bash
../plot/scripts/plot-update-board.sh <impl-pr-url> "Ready" <owner> <number>
```

At this point the PR usually does not exist yet — the implementing session
opens it with `plot-open-pr.sh` (step 4). The hand-off brief carries this as
bookkeeping beside the opener's `→ #<number>` record, so the status is set when
the PR appears rather than guessed here. Skip if no project board is
configured.

### 6. Summary — orient

One short close: what is now in flight, where, and what falls out next —
e.g.:

> Started `feature/<slug>` (recorded in the plan). Hand the brief above
> to the implementing session — when its PR(s) merge, `/plot-deliver
> <slug>` closes the loop.

Under `--brief-only`, say that nothing was claimed and name who acts next — e.g.:

> Brief written for `feature/<slug>` and `Started:` recorded. No branch and no claim: the person who implements the slice creates `feature/<slug>` from `origin/<default branch>` in their own session or worktree, pushes it, and works from the brief. When its PR merges, `/plot-deliver <slug>` closes the loop.
