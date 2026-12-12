---
name: plot
description: >-
  Git-native planning dispatcher. Analyzes current git state and suggests the next action.
  Activates on /plot or when managing planned work through git branches and PRs.
  Spoke commands: /plot-idea, /plot-approve, /plot-deliver, /plot-reject, /plot-reconcile, /plot-release, /plot-sprint.
globs: []
license: CC0-1.0
metadata:
  author: eins78
  repo: https://github.com/plot-pm/plot
  version: 2.38.0
compatibility: Designed for Claude Code and Cursor. Requires git. Host operations (PRs, default branch) go through plot-host.sh (GitHub or Bitbucket).
---

# Plot

Lean, git-native planning system. Plans are markdown files on branches, PRs are workflow metadata, git is the source of truth. Plans merge to main before implementation begins; one plan can spawn multiple implementation branches, one per slice, landing in heading order. Works with any team composition — human, AI-assisted, or fully agentic.

**Activation guard:** this skill acts on `/plot` commands and explicit
plan-management requests — nothing else. Plot being installed is not an
instruction to add ceremony anywhere: a trivial ask (a rename, a factual
question, a one-line fix) gets helped directly — no plan, no branch
policy, no PR ceremony. Ceremony scales with weight (Manifesto P10), and
the weight of most requests is zero.

> **Human-facing tutorial:** [intro-to-using-plot.md](intro-to-using-plot.md). The instructions below are the dispatcher's reference manual.

## Setup

Add a `## Plot Config` section to the adopting project's `CLAUDE.md`:

    ## Plot Config
    <!-- Optional: uncomment if using a GitHub Projects board -->
    <!-- - **Project board:** owner/number (e.g. eins78/5) -->
    - **Branch prefixes:** idea/, feature/, bug/, docs/, infra/
    - **Plan directory:** docs/plans/
    - **Active index:** docs/plans/active/
    - **Delivered index:** docs/plans/delivered/
    - **Sprint directory:** docs/sprints/
    - **Story directory:** docs/stories/
    - **Story index:** README.md
    <!-- Optional: override the shipped plan template with a project's own -->
    <!-- - **Plan template:** .plot/templates/plan.md -->
    <!-- Optional: override the shipped worker prompt template -->
    <!-- - **Worker prompt template:** .plot/templates/worker-prompt.sh -->
    <!-- Optional: only when origin/HEAD detection picks the wrong branch -->
    <!-- - **Main branch:** develop -->
    <!-- Optional: the tracker project keys this repo's work lives in.
         Scopes the issue inbox; absent leaves it unscoped. NOT Branch prefixes. -->
    <!-- - **Ticket prefixes:** PROJ-A, PROJ-B -->
    <!-- Optional: override the "shipped code" pattern the no-changeset scan
         (reconcile section 22) uses to decide a merge needs a release note.
         The value is an extended regex over repo-relative paths, read
         with `plot-config.sh get-raw` so its ( ) and , survive.
         Absent, it defaults to Plot's own layout. -->
    <!-- - **Shipped code paths:** ^(backend/.*/src/main/|frontend/) -->

Helpers read these keys via `scripts/plot-config.sh get <key> [default]` —
use it instead of grepping `CLAUDE.md`.

`Ticket prefixes` names the tracker projects this repository's work lives in, and scopes the issue inbox to them. It is a different key from `Branch prefixes` above, which names git branch prefixes — the two sit adjacent and only this sentence keeps them apart. Set it when the tracker is a shared instance: the inbox's default query scopes by assignee and by resolution, so without it a board can show another team's tickets. It takes a list, because a repository mapping to several projects is the normal case; adoption seeds one prefix and a person adds the rest. Absent leaves the query unscoped, exactly as before.

`Story directory` and `Story index` are read by the `story-tracking` skill and
by the board. Documentation-style repos that aggregate other repos
conventionally set `stories/`; code repos keep `docs/stories/`, beside
`docs/plans/`.

`Story index` names **one** file — the repo's top-level README — and it indexes
every story in the repo, including those in sub-unit homes. An index nested
inside the story directory is too easy to miss to serve as the front door.
Group entries by unit when the repo has several homes; length is not a reason
to move the list, and when completed stories start crowding the active ones,
move only those into `<story directory>/README.md`.

**Optional — override the plan template.** Set a `Plan template` key (a
repo-root-relative path) to replace the shipped plan template with a project's own
(extra Status fields, project prompts, a Definition-of-Done reminder, etc.).
`/plot-idea` resolves it with `plot-config.sh get "Plan template"
skills/plot/templates/plan.md`, so the configured file wins and the shipped
template is the fallback. It is a complete template, not a fragment — keep its
structural fields in sync with the shipped one.

**Optional — override the worker prompt template.** `Worker prompt template`
does the same for `.plot/worker-prompt.sh`, the file `plot-worker-loop.sh`
sources on every prompt of every agent. `/plot-init` writes it once through
`scripts/plot-install-prompt.sh`, which never overwrites an existing file, and
nothing reads the template again after adoption — the loop always sources
`.plot/worker-prompt.sh` itself. A desk's loop sources the main checkout's copy, and reads a declared agent's charter from the main checkout too; it falls back to the desk's own copy, with one log line, only where git cannot name the main checkout. Set the key when a project wants different
starting wording for the prompts it generates.

## Model Guidance

| Steps | Min. Tier | Notes |
|-------|-----------|-------|
| 1. Read State | Small | Git/gh commands, file listing |
| 2. Detect Context | Small | Branch name pattern matching |
| 3. Detect Issues | Small (most), Mid (overlap) | Overlapping plans (3+ shared words) needs mid-tier |
| 4. Status Summary | Small | Template formatting |
| Hygiene summary | Small | Run the reconcile scan, read its one summary line |
| Sprint listing | Small | File listing, date arithmetic |
| Sprint countdown | Small | Date comparison, checkbox counting |

All dispatcher steps are mechanical except the "Overlapping plans" heuristic in step 3, which requires comparing plan titles. A small model should skip title comparison and only flag exact slug duplicates.

## Lifecycle

### Feature / Bug (full lifecycle)

```mermaid
flowchart LR
    subgraph Planning
        A["/plot-idea"] -->|draft PR| B["Refine &<br/>slice branches"]
        B -.->|"optional: tracer-bullets"| B2["Tracer on<br/>idea branch"]
        B2 --> C
        B -->|"⏳ gh pr ready"| C["Review plan"]
    end
    subgraph Approval
        C -->|"⏳ /plot-approve<br/>(or PR already merged)"| D["Plan merged<br/>impl PRs created"]
    end
    subgraph Implementation
        D -.->|"optional: tracer-bullets"| D2["Tracer branch<br/>merged first"]
        D2 -->|"create remaining branches"| E
        D -->|"⚡ create branches"| E["Work on<br/>impl branches"]
        E -->|"⏸ draft → review → merge<br/>(standard code review)"| F["All impls<br/>merged to main"]
    end
    subgraph Delivery
        F -->|"⚡ /plot-deliver"| G["Plan delivered"]
        G -.->|"⚡ /plot-reject"| D
    end
    subgraph Release
        G -->|"⚡ /plot-release rc"| H["RC tag +<br/>checklist"]
        H -->|"⏸ Testing"| I{"All verified?"}
        I -->|"no: fix → new RC"| H
        I -->|"⏳ sign-off"| J["⚡ /plot-release"]
    end
```

Legend: ⚡ automate ASAP · ⏸ natural pause · ⏳ human-paced

### Docs / Infra (live when merged)

```mermaid
flowchart LR
    A["/plot-idea<br/>(optional)"] -->|draft PR| B["Refine plan"]
    B -->|"/plot-approve<br/>(if planned)"| C["Impl branch"]
    C -->|"code review<br/>& merge"| D["Merged to main<br/>LIVE"]
    D -->|"/plot-deliver<br/>(if planned)"| E["Plan delivered"]

    F["Direct branch<br/>(no plan)"] -->|"code review<br/>& merge"| D
```

### Sprint Lifecycle

```mermaid
flowchart LR
    A["/plot-sprint<br/><slug>: <goal>"] -->|"⏸ drafting"| B["Planning"]
    B -->|"⏳ /plot-sprint commit"| C["Committed"]
    C -->|"⚡ /plot-sprint start"| D["Active"]
    D -->|"⏳ /plot-sprint close"| E["Closed"]
```

Sprints are an optional temporal lens over plans. Sprint files live in `docs/sprints/`, committed directly to main. See `/plot-sprint` for full details.

### Direct Work (no planning step)

Small features, bug fixes, docs, and infra tasks go directly to a PR:

```
feature/<slug>  →  PR  →  merge
bug/<slug>      →  PR  →  merge
docs/<slug>     →  PR  →  merge
infra/<slug>    →  PR  →  merge
```

## Phases

### Plan States

| State | Meaning | Trigger | Transition Pacing |
|-------|---------|---------|-------------------|
| Draft | Plan being written/refined | `/plot-idea` | ⏸ natural pause (writing) |
| Design | Optional. Plan needs design work before approval | `/plot-idea` design question, or *Needs design* later | ⏸ natural pause (design) |
| Approved | Plan merged, impl branches created | `/plot-approve` | ⏳ human-paced (review) → ⚡ automate (branch creation) |
| Delivered | All impl PRs merged, plan delivered | `/plot-deliver` | ⏸ natural pause (implementation) → ⚡ automate (delivery) |
| Delivered → Approved | Premature delivery reversed | `/plot-reject` | ⚡ automate |
| Released | Included in a versioned release | `/plot-release` | ⚡ automate (RC tag) → ⏸ testing → ⏳ sign-off → ⏳ human-paced (version bump, tag, push) |

The Release phase includes an RC verification loop. Testing is a board phase, not a plan state; the release checklist tracks it per plan. The `tracer-bullets` skill can be used during Draft (to validate before approving) or Approved (as first implementation branch) — it is a sibling skill, not a plot phase.

### Sprint Phases

| Phase | Meaning | Trigger | Transition Pacing |
|-------|---------|---------|-------------------|
| Planning | Sprint being drafted, items selected | `/plot-sprint <slug>: <goal>` | ⏸ natural pause (drafting) |
| Committed | Team agreed on sprint contents | `/plot-sprint <slug> commit` | ⏳ human-paced (agreement) |
| Active | Sprint running, work in progress | `/plot-sprint <slug> start` | ⚡ automate ASAP |
| Closed | Timebox ended, retro captured | `/plot-sprint <slug> close` | ⏳ human-paced (retrospective) |

## Conventions

- **Branch prefixes:** `idea/` (plans), `feature/`, `bug/`, `docs/`, `infra/` (implementation)
- **Plan files:** `docs/plans/YYYY-MM-DD-<slug>.md` — date-prefixed, never move once created
- **Active index:** `docs/plans/active/<slug>.md` — symlinks to Draft/Approved plans
- **Delivered index:** `docs/plans/delivered/<slug>.md` — symlinks to Delivered plans
- **Plan PR:** starts as draft (being refined), marked ready with `gh pr ready`, titled `Plan: <title>`
- **Impl PRs:** draft, created by `/plot-approve`, reference the plan on main
- **Sprint files:** `docs/sprints/YYYY-Www-<slug>.md` — ISO week-prefixed, committed directly to main
- **Sprint active index:** `docs/sprints/active/<slug>.md` — symlinks to active sprints
- **User questions:** When a step says "ask", "propose", "warn and confirm", or "list and ask", use the `AskUserQuestion` tool (Claude Code) or `ask_question` (Cursor). This ensures the agent pauses for a real answer instead of continuing with assumptions.
- **Nobody to ask:** When `PLOT_UNATTENDED=1` is set, the question tool is not called at all — each question site declares whether to take its documented default, refuse, or stop cleanly, and every skipped question is named in the output. The variable answers *may I ask?*, never *may I proceed?*: gates refuse in both modes. See [Running unattended](docs/unattended.md).

## Guardrails

- `/plot-approve` requires plan PR to be non-draft or already merged — no approving unreviewed plans
- `/plot-deliver` requires all impl PRs merged — no premature delivery
- `/plot-release` requires delivered plans — cannot release undelivered work; verifies readiness but does not execute release steps without user confirmation
- `/plot-reject` requires plan to be in Delivered phase — cannot reject Draft or Approved plans
- `/plot` detects orphan impl branches (no approved plan) — prevents coding without context
- `State:` field in plan files is machine-readable — every command checks current phase before acting

## Branch Safety (Worktree Compatibility)

**Never check out `main` locally.** All plot commands run on topic branches. This is essential for worktree-based workflows (e.g. `claude --worktree`) where `main` is already checked out in the primary working tree, but it's good practice everywhere.

| Instead of | Do this |
|------------|---------|
| `git checkout main` | `git checkout -b plot/<action> origin/main` (disposable branch) |
| Reading files from main | `git fetch origin main` then `git show origin/main:<path>` |
| Pushing updates to main | `scripts/plot-push-main.sh <branch> main` (direct push, and reports whether protection was bypassed) or create+merge a PR |
| Switching to an existing branch | You're likely already on it in a worktree; otherwise `git checkout -b <name> origin/<name>` |

This applies to all spoke commands. `git checkout -b <new-branch> origin/main` is fine — it creates a new branch without checking out main.

## Flexibility

Natural language overrides are expected and should be honored. Users may say:

- **Batch:** "Approve and deliver in one go" — run `/plot-approve` then `/plot-deliver` sequentially
- **Skip:** "Skip the PR, just merge" — bypass draft PR if the user has context
- **Branch override:** "Use `feature/my-name` instead" — accept non-standard branch names
- **Combine:** "Create the plan and add it to the sprint" — chain `/plot-idea` + `/plot-sprint`
- **Abbreviate:** "Deliver everything" — iterate over all active plans

**Relationship:** Guardrails protect (prevent data loss, enforce phase ordering). Flexibility serves (reduce ceremony when the user knows what they want). If an override would violate a guardrail, confirm with the user before proceeding.

## What Goes Where

| Concern | Reusable Skill (SKILL.md) | Project CLAUDE.md |
|---------|--------------------------|-------------------|
| Workflow steps & lifecycle | Yes | No |
| Branch naming conventions | Yes (defaults) | Override if different |
| Directory paths | No | Yes (`docs/plans/`, etc.) |
| Project board (`owner/number`) | No | Yes |
| Merge strategy preference | No | Yes |
| Release note tooling | No | Yes (or auto-detected) |
| Sprint cadence / dates | No | Yes (or in sprint file) |

**Rule of thumb:** If it changes per project, it belongs in CLAUDE.md. If it's the same everywhere, it belongs in the skill.

See `skills/plot/templates/claude-md-snippet.md` for a ready-to-paste template.

## Local Status Board

Plot ships a local Kanban board for maintainers who want a glanceable view of plan phases without GitHub auth or latency. Start it with:

```bash
pnpm board   # serves http://localhost:<Board port>, default 7777
```

The port is the `Board port` key in `## Plot Config` (read from `CLAUDE.md`, else `AGENTS.md`). A second checkout on one machine declares its own port there once, and `/plot-board` binds it. Plot's own `pnpm board` script reads the key too; a project whose `Board command` is a script of its own passes the key's value to the server as `PORT`, so the restart command the board shows binds the declared port. `/plot-board --port N` and `PORT=N pnpm board` override the key for one run.

`/plot-fleet`'s supervisor label follows the same shape: `PLOT_FLEET_LABEL` when set, else the `Fleet label` config key, else `com.plot-pm.fleetd`. A second checkout declares its own `Fleet label` once instead of exporting the variable for every `--start`/`--status`/`--stop`. See `skills/plot/units/README.md`.

The board renders the declared phases as columns, from the project's plans, and offers **multi-select sprint and story filters** (URL state: `?sprint=a,b` and `?story=c,d`; the two intersect). It reads plans through `plot-plan-meta.sh` — the same plan-format contract the rest of Plot uses — so canonical and front-matter plans both render, and directory locations come from `## Plot Config` (`Plan directory`, `Sprint directory`, `Story directory`). It is a read-only, local-only tool with no external dependencies at runtime.

The board is a TypeScript package, `@plot-pm/board` (`packages/board`, vite + react + shadcn + zod). The plugin ships a single prebuilt artifact, `scripts/board/board-server.mjs`, so `pnpm board` works with no install step; the source is only needed to rebuild it (`pnpm build:board`). Because it is a built binary rather than a skill step, it has no row in the Model Guidance table — but keeping it working is part of the [Definition of Done](../../docs/definition-of-done.md).

## Sibling Skills

Plot works with standalone development strategy skills. These are not plot spokes — they have their own workflows and can be used independently, but they ship with this plugin. Plot references them at appropriate moments.

### challenge-the-plan

Interrogates a plan through adaptive interviews (technical, domain, UX, non-functional) before approval. Natural slot in the lifecycle: after `/plot-idea` refinement, before `gh pr ready` / `/plot-approve` — wrong directions get caught while they still cost markdown edits, not code. Works on any PLAN/SPEC/STORY file; no plot conventions required.

### story-tracking

Stories (`<story directory>/{slug}/`, per the `Story directory` key) are the long-running umbrella around plans: research, decisions, and session narrative that span multiple plans and sessions. Plans stay the approved, actionable units. A story references its plans; a plan's `## Context` may link back to the story. Neither requires the other — see the `story-tracking` skill.

### tracer-bullets

Plans can define a `### Tracer` subsection in `## Slices` (see plan template). When using `### Tracer`, wrap remaining branches in a `### Implementation` subsection. `/plot-approve` step 2b reads the `### Tracer` heading for a Draft plan, and reads the `<!-- spike -->` annotation for a Design plan. Format:

```markdown
### Tracer
- `feature/<slug>-tracer` — <thin slice description>
  Layers: <layer> → <layer> → <layer>
  Proves: <what this validates>
  Status: Not started | In progress | Complete
```

**Pre-approval (Draft):** Tracer code lives on the `idea/<slug>` branch alongside plan files. Update `Status:` to `Complete` and add a `## Tracer Results` section with findings. Tracer code carries forward when the plan PR merges.

**Post-approval (Approved):** Create `feature/<slug>-tracer` branch from main. Merge the thin slice before creating remaining implementation branches.

`/plot-approve` step 2b suggests a tracer bullet when uncertainty or feature size warrants it.

## Slices Completed by a Direct Push

A repository that takes changes on the default branch directly ends a slice as commits, not as a merged PR. The slice line names them after an arrow, the commit spelling of `→ #N`:

```markdown
- `docs/foo` — description → commit abc1234
- `docs/bar` — two pushes → commit abc1234, def5678
- `docs/baz` — pushed in another repository → owner/repo@abc1234
```

A commit is 7 or more lowercase hex digits. Both slice dialects read the arrow from the line that carries the branch name, and `plot-plan-meta.sh` reports it as `waves[].branches[].commits`.

- **Done means every named commit is on the default branch.** `/plot-deliver` fetches the default branch and asks git whether each commit is reachable from `origin/<default>`. A commit that is not there keeps the slice open. The commits decide the slice: a PR under the same branch name neither completes it nor blocks it.
- **Slice eligibility reads the same commits.** `plot-fleet-scan.sh` reads a slice as merged once its commits are on `origin/<default>`, so the next slice in heading order can open. Unlike a PR, the scan treats this as evidence for the slice gate only; it never starts a delivery by itself.
- **A commit in another repository cannot be read.** Plot has no host operation that answers reachability in a foreign repository, so a slice that names only `owner/repo@abc1234` stays open and `/plot-deliver` says why. Mark it `<!-- deferred: <reason> -->`, or name a commit of this repository.
- **A PR slice is unchanged.** `→ #N` and `→ owner/repo#N` work as before, and one plan may mix both kinds.

**An arrow inside an HTML comment or a code span is quoted, not written.** A slice line's `<!-- tests: … -->` comment that quotes `→ owner/repo#1`, or a backticked `` `→ #7` ``, names no PR and no commit, and it does not make a list item a claim. This also holds for a real arrow placed inside a comment: write `→ #N` outside every comment. `unquoted` (`rules/cross-repo-reference.ts`) holds the rule, and `plot-plan-meta.sh` applies the same mask.

## Slices in Another Repository

A plan whose `Impl:` is `other repo` claims branches that live outside this one. The one written form is:

```markdown
- `<branch>` — <repo>: <description> → owner/repo#N
```

The backticked branch keeps the same claim-line shape every slice uses, read identically regardless of which repository it names. `<repo>` names the repository the branch lives in. Written as an `owner/repo:` prefix at the start of the description — after the backticked branch, its comments and its separator — the parser reads it as the slice's repository (`sliceForeignRepo`, `rules/slice-foreign-repo.ts`). Any other prose there, and a repository named later in the description, is for a human reader and the parser does not read it. `→ owner/repo#N` is the reference that makes the slice checked against that repository's own PR rather than this one's. A Bitbucket repository has no literal "owner": use the workspace slug in its place —

```markdown
- `feature/x` — ewz-kus-portal (Bitbucket): the slice → ewz-kus-ws/ewz-kus-portal#42
```

**A foreign branch with no `→ owner/repo#N` reference is checked against this repository's host.** `deliverabilityOf` asks this repository's PR index by branch name and then `prMerged(branch)` for every backticked branch that carries no reference, the same as for a same-repo branch, and `plot-impl-status.sh` asks this repository's `pr-list --branch`. An arrow with no `#N` gives no reference, so a line with such an arrow reads the same as a line with no arrow. Add `→ owner/repo#N` as soon as the foreign PR opens. This is the same discipline every same-repo slice follows: push the first real commit, open the PR, append `→ #N`.

**The pulse reads an arrowed foreign slice from its own repository's host.** The fleet scan asks that host once per scan for the PR `→ owner/repo#N` names. The slice reads `merged` where that PR merged, so it can complete and the slice below it can open; `foreign` where the PR is open or closed, or where the line has no arrow; and `unknown` where that host cannot answer. The fleet never claims or dispatches a foreign slice, in any of these states.

**`owner/repo@branch` is not a form.** `@` already names a commit in another repository (above); a second meaning for `@` would make that line ambiguous.

### Plans from a planning repository

**`Plan source` names a local clone of a separate planning repository.** A code repository declares it in its own `## Plot Config`: `- **Plan source:** ~/work/acme-plans`. The value is a path — absolute, starting with `~/`, or relative to the repository root — and never an `owner/repo`. With no `Plan source` key, plans come from this repository and nothing in this section applies.

**The fleet runs in the code repository.** The desk, the claim, the CI run, the pull request, the review and the merge live in the code repository's git and host. Only the plan read and the record writes cross into the planning clone: fleetd fetches the clone's default branch and reads plans at its `origin/<default>`, through the clone's own `Plan directory`, indexes and `Branch prefixes`.

**A line is native in the code repository where it names that repository.** Its `owner/repo:` prefix or its `owner/repo#N` reference must name the code repository. A line that places no repository belongs to the planning repository and is never started from the code repository. So the same line is foreign in the planning repository and native in the code repository it names:

```markdown
- `feature/login` — acme/portal: the login form → acme/portal#42
```

In `acme/plans` this line is foreign; in `acme/portal`, with `Plan source` pointing at a clone of `acme/plans`, the fleet claims and dispatches it.

**Records land in the planning clone.** The `Started:` record, the brief and the `→ owner/repo#N` reference are written into the plan file in the planning clone and pushed to its default branch, or to its `State branch` where it declares one. Nothing is recorded in the code repository. The reference is always the long form (`→ acme/portal#42`), because a short `#N` in the planning repository names a pull request of the planning repository.

**Delivery stays an action of the planning repository.** Once every slice has merged, as the code repository's host answers through `mergedAt`, the fleet runs `plot-deliver.sh` in the planning clone, so the `State:` line carries that script's receipt there. A slice in a third repository whose pull request is still open keeps the plan out of delivery.

**A clone that does not answer refuses by name.** The fleet scan reads no plans and names one of these reasons (`rules/planning-clone.ts`):

- `clone-unreadable` — the path holds no git repository that answers.
- `no-origin` — the clone has no `origin`, or its URL names no `owner/repo`.
- `no-default-branch` — the clone's `origin/<default>` does not resolve.
- `not-fetched` — this process has not fetched the clone yet.
- `fetch-failed` — the last fetch of the clone failed.
- `own-plans-unread` — this repository's own plans could not be read, so `two-homes` cannot be ruled out.
- `same-repository` — the clone is this repository.
- `two-homes` — this repository still holds an unfinished plan of its own.

An unreadable clone reads as *not known*, never as *this repository*: the fleet claims, delivers and records nothing.

## Troubleshooting

### Plan PR has merge conflicts

The `idea/<slug>` branch has diverged from main. You should already be on this branch (or in a worktree for it).

```bash
git fetch origin main
git rebase origin/main
# Resolve conflicts
git push --force-with-lease
```

Then retry `/plot-approve <slug>`.

### Implementation PR fails CI

1. Check CI logs: `gh pr checks <number>`
2. Fix on the implementation branch, push
3. Wait for CI to pass, then merge normally

If CI is flaky or irrelevant to this PR, the human decides whether to merge anyway.

### Premature delivery (incomplete branches)

`/plot-deliver` was run before all branches were built (e.g., branch verification gate wasn't in place). Options:

1. **Reject** — `/plot-reject <slug>` to move back to Approved, then build remaining branches
2. **Fix forward** — if the gap is small, build remaining branches and re-deliver without rejecting

### Delivery check finds incomplete work

`/plot-deliver` reports partial/missing deliverables. Options:

1. **Hold off** — go finish the work, then re-run `/plot-deliver`
2. **Deliver anyway** — accept the gap (the skill asks for confirmation)
3. **Update the plan** — if scope changed, edit the plan file on main to match what was actually built, then re-run `/plot-deliver`

### Plan file Phase is out of sync

If the `State:` field doesn't match reality (e.g., plan says "Draft" but PR is merged):

```bash
git fetch origin main
git checkout -b plot/fix-phase-<slug> origin/main
# Fix the `State:` field in docs/plans/YYYY-MM-DD-<slug>.md
git add docs/plans/YYYY-MM-DD-<slug>.md
git commit -m "plot: fix phase for <slug>"
scripts/plot-push-main.sh plot/fix-phase-<slug> main
```

If the helper reports `rejected` (exit 1), fetch `main` again, rebase
`plot/fix-phase-<slug>` onto `origin/main`, and re-run the push — same as the
retry `commitAndPush` runs internally. A `bypassed` or `unknown` report means
the fix landed — pass it on, don't retry.

### Orphan implementation branch

`/plot` warns about impl branches with no approved plan. Options:

1. **Create the plan retroactively** — `/plot-idea <slug>: <title>`, approve it
2. **Just merge it** — if the work is small, skip the plan and merge directly
3. **Delete the branch** — if the work is abandoned

### Release check finds missing release notes

`/plot-release` cross-check reports gaps. Options:

1. **Add the missing entries** — update CHANGELOG.md or add changeset files
2. **Proceed anyway** — if the gap is intentional (internal change, no user impact)
3. **Go back to deliver** — if a plan was missed entirely

### Sprint past end date with incomplete must-haves

`/plot-sprint close` shows incomplete must-haves. Options:

1. **Close anyway** — must-haves stay unchecked in place as a record
2. **Move to Deferred** — explicitly acknowledge they didn't make the timebox
3. **Extend the sprint** — edit the End date (but consider: is this hiding a scope problem?)

## Automation Output

When the conversation context indicates automation, append a fenced JSON block after the normal human-readable summary. Normal output is always produced first — JSON is appended, never replaces.

### Detection

Automation mode is active when any of these are true:
- Words like "automation", "machine-readable", "ralph" appear in conversation context
- `Output format: json` is set in the project's `## Plot Config`

### Schema

Each spoke skill appends a `json plot-output` fenced block:

```json
{
  "command": "/plot-deliver",
  "slug": "sse-backpressure",
  "phase": "Delivered",
  "status": "delivered",
  "prs": [{"number": 12, "state": "MERGED"}, {"number": 13, "state": "MERGED"}],
  "sprint": "week-1",
  "next_action": "/plot-release",
  "message": "All implementation PRs merged. Plan delivered."
}
```

| Field | Type | Description |
|-------|------|-------------|
| `command` | string | Which skill produced this output |
| `slug` | string | The plan or sprint slug |
| `phase` | string | Current phase after this action |
| `status` | string | Result: "created", "approved", "delivered", "rejected", "released", "error" |
| `prs` | array? | PR numbers and states |
| `sprint` | string? | Sprint slug if plan is in a sprint |
| `next_action` | string | Suggested next command |
| `message` | string | Human-readable one-line summary |

### Progress Object (optional)

For plan lifecycle commands, include a `progress` field:

```json
"progress": {"draft": true, "approved": true, "delivered": true, "released": false}
```

## Dispatcher

The `/plot` command analyzes current git state and suggests the next action.

### Decision Tree

```mermaid
flowchart TD
    Start["/plot"] --> ReadState["Read: current branch,<br/>active plans, open PRs"]
    ReadState --> OnIdea{On idea/* branch?}
    OnIdea -->|yes| PlanDraft["Show plan status<br/>Suggest: refine, gh pr ready,<br/>or /plot-approve"]
    OnIdea -->|no| OnImpl{On impl branch?}
    OnImpl -->|yes| HasPlan{Has approved plan?}
    HasPlan -->|yes| ImplStatus["Show impl PR status<br/>Suggest: keep working,<br/>mark ready, or /plot-deliver"]
    HasPlan -->|no| Orphan["Orphan branch!<br/>Suggest: /plot-idea first"]
    OnImpl -->|no| OnMain{On main?}
    OnMain -->|yes| ListPlans["List active plans +<br/>delivered plans awaiting release<br/>Suggest next action"]
    OnMain -->|no| Other["Show general status"]
```

### 1. Read State

Gather context in parallel:

```bash
# Current branch
BRANCH=$(git branch --show-current)

# Active plans on main
ls docs/plans/active/ 2>/dev/null

# Delivered plans
ls docs/plans/delivered/ 2>/dev/null

# Active sprints
ls docs/sprints/active/ 2>/dev/null

# Open PRs on idea/ branches
gh pr list --json number,title,headRefName,isDraft,state --jq '.[] | select(.headRefName | startswith("idea/"))'

# Open PRs on impl branches (feature/, bug/, docs/, infra/)
gh pr list --json number,title,headRefName,isDraft,state --jq '.[] | select(.headRefName | startswith("feature/") or startswith("bug/") or startswith("docs/") or startswith("infra/"))'
```

Also run the bash helpers if a specific slug is in context:
- `./scripts/plot-pr-state.sh <slug>` — plan PR state
- `./scripts/plot-impl-status.sh <slug>` — impl PR states

Shared helpers (use these instead of hand-parsing):
- `./scripts/plot-plan-meta.sh <plan-file>...` — plan metadata as JSON (phase, type, branches, PRs); the plan-format contract
- `./scripts/plot-config.sh get <key> [default]` — `## Plot Config` reader (incl. the optional `Plan template` and `Worker prompt template` override keys)
- `./scripts/plot-install-prompt.sh [--check]` — write `.plot/worker-prompt.sh` from the shipped template where absent; report `stale`/`present` where one exists and never overwrite it

**Hygiene summary** (drift made ambient): run the reconcile scan and read only its final summary line —

```bash
./scripts/plot-reconcile-scan.sh --offline 2>/dev/null | tail -1
# summary: drift=0 merged_not_delivered=0 stale=0 claims=0 attention=0 concurrent=0 unreleased_delivered=0 unsliced_waves=0 prose_wave_names=0 index_drift=0 pr_source=off main=main
```

`--offline` is deliberate here: it skips both the `git fetch` **and** the git-host `pr list` network call, so `/plot` stays instant and never blocks on the network or spends API quota (the full `/plot-reconcile` still does the precise, host-backed sweep). The trade-off is a looser `stale` count — offline it can't see which branches still have an open PR, so `pr_source=off` and stale-branch counts are advisory only; the hygiene line still points at `/plot-reconcile` for the authoritative report. (Prefix with `timeout 10` where available as a belt-and-braces guard.) If `drift`, `merged_not_delivered`, `stale`, or `attention` is non-zero, feed the counts into the Status Summary's hygiene line (step 4); `concurrent`, `unsliced_waves`, `prose_wave_names` and `index_drift` are informational and never count. `unsliced_waves` is the count of slice headings carrying more than one branch — a shape `/plot-reslice` can repair; `prose_wave_names` is the count of slice names too long to be a label — a plan rename; and `index_drift` is the convenience-index gap — since the phase grouping is derived from plan content, nothing depends on a symlink. All three are non-blocking, so none is a hygiene finding and none may appear in the line. If the scan is missing, fails, or times out, skip silently — the hygiene line is ambient awareness, never a blocker.

### 2. Detect Current Context

**Orientation contract (Manifesto Principle 11):** every suggestion this
dispatcher makes names three things — where the work stands, which
artifact falls out next, and *why that artifact exists*. "Run
`/plot-approve`" is a procedure; "the plan is reviewed — recording the
approval makes it safe to implement from" is orientation. Users should
never need to memorize the pipeline; this command is the pipeline telling
them where they are.


**If on an `idea/*` branch:**
- Read the plan file from `docs/plans/<slug>.md` on this branch
- Check plan PR state (draft / ready / merged)
- Suggest:
  - If plan PR is draft: "Plan is still a draft. Refine it, then run `gh pr ready <number>` when ready for review."
  - If plan PR is non-draft (ready for review): "Plan is ready for review. Run `/plot-approve <slug>` — merging it records the approval."
  - If plan PR is merged: "Plan is approved. Nothing is in flight until `/plot-implement <slug>` starts it (staleness check + branch setup + hand-off brief)."

**If on an impl branch (`feature/*`, `bug/*`, `docs/*`, `infra/*`):**
- Check if there's a corresponding approved plan via `docs/plans/active/<slug>.md` on main
- If plan exists: show impl PR status, suggest keep working / mark ready / `/plot-deliver`
- If no plan exists: warn "Orphan branch — no approved plan found. Consider running `/plot-idea` first."

**If on `main`:**
- List all active plans with their phases — and split Approved into
  **Ready** (no `Started:` record — approved, idle) vs **In progress**
  (has `Started:` records), from plot-plan-meta.sh's `started_raw`. A
  long Ready list is a finding worth stating ("4 plans approved but never
  started"), never a nag.
- For Ready plans, the suggested action is `/plot-implement <slug>`
- List any delivered plans awaiting release (from `docs/plans/delivered/`). For each, optionally compare plan branches vs merged PRs — if unbuilt branches exist, suggest `/plot-reject <slug>`
- List active sprints with countdown and progress: `week-1 — "Ship auth improvements" | 3 days remaining | Must: 2/4 done`. Past end date: show "ended 2 days ago" factually — no warning tone, no nagging.
- Show overall status summary
- Suggest next action based on what's pending

**Otherwise:**
- Show general status: active plans, open PRs, recent deliveries

### 3. Detect Issues

Flag any problems found:

- **Orphan impl branches**: branches with `feature/`, `bug/`, `docs/`, `infra/` prefix that have no corresponding plan in `docs/plans/`
- **Phase mismatches**: plan says Draft but PR is non-draft, or plan says Approved but PR is still open
- **Completed drafts**: impl PRs still in draft state whose branch has commits beyond the initial branch cut (real implementation work has been pushed) — suggest marking them ready; reviewers filter by PR state, so a draft with completed work is invisible to them
- **Abandoned drafts**: impl PRs in draft state with no new commits for >7 days — surface for cleanup
- **Overlapping plans**: Draft/Approved plans with titles sharing 3+ significant words — flag in the status summary as informational (no blocking)
- **Sprints past end date**: active sprints where end date has passed — flag as informational
- **Multiple active sprints**: more than one active sprint — flag as informational

> **Smaller models:** Skip title-similarity detection. Only report exact slug matches (identical filenames). Title overlap detection requires mid-tier reasoning.

### 4. Status Summary

Print a clear summary:

```
## Plot Status

### Active Plans
- `<slug>` — State: <state> | Plan PR: #<n> (<pr-state>) | Impl PRs: <count> merged / <count> total

### Active Sprints
- `<slug>` — "<goal>" | <N> days remaining | Must: <n>/<m> | Should: <n>/<m> | Could: <n>/<m>

### Issues
- <issue description>

### Suggested Next Step
> <specific command or action>
```

When the hygiene summary (step 1) reported findings, append one line after the Issues section:

```
⚠ <N> hygiene findings (drift <d> / undelivered <m> / stale branches <s> / attention <a>) — run /plot-reconcile for the full report
```

Omit the line entirely when all four counts are zero — no "all clean" noise.

## Self-Improvement

If you encounter a workflow gap, a broken convention, or missing guidance in any Plot skill (plot, plot-idea, plot-approve, plot-deliver, plot-release, plot-sprint), don't just work around it — fix the skill:

1. **Create a PR** from a fresh worktree of `https://github.com/plot-pm/plot` on a new branch, fixing the issue directly
2. **Or file an issue** on `https://github.com/plot-pm/plot` with: what failed, the actual behavior, and the suggested fix

Never silently work around a skill gap. The fix benefits all future sessions.
