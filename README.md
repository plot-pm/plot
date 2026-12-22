![Plot logo](assets/logo.svg)

# Plot

**Plot is a Claude Code plugin for planning work with a coding agent.** Plans are markdown files in your repository — written, reviewed and versioned like source code. They live on branches and merge through pull requests. No database, no sync API, no second place where the truth might be.

---

## Why Plot

- **An agent does what you approved, and you can check it.** Without a record, an agent's work drifts from what you agreed, and nobody can say later what was agreed. Plot freezes the plan at approval. A delivery checks that every branch the plan names has merged, so the plan and the merged code can be compared months later.
- **You see every piece of work and its state in one place.** With several branches and agents at once, it is hard to know what is in design, in progress or waiting for you. The board shows each plan in its phase — Discovery, Design, Development, Testing, Released — read from git, and lists the items that wait on you.
- **You decide; the agent does the rest.** You approve a plan, merge, and approve a release. The agent writes the plan, opens the branches, records each state change and delivers. On 2026-12-21 one person and their agent took an existing project to a plan in Development in 7 min 21 s ([the measurement](docs/internal/path-measurements/2026-12-21.md)).
- **You can stop at any time.** Every step is something you could do by hand: a claim is a `git push`, a status is a line in the plan file. Without Plot, your plans are still markdown and your claims are still branches.

---

## Who Plot is for

Plot is for one person who works with a coding agent. You decide what gets built and you approve it; the agent writes the plan, books the records and does the work. Plot puts its weight on the moments you decide and stays out of the way everywhere else.

Plot's commands run in Claude Code. Teams and several agents use the same files and commands; [How Plot scales](#how-plot-scales) describes what changes.

---

## Prerequisites

Check each one before step 1. Steps marked **Person only** are for you, not for your agent: an agent that reads this README hands them to you.

| Prerequisite | Check | Expected |
|---|---|---|
| git | `git --version` | any recent version |
| GitHub CLI, signed in | `gh auth status` | `Logged in to github.com` |
| Node 22.18 or newer | `node --version` | `v22.18.0` or higher. The floor is `plot_node_floor` in [`plot-tmp.sh`](skills/plot/scripts/plot-tmp.sh) |
| Claude Code | `claude --version` | a version number |
| The Plot plugin (**Person only**) | `/plugin` in Claude Code | the list names `plot` |

To install the plugin, type these two commands in Claude Code:

```
/plugin marketplace add plot-pm/plot
/plugin install plot@plot-marketplace
```

---

## The five-step path

The path goes from an existing project to a plan in Development on the board. It was measured twice on 2026-12-21, at 7 min 21 s and 8 min 3 s to step 5 ([the measurement](docs/internal/path-measurements/2026-12-21.md)).

The path uses the route `/plot-idea` recommends for a small change: review `in-session` and implementation on the `same branch`. The plan rides the work branch, you approve it in the conversation, and no plan pull request exists. [The plan-PR route](#the-plan-pr-route) is the second route.

### 1. Adopt Plot and the board

```
/plot-init
```

Answer yes to *Set up the board and start it now?*, and yes to *May the board start a Claude Code session?* if you want the board's Create plan and Start work buttons.

**Expected:** a `## Plot Config` block in `CLAUDE.md`, the plan directories, and the board running with its URL. A yes to the session question also writes the agent command keys and `.plot/agent-settings.json`.

**When it differs:**

- *The board did not answer /api/board … a board already holds port 7777 … it serves ANOTHER checkout.* Another project's board holds the port, and init does not try a free one (#4351). Start the board on a free port: `/plot-board --start --port 7778`.
- Init asks about the `Worktree root` key and offers a post-commit commit record because "several desks may write to one plan estate". One person can answer no (#4352).
- `git status` still lists init's files. Commit and push them to the default branch before step 2.
- The default branch requires a pull request. Init commits the adoption on a branch of its own and opens a pull request. Merge it (**Person only**) with `plot-ask.mjs merge <pr> <sha>` before step 2. In a repository with no CI, the merge rests on the host's protection. Once a workflow is on the default branch, the same command requires green checks.

### 2. Write the first plan

```
/plot-idea <one line that says what you want>
```

For a one-slice plan, `/plot-idea` recommends review `in-session` and implementation on the `same branch`. Take the recommendation.

**Expected:** the plan file `docs/plans/<date>-<slug>.md`, committed and pushed on a work branch such as `feature/<slug>`. No pull request opens: with these answers, the one pull request at the end carries the plan and the code.

**When it differs:** an `idea/<slug>` branch with a draft pull request means the review answer was `pr`. That is [the plan-PR route](#the-plan-pr-route); continue there.

### 3. Approve the plan (**Person only**)

Read the plan, then say "approve" in the session, or run:

```
/plot-approve <slug>
```

**Expected:** the plan's `## Status` holds `Approved: <date>, <you>, in-session`, and the plan is Approved. The approval commit can stay local until step 4 pushes it.

**When it differs:**

- `plot-approve: plan '<slug>' names a branch under no slice heading` (#4359). `/plot-idea` wrote the slice's branch line with no `### ` heading above it. Add `### <name> (Branch: feature/<slug>)` above the branch line under `## Slices`, as the refusal says, and approve again.
- `/plot-approve` reports `already`: the in-session approval was recorded. Continue with step 4.

### 4. Start the implementation

```
/plot-implement <slug>
```

You can also answer "yes, implement it" when the session asks after the approval.

**Expected:** the hand-off brief under `.plot/briefs/` and a `Started:` record in the plan, both pushed. The session can go on to implement the change on the same branch.

### 5. See the plan in Development

Open the board URL from step 1. If no board runs, start it:

```
/plot-board --start
```

**Expected:** the plan's card in the Development column, with one slice being built.

**When it differs:** `/plot-board --status` names the port, the pid and the checkout the board serves. Where the port serves another checkout, start this one with `--port <free port>`, as in step 1.

After step 5, merge the pull request when the work is done (**Person only**), then run `/plot-deliver <slug>`. [Lifecycle](#lifecycle) shows the rest.

---

## The plan-PR route

Choose this route when a team reviews the plan before work starts. Answer `pr` to the review question of `/plot-idea`:

- `/plot-idea` puts the plan on an `idea/<slug>` branch and opens a draft pull request. The team reviews the plan there.
- `/plot-approve <slug>` readies the draft pull request and merges it. The merge is the approval (**Person only**).
- `/plot-implement <slug>` starts the implementation branches from the merged plan.

This route is documented and not yet measured.

A repository whose default branch requires a pull request adds two pull requests on either route: the adoption pull request after `/plot-init`, and a state-sync pull request after `/plot-deliver`, which carries the Delivered plan to the default branch. Measured on 2026-12-21, the path took three pull requests from adoption to delivery: the adoption, the implementation and the state sync.

---

## Lifecycle

Four states and an optional fifth, Design. Each transition is recorded in the plan itself — who, when, through which channel — so no state boundary needs a tool beside it to know where things stand.

```
   Draft  ──────────  /plot-idea       plan file on a branch
     │
     │                challenge-the-plan (optional) — interrogate before agreeing
     │
     ├──────────────► Design  (optional) ── design work before approval
     │                  │
     ├─ /plot-approve ◄─┘  ⏳ a person agrees. The plan freezes here.
     ▼
 Approved ──────────  /plot-implement  branch, brief, Started record
     │
     │                your agent builds it; you merge
     │
     ├─ /plot-deliver  every branch merged
     ▼
Delivered ─────────── ⚡ ── /plot-reject moves it back if something was missed
     │
     ├─ /plot-release  ⏳ a person decides to ship
     ▼
 Released
```

Guardrails are enforced, not suggested: you cannot approve an unreviewed draft, deliver with open implementation PRs, or release undelivered work.

Sprints (`/plot-sprint`) are orthogonal — they group plans by schedule, not by phase. A plan belongs to exactly one story and sits in no sprint or one.

[The Plot guide](docs/guide.md) lists every step to a release, each with a `Do:` and a `Check:` line, and the everyday use of Plot after it.

---

## How Plot scales

The same plan files and commands hold when a team, or one person with several agents, shares a plan. This repository ships the planning: the plans, the claims, the board and the checks. It ships nothing that starts or supervises agents.

**Slices and waves.** An approved plan can name several branches, one per slice. Slices grouped under a `### ` subheading may run at the same time; a wave opens once every branch in every earlier wave is merged. So a tracer bullet proves the risky seam, then the rest fan out. A plan with no subheadings is one wave.

**Claim-by-ref.** A person or an agent takes a branch by pushing a claim commit to it. Two independent claims diverge, so the second push is rejected as non-fast-forward and exactly one claim wins. **Git is the lock** — no lock manager, no lease, no coordination file. (The commit matters: a branch merely pointing at `main` does not diverge from it, so both pushes would succeed. Plot never force-pushes, which is the other half of why the lock holds.)

**No database.** Plot's plans are the work table and its branches are the claims, so there is no second store to fall out of sync with git. A stopped agent costs nothing: the next read derives the state again.

### The drift check

**`/plot-reconcile`** is a read-only sweep for phase/index disagreement, merged-but-undelivered work and stale branches. It prints the remediating commands; you decide what to run.

### The board

Each command above answers a question in a terminal, once, and the answer is gone when the scrollback rolls. The board (`/plot-board --start`) is where it stays. Its columns are the workflow phases: by default Discovery, Design, Development, Testing and Released, and the `Workflow phases` key can declare others.

Everything shown is derived from git on a timer, so the board never becomes a second source of truth. It can also act — create a plan, approve, implement, deliver — but each action runs the same skill you would have run in the terminal, and the write endpoints are bound to loopback.

### Who merges, and who does not

| Speed | What belongs here | Why |
|-------|-------------------|-----|
| **Automate** | Creating branches, moving symlinks, cutting an RC tag, watching CI | Mechanical, no judgement. Waiting is waste. |
| **Let it run** | Implementing a branch, writing a plan, working a checklist | Where the work happens. Not bottlenecks — the point. |
| **A person's act** | **Merging** | Plot merges only when a person asks. |
| **Never accelerate** | Approving a plan, deciding to release | Each multiplies what follows it. |

A hand merge, `plot-ask.mjs merge <pr> <sha>`, re-asks the host and merges pinned to `<sha>`. It refuses a PR a person holds, failing or pending checks, a red or pending default branch, and, where a `Review app` is configured, a head with no passing `plot/review`. A repository with no CI has no checks to read: where the `CI` key is empty and the default branch holds no workflow, a PR and a default branch head with no checks do not refuse, the merge rests on the host's protection, and the command says so. Once a workflow is on the default branch, the same command requires green checks on the PR and on the default branch head. The conditions of every station are in [how Plot fits](docs/how-plot-fits.md#the-stations).

Start with [Working several branches at once](docs/guide.md#working-several-branches-at-once).

---

## Configuration

Plot hardcodes no paths. It reads a `## Plot Config` section in your `CLAUDE.md` and adapts to whatever conventions your project already has — `/plot-init` proposes that block for you.

The keys cover plan and sprint directories, branch prefixes, git host and CI, the tracker you read issues from, and the commands that start each agent. [The configuration reference](docs/reference/configuration.md) lists every key with its default and its meaning. [`plot-config.sh`](skills/plot/scripts/plot-config.sh) is the parser that reads them. [Which stacks Plot drives](docs/reference/configuration.md#which-stacks-plot-drives) names the values of `Git host`, `Tracker` and `CI` that reach a service.

---

## Skills

[The commands reference](docs/reference/commands.md) lists every command with what it does and its arguments and flags.

Four companions work without the lifecycle and are not lifecycle phases: [challenge-the-plan](skills/challenge-the-plan/), [story-tracking](skills/story-tracking/), [tracer-bullets](skills/tracer-bullets/) and [feature-shapes](skills/feature-shapes/). challenge-the-plan and story-tracking were adopted from [quatico-solutions/agent-skills](https://github.com/quatico-solutions/agent-skills).

### Other ways to install

```bash
# skills CLI
pnpx skills add https://github.com/plot-pm/plot.git --global --agent claude-code --all --yes

# single skill, by hand
ln -s ~/CODE/plot/skills/plot ~/.claude/skills/plot
```

The plugin auto-updates with `/plugin update`.

---

## Stories

Long-running work spanning several plans. Stories carry the intent and the decision record; plans carry the approved, actionable units — they reference each other.

| Story | Status | About |
|-------|--------|-------|
| [plot-board](docs/stories/archived/plot-board/STORY-plot-board.md) | done, archived 2026-10-29 | Making parallel work visible — the board |
| [plot-gates](docs/stories/archived/plot-gates/STORY-plot-gates.md) | done, archived 2026-10-29 | Rules that do not enforce themselves — converting Plot's stated requirements into checkable ones |
| [plot-planning-model](docs/stories/archived/plot-planning-model/STORY-plot-planning-model.md) | done, archived 2026-10-29 | How Plot cuts work into pieces — stories, plans, waves, sprints and what each one answers |
| [plot-in-a-customer-team](docs/stories/archived/plot-in-a-customer-team/STORY-plot-in-a-customer-team.md) | done, archived 2026-10-29 | The board sees one repository — a four-repo customer estate, and what it could not show |
| [the-domain-knows-what-plot-knows](docs/stories/archived/the-domain-knows-what-plot-knows/STORY-the-domain-knows-what-plot-knows.md) | done, archived 2026-09-15 | Every element a domain concept with a lifecycle a test enforces — 21 state enums, one transitions rule |
| [plot-plan-economics](docs/stories/archived/plot-plan-economics/STORY-plot-plan-economics.md) | done, archived 2026-10-29 | What a plan costs, and what the approval was worth — measured cost against the value a human's interrogation records |
| [the-board-is-blank-where-it-matters](docs/stories/archived/the-board-is-blank-where-it-matters/STORY-the-board-is-blank-where-it-matters.md) | done, archived 2026-10-12 | An enterprise team's ticket inbox and build status are empty — and empty reads as a fact about their work |
| [setup-asks-what-the-repo-already-knows](docs/stories/archived/setup-asks-what-the-repo-already-knows/STORY-setup-asks-what-the-repo-already-knows.md) | done, archived 2026-09-15 | Setup asks what the origin URL and the Jenkinsfile already answer — then records a key nothing reads |
| [nothing-changed-nothing-runs](docs/stories/nothing-changed-nothing-runs/STORY-nothing-changed-nothing-runs.md) | active | The board starts no process unless something changed — measured at 90 new processes per second on 2026-11-05 |
| [the-shell-holds-no-behavior](docs/stories/archived/the-shell-holds-no-behavior/STORY-the-shell-holds-no-behavior.md) | done, archived 2026-11-09 | Every `.sh` under `skills/plot/scripts/` is a launcher |
| [plot-works-in-five-phases](docs/stories/archived/plot-works-in-five-phases/STORY-plot-works-in-five-phases.md) | done, archived 2026-10-29 | The board's phases are a declared workflow: Discovery holds stories and tickets, plans pass through Design, Development, Testing and Released |
| [feature-shapes](docs/stories/feature-shapes/STORY-feature-shapes.md) | active | Feature shapes (V, A, H, I, O) and slicing anti-patterns for agents — route each finding of a sprint |

---

## Design

[MANIFESTO.md](skills/plot/MANIFESTO.md) — founding principles and the nine questions every change is tested against.

[changelog.md](skills/plot/changelog.md) — the complete evolution history.

## License

[CC0 1.0 Universal](LICENSE): dedicated to the public domain.
