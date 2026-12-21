---
name: plot-idea
description: >-
  Create a plan with ceremony matched to the change: answer the two
  ceremony questions (review channel, implementation home) within the
  repo's declared bounds, then create the plan file — on an idea branch
  with a draft PR, on the work branch, or directly on the default branch.
  Part of the Plot workflow. Use on /plot-idea.
globs: []
license: CC0-1.0
metadata:
  author: eins78
  repo: https://github.com/plot-pm/plot
  version: 2.7.2
compatibility: Designed for Claude Code and Cursor. Requires git. Host operations (PRs, default branch) go through plot-host.sh (GitHub or Bitbucket).
---

# Plot: Create Idea

Create a plan for review, with ceremony that scales to the weight of the
change (Manifesto Principles 10 and 11).

**Input:** `$ARGUMENTS` in the format `<slug>: <title description>`

Example: `/plot-idea sse-backpressure: Handle SSE client disconnects gracefully`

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
    <!-- Ceremony bounds (optional; see plot/SKILL.md for all posture keys): -->
    <!-- - **Plan PRs:** required | never | optional -->
    <!-- - **Implementation home:** this repo | <repo list> | none -->
    <!-- - **Hosts plans:** yes | no -->
    <!-- - **Tracker:** plot | jira <url> | github-issues | linear <url> -->
    <!-- - **Git host:** github | bitbucket -->

## Model Guidance

| Steps | Min. Tier | Notes |
|-------|-----------|-------|
| 1. Parse Input | Small | String parsing |
| 2. Read Ceremony Bounds | Small | plot-config.sh reads, hard gates are mechanical |
| 3. Pre-flight Checks | Small (hard gate), Mid (soft warning + deliverable search) | Slug collision is mechanical, and reads the plan directory rather than the index so a missing symlink cannot bypass the gate; title similarity needs mid-tier. The deliverable search is a script call at Small, but naming the artifact and judging whether a candidate is the same thing is Mid |
| 4. Answer the Ceremony Questions | Mid | Weight assessment + recommendation; smaller models ask instead of recommending |
| 4. Shape proposal | Mid | A Mid model proposes the letter, the layer and who resolves it from the slices and the code they touch, and writes its own line unattended. A Small model asks the author, and unattended writes no `Shape:` line |
| 4. O expert and examples | Mid | A Mid model drafts the examples from the plan's sources and asks for the expert's name. A Small model asks the author for both, and unattended writes neither |
| 4. Kept-list draft | Frontier | Naming which callers a change reaches is judgement. A Small model asks the author, and unattended writes `Not derived: <reason>` |
| 5. Ask the Design Question | Mid | A Mid model recommends an answer from the plan's weight; a Small model asks. The unattended default is mechanical |
| 6-9. Create the Plan through Board Status | Small | Git/host commands, template resolution, file ops; the plan file is staged before the best-effort index link. The `duplicate-builds` report and the merged-name flag are script calls whose output is read, not judged; a new branch name for a `merged` branch comes from the author |
| 10. Summary | Small | Template formatting |

> **User interaction:** Use `AskUserQuestion` (Claude Code) / `ask_question` (Cursor) for all questions, proposals, and confirmations.
>
> **No user present?** If `PLOT_UNATTENDED=1` is set, do not call the question tool — each question below declares what to do instead, and every skipped question is named in the output. See [Running unattended](../plot/docs/unattended.md).

### 1. Parse Input

If `$ARGUMENTS` is empty or missing:
- Look at the conversation context for clues about what the user wants to plan
- If obvious, propose: "It looks like you want to plan `<slug>: <title>`. Shall I proceed?"
- Otherwise ask: "What's the idea? Usage: `/plot-idea <slug>: <title>`"

Extract `slug` and `title` from `$ARGUMENTS`:
- Everything before the first `:` is the slug (trimmed)
- Everything after is the title (trimmed)
- If no `:` found, treat the entire input as the slug and ask for a title
- Slug must match `[a-z0-9-]+` (lowercase letters, digits, hyphens only). If it doesn't, ask the user to fix it rather than silently normalizing

**Intake (Principle 11):** before any mechanics, make sure the problem
picture is complete. If the conversation already contains it, do not
re-ask — but if the idea arrived bare, ask for the brain dump: goal, why,
what's been tried, constraints, deadlines, and any sources that exist
(tickets, meeting notes, threads — ask for them by name and offer to
ingest). A messy dump is better input than a tidy summary; structuring it
is your job, not the user's.

### Batch Mode

If the user provides multiple slugs (comma-separated or as a list), or asks to create multiple plans "in batch" or "together":

1. Parse each `<slug>: <title>` pair
2. Create a single branch: `idea/batch-<first-slug>` (or a name the user provides)
3. Create all plan files on that branch, each with its own file and active symlink
4. Create a single PR titled "Plan: <title1>, <title2>, ..."

The plans are still independent after approval — `/plot-approve` processes each slug separately. It finds the batch PR by the plan file each slug names, not by the branch name. Approving the first slug merges the batch PR once and lands the other plans on the default branch in the state each file declares, `Draft` or `Design`; its summary names them in `carried=`. Approving each further slug finds the PR already merged and flips only that plan.

Each plan gets its own answer to the design question (step 5). A plan that starts in `Design` is approved by a named person (`/plot-approve <slug>` with `--who <handle>`), so the batch PR's merge does not approve it.

**Detection:** Multiple `:` entries in `$ARGUMENTS`, words like "batch"/"together"/"all at once" in conversation context, or an explicit list of slugs.

Batch mode requires PR review (it exists to bundle plan review); if the
repo declares `Plan PRs: never`, create the plans individually instead.

### 2. Read Ceremony Bounds

Read the repo's declared posture (all optional; defaults preserve
pre-Plot-2 behavior):

```bash
PLAN_PRS=$(../plot/scripts/plot-config.sh get "Plan PRs" "optional")
HOSTS_PLANS=$(../plot/scripts/plot-config.sh get "Hosts plans" "yes")
IMPL_HOME=$(../plot/scripts/plot-config.sh get "Implementation home" "this repo")
TRACKER=$(../plot/scripts/plot-config.sh get "Tracker" "plot")
```

**Hard gates — these are not advice:**

- **`Hosts plans: no`** → STOP. This repo refuses plan files (typical:
  a code repo handed over to a client wholesale). Tell the user where
  plans for this code live instead (the `Implementation home` declaration
  of the planning repo, if you can see it; otherwise ask) and offer to
  create the plan there. Never write a plan file here, even on explicit
  request — the config must change first.
- **`Plan PRs: never`** → no idea branch and no plan PR, ever (typical: a
  knowledge/workspace repo where everything lands on the default branch
  directly). The `Review:` answer cannot be `pr`; proceed with the direct
  flow in step 6.

If no posture keys are declared at all, behave as before (PR flow
available) and — once per repo, not per plan — suggest declaring them:
"This repo hasn't declared ceremony bounds; want me to add `Plan PRs` /
`Tracker` / `Git host` keys to its Plot Config?"

### 3. Pre-flight Checks

- Warn if working tree has uncommitted changes (offer to stash)
- If the PR flow is possible (`Plan PRs` ≠ never), verify host CLI auth: `../plot/scripts/plot-host.sh backend` and the matching CLI's auth status
- Check that branch `idea/<slug>` does not already exist (if it does, ask whether to check it out or pick a new name)
- **Duplicate detection:**
  - `ls docs/plans/*.md 2>/dev/null` — the **plan directory**, not the index —
    plus `../plot/scripts/plot-host.sh pr-list | jq -r .head | grep '^idea/'`
    to find existing plans and idea branches
    - The index is the wrong question for a gate: `ls docs/plans/active/`
      misses any plan written directly rather than through this skill, so the
      hard gate below would pass for precisely the slugs most likely to
      collide. A gate a missing symlink can bypass is a rule (see *Gates Over
      Rules* in `CLAUDE.md`). The plan directory holds every plan by
      construction, so a collision cannot hide from it.
  - **Hard gate:** if a plan with the identical slug already exists (file or branch), stop and ask the user to pick a different name
    - **Unattended (`PLOT_UNATTENDED=1`):** refuses identically — it is a gate, and inventing `<slug>-2` would defeat it.
      `PLOT-UNASKED: Pick a different slug, since <slug> already exists? — refused — gate; nothing created`
  - **Soft warning:** if any existing plan title shares 3+ significant words with the proposed title, warn the user and ask to confirm this is intentionally separate work (only check Draft/Design/Approved plans, not Delivered ones)
    - **Unattended (`PLOT_UNATTENDED=1`):** proceed — it is a warning by construction, not a gate — but name the overlapping plans in the output.
      `PLOT-UNASKED: Is this intentionally separate from <slug>? — default — proceeded; the overlap is listed above`

- **Deliverable search:**
  - Ask what each slice of this plan will **build** — the artifact it creates,
    named: a function, a script, a scan section, an endpoint. Then search the
    estate for it:

    ```bash
    ../plot/scripts/plot-deliverable-search.sh "<the deliverable, as named>"
    ```

  - **Report what it found; refuse nothing.** Name the file and line, and ask
    the user whether this is a duplicate or a deliberate replacement. A plan may
    legitimately propose replacing something that exists — the author decides,
    exactly as they do for the title-similarity warning above.
  - Empty output means the estate has nothing by that name. Say so in one line
    and move on.
  - **Unattended (`PLOT_UNATTENDED=1`):** run the search and proceed — it is a
    report by construction, not a gate — but put the candidates in the output.
    `PLOT-UNASKED: Is <deliverable> a duplicate of the candidates above? — default — proceeded; the candidates are listed`
  - A plan that builds nothing nameable — a docs plan, a rejection, a
    measurement — declares nothing and is not asked twice.

> **Why the search runs HERE, before the plan is written.** Measured over one
> week on the Plot repo: five plans proposed something the estate already had —
> `normalizeVersion` (10 callers), `check-host-cli-callers.sh`, reconcile scan
> section 7, `readingLoss`, `computeStatusDrift` — plus a sixth that spent two
> interrogation rounds on a gate that had already moved. **Every one was found
> by a grep and none by a round.** Reading a plan again produces better prose
> about the same assumption; searching the estate produces the answer.
>
> The cost of a duplicated deliverable is paid in the WRITING — the plan's
> prose, its rounds, its brief — so the check belongs before that work rather
> than at approval, where two of the five were caught only because somebody
> happened to grep.
>
> This is the same act as *Duplicate detection* above against a different
> corpus: that one searches the plan directory for a colliding slug, this one
> searches the code for a colliding artifact.
>
> **What the search does NOT do is infer.** Nothing reads the plan's prose for
> deliverables: a plan citing `readingLoss` to say *"unlike `readingLoss`"* is
> not duplicating it. The author names the artifact, and the answer is recorded
> in the plan as a `<!-- builds: ... -->` annotation on the slice's branch line
> in step 6, where the next reader can see what this plan claimed to build.

> **Smaller models:** Skip the title similarity check. Enforce the hard gate (identical slug) only. Ask the user: "Could not check for similar plan titles. Please verify manually that this doesn't overlap with existing plans." Still run the deliverable search — it is a script call whose output is read, not judged.

### 4. Answer the Ceremony Questions

Every plan records two independent answers (Manifesto Principle 10).
Decide them now — within the bounds from step 2 — and record them in the
plan's `## Status` block in step 6. Never re-derive them downstream; the
recorded answers drive `/plot-approve`, `/plot-implement`, and
`/plot-deliver`.

**Q1 — `Review:` how is this plan reviewed and approved?**

| Answer | When |
|---|---|
| `pr` | The review needs an addressable async surface: inline discussion, multiple reviewers, remote/autonomous work where the PR is the shared state |
| `in-session` | The reviewer is here: walk the plan through now, record the approval in the file |
| `ballot` | Async decision by several people without PR machinery (per-person ballot files) |

**Q2 — `Impl:` where does implementation happen?**

| Answer | When |
|---|---|
| `own branches` | Plan merges first, implementation branches fan out (multiple reviewable slices) |
| `same branch` | Small, well-described change: the plan rides the work branch and one PR carries plan + code |
| `other repo` | This is a planning repo; code changes happen in the repo(s) named by `Implementation home` |
| `none` | Knowledge-only work — nothing to implement |

**How to decide (lightest-allowed default):**

- A small, well-described change in a code repo → recommend `in-session` +
  `same branch` (one branch, one PR, no extra ceremony).
- Architecture work, multi-party review, or a repo where plot is the
  tracker and merges share state → recommend `pr`.
- `Implementation home` names other repos → `Impl: other repo`.
  `Implementation home: none` → `Impl: none`.
- **`pr` + `same branch`** is a defined combination, not a contradiction:
  the plan's draft PR opens from the *work branch* (no idea branch), the
  plan is reviewed inline there, approval is recorded **in the file**
  (not by merging), implementation continues on the same branch, and the
  single PR — carrying plan + code — merges once at the end. Use it when
  you want inline plan discussion without a separate plan PR.
- Unsure → ask both questions in plain words — "who needs to review this,
  and where does the work happen?" — with your recommendation and the
  signal behind it stated (ask-and-advise).

**Writing a slice for `Impl: other repo`:** a branch in another repository is claimed the same way as one in this repository, plus a repo-naming reference: `` - `<branch>` — <repo>: <description> → owner/repo#N ``, Bitbucket's `owner` being the workspace slug. A foreign branch with no `→ owner/repo#N` reference is checked against this repository's host, the same as a same-repo branch, and an arrow with no `#N` gives no reference. Add `→ owner/repo#N` as soon as the foreign PR opens. `owner/repo@branch` is not a form: `@` already names a commit in another repository (`skills/plot/SKILL.md`, "Slices Completed by a Direct Push"), so a second meaning for `@` would make that line ambiguous.

Needing *more* ceremony than the lightest allowed path is what requires a
stated reason — never the reverse. If the user overrides your
recommendation: push back once with your reasoning, then comply and note
the override in the plan's Notes.

> **Smaller models:** don't assess weight — present both question tables
> and ask.

The two questions below are not ceremony answers: the ceremony count stays at two (Manifesto Principle 10). They record what the plan builds on and what it must not break, for the panel's juror to read.

#### Light plans

A light plan is a plan of Type `docs`, or a plan with one slice and `Impl: same branch`. A light plan gets no shape question and writes no `Shape:` line. It still answers the kept-behaviour question: a light plan that touches existing behaviour writes the list, not `None:`. It writes `None: <reason>` only where it touches none. A one-slice same-branch plan can change existing behaviour, so "light, therefore `None:`" is a wrong answer. Every other plan answers both questions. The test needs the plan's Type, which step 6 asks: where the Type has no answer yet, ask the Type question first.

#### The shape question

Ask: **"What shape is this plan?"** The answer has three parts:

1. **The letter** — one of `V`, `A`, `H`, `I` or `O`, from the [feature-shapes](../feature-shapes/SKILL.md) skill.
2. **The layer that holds the complexity** — for example the data model, the UI, a protocol, or an integration.
3. **Who resolves it** — a technology expert, a domain expert or user, or nobody special.

Recommend an answer from the slices and the code they touch, and state the signal behind it. Step 6 writes the answer on the plan's existing `- **Shape:**` Status line, for example `- **Shape:** A — data model and its technology; a technology expert`. The letter comes first and alone as a word, with a space after it: `planShape` reads the first whitespace-separated word as the letter, so `A—data model` reads `UNKNOWN`. Where the author gives no letter, write no `Shape:` line; an absent line reads as no shape, not as "no shape needed".

No step here refuses a plan for a missing or unusual shape. `/plot-approve` reads the letter under the `Shape gates` config key.

**An O plan names its domain expert and its examples.** Where the letter is `O`, or a slice line carries `<!-- shape: O -->`, ask: **"Who is the domain expert, and which examples show the domain's rules?"** Step 6 writes the expert as a `- **Domain expert:** <name>` line in `## Status`, and the examples as a `### Domain examples` section under `## Design` that holds at least one Gherkin `Scenario:` line or one example table row. Under `Shape gates: all`, `/plot-approve` refuses an O plan without either: `shape-o-expert-unnamed` and `shape-o-examples-absent`.

> **Unattended (`PLOT_UNATTENDED=1`):** do not stop, and do not wait for a prompt line. Write the section only from examples the plan's sources state, and write no `Domain expert:` line where no source names the person.
> `PLOT-UNASKED: Who is the domain expert, and which examples show the domain's rules? — default — proceeded; <what was left unwritten>, <reason>`

> **Unattended (`PLOT_UNATTENDED=1`):** do not stop, and do not wait for a prompt line. The agent that writes the plan is its author, so its proposal is the answer. It writes its own three-part `Shape:` line from its reading of the plan and the code. Where no letter fits, it writes no Shape line and logs the reason:
> `PLOT-UNASKED: What shape is this plan? — default — proceeded; no Shape line, <reason>`

> **Smaller models:** don't propose a letter — present the three parts and ask the author.

#### The kept-behaviour question

Ask: **"Which existing behaviour does this plan touch and must keep?"** Step 6 writes the answer as the `### Kept behaviour` list under `## Design`: one list item per behaviour, each naming the behaviour and where it lives (file and symbol, or command). Two lines replace the list:

- `None: <reason>` — the plan touches no existing behaviour. It is a claim, and only an author who looked can make it.
- `Not derived: <reason>` — the author could not derive the list. The panel's juror reads it as an open Overlap question and checks the code itself.

Propose a draft from the code the slices touch: the files and symbols each slice names, and the callers of each symbol it changes. The author corrects the draft. No parser reads the list and no gate refuses a plan without it; the panel's juror reads it.

> **Unattended (`PLOT_UNATTENDED=1`):** do not stop, and do not wait for a prompt line. The agent that writes the plan drafts it from the code its slices touch: the files and symbols each slice names, and the callers of each symbol it changes. Where it cannot locate the code, it writes `Not derived: <reason>` under `### Kept behaviour` and logs the reason. It never writes `None:` for a list it did not derive.
> `PLOT-UNASKED: What existing behaviour does this plan keep? — default — proceeded; Not derived, <reason>`

> **Smaller models:** don't draft from the code — ask the author for the list. Unattended, write `Not derived: <reason>`.

### 5. Ask the Design Question

This is a step of its own, not a third ceremony question: the ceremony
count stays at two (Manifesto Principle 10). It decides whether the plan
starts in `Design` instead of `Draft`.

Ask: **"Does this plan carry significant design decisions?"** — choices
that need a written spec before anyone approves the plan, such as a new
data model, a changed contract, or an architecture the slices depend on.

- **Default: no.** Recommend `yes` only when the plan's weight and the
  conversation show such decisions. Without a clear yes, the plan starts
  in `State: Draft`.
- **yes** — step 6 writes `State: Design`, a `Design:` record, and an
  empty `## Spec` section.
- **no** — step 6 writes the plan as it does today: `State: Draft`, no
  `Design:` record, no `## Spec` section.

> **Smaller models:** don't recommend — ask the question in plain words
> and write `State: Draft` unless the user says yes.

> **Unattended (`PLOT_UNATTENDED=1`):** do not stop. Only an explicit answer counts: a line `Design: yes` or `Design: no` in the prompt. **Do not infer it from the title** or the description — a person decides design, and the fleet never does (`[decision-person-decides-design]` in the Decisions table of the archived story `plot-works-in-five-phases`). Any other prompt gives no answer: write `State: Draft` and continue to step 6.
> `PLOT-UNASKED: Does this plan carry significant design decisions? — default — proceeded; State: Draft`

### 6. Create the Plan

```bash
CREATE_DATE=$(date -u +%Y-%m-%d)
TEMPLATE=$(../plot/scripts/plot-config.sh get "Plan template" skills/plot/templates/plan.md)
DEFAULT_BRANCH=$(../plot/scripts/plot-host.sh default-branch)
```

Resolve the plan template via the `Plan template` config key (repo-root-relative path; falls back to the shipped template). Write `docs/plans/${CREATE_DATE}-<slug>.md` from it, substituting `<title>` and `<slug>`, and fill the `Review:` and `Impl:` Status fields with the step-4 answers.

**Write every slice under a `### <Name>` heading, including a plan with only one.** The heading goes on its own line above the slice's branch line in `## Slices`, and each branch gets its own heading. The heading text is the slice's name on the board and the title of its PR, so name what the slice is for, not its branch: `### Median of a tally`, not `### feature/tally-median`. `/plot-approve` refuses a plan that names a branch under no heading (`slice-unnamed`). Where the template carries a `### <Name>` placeholder, replace `<Name>`; where it carries none, add the heading:

    ### <Name>

    - `feature/<slug>` — <description>

**If the step-5 answer is yes**, the file differs from the template in three
places; the template files themselves stay `State: Draft`:

- Set `- **State:** Design`.
- Add `- **Design:** <CREATE_DATE>, <who>, cli` to the `## Status` block, in the shape of the other transition records. `<who>` is the person who answered yes: a handle from the `People` config key where the repo declares one, otherwise the git user name (`git config user.name`). `cli` is the channel, the value a terminal command writes in this record. Unattended, the answer came from a `Design: yes` line in the prompt, so `<who>` is `prompt`.
- Add a `## Spec` section after `## Design`, holding only
  `_To be filled in during Design._`

If the answer is no, or the question was skipped, write none of these.

**If this plan answers a tracker issue, record it as `- **Issue:** #<n>` in the
`## Status` block** (several, comma-separated, where one plan answers more than
one). The field is what makes the board drop that issue from its inbox — it
lists open issues *no plan references*, and reads this field to know. A plan
that answers an issue without naming it here leaves the issue sitting on the
board beside the plan that answered it.

It is a **dedicated field, not a mention**: plans cite `#NNN` constantly for PRs
and for history, so a body scan could not tell a signal from a citation. Only
this field counts. Leave it out when the plan answers no issue — the field is
optional, and an empty one is not a claim.

**Write the shape and the kept list from the step-4 answers.** Fill the template's `- **Shape:**` line with the three-part answer, letter first, for example `- **Shape:** A — data model and its technology; a technology expert`. Where the answer gave no letter, and for a light plan, remove the line's comment and write no value, so the line reads as no shape. Fill `### Kept behaviour` under `## Design` with one list item per behaviour, each naming the behaviour and where it lives:

    - The unattended Type default — `skills/plot-idea/SKILL.md`, step 6

For an O plan, write the `- **Domain expert:**` line after the `Shape:` line, and add `### Domain examples` under `## Design`, after `### Kept behaviour`, with the examples as Gherkin scenarios or an example table.

Or write the one line the answer gave: `None: <reason>` where the plan touches no existing behaviour, `Not derived: <reason>` where the author could not derive the list. Where the template has no `### Kept behaviour` subsection, add it under `## Design`, after `### Approach`.

**Record what each slice builds** — the deliverable named in step 3 — as a
`builds:` annotation on that slice's branch line in `## Slices`. The heading stays above the branch line, and the annotation stays on the branch line:

    ### Shared version helper

    - `feature/<slug>` — <description> <!-- builds: normalizeVersion, a shared version helper -->

**It belongs to the slice, never to the plan.** A plan builds several things and
each slice builds one; a plan-level list is searched as a whole and reported
against the wrong slice. The annotation must sit on the SAME line as the
backticked branch name — a wrapped continuation line is not read.

**Optional, like `Sprint:` and `Story:`.** A plan that builds nothing nameable —
a docs plan, a rejection, a measurement — writes nothing here and is not nagged.

The annotation is what makes the next plan's step-3 search possible: it is the
record of what this plan claimed to build, and `plot-plan-meta.sh` reports it as
`slices[].builds`.

**`Base:` is the other optional status field.** `- **Base:** <branch>` names the branch every slice of the plan is cut from and its PRs target, without `origin/`. Leave it out for a plan whose slices start from the default branch. Pull-request CI runs only into `main` and `sprint/**` (`ci.yml:5`), so a slice PR into any other base gets no `validate` check. A base that is absent or does not read holds the slice as `base-unreadable`, and the plan lookup for the slice's branch refuses with that reason; edit or remove `Base:` to clear it.

Ask the user what **Type** to use, presenting this reference:

| Type | Use when | Examples |
|------|----------|----------|
| `feature` | New user-facing functionality | API endpoint, UI component, CLI command |
| `bug` | Fixing a defect | Crash fix, data corruption, incorrect output |
| `docs` | Documentation-only | README updates, API docs, guides |
| `infra` | CI, build, tooling, release automation | GitHub Actions, Dockerfile, linter config, deps |

Always ask — don't infer from the title.

A configuration change on an `infra/` branch can also go with no plan at all. Write no plan file; open the PR with `../plot/scripts/plot-open-pr.sh --reason "<why>"`. The opener accepts this only where `Branch prefixes` lists `infra/`, and the PR body carries the reason. With no reason, or on any other prefix, it refuses as `plan-unknown`.

> **Unattended (`PLOT_UNATTENDED=1`):** stop unless the Type was given in
> `$ARGUMENTS`. **Do not infer it from the title** — that is the one thing the
> line above forbids, and being unattended is not a reason to start doing it.
> Type drives release notes and the version bump, so a wrong guess propagates
> well past this plan. Write no plan file.
> `PLOT-UNASKED: What Type is this plan (feature/bug/docs/infra)? — stopped — no plan file written`

**Where the plan file goes depends on the recorded answers:**

- **`Review: pr`, `Impl:` ≠ `same branch`** — new idea branch from the
  default branch (worktree-safe, does not check out the default branch):

  ```bash
  git fetch origin "$DEFAULT_BRANCH"
  git checkout -b idea/<slug> "origin/$DEFAULT_BRANCH"
  ```

- **`Review: pr`, `Impl: same branch`** — the work branch
  (`feature/<slug>` or type-appropriate prefix) is created instead, the
  plan is its first commit, and the draft PR opens from it (step 8). No
  idea branch; approval will be recorded in-file, not by merge.

- **`Review: in-session` or `ballot`, `Impl: same branch`** — the plan
  rides the work branch: create (or stay on) `feature/<slug>` (or the
  type-appropriate prefix) from the default branch; the plan file is its
  first commit. No idea branch exists in this flow.

- **`Review: in-session` or `ballot`, other `Impl:` answers** — the plan
  commits directly to the current branch (knowledge repos: the default
  branch). No branch is created.

**Report shared `builds:` names.** Once the plan file is written, read it back through `plot-plan-meta.sh` and pipe the JSONL to the `duplicate-builds` check:

```bash
PLAN_FILE="docs/plans/${CREATE_DATE}-<slug>.md"
META=$(../plot/scripts/plot-plan-meta.sh "$PLAN_FILE"); META_EXIT=$?
printf '%s\n' "$META" | node ../plot/scripts/board/plot-plan-checks.mjs duplicate-builds; CHECK_EXIT=$?
```

It is a report, like the deliverable search of step 3, and refuses nothing: the check exits 0 whether or not two slices share a name. Each output line names the plan file, the shared name and every branch that shares it. Show each line to the author and ask whether the slices build one element twice; the author decides. Read the exit codes, not the emptiness of the output: no output with both codes 0 means no shared name, and a non-zero `META_EXIT` or `CHECK_EXIT` means the report did not run. Say so in one line and continue. A plan with no `builds:` annotation, or one slice, prints nothing.

> **Unattended (`PLOT_UNATTENDED=1`):** run the report and proceed. Put each output line, or the line saying the report did not run, in the output.
> `PLOT-UNASKED: Do these slices build one element twice? — default — proceeded; the shared names are listed`

**Flag a slice branch whose name already has a merged PR.** A slice claim refuses such a name (`branch-merged-before`), so a plan that names one cannot start that slice. Ask the host about each branch of the new plan, and nothing else:

```bash
printf '%s\n' "$META" | jq -r '.waves[]?.branches[]?.branch' | while IFS= read -r BRANCH; do
  printf '%s\t%s\n' "$BRANCH" "$(../plot/scripts/plot-host.sh pr-merged "$BRANCH")"
done
```

Each output line names a branch and the host's answer: `merged`, `not-merged` or `unknown`. For a `merged` branch, tell the author that the name already has a merged PR and ask for a new branch name, then rename it in `## Slices` before the commit. For an `unknown` branch, say that the host could not answer, and continue. A `not-merged` branch needs nothing.

> **Unattended (`PLOT_UNATTENDED=1`):** rename nothing and proceed. Put each `merged` and `unknown` line in the output.
> `PLOT-UNASKED: Which new name should replace a branch whose name already has a merged PR? — default — proceeded; the merged names are listed`

### 7. Commit the Plan (and link it, best effort)

The **plan file is the plan**. Its `State:` field is what makes it visible to
every reader, so the commit must not depend on the index write succeeding:

```bash
git add docs/plans/${CREATE_DATE}-<slug>.md

# Convenience index for human browsing — best effort, and deliberately unable
# to fail plan creation.
mkdir -p docs/plans/active docs/plans/delivered 2>/dev/null || true
ln -sfn ../${CREATE_DATE}-<slug>.md docs/plans/active/<slug>.md 2>/dev/null || true
git add docs/plans/active 2>/dev/null || true

git commit -m "plot: <title>"
```

> **Why this is best-effort now.** Nothing reads `active/` to decide anything
> as of `feature/the-scan-derives-its-plan-list` (#254): readers enumerate the
> plan directory and group by the phase each plan declares. So a plan whose
> symlink is missing is fully visible, and a plan creation that failed *because*
> a symlink could not be written would be a real loss caused by a browsing aid.
> The plan file is staged first for the same reason — if anything below breaks,
> the commit still carries the plan.
>
> `ln -sfn`, not `ln -s`: re-running `/plot-idea` after an interrupted run
> repairs the link instead of failing on it.

Push per the flow: `git push -u origin idea/<slug>` (PR flow),
`git push -u origin <work-branch>` (same-branch flow), or, in the direct
flow, push the current branch. Where the current branch is the default
branch (knowledge repos — which is the point), land the commit with
`node ../plot/scripts/board/plot-state-cut.mjs --land`: it merges the default
branch into HEAD and pushes the record at the default branch through
`plot-push-main.sh`, which takes the push lock and pushes as the
`Writer app` on a GitHub origin where one is declared. Where `State branch`
is declared in `## Plot Config`, it also merges the state ref and pushes the
record at the state ref instead. Where the current branch is any other
branch, push it with `git push -u origin HEAD`; `--land` refuses that
checkout with exit 1 and pushes nothing.

### 8. Create PR (`Review: pr` only)

Create a **draft** PR (plan is still being written/refined):

```bash
../plot/scripts/plot-host.sh pr-create \
  --draft \
  --title "Plan: <title>" \
  --head idea/<slug> \
  --body "## Plan

See [\`docs/plans/${CREATE_DATE}-<slug>.md\`](../blob/idea/<slug>/docs/plans/${CREATE_DATE}-<slug>.md) on this branch.

Refine the plan, then mark ready for review. Once reviewed, run \`/plot-approve <slug>\` to record the approval.

---
*Created with \`/plot-idea\`*"
```

`pr-create` prints the PR's URL. If the plan's `## Status` names an `Issue:`,
reflect the draft on it through the tracker, passing that URL as the link:

```bash
../plot/scripts/plot-plan-state.sh docs/plans/${CREATE_DATE}-<slug>.md --phase draft --plan-link <pr-url>
```

It ends with `summary: tracker=<outcome>`; `none` means the plan names no
issue, `unaskable` means the repository declares no tracker. A `failed` write
is reported and never blocks the PR already created. The comment carries the
`<!-- plot:plan-link -->` marker, and every later phase edits that one comment
in place.

For `in-session`: no PR — the review happens now. Walk the user through
the plan section by section; their go is recorded by `/plot-approve` as
an in-file transition record. For `ballot`: point reviewers at the
committed plan file and collect ballots; `/plot-approve` records the
tally. Neither writes a `draft` reflection: there is no PR link to carry.

### 9. Update Board Status

If `## Plot Config` includes a project board (`owner/number`), update the plan PR status:

```bash
../plot/scripts/plot-update-board.sh <pr-url> "Planning" <owner> <number>
```

If no project board is configured, skip this step.

### 10. Summary — orient, don't enumerate

Close by telling the user where they are and what falls out next, and
why (Principle 11). Adapt to the recorded answers, e.g. for
`in-session` + `same branch`:

> Plan drafted on `feature/<slug>` (`docs/plans/<date>-<slug>.md`) —
> review it with me now; nothing else is created until you approve.
> On your go I record the approval in the file (`/plot-approve <slug>`),
> then `/plot-implement <slug>` starts the work on this same branch —
> one PR at the end carries plan + code.

And for `pr`:

> Plan drafted on `idea/<slug>`, draft PR open — refine, then mark ready
> for review. After review, `/plot-approve <slug>` merges it (that IS
> the approval), and `/plot-implement <slug>` fans out the
> implementation branches.

For a plan created in `State: Design`, on any review channel:

> Plan created in Design on `<branch>` (`docs/plans/<date>-<slug>.md`). The next work is the design: fill in `## Spec` before anyone approves the plan. A named person approves a Design plan: `/plot-approve <slug>` records the approval with `--who <handle>`, a handle from `People`. With `Review: pr`, the merge of the plan PR is not the approval. With `Review: ballot`, the tally is the approval.

Include exactly one Progress line. For a plan in `State: Draft`, print `Progress: [x] Draft > [ ] Approved > [ ] Delivered > [ ] Released`. For a plan in `State: Design`, print `Progress: [x] Draft > [x] Design > [ ] Approved > [ ] Delivered > [ ] Released`.
