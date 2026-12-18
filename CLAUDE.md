# Plot

Git-native planning workflow for software development. Plans are markdown files on branches; git is the source of truth.

**Design authority:** [MANIFESTO.md](skills/plot/MANIFESTO.md) — all design decisions must pass its 9-question checklist. When in doubt, the manifesto wins.

## Plot Config

Plot dog-foods its own config mechanism. Helpers read these via `skills/plot/scripts/plot-config.sh get <key> [default]`.

- **Branch prefixes:** idea/, feature/, bug/, docs/, infra/
- **Plan directory:** docs/plans/
- **Active index:** docs/plans/active/
- **Delivered index:** docs/plans/delivered/
- **Sprint directory:** docs/sprints/
- **Plan template:** .plot/templates/plan.md
- **Claim stale after:** 24
- **Worker bound:** 28800
- **Checks wait:** 3600
- **Main repair bound:** 3600
- **Default branch checks:** CI/validate
- **Merge checks:** validate
- **Runner steps:** Install Playwright system packages
- **Aggregate steps:** Require the selected jobs
<!-- Seconds a single prompt run may take before the worker loop ends it — the
     FLOOR under the reading, not the reading itself. Since 2026-08-30 a worker
     ends when the WorkerMonitor reports `idle` (alive, no CPU across two
     passes, tree unchanged, commits on the branch), so this timer fires only
     when the monitor ITSELF has died. It was 3600 while it decided every
     worker's fate, and 3600 is what killed seven working agents on this estate
     that day — each with 3-6 commits, five losing a different last step. At
     28800 (a working day) no honest run reaches it and a monitor-less hang
     still cannot burn a night. `0` disables the floor, not the reading. See
     skills/plot/scripts/plot-worker-loop.sh. -->
- **Correction budget:** 2
- **Slice idle after:** 2h
<!-- How many times a FAILING BUILD is handed back to the agent that pushed it
     before a person is asked. The BuildMonitor publishes `build failed`; the
     loop reads it on its next pass, writes the failure text verbatim into
     PLOT-CORRECTION.md in the desk, and resumes the agent's own session. Past
     the budget it writes a PLOT-BLOCKED marker naming the attempt count — the
     correction loop does not remove the human gate, it stops reaching for it
     first.

     TWO IS A GUESS AND IS RECORDED AS ONE. Nothing has measured it; the first
     real number comes from watching the fleet correct real builds. Two says
     *try once more, then ask*. Raise it where CI is flaky, lower it to 0 to
     restore the pre-2026-09-12 behaviour of blocking on the first failure.

     It is NOT `START_ATTEMPT_BUDGET`, which bounds a prompt that never ran, is
     env-only at a default of three, and is deliberately not a config key: a
     project has no separate opinion about a broken invocation, and does have
     one about its own failing builds. See
     skills/plot/scripts/plot-worker-loop.sh. -->
- **Agent registry:** /Users/jwloka/Quatico/Agentic-Tools/plot/.plot/agents
- **Board artifact:** skills/plot/scripts/board/board-server.mjs
- **Agent settings:** .plot/agent-settings.json
- **Workflow phases:** Discovery = story:*; Design = plan:draft, plan:design; Development = plan:approved; Testing = plan:delivered; Released = plan:released
- **Local checks:** ** = ./scripts/check-script-names.sh && ./scripts/check-temp-paths.sh && ./scripts/check-ancestry-decisions.sh && ./scripts/check-host-cli-callers.sh && ./scripts/check-claim-prefix-comparison.sh && ./scripts/check-bundle-resolution.sh && ./scripts/check-marketplace-paths.sh && ./scripts/check-launcher-bundles.sh && ./scripts/check-state-declarations.sh && ./scripts/check-step-bounds.sh && ./scripts/check-bundle-attributes.sh && ./scripts/check-plan-headings.sh && ./scripts/check-changeset-packages.sh && ./scripts/check-desk-markers.sh && ./scripts/check-estate-readers.sh && ./scripts/check-agents-md.sh && ./scripts/check-decision-count.sh pr && ./scripts/check-bash32-syntax.sh && ./scripts/check-entry-exit.sh && ./scripts/check-plan-routes.sh && ./scripts/check-card-presentation.sh && ./scripts/check-helper-table.sh && ./scripts/check-no-bundle-diff.sh && ./scripts/check-sprint-members.sh && ./scripts/check-shell-lines.sh pr && ./scripts/check-repo-root.sh && ./scripts/check-skill-script-paths.sh && ./scripts/check-prose-says-slice.sh && ./scripts/check-js-allowlist.sh && ./scripts/check-ts-specifiers.sh; ** = ./scripts/check-planning-core.sh; packages/domain/src/** = pnpm --filter @plot-pm/domain exec tsc --noEmit -p .; packages/board/src/** = pnpm run typecheck; ** = node --test test/reconcile/*gate*.test.ts; test/reconcile/*.test.ts = node --test {tests}; packages/domain/** = pnpm --filter @plot-pm/domain exec vitest related --run {changed}; packages/board/** = pnpm --filter @plot-pm/board exec vitest related --run --project parallel {changed}; packages/domain/src/** = pnpm --filter @plot-pm/domain run test:coverage:changed {changed}
- **CI suites:** pnpm run test:e2e; pnpm run test:contracts; pnpm run test:board; pnpm --filter @plot-pm/domain exec vitest run --coverage; node --test test/reconcile/*.test.ts
- **Board command:** pnpm board
- **CI:** github-actions
- **Worktree root:** .worktrees
- **People:** jwloka = Jan Wloka; eins78 = Max Albrecht
- **Worker command:** PLOT_UNATTENDED=1 CLAUDE_CODE_AUTO_COMPACT_WINDOW=200000 PLOT_MODEL=opus ${PLOT_WORKER_LOOP_DIR:-skills/plot/scripts}/plot-worker-loop.sh
<!-- The loop script implements, then asks `--next` for the next wave, claims
     it, and moves to its worktree — repeating until the plan has no more
     claimable branches. The prompt itself lives in `.plot/worker-prompt.sh`,
     separated because plot-config.sh strips `(...)` as prose and the prompt
     contains shell constructs like ${PLOT_BRANCH##*/}.
     The command runs through `bash -c`, so ${PLOT_WORKER_LOOP_DIR:-…} expands
     there: unset, the loop is skills/plot/scripts/plot-worker-loop.sh; a
     machine whose fleet unit sets PLOT_WORKER_LOOP_DIR runs the loop of that
     name from the directory it names. The variable stays before the file
     name so the last word still ends in plot-worker-loop.sh, which
     startCommand's loop check reads.

     `bypassPermissions` is set in the prompt file, not here, because the loop
     script sources it. A detached worker is non-interactive: nobody can answer
     a prompt, and `acceptEdits` left one unable to run `pnpm test`,
     `pnpm build:board` or `git commit` — it wrote the code, reported honestly
     that it had verified nothing, and left the work uncommitted (2026-08-17).
     The cost is real and chosen: on the same day `plot-resolve-artifact.sh`
     ran `git merge` inside another agent's active worktree and retried 111
     times. Under this mode nothing would have stopped it. The brief is
     therefore the only guard a worker has — keep its scope guards explicit. -->

- **Idea command:** PLOT_UNATTENDED=1 CLAUDE_CODE_AUTO_COMPACT_WINDOW=200000 claude -p --model sonnet ${PLOT_AGENT_SETTINGS:+--settings "$PLOT_AGENT_SETTINGS"} --strict-mcp-config --permission-mode bypassPermissions

<!-- `Idea command` runs `/plot-idea` on a tracker issue for the board's
     `Create plan` action. The board appends ONE argument naming a file it wrote
     — `Read <path> and follow it.` — and exports `PLOT_IDEA_PROMPT` with that
     path plus `PLOT_ISSUE` with the number. Nothing from the issue is ever a
     shell word: an issue body is free text from anyone who can file an issue,
     and a single `"; rm -rf ~` in a value interpolated into a `sh -c` fragment
     would execute. The file is the safety property, not a convenience.

     Deliberately SHORT where `Worker command` is long. A worker is handed a
     brief and told not to widen its scope, so its guards must be spelled out;
     `/plot-idea` IS the instructions, and every step of it is judgement. A
     prompt here that restated the skill would be a second, drifting copy of it.

     `PLOT_UNATTENDED=1` is a declaration, not a switch: there is nobody at the
     board to answer `AskUserQuestion`, and under `claude -p` that tool is not
     even registered — so a skill that improvises exits 0 having written
     nothing. Set, each skipped question takes the shape its author chose and
     names itself in the log. -->

- **Story command:** PLOT_UNATTENDED=1 CLAUDE_CODE_AUTO_COMPACT_WINDOW=200000 claude -p --model sonnet ${PLOT_AGENT_SETTINGS:+--settings "$PLOT_AGENT_SETTINGS"} --strict-mcp-config --permission-mode bypassPermissions
- **Brief command:** PLOT_UNATTENDED=1 CLAUDE_CODE_AUTO_COMPACT_WINDOW=200000 claude -p --model sonnet ${PLOT_AGENT_SETTINGS:+--settings "$PLOT_AGENT_SETTINGS"} --strict-mcp-config --permission-mode bypassPermissions
- **Implement command:** PLOT_UNATTENDED=1 CLAUDE_CODE_AUTO_COMPACT_WINDOW=200000 claude -p --model opus ${PLOT_AGENT_SETTINGS:+--settings "$PLOT_AGENT_SETTINGS"} --strict-mcp-config --permission-mode bypassPermissions
- **Interrogate command:** PLOT_UNATTENDED=1 CLAUDE_CODE_AUTO_COMPACT_WINDOW=200000 claude -p --model sonnet ${PLOT_AGENT_SETTINGS:+--settings "$PLOT_AGENT_SETTINGS"} --strict-mcp-config --permission-mode bypassPermissions
- **Verify command:** PLOT_UNATTENDED=1 CLAUDE_CODE_AUTO_COMPACT_WINDOW=200000 claude -p --model opus ${PLOT_AGENT_SETTINGS:+--settings "$PLOT_AGENT_SETTINGS"} --strict-mcp-config --permission-mode bypassPermissions
- **Auto-verify:** false
- **Design command:** PLOT_UNATTENDED=1 CLAUDE_CODE_AUTO_COMPACT_WINDOW=200000 claude -p --model sonnet ${PLOT_AGENT_SETTINGS:+--settings "$PLOT_AGENT_SETTINGS"} --strict-mcp-config --permission-mode bypassPermissions
- **Auto-design:** false
- **Auto-review:** true
- **Release hold:** auto
- **Review app:** 5317669
- **Merger app:** 5599192
- **Writer app:** 5656981
- **Review required since:** 2026-10-15T02:17:59Z
- **Plan PRs:** required
- **Shape gates:** on

<!-- `Review app` names the GitHub App `plot-host.sh commit-status` and
     `plot-commit-status.ts` mint an installation token from to write the
     `plot/review` status — the line holds the App id; the key resolves from
     `${XDG_CONFIG_HOME:-~/.config}/plot/plot-<role>.<app-id>.private-key.pem` or from
     `PLOT_<ROLE>_APP_KEY`, outside the repo.
     The App is narrow (statuses: write; pull requests, contents: read), not
     `plot-board-builder`, and is NOT on main's ruleset bypass list. Main's
     ruleset 24412719 requires `plot/review` from this App since
     2026-10-15. One-time setup for this repository and for a repository
     adopting the gate: docs/review-status-rollout.md.

     `Review required since: <ISO date>` is the optional cutoff for
     `/plot-reconcile` section 20a: a PR merged after it with no passing
     `plot/review` and no `review-bypass:` comment is reported. This file
     sets it to the date the ruleset rule went live. -->

<!-- `Implement command` runs `/plot-implement <slug>` for the board's
     `Implement` control and for `WriteBriefButton`, which is the same route
     under the word a refused row is asking. Unset until 2026-09-06, and that
     was measured rather than noticed: nine eligible slices sat unbriefed for
     hours while eight agents idled, `/api/dispatch` refused every one with
     `no-implement-command`, and the button that fixes it could not act either.
     The remedy shipped; the key naming how to run it did not. -->

<!-- `Story command` runs `/story-tracking` on a tracker ticket for the board's
     `Create story` action — the twin of `Idea command`, and the same shape down
     to the argument: ONE argument naming a file the board wrote, `PLOT_ISSUE`
     with the number, `PLOT_STORY_PROMPT` with the path. Nothing from the ticket
     is ever a shell word, for the reason stated above.

     SET HERE, and that is part of the change rather than an afterthought.
     `Idea command` was configured and this was not, which is precisely why one
     button worked and the other refused. Shipping the capability without its
     first configuration would leave *Create story* still refusing in the repo
     that dog-foods Plot — honestly now, but with its happy path unexercised —
     and an unset key looks identical to a broken feature.

     The board counts story homes from `Story directory` (unset here, so the
     default `docs/stories/` — one home), NEVER from the filesystem. A measured
     client repo holds website content and image assets under paths matching
     `stories/`, where a search counts four homes and the declaration says one.
     Several DECLARED homes refuse and name the question rather than guessing: a
     missing story is recoverable, a story in the wrong home is referenced from
     elsewhere before anyone notices. -->

<!-- `Interrogate command` runs `/plot-panel <plan path>` for the board's
     `Interrogate` button on a Draft card, and it is REQUIRED rather than
     optional: `Approve` falls back to `plot-approve.sh`, which performs the
     seven mechanical steps, while a panel is N agents reading one plan through
     N personas and there is no script to fall back to
     (`interrogate.ts:24`). The route itself decides nothing — it writes the
     prompt, the log and a state file outside the repository, and the SKILL
     writes the verdict files, `panel.md` and the plan's `Rounds:` increment.

     SET HERE, for the reason `Story command` states three notes above: an
     unset key looks identical to a broken feature. Measured 2026-09-27 — an
     operator saw no Interrogate button on four Draft cards and asked whether
     the jury action was broken. It was not: `interrogate-route.test.ts` passes
     9 of 9, including *"runs the command; Rounds: rises by one; the board wrote
     nothing to the plan"*, and the route was refusing honestly with a reason
     naming this key. The capability shipped; its first configuration did not,
     which is the same shape `Story command` records and the reason that note
     says shipping one without the other leaves the happy path unexercised. -->

<!-- Optional: **Approve command:** how to run an agent headless for ONE prompt;
     the board appends `/plot-approve <slug>` and gets the full skill — the
     ceremony questions, the tracer heuristic, the in-session walkthrough.
     Without it the board runs `plot-approve.sh` directly, which does the same
     seven mechanical steps and refuses what needs a reader. -->

## Architecture

Plot is a hub-and-spoke skill system:

| Role | Skill | Purpose |
|------|-------|---------|
| Hub | `plot/` | Dispatcher — reads git state, suggests next action |
| Command | `plot-init/` | Adopt Plot in a repo: probe what it already is, propose the config from that, create the skeleton, offer extensions only where a signal justifies them |
| Command | `plot-board-setup/` | Adopt the board in a project that has Plot: probe prerequisites, record git-host and CI config, and prove it serves. Adoption only since 2026-09-06 — its `--start` flag was removed, not aliased |
| Command | `plot-board/` | Board control — `--start`, `--stop`, `--status` over the local board. Processes, not plans: `--stop` finds the board by TWO facts that must agree — the pid `--start` recorded, and whoever holds the port, which must be that pid or descend from it because `node --watch` supervises the child that binds. Every disagreement is named and refused; a `pkill -f` over process names killed an operator's board on 2026-09-04, and that guess is what the rule refuses |
| Command | `plot-idea/` | Create plan with ceremony matched to the change (two-question triage, posture gates) |
| Command | `plot-approve/` | Record the plan's approval through its declared review channel — and stop |
| Command | `plot-implement/` | Start/resume implementation: staleness preflight, branch setup, hand-off brief, Started record |
| Command | `plot-deliver/` | Verify all impl PRs merged (cross-repo aware), deliver the plan |
| Command | `plot-release/` | Cut versioned release with changelog |
| Command | `plot-reject/` | Move a prematurely delivered plan back to Approved |
| Command | `plot-reconcile/` | Read-only hygiene sweep — plan/branch drift with remediating commands; prints the commands and runs none |
| Coordination | `plot-sprint/` | Time-boxed sprint with MoSCoW priorities |
| Coordination | `plot-dispatch/` | Fan out an approved plan: one worktree + one detached worker per eligible branch, each claimed by ref push (the writing half of the fleet) |
| Coordination | `plot-merge-queue/` | Safe merge order + collision prediction for a plan's finished branches (read-only; merges nothing) |
| Coordination | `plot-pulse/` | Fleet pulse — which branch waves are complete/eligible/blocked, which branches are claimed (read-only, stateless) |
| Coordination | `plot-fleet/` | Fleet control — `--once`, `--status`, `--start [N]`, `--stop` over `plot-fleetd` and its agents. Processes, not slices: `--stop` orchestrates `plot-dispatch --stop` per branch rather than adding a second stop rule, and unloads the supervisor LAST |
| Coordination | `plot-reslice/` | Slice a plan's multi-branch wave into one wave per branch — reads the branches' diffs and PRs, proposes named waves in an argued dependency order, a person confirms before it rewrites only the `## Branches` section |
| Coordination | `plot-panel/` | Question ONE plan with N lenses at once — one prompt varied only by persona, one verdict file per juror, and a moderator that names disagreements rather than averaging them. **A mechanism, not a lifecycle step**: it moves no phase and decides nothing; `/challenge-the-plan` and `/plot-deliver` are its intended callers and neither is built here. Its gate is the part that is more than parallel subagents — a verdict file naming no position is REFUSED, because fan-out, files and reconciliation all work perfectly with the gate absent and the panel still looks finished. The commitment vocabulary is the CALLER'S (`proceed/amend/reject` for a Draft juror, `supported/refuted` for a delivery one) and the mechanism knows neither; hardcoding one is what makes the second caller impossible, and the second caller is why it is extracted. Named `panel`/`juror` and never `verdict`, which in this estate is a slice's wave eligibility |
| Automation | `ralph-plot-sprint/` | Automated sprint runner (shell loop wrapper) |
| Companion | `challenge-the-plan/` | Deep plan interrogation (design-phase: idea → challenge → approve) — usable standalone, not a plot spoke |
| Companion | `story-tracking/` | Multi-session work tracking (stories = umbrella around plans) — usable standalone, not a plot spoke |
| Companion | `tracer-bullets/` | Thin vertical slice strategy — usable standalone, not a plot spoke |
| Companion | `feature-shapes/` | Slicing method — five feature shapes, the A-versus-O tests, six slicing anti-patterns as checks, behaviour slicing — usable standalone, not a plot spoke |

Spoke commands reference helper scripts via relative path: `../plot/scripts/plot-pr-state.sh`.

## Helper Scripts

Every script in `skills/plot/scripts/` has a row in [skills/plot/scripts/README.md](skills/plot/scripts/README.md), which states what it answers and why.

A new script gets a row there. `scripts/check-helper-table.sh` is the gate.

Design split (Manifesto Principle 3): **skills interpret and adapt; scripts collect and report.**

## Model Tiers

Every skill includes a `## Model Guidance` table mapping steps to capability tiers:

- **Small (Haiku)** — Mechanical: git commands, template filling, structured output parsing
- **Mid (Sonnet)** — Heuristic: title similarity, version bump suggestions, discovery with rules
- **Frontier (Opus)** — Judgment: completeness verification, semantic gap detection, unstructured comparison

Smaller models degrade gracefully — they ask humans where larger models decide autonomously. When changing steps in a skill, update its Model Guidance table.

## State Guardrails

Five plan states: **Draft → Design → Approved → Delivered → Released**, with Design optional.

Each command validates the current state before acting:
- Cannot approve an unreviewed draft
- Cannot deliver with open implementation PRs
- Cannot release undelivered work

## Project-Agnostic Design

Plot contains zero hardcoded project names, paths, or configuration. Adopting projects describe their conventions in a `## Plot Config` section of their `CLAUDE.md`. Plot discovers and adapts — never enforces.

## Skill Authoring

- Each skill directory: `SKILL.md` (frontmatter + instructions) + `README.md` (dev docs, required)
- **Use `/writing-skills`** when planning, creating, editing, or reviewing skills
- Progressive disclosure: overview in SKILL.md, details in referenced files
- Third person ("Processes files" not "I help you process files")
- Keep skills generic — no account-specific data
- When skills say "ask the user", use `AskUserQuestion` (Claude Code) / `ask_question` (Cursor)
- Keep the root README.md skills table in sync

## The Domain Package

`@plot-pm/domain` is new code and holds a stricter style than the board it was
extracted from. These three rules apply to `packages/domain/**` and **not**
retroactively to `packages/board/**` — measured 2026-08-29, the board carries
507 `function` declarations against 6 arrows, and rewriting them would produce a
repo-wide diff with no behaviour change that destroys `git blame` for every
touched line.

**The design spec's terminology is binding.** The specs in
`docs/stories/the-master-agent-holds-the-fleet/` define the vocabulary, and code
follows them rather than the other way round. In particular a **Slice** holds
exactly one branch and belongs to one plan; a **Wave** is the fleet's cohort,
spans plans, and is persisted nowhere ([DESIGN-slice.md](docs/stories/the-master-agent-holds-the-fleet/DESIGN-slice.md)).
The code still says `Wave` where it means `Slice` — that is a known defect with
its own plan, and **no new code may add to it.**

**An Agent is the actor; "worker" is only how a process sees it.**
`DESIGN-agent.md` settles this: *"A 'worker' is not a separate thing an Agent
has — it is the Agent, observed through the process table."* So the actor is
named **Agent** everywhere it is the subject, and future specialised agents that
are not loop-workers stay expressible.

`Worker` survives in exactly two places, and both are about the PROCESS rather
than the actor:

- the six process states (`running`, `finished`, `failed`, `ended`, `none`,
  `elsewhere`) — literal process-table observations
- the config keys `Worker command` and `Worker bound`, which name what a
  dispatched agent *runs* and how long its loop may take

**A Worker is the process an Agent runs on a Machine.** It is not a synonym for
either and not merely a view of one — it is what connects them:

```
Machine  ──hosts──►  workers          (many; the resource they compete for)
Agent    ──runs───►  one worker       (at a time; its process, while it lives)
Worker   = an Agent's process on a Machine
```

**`elsewhere` is the proof.** It means *"no worktree on this machine"*
(`DESIGN-agent.md`) — an agent that exists while its worker runs somewhere else.
That state is only expressible if the worker is the LINK rather than a view: a
view of an agent cannot be somewhere the agent is not. `machineAtDeath` closes
the same circle — a worker dies **on** a machine, and that machine's state at
the moment is worth recording.

**The eight states split along the same line, and the source decides.** Four are
Worker facts read from the process (`running`, `failed`, `ended`, `none`); two
are **Agent** facts read from the desk (`waiting` — a `PLOT-BLOCKED` marker;
`stalled` — unlanded work); `finished` is a Worker fact the desk refines; and
`elsewhere` is a Machine answer. `plot-worker-state.sh:46` decides the two
workflow states from the TREE, never from the process — an exited process is a
precondition for reading them, not the reason they hold.

**For new code this means:** a state answering *what is the process doing?* goes
on the worker; one answering *what does this agent owe, or still hold?* goes on
the agent. They live in one enum today for a historical reason, and that is not
a licence to add a workflow state to the process side.

**So the vocabulary follows the component doing the observing:**

| | **Machine** | **Registry** |
|---|---|---|
| sees | processes | identities |
| counts | **workers** | **agents** |
| answers | *is it running, and what did it cost?* | *who is this, and what may it do?* |
| when absent | the process is gone | the agent was never declared |

The specs already speak this way. `DESIGN-machine.md` measures *"7 workers died
`exit 124`"* and *"five workers ran fine at load 10"*; `DESIGN-agent.md` draws
`registry ──provides──► agents`. **So `Worker` is Machine-side vocabulary and
`Agent` is Registry-side**, and a field belongs to whichever component produced
it.

That is why the exceptions are exceptions rather than inconsistencies: the six
process states, `WorkerActivity`, and `Worker command` / `Worker bound` are all
things the machine observes or launches. **A specialised agent that never
becomes a loop-worker still has a registry entry and still has no worker
fields** — which is precisely the shape this split keeps expressible.

**Arrow functions, not declarations.** `export const f = (…) => …` in the domain
package. The board's style is not the model here.

**And anywhere else, a function you write or rewrite is an arrow.** The scope
above is about what gets CONVERTED, not about what gets written: the board is
not migrated wholesale, but a new helper in a board file or a test is an arrow
like everything else. The rule follows the diff.

**The unit is the function, not the file.** Renaming a type inside an existing
signature does not make its 60 neighbours yours to rewrite — that produces a
diff with no behaviour change and destroys `git blame` for every touched line,
which is the same measurement that scoped the conversion in the first place.
If you are writing the body, it is an arrow; if you are passing through, leave
it.

**No gate enforces this outside `packages/domain/src/`**, and the CI check
greps only there. Measured 2026-08-30: a new test helper in `test/reconcile/`
was written as a declaration, sitting between two arrows in the same file, and
what caught it was a person reading the diff. That is the difference this repo
draws between a rule and a gate — so this one is a rule, and it needs reviewers
who know it.

**Factual API documentation.** A TSDoc block says what an export does, what its
parameters mean, what it returns, and how it fails. It does not narrate the
history of the decision. Measured on the first rule moved into the package:
**28 lines of code carrying 109 lines of comment**, a 4:1 ratio, most of it
argument rather than interface.

**Where the reasoning goes instead**: the plan, and the commit message. Both are
dated, both are searchable, and neither is read by someone trying to learn what
a function returns. A measurement worth keeping — *"a plan with no merged slice
read as delivered, 2026-08-20"* — belongs in the commit that introduced the
guard, so `git log -S` finds it.

## The Layering Rule

**Settled 2026-08-30.** One direction, no shortcuts:

```
controller  →  domain  →  port  ←  adapter  →  script / git / process
```

- **A controller calls the domain.** It never spawns.
- **The domain owns the port** — an `interface`, no runtime code. It defines what
  it needs; it does not import an adapter.
- **An adapter implements the port** and is the only place that may reach the
  world. `machine-system.ts` imports `ports/machine.js`; `ports/machine.ts`
  names `adapters/` zero times. **The dependency points inward.**
- **Scripts can only be called from an adapter implementation.**
- **A connector is a kind of adapter, and the distinction is load-bearing.** A
  connector reaches a **remote service**: it has an account, credentials, a rate
  limit and a transport choice. Every other adapter reaches the local machine,
  where none of those exist. Measured 2026-09-01: of nine adapters, **one** is a
  connector — `host` shells to `plot-host.sh` and its 11 `gh`/`bb`/`jen`/`jira`
  calls, while `refs`, `processes`, `plan-store` and `performer` shell to scripts
  that make **zero**. `refs` carries 12 ops to `host`'s 6 precisely because
  nothing charges for `git rev-parse`.

  **The rate-limit contract therefore belongs to the connector kind, not to
  every adapter.** Only a connector answers *what is your limit and how well do
  you know it*, records what a call spent, and chooses REST versus GraphQL. A
  filesystem port must not be made to implement any of that.

  **There are now two connector ports, and that is the shape rather than an
  exception.** `host` reaches the git host; `tracker` reaches the issue tracker.
  `Tracker` is a `## Plot Config` key declared **independently of `Git host`**,
  so a repository whose code lives with one vendor and whose tickets live with
  another has TWO remote services with two accounts, two tokens and two windows
  — and asking one interface about both made a capability belonging to one
  service report *not my department* through the other. The tracker's two
  vendor-reaching implementations are likewise two connectors rather than one
  adapter with a vendor branch: neither ever sees the other's credentials or
  budget. A repository that declared no tracker and tracks issues as git-host
  issues gets `trackerGitHost` instead, which is NOT a third connector of its
  own — it is `trackerReads` built over the git host's EXISTING connector,
  tagged with that connector's backend word so its `limit()` reports the
  `host` bucket and nothing opens a second budget nothing would charge
  against. A repository with neither a declared tracker nor a git host to read
  from gets `trackerNone`, which answers `unaskable` on every operation
  **including the write** — a silent success there would report a status
  reaching a tracker somebody configured while nothing left the machine.

  **It stays on the adapter side of the port, with one exception that is not
  yet fixed — and the exception has moved.** `Host` names six questions and no
  transport, no account, no bucket, and **`ports/host.ts:16` now declares
  `HostBackend = string`**: the port is open. The closed list survives one layer
  down, at `host-shell.ts:30` — `const DRIVES = ['github', 'bitbucket']`, which
  `:275` throws on. So adding GitLab is **not** an adapter-only change today,
  but what blocks it is an adapter's own list rather than a type in the domain.
  Treat the adapter-only property as the target, not the current state. See
  [`the-build-pipeline-is-its-own-connector`](docs/plans/2026-09-07-the-build-pipeline-is-its-own-connector.md),
  whose second slice removes it.
- **No domain-specific code or behaviour lives outside the domain.**

**Both boundaries are now gated, and the outer one is a ratchet with room left.**
The purity gate holds the inner boundary: outside
`packages/domain/src/adapters/`, the domain may import `zod` and nothing else —
measured 0 violations (`ci.yml:186`). The outer boundary is held by *One place
reaches a process* (`ci.yml:259`), which counts direct `spawn`/`execFile` sites
outside `adapters/` and fails when the number **grows**: measured 2026-09-07,
**19 sites against `allowed=28`, target 0**.

**No shell script is reached outside an adapter.** Of those 19, **zero** call a
`plot-*.sh`. What remains is `git` (in `idea.ts` and `continue.ts`), a
caller-supplied command (`registry.ts`, `fleet.ts`), and the `sh -c` starts for a
project's configured command in the eight action endpoints. Different tools
through different contracts, and the gate's own comment names them as the next
slice's scope.

> This paragraph read *"the outer boundary is not enforced: `packages/board/src`
> holds **65** `spawn`/`execFile` lines across 23 files, and CI has zero path
> references to it"* until 2026-09-07, when both halves were measured false.
> `the-sprint-proves-its-own-goal` added the ratchet and `production-calls` did
> the migration it counts — and nothing came back to say so.

**Every rendered state is a domain property.** Settled 2026-08-30, and it is the
testability half of the rule above:

> **All existing workflows, and all view states that are rendered in HTML, can be
> tested through state properties or behaviour on domain objects.** That makes
> every important thing we can *show* or *manipulate* unit-testable.

**What this rules out** is a decision made in a component. If a row's section, a
button's disabled state, or a badge's wording is computed in `.tsx`, the only way
to test it is to render it — and rendering is how 42 of this repo's 43 browser
tests came to start a full board server.

**What it does not rule out** is browser tests. It changes their subject: they
stop being where behaviour is *decided* and become where it is *seen*. A
`verdict` computed in the domain and asserted in a unit test still needs one
test proving the badge shows it.

**The measurable form:** a view state that cannot be asserted without a browser
is a domain property that has not been extracted yet.

**A note on shape.** The domain here takes **readings as values**, not ports —
`reap(readings, input)` rather than `reap(ports)`. No rule or workflow imports a
port or awaits anything. That keeps the core synchronous and testable without
mocks; the cost is that the caller decides what to read. It is a deliberate
variant of ports-and-adapters, not a deviation from the rule above.

## A Shell Script Asks The Domain

**The other direction, and it has its own contract:** [docs/shell-and-domain.md](docs/shell-and-domain.md). The layering rule above says a script is reached only from an adapter; this says how a **bash** script reaches a **rule**.

**Settled 2026-09-07, and the cost rule is a measurement.** `node -e ''` starts in 34 ms and a shipped bundle under `skills/plot/scripts/board/` answers in 39 ms. A script that runs **once per operator command** calls the domain — `plot-approve.sh` already does. A script that runs **once per agent per pass** duplicates the rule, and a corpus comparison holds the pair; `plot-worker-loop.sh` is that case.

**Duplication is allowed and undeclared duplication is not.** `plot-pr-merged.sh` is sourced by four scripts while `rules/reapable.ts` and `rules/queue.ts` answer the same question in TypeScript, deliberately. What makes it safe is not that one side is authoritative — it is that a test says they agree.

**A duplicated rule joins the corpus tier** at `packages/domain/corpus/`, and a disagreement names both answers and the subject: `the-scripts-say-slice :: state :: rule="withdrawn" shell="open"`. `corpus/sprint-score.corpus.test.ts` is the first — `scoreItem` against `plot-sprint-release.sh`'s `item_state`. **On a disagreement the branch stops**; adjusting either side to make the comparison pass is the one move forbidden.

**No gate enforces this**, and it is a rule for the reason the domain's arrow-function rule is one: which of two implementations is right is judgement, and a grep cannot tell a declared duplicate from a forgotten one. What is gated is the pair once declared — the corpus test fails when they drift.

**The target, named by `the-shell-shrinks-into-the-domain`: an agent runs a command, and a command is a JS entry point.** It goes entry → domain → port → adapter, the layering rule above. A `.sh` file that remains is a **launcher**: it resolves its bundle and `exec`s it, and decides nothing. `skills/plot/scripts/README.md`'s *kind* column names which scripts already are one.

**The price: a new declared duplicate pays in lines.** Both seams this section permits — a per-agent-per-pass duplicate and a quoted heredoc importing a rule directly — remain allowed, and both now cost: `scripts/check-shell-lines.sh` ratchets the shipped shell's line count against its merge base, so a change that adds a new duplicate must remove an equal number of lines elsewhere in the same change. The gate stores no number and grants no exemption for a declared duplicate.

## A Decision Reads The Index

**The rule, and it is a direction rather than a description:** a tool call writes the index; a decision reads it, or is triggered by it. A decision made from a freshly-bought answer depends on what a host said at one instant, which no test can reproduce and no second reader can check. A decision that reads an index is a function of recorded state.

**The rule has three parts and they hold to different degrees. Measured 2026-09-27:**

| Part | Status on `main` |
|---|---|
| 1. A tool call writes the index and returns nothing a decision consumes | **Not yet.** Both shell consumers call `plot-host.sh` on a miss and use that answer directly. |
| 2. A decision reads the index and spawns nothing | **Partly.** Two scripts read the store first and fall back to the host; neither is spawn-free. |
| 3. A decision may be triggered by an index update | **Partly.** The IndexMonitor publishes `checks green`, `checks failing`, `pr merged` and `default branch red` on the channel when the index changes, and a subscriber can wait on them. A shell consumer that waits is not yet built. |

**The section exists because two consumers do, and not before.** `setSprintState` is the precedent this estate keeps measuring: nine refusals, zero callers, and a rule in prose that did not stop a master agent writing the field by hand. So the rule is written down after something follows it, and it names what it does not yet describe.

**The two consumers, both shipped, both shell:** `plot-impl-status.sh` (#1020) — a plan whose every slice merged costs zero host calls, proved by `test/reconcile/impl-status-index.test.ts`'s *"a fully merged plan is answered from the store with no host call"*. `plot-reconcile-scan.sh` (#1022) — the merged-PR list call is skipped only when every asked branch has a MERGED row, and otherwise the store's rows and the host's list form a union with the host's lines first, proved by `test/reconcile/scan-index.test.ts`'s *"a store answering every asked branch removes the merged-list call"*. Both read through ONE bundle, `board/plot-pr-index-lookup.mjs`, which calls `decodePrIndex` — never `jq` over the file, which would be a second implementation free to drift when `PR_INDEX_VERSION` moves.

**They are the first SHELL consumers and not the first consumers.** The board has read and written the store since `83c4abdc1`; `fleet.ts` folds it. A claim of zero consumers was false before wave 1 and is worth stating, because the plan made it.

**Only a terminal answer is read from the index.** A `MERGED` row cannot revert on the host. `OPEN`, `CLOSED` and draft rows are stale in either direction and the rows record no SHA to revalidate against, so both consumers take MERGED rows and ask the host for everything else — `PLOT_TERMINAL_CACHE`'s licence (`plot-fleet-scan.sh:1234`) adopted whole. Tests: *"a store row that is OPEN gives the host the last word"*, *"a draft row is re-asked rather than answered from"*. The index's writer also lists the host's open PRs without a window at most once per `OPEN_SWEEP_MS`, 1 h, and asks `prState` by number about each stored OPEN row that listing dropped; it writes only a `MERGED` or `CLOSED` answer, and absence from the listing writes nothing. Where a delta answers a `MERGED` row into a base that the store did not hold as `MERGED` (`mergeabilityOwedOf`, `rules/pr-index.ts`), the writer owes every open, non-draft row into that base `MERGEABILITY_REASK_PASSES`, 3, mergeability re-asks (`nextMergeabilityOwed`, `rules/mergeability-reask.ts`) in its in-memory `PrState`, never in the index, and fleetd's merge arm sets the same count for a PR whose merge refused `conflicting` or `host-refused`; the owed numbers join the pending and review re-ask's one `pr-list --state open --rich` call, so a pass makes at most one extra listing call, and the fold takes only the listing's `mergeable` word for an owed row and keeps a stored `mergeable` or `conflicting` over an `unknown` answer.

**The index never says no, and this is the invariant a future consumer breaks first: the index can supply `pr: 'MERGED'` but not `pr: 'none'`.** A missing store, a missing row, a wrong-version or unparseable store, and a missing bundle all mean *ask the host*. A missing row in a `complete: false` store is not proof that no PR exists, and even a `complete: true` store knows nothing opened after its `at`. Measured 2026-08-27, an empty result read as *no PRs* refused four fully-merged plans.

**One consumer reads a complete store plus a host delta as its merged listing.** fleetd's tick (`mergedBranches`) takes as its merged set the store's non-draft MERGED rows plus one host call, `pr-list --state merged --since <watermark − 60 s>`, when the store decodes at `PR_INDEX_VERSION` and reads `complete: true`, or reads `complete: false` with `truncated: true` and holds at least as many non-draft MERGED rows as the plain listing asks (50 on Bitbucket, 500 otherwise). A store carries `truncated: true` where the PR pass's last full read stopped at its row limit (`fullReadLimited`, `rules/pr-index.ts`): that fold keeps every stored row the read did not list, writes `complete: false`, and still moves `wholeAt`, and the PR pass narrows against the store until its next full read is due; a full read that saw every row and a partial answer remove the field. A missing, old-version or unparseable store, a `complete: false` store with no `truncated` or with fewer MERGED rows, and a delta that fails, answers partial or fills its limit, fall back to the full `pr-list --state merged --limit 500`. fleetd also asks that plain listing once an hour while the store could answer a delta (`MERGED_SET_WHOLE_MAX_MS`, `mergedSetWindowFor`), and on its first tick after a start, because the host's search index updates late and a delta misses a merged PR whose `updatedAt` lies below the next watermark; the tick line prints `merged-set=whole(aged)`. Where the aged listing is not due and the store's `at` lies less than the PR pass's current interval before the tick (`prState.prIntervalMs`, which `prRefreshMsFor` stretches by the backend's cost and under rate pressure), `mergedSetWindowFor` answers `store`: the tick takes the store's non-draft MERGED rows plus the carried heads with no host call, and prints `merged-set=whole(store)` with `req=0`. A store as old as the interval or older asks the delta as before. Every tick that reads a merged set prints its path (`whole(delta)`, `whole(aged)`, `whole(store)` or `whole(plain(<reason>))`), `store=complete`, `store=incomplete` or `store=none`, `since=` where it asked a delta, and `req=`, the host calls the read made. fleetd holds the time and the merged heads of its last whole plain listing in memory only, never in the index or a file, and unions those heads into every later delta tick until the next whole plain listing replaces them. An aged listing that fails or answers partial still counts as the hour's attempt, and the same tick answers the delta's set with the carried heads. The index still never says `pr: 'none'`: a branch absent from both reads *not merged per this read*, which only holds its slice or sends it to the per-branch `queuedHasLanded` question before a hand-over, and starts, releases or deletes nothing. This licence is for this one consumer; another consumer needs its own paragraph here.

**The tick's merge memo reads the store's settled merged heads before it asks the host.** `mergeMemoOver` (`packages/fleet/src/server/entry/registryd-main.ts`) answers the supervisor world's `merge`, the queue world's `sliceHasMerged` and `queuedHasLanded`, the escalation pass, the fresh-agent step and the idle pass's merge question for each worktree branch, once per branch per tick. A branch the store settles as merged — a non-draft MERGED row and no OPEN row on the same name (`indexSettledMergedHeads`, `rules/known-pr.ts`) — is answered `merged` with no host call, and every other branch goes to `pr-merged` as before. The store is read once per tick; a missing, unparseable or other-version store, or an unread backend word, answers the empty set, so every branch goes to the host. The memo also holds each branch's reading across ticks: it reuses a `merged` reading at any age and a `not-merged` or unanswered one for 10 minutes (`mergeReadingReusable`, `MERGE_REASK_MS`, `rules/merge-reading.ts`), and a held unanswered reading answers as a failed call, never as `not-merged`. An unmerged branch therefore costs one `pr-merged` call per 10 minutes rather than one per tick, and the idle pass holds no reading of its own. No consumer of the memo acts destructively on a held `not-merged`: the reaper keeps a desk on every answer but `merged`, and a claim release asks the host again through `releaseClaim`. The hand-over world's fresh `queuedHasLanded` does not use the memo and still asks the host, so a branch the memo holds as `not-merged` while its PR merged is refused at the hand-over. Measured 2026-11-11: 59 of 59 branches the memo asked in one minute already had a MERGED row, at about 60 `pr-merged` calls per minute. Measured 2026-11-15: the idle pass asked the host directly for every worktree branch on each tick; 134 of this checkout's 135 worktree branches had a settled MERGED row, and fleetd started 139 to 188 processes per second while idle. Measured 2026-12-09 on Bitbucket, 19 live plans and 50 branches: the memo lived one tick, and `pr-merged` made 407 calls against about 310 Bitbucket requests per hour in total.

**The plan walk reads the PR index and the foreign PR store before the listing or the host.** `readBranchReadings` (`packages/domain/src/workflows/plan-walk-branches.ts`) takes `indexSettled`, built by `indexSettledMergedTips` (`rules/known-pr.ts`) over the index's rows, and `foreignMerged`, the keys `foreignStoreMerged` (`rules/foreign-pr-store.ts`) reads from `.plot/state/index/foreign-prs.json`. A slice branch of this repository, or a `waits:` prerequisite, reads `pr: MERGED` with no host call where `indexSettledMergedHeads` settles its head; where the branch still has a remote ref, its tip must also equal a merged row's `headSha`, prefix-matched because Bitbucket records 12 characters, and a row with no `headSha` asks the host. A foreign slice or prerequisite whose arrow names a PR the store holds reads `foreignPr: MERGED` before the walk's `ForeignPrMemo` and before any host call, offline included. Both reads are terminal-only: a missing, unparseable or other-version store, a missing row, and an `OPEN` row beside a merged one each mean *ask the host*. fleetd's scan and the board's display scan pass both readers (`prIndexRowsOf`, `foreignMergedOf` in `packages/fleet/src/shared/walk-index.ts`). The walk writes neither file. `refreshForeignPrStore` (`packages/fleet/src/shared/foreign-pr-refresh.ts`) is the foreign store's one writer: the reader-lock holder's PR pass, fleetd or `plot-pr-reader.mjs`, runs it after `writePrStore` and not where the fence refused, at most once per 10 minutes. It asks `prState` only for a PR a live plan names and the store does not hold, stores `MERGED` answers only, drops a row no live plan names, and sets no expiry; `one-foreign-pr-writer.test.ts` holds the one-writer rule.

**A second consumer reads its own last whole answer plus a host delta, on both hosts.** `scanOnce`'s listing read (`packages/fleet/src/shared/fleet-scan.ts`, `packages/domain/src/rules/scan-listing.ts`) takes fleetd's own last carried listing — not the PR index — as its base. When that listing already carries `.list-complete` and its last full read is under 24 h old (`PR_FULL_READ_MS`, the same constant `pr-refresh.ts` uses for the merged-set index), `readGithubListing` asks `pr-list --state open --rich` plus `pr-list --state all --since <watermark − 60 s>`, where the watermark is the carried listing's own newest row `updatedAt` — not a stored field, and not the PR index's watermark. `readBitbucketListing` asks the same shape of pair through `bb_window_listing`: one unbranched `pr-list --state open --rich --limit 49` plus one windowed `pr-list --state all --since <watermark>`, capped one below the host's own page length so a page landing at the cap carries no whole-page notice and is never trusted as a delta's open half. A carried OPEN row absent from both new answers refuses the fold outright rather than keeping it as open, forcing a full read; the same refusal covers a failed or partial call, a call that makes no whole-page claim, or an unparseable watermark. On Bitbucket a refused delta retries once as a full branch sweep (`pr-list --branch <name>...` over every tracked branch from `Refs.listBranches(true)`), the same retry shape `readGithubListing` already had. The folded (or full-read) listing is always what `scanOnce` hands the shell as `PLOT_PR_LISTING` on both hosts — never empty while a listing is due — and the shell's own `carried_listing()` short-circuits its own `gh`/`bb` `pr-list` calls the moment it sees one. This is a second, independent consumer-with-its-own-base — it does not read or write the PR index, and the `.list-arrived`/`.list-complete` markers it licenses are fleetd's own, never read from `.plot/state/index/github.json`. fleetd now also persists that listing, markers included, at `.plot/state/index/scan-listing.json` under the common git dir (`PLOT_ISSUE_INDEX_HOME` overrides the directory): `{v, backend, at, fullReadAt, complete, tracked, rows}`, where `at` is the time of the host read and `tracked` names the branches a Bitbucket read kept rows for. Its one writer is `scanOnce` with `record: true`, which only fleetd's `fleetScan` passes, after it adopts a host read; `one-scan-listing-writer.test.ts` holds that. Three readers take the file before the host where `usableScanListing` (`entities/scan-listing-index.ts`) passes it: the same backend, `complete: true`, an `at` no more than `SCAN_LISTING_BOUND_MS`, 120 s (`2 * LISTING_REFRESH_MS`), old, and a `tracked` set that holds every branch the reader tracks. The board's `scanOnce` adopts the file when it is cold or its own listing is due and the file is newer than its listing; `plot-scan-walk.mjs` reads it when `PLOT_PR_LISTING` is empty, with the branch sweep as the fallback; and fleetd's own `scanOnce` seeds a cold start from it. Every other file means *ask the host*.

**One writer, and "the board" now names a role rather than a process.** `pr-refresh.ts` is the only caller of `foldPrIndex`, and the shell consumers read and never write. Since `the-boards-share-one-pr-reader`, fleetd is no longer the only process that can reach that caller: a board with no live `fleetd` heartbeat starts its own `plot-pr-reader.mjs`, which runs the same `fleetPrs` loop and the same `writePrStore`. Two such processes writing at once would still race — `rename` makes each write atomic and not the read-fold-write sequence around it — so the reader lock elects exactly one writer per repository and connector, never two, and a second board with a live reader to follow starts none. Part 1 says a tool call writes the index — it does not license every script to write one.

**The reader lock and its reader-state file now have a real caller.** `fleetPrs` in `packages/fleet/src/shared/fleet-clock.ts` elects under `ReaderLock` before every PR beat, publishes a heartbeat under its caller's name (`fleetd`, or `reader.<pid>` for `plot-pr-reader.mjs`) on every beat whose election answered, skips the rest of the pass on `held`, and fences `writePrStore`'s fold against a takeover re-read immediately before the write. Every pass that holds the lock and passes the gate publishes its cadence to the reader-state file. A `fleetd` heartbeat makes a running `plot-pr-reader.mjs` exit and release the lock, and fleetd elects on its next beat.

**`issues.json` is the second index fleetd writes, and only a view and the PR pass's cadence read it.** `refreshIssueIndex` in `packages/fleet/src/shared/issue-refresh.ts` is its one writer; `one-issue-index-writer.test.ts` holds that. The file lives at `.plot/state/index/issues.json` under the common git dir and carries the open issues of the source `issueSource` names, plus the issue gate's `connector`, `account`, `requests`, `nextAt` and `backoffUntil`. The board reads its *Waiting on you* rows from it while a fleet runs and makes no `issue-list` call; the same file is also the fallback a failed live issue read falls through to with no fleet running at all, through `offlineIssueRowsInto`. The PR pass reads the cadence fields: it subtracts the gate's spend from its own rate where both name one connector and account, and it asks the host nothing while the gate's `backoffUntil` lies ahead on that connector and account. No lifecycle decision reads it. A missing file shows *the fleet has left no issue index to read*, never an empty inbox.

**One rule reads a non-terminal answer from the index to select, and a controller confirms it: the review arm.** `slicePrNext` (`packages/domain/src/rules/slice-pr-next.ts`) reads `plotReview`, `plotReviewSha`, `plotReviewAt` and `ciChecks` from the OPEN row to choose which PR gets a review. These answers are not terminal: a review written after the row's read leaves it stale. Three things bound that. The delta re-asks every open in-scope row whose CI is green and whose review is absent or pending on its head (`reviewReaskPrNumbers`), so a written status reaches the store within one re-ask. A row whose review was never asked carries no review field and selects nothing, so the index never says "no review". And `reviewPr` re-asks the head and its `plot/review` before it starts and before it writes, so a stale row costs one refused start and never a second writer. #2902's merge arm and #2903's HIGH arms read the same fields under the same bound, and their controllers re-ask the host before they act.

**One placement reads a non-terminal answer from the index: `personComment`.** `personCommentHolds` (`packages/domain/src/rules/person-comment.ts`) reads an OPEN row's `personComment` (`{head, at}`) so the delivery placement puts a PR under Blocks delivery with the Status word *comment*. The answer is not terminal: a person's comment can be answered after the row's read. Two things bound it. The field holds only where its `head` equals the row's `headSha` (never the branch name) and the row's `updatedAt` is no later than `at`, and an unparseable or missing time means the arm does not fire. And fleetd's PR pass writes the field from the merge pass's held `human-comment-open` answer and makes no host call of its own. The field is absent wherever no merge pass runs, including rows `plot-pr-reader.mjs` writes, so absence never says there is no comment: the index never says no. `PR_INDEX_VERSION` is 10.

**One hold reads a non-terminal answer, and the exception is its reversibility.** `default-branch-red` reads the default branch's settled CI reading from `.plot/state/default-branch.json`, which can be `red` while the host would say `pending`; the next settled-green reading lifts the hold, and a missing, unparseable or other-version file holds nothing. **The file holds a verdict and not a bought answer**: `red` is derived from the host's runs, and it is safe to persist only because two things bound it. The next settled-green reading reverses it, and nothing else does: a `pending` or `unknown` reading of any commit, including a re-run of the red commit itself, leaves `settled` where it was (`advanceSettled`), so the hold stays until the red commit or a newer one settles green. And a reading whose `askedAt` — when a host last answered, which a failed ask does not move — is older than `Checks wait`, or does not parse, counts as no reading and holds nothing (`defaultBranchRed(reading, now, checksWaitMs)`), so the queue's hold ends when no host has confirmed the red within the bound, whether fleetd stopped or the host kept failing. A `pending` answer is a host answer and moves `askedAt`; only a failed ask leaves it, so a red commit whose re-run is still running keeps its hold, and the bound ends a hold only when the host stops answering. A `pending` head therefore keeps merges into the default branch waiting for as long as its runs wait, which can exceed `Checks wait` where they queue behind an unconcluded run of an older commit. Where the head reads `pending` with checks that match no run, fleetd asks `blockingRuns` (`plot-host.sh runs-active` or the in-process listing) and `mainRunBlocked` (`rules/main-run-blocked.ts`) names the oldest such run: fleetd writes its facts to `.plot/state/main-run-blocking.json`, removes the file where the head's runs match or no such run exists, and leaves it on a failed read. The board derives the reading on each build with its own `Checks wait` and places a run that started longer ago than that under You › Unblock, with a link to the run; fleetd cancels nothing. `refreshBases` runs the same refresh for each `sprint/*` base, so a base reading holds `base-branch-red` through a re-run in the same way. One process writes the file and its repair record: fleetd while its heartbeat reads `live`, else the board's `plot-pr-reader.mjs` while it holds the reader lock (`readerMainPass`, `packages/fleet/src/shared/default-branch-world.ts`). Both run the same `refreshOnChange` over the same `defaultBranchWorldFor` composition after each PR pass. The writer re-asks the head at least once per half `Checks wait`, green or not, so a red main that stays red keeps its hold and a green main keeps a fresh reading. `plot-ask.mjs merge` reads the same file and refuses the other way, for a PR whose base is the default branch only: a merge cannot be undone, so a reading older than `Checks wait`, red or green, refuses as `default-branch-stale`, and a missing file holds nothing. On a fresh red reading it admits one PR: the PR that `.plot/state/repair-record.json` names as `repairPr` or `revertPr`, while the record's episode is open, the PR's head branch is `bug/main-repair-<12 hex of lastGreenSha>` or `bug/revert-<revertedPr>` where `<revertedPr>` is the number the record holds (a record with none refuses), and the red commit's runs, asked again immediately before the merge, still read red. That PR refuses `repair-episode-closed`, `repair-branch-mismatch` or `repair-red-unconfirmed` otherwise, and every other PR refuses `default-branch-red`. `default-branch-stale` and `default-branch-unsettled` refuse it as they refuse every PR. One bound passes `default-branch-unsettled` for a person only: where the head reads `unknown`, the tip is the reading's own `headSha` and `headSince` lies longer than `Checks wait` ago, the merge proceeds although `settled` names an older commit, because an `unknown` head has no run to wait for. The bound writes no `settled`, sits after the red check so a red reading still holds, never applies to `fleetd`, and does not cover a `pending` head. A merge into another branch does not move the default branch, so `default-branch-red` with its repair admission, `default-branch-stale`, `default-branch-unsettled`, `default-branch-unread` and the `unaskable` refusals of a failed reading or tip read apply only where the PR's `base` is the default branch that `Refs.defaultBranch` names (`holdsApply`); an empty base or an unread name keeps every hold, and every other refusal applies to a PR into any base. `mergeAt` reads the reading, the tip, `prState` and then the default branch's name, and for a PR into the default branch a moved tip on a fresh, non-red reading that `stackVerdict` (`rules/stack-verdict.ts`) does not admit refuses after that one `prState` call and with no `prReview` call. A merge into the default branch passes a tip whose commits past a green `settled` commit, up to 50, change only Plot paths or the generated bundles, or include at most 1 counted code commit (`STACK_DEPTH`) whose paths the PR's own paths do not share and whose merge-tree with the PR's head is clean. A line of more than 5 commits that holds a code commit, or more than 1 counted code commit, refuses `stack-full`; a shared path or a conflicting merge-tree refuses `paths-overlap` and names the paths and the commit; an unread line, PR diff or merge-tree refuses `default-branch-unsettled`, and fleetd's arm holds those as `merge-in-flight`. A repair-admitted PR never stacks: it needs `settled` at the tip. fleetd's merge arm calls the same `mergeAt`, and its selection (`mergeArm` in `rules/slice-pr-next.ts`) applies the same `holdsApply` test to the row's `base`. A row into the default branch, with no `base`, or with an unread default-branch name keeps every default-branch hold. A row into another branch skips them all and holds only `base-branch-red`, which reads `.plot/state/base-branches/<base>.json` (`baseBranchFile`) through `baseBranchRed`: a reading that names the base, is settled red and is no older than `Checks wait`. A missing, unparseable, mismatched or old base reading holds nothing, and `mergeAt` refuses `base-branch-red` on the same reading and `unaskable` on a failed read. fleetd's `refreshBases` writes the base files: a reading at `.plot/state/base-branches/<base>.json` and, on a green-to-red change of that base, a repair record at `.plot/state/base-branches/<base>.repair.json` (`baseRepairFile`), one file per base, so the default `repair-record.json` is untouched by a red sprint reading. The beat's listing skips `*.repair.json`, and `validBase` refuses a last segment ending in `.repair`. A base has no revert arm and no fixer; a green reading closes its episode. A red base admits one PR, through `repairMergeVerdict` with `scope: 'base'`: the PR that the base's record names as `repairPr`, while the episode is open, whose head branch is `bug/sprint-repair-<12 hex of lastGreenSha>` and whose runs on the base tip, asked again immediately before the merge, still read red. The refusals keep the default branch's names (`no-open-episode`, `no-last-green`, `pr-not-open`, `repair-branch-mismatch`, `repair-pr-already-named`, `record-moved`, `repair-episode-closed`, `repair-red-unconfirmed`, `unaskable`), and every other PR into the base refuses `base-branch-red`. A PR named on another base's record, or on the default branch's record, is not admitted, and the record of a base gives nothing to a PR into the default branch. `plot-ask.mjs repair-pr <pr>` reads the PR's base and records the PR on that base's record. fleetd's merge arm (`auto-merge.ts`) reads the base repair and selects the PR through `mergeArm`; `plot-ask.mjs merge` wires no base reading yet, so it neither holds `base-branch-red` nor admits a base repair PR. While fleetd is stopped and no board runs a PR reader, every board-free merge and every release approval refuses as stale until a fresh reading exists. The file is the one sanctioned exception to *Answers, never verdicts* below, not a precedent for another.

**A person's hold of a release reads a non-terminal answer, and only a person writes it.** `.plot/state/release-hold-person.json` holds a person's last act, `hold` or `lift`, for one release PR head, with `at` and `by`; it holds no verdict. `releasePersonHold` (`rules/release-hold-person.ts`) derives the hold on every read: it holds from `at` until `at` plus `Checks wait`, exclusive, across new heads of the same PR, while the index row the record names is an OPEN `changeset-release/` row into the default branch, and a lift, a missing or unparseable record, a missing or non-OPEN row, a row into another base, an unparseable `at` and the stages `merged`, `publishing`, `released`, `failed` and `release-head-foreign` hold nothing. Two release rows pick the one into the default branch. While it holds, `mergeArm` holds every other PR into the default branch as `release-waiting` and `mergeAt` refuses it by that name; a PR into another base, the release PR itself and a direct push are not held. The writers are `POST /api/release-hold {"sha":"<head>"}` and `POST /api/release-hold-lift`, and with no board the `release-hold` and `release-hold-lift` commands of the package that provides the agent runtime: each refuses `PLOT_UNATTENDED=1`, a hold refuses `already-held` so a second press does not move `at`, a lift accepts a head that the person record names while its hold holds, that fleetd's automatic record names for the OPEN release row's PR, or that the OPEN release row names, and writes the `lift` with that source's PR and full head, so a person record that does not hold refuses nothing by itself; the lift also ends fleetd's automatic hold on the same PR, on any head, where that hold started no later than the lift's `at`; a lift for a head no source names refuses `head-not-held` naming every source's head, and `nothing-held` where no source exists. Where origin's release branch is at the caller's sha and the OPEN row names another head, the hold and the lift refuse `index-behind`, naming both heads, and the controller gate refuses a shell call of either route with no receipt escape. fleetd and the board read the file and never write it.

**A person's hold of a PR reads no index row, and only a person writes it.** `.plot/state/pr-hold/<pr>.json` under the state home that every worktree of the clone shares holds a person's last act on one PR, `hold` or `lift`, with `at`, `by` and the reason; it holds no verdict. `prPersonHold` (`rules/pr-hold-person.ts`) derives the hold on every read from the record alone: a `hold` holds however old its `at` is until a person's lift replaces it, a missing file and a lift hold nothing, and a file that exists and does not read holds the PR as `pr-hold-unreadable`, because a merge cannot be undone. The writers are `POST /api/pr-hold {"pr":<pr>,"reason":"<reason>"}` and `POST /api/pr-hold-lift {"pr":<pr>}`, and with no board `plot-ask.mjs pr-hold <pr>` and `pr-hold-lift <pr>`: each refuses `PLOT_UNATTENDED=1`, a hold refuses `already-held` and `pr-not-open`, a lift refuses `not-held`, and the controller gate refuses a shell call of either route with no receipt escape. `mergeArm` and `mergeAt`, and so fleetd's merge arm, `plot-ask.mjs merge` and the board's merges, refuse a held PR as `person-hold` or `pr-hold-unreadable` on every base and before any default-branch hold, and no repair record lifts it. The controller gate refuses a shell `gh pr merge <n>` and `plot-host.sh pr-merge <n>` for a held PR from any worktree, pinned or not: it reads PR `<n>`'s record through the common git dir before it tells a desk from the main checkout, refuses a failed read, and reads no record for a merge that names no number. The agent loop does not mark a held PR ready (`markReadyDecision`, `rules/mark-ready.ts`), and a failed read, an unparseable record and an unread state home count as held there. The board's Delivery tab places a held PR under You › Blocks delivery with the reason `pr-held`. fleetd, the loop and the gate read the file and never write it.

**An edit hold reads one non-terminal answer, and only a person or the `amend` controller writes it.** Two records under `.plot/state/edit-hold/` in the state home that every worktree of the clone shares hold one branch, named by `editHoldStem(branch)`: `<stem>.json` holds a person's last act, `hold` or `lift`, with `at`, `by` and the reason, and `<stem>.amend.json` holds an amendment run's `at`, `by`, PR number, the PR head it read before the start, and the run's `pid` and `pidStartedAt` once the run starts. `editHold` (`rules/edit-hold.ts`) derives the hold on every read: a person's `hold` holds until a person's lift replaces it, a missing person file holds nothing, and a file that exists and does not read holds as `edit-hold-unreadable`. The amendment record holds while its pid lives with the recorded start time, or while the PR's OPEN index row still names the recorded head as its `headSha`; a record with no pid yet, an unread pid, and a missing or unreadable index row each count as holding. The row's `headSha` is not terminal, and the bound is its direction: a stale row can only keep the hold longer, because the hold ends only where the row names a head other than the recorded one, so the index never ends a hold early. While a branch is held, `mergeArm` and `highArm` (`rules/slice-pr-next.ts`) answer `edit-held`, fleetd starts no fresh agent on the desk (`freshAgentDecisions`), and `restart` refuses `edit-held`; the review arm still runs, because a review writes a status and no commit. The writers are `POST /api/edit-hold {"branch":"<branch>","reason":"<reason>"}` and `POST /api/edit-hold-lift {"branch":"<branch>"}`, and with no board the `edit-hold` and `edit-hold-lift` commands of the package that provides the agent runtime: each refuses `PLOT_UNATTENDED=1`, a hold refuses `already-held`, and a lift writes `lift` to the person record, removes the amendment record, and refuses `not-held` where neither record holds. The board payload carries `editHolds` for the branches with a desk on this machine, and absent `editHolds` never reads as no hold. fleetd reads both records and never writes them.

**fleetd's own hold of a release reads the same rows, and only fleetd writes it.** With `Release hold: auto` (any other value, and an unread config, read `off`), fleetd's merge pass writes `.plot/state/release-hold.json` (`releaseHoldFile`, `adapters/release-hold/`) through `advanceReleaseHold` (`rules/release-hold.ts`): `{v, pr, head, since, spentMs, liftedAt, at}`, facts and never a verdict, where the optional `liftedAt` is the `at` of the person lift that ended the hold on `head`. The hold holds where the OPEN `changeset-release/` row into the default branch is ready by `releaseHoldable`, `Auto-review` is on, `reviewStartAllowed` does not answer `budget-spent` for its head, no person lift names that head or, for the same PR, carries an `at` no earlier than the hold's `since` (`liftedOn`), and `spentMs` is below `Checks wait`. The pass a lift ends writes `since: null` and `liftedAt`, and the end holds on that head until a new head arrives, which drops `liftedAt` and starts the hold again. `since` stays on the same head and moves to the pass's time on a new head; `spentMs` is the budget per release PR across its heads, and each held pass adds the time since the last `at`, capped at `RELEASE_HOLD_PASS_MS` (95 s, the scan budget plus its beat), so a stopped fleetd spends at most one pass. A pass that neither holds nor held writes nothing, and a failed read or write holds nothing. `releaseWaiting` is the one decision behind `release-waiting` in `mergeArm` and `mergeAt`: a person hold first, which holds whatever the automatic budget has spent, then the automatic record, which holds only while its head is the OPEN row's `headSha` and its `at` is no older than 95 s. `plot-ask.mjs merge` reads the same file. A missing, unparseable or other-version record holds nothing.

**A claim-only release reads non-terminal OPEN rows, only to refuse.** `releaseClaim` (`packages/domain/src/workflows/dispatch-verbs.ts`) takes `indexed`, the highest OPEN number, draft or not, and the highest merged non-draft number that `indexPrNumbers` (`rules/known-pr.ts`) reads for the branch. `gatherReadingsAndRelease` (`packages/fleet/src/shared/release-claim-reader.ts`) reads the rows through `prIndexRowsOf` for the host's backend, only where `localEvidence` is `'claim-only'` and the host gave no answer or answered `mergedUnread`, and writes nothing. Where the host gave no answer, an OPEN number refuses `pr-open` and a merged number refuses `merged`; where the host answered `mergedUnread`, only a merged number refuses. The rows are read to refuse and never to permit: a missing, unparseable or other-version store, a failed read and a branch with no row release on local evidence as before, and a host that answered fully decides alone. A stale OPEN row costs one refused release that the next attempt asks again.

**Answers, never verdicts.** The index holds bought answers — a host's `mergedAt`, a PR's checks, an issue's state — which cannot be re-derived at any price. A verdict is re-derivable from git for free and stale the moment a ref moves, and `fleet.ts:2173` refuses a persisted one: *"A persisted verdict would be a cache git cannot reach."* Every verdict is still derived fresh from indexed answers.

**Not behind HTTP.** A shell consumer reads the file through a bundle and needs no running board — the reason `plot-ask.mjs` exists, and the reason seven skills do not gain a dependency whose failure arrives on a worker's machine rather than the operator's.

**No gate holds this rule, and the CI spawn ratchet does not count either consumer.** *One place reaches a process* (`ci.yml:333`, `allowed=28`) greps `spawn`/`execFile` in `*.ts` under `packages/`, so a shell script's host call is invisible to it. Neither consumer moved that number, and lowering it to make the rule look earned is the gate driving the design. **The saving is a mechanism with tests and not a measured figure here**: the live store on this machine read `v: 1` against `PR_INDEX_VERSION` 2, so every read fell through to the host.

## The Master Agent Uses The Controllers

**Settled 2026-09-08. No shortcuts.** A master agent performs a lifecycle action by calling its controller. Not the script the controller calls, not `sed` over the field the script writes, not `git` where the controller would have used it. **And what the controller refuses does not happen** — a refusal is not advice to weigh, it is the end of that action.

**The two halves are one rule.** Routing through a controller and then proceeding past its refusal is the same failure as never calling it: in both cases the decision was made somewhere no rule could reach.

**These actions exist as controller endpoints today** — `dispatch`, `approve`, `deliver`, `idea`, `implement`, `drop`, `reslice`, `continue`, `restart`, `needs-design`, `story-status`. They are reachable over the board's HTTP endpoints. `plot-needs-design.mjs <slug>` runs `needs-design` with no board: it leaves a state receipt and no action receipt, and it refuses under `PLOT_UNATTENDED=1`. `plot-supersede.mjs --by <successor-slug> <slug>` marks a Draft, Design or Approved plan Superseded with no board, and the same holds for it: it leaves a state receipt and no action receipt, and it refuses under `PLOT_UNATTENDED=1`. It refuses `same-plan`, and `successor-not-found` where the successor names no plan file. `plot-story-status.mjs [--who <name>] <slug> <status>` moves a story's front-matter `status:` with no board, and `POST /api/story-status {"slug":"<slug>","status":"<status>"}` runs the same move in the board's process: both ask `setStoryStatus`, write only `status:` (and `archived:` on a move to `done`), push to the default branch, leave no receipt, and refuse `unattended`, `slug-invalid`, `story-not-found`, `story-unreadable` and the domain's `status-*` reasons by name. The controller gate refuses an HTTP `POST /api/needs-design`, `POST /api/supersede` or `POST /api/story-status` from a shell with no receipt escape and names that bundle, so an agent reaches none of these moves: the route is the board's button, and the bundle refuses an unattended caller. `POST /api/supersede {"slug":"<slug>","by":"<successor-slug>"}` runs the same supersession in the board's process and answers 200 with the summary, or the refusal's reason and detail: 403 `unattended` where the board runs under `PLOT_UNATTENDED=1`, 404 `plan-not-found`, 409 for a state refusal, 422 for a successor refusal, and 500 for a booking or push that did not complete. Every plan card shows a Supersede action, enabled for a Draft, Design or Approved plan and disabled with the plan's state as its reason otherwise (`supersedeAction`, `rules/plan-card-facts.ts`). **Six actions run with no board and pass the controller gate:** `merge` through `skills/plot/scripts/board/plot-ask.mjs merge <pr> <sha>`, which re-asks the host and merges pinned to `<sha>` or refuses by name, refuses a release PR (`release-pr`), and admits the repair record's PR on a red default branch; `release-approve` through the board's passkey button, `POST /api/release-approve {pr, sha, assertion}`, which needs a user-verified WebAuthn assertion from the registered platform authenticator, bound to that `(pr, sha)`, single-use and valid for 120 s, and refuses `person-unproven` (no verified proof), `passkey-unregistered`, `passkey-refused` (naming the failed check) and `challenge-expired`; `plot-ask.mjs release-approve <pr> <sha>` carries no assertion and so refuses `person-unproven` for every caller. Past the proof it merges a `changeset-release/` PR pinned to `<sha>` after it re-reads the head and `plot/review`, refuses `unattended`, `unaskable`, `not-release-pr`, `head-moved` and `review-missing`, and — once the merge lands — books every Delivered plan the sprint names as Released and tells each one's tracker, through the same shared step `plot-deliver.mjs --release` uses for a single plan (`release-tracker.ts`); a plan this pass misses is repaired by that per-plan call; `release-finish` through `plot-ask.mjs release-finish <version>`, which books every Delivered plan a merged release owes as Released and closes the release's open sprint in one commit unless a Must plan of that sprint is unfinished or a Must item with no plan is unticked, names each unfinished sprint plan with its tier and phase and each unticked item with no plan with its tier, refuses an unattended caller before it reads anything, and needs no passkey because it merges nothing; the board's Book as Released button runs the same entry through `POST /api/release-finish`, which the gate refuses from a shell with no receipt escape; `dispatch` through `plot-dispatch-command.mjs <slug> [--branch <branch>]`, which with `--branch` starts that slice or refuses `no-pulse-reading`, `branch-not-in-plan` or `branch-not-startable`; `continue` through `plot-continue-command.mjs <branch> <answer | ->`, and `restart` through `plot-restart-command.mjs <branch>`, which starts a new agent on a claimed slice whose worker is dead and refuses a live loop, a pull request in review, a `PLOT-BLOCKED` marker and an unattended caller (`plot-dispatch.sh --restart <branch>` is its launcher). Where this machine holds no worktree for the branch, `restart` cuts a desk under `Worktree root` at `origin/<branch>`, tracking it, when origin carries a claim commit and work, an approved plan's slice names the branch and the host reports no PR other than an open draft (`originResume`); the new manifest records the slice's `base` for a sprint plan, and the restart refuses `no-worktree`, `origin-unreadable`, `not-claimed`, `no-work`, `held-by-agent`, `local-unpushed`, `pr-unanswerable` and `reached-review` before it cuts a desk. The gate refuses `gh pr merge` without `--match-head-commit` and `plot-host.sh pr-merge` without `--match-head` on every backend: Bitbucket's merge endpoint takes no head precondition, so its arm re-reads the head immediately before merging and refuses `head-moved` on a mismatch, the same refusal name GitHub uses. `approve` also has a spike mode: `plot-approve.mjs --spike <slug> --who <handle>` or `POST /api/approve {"slug":"<slug>","spike":true}` approves a Design plan's one `<!-- spike -->` branch alone, records `Spike approved:` with the branch it licenses as the record's fourth field, and leaves the phase; it is the same action, so `GATED` and the receipt are unchanged. `approve` and `deliver` run with no board through `plot-approve-command.mjs [--who <handle>] [--spike] <slug>` and `plot-deliver-command.mjs [--branch <name>] <slug>`: neither is gated, neither leaves a receipt, and both refuse `PLOT_UNATTENDED=1` before they read anything; the deliver command refuses `--release` by name, because a release needs the passkey proof. The bundles `plot-approve.mjs` and `plot-deliver.mjs` (`--release` runs `release`) stay gated: the gate refuses both with no controller receipt and names the command. `POST /api/deliver` runs `plot-deliver.mjs` itself where no `Idea command` exists, and the merge check is then its only check. The routes it allows for these actions are `POST /api/approve` and `POST /api/deliver`; with no board, `plot-state-receipt.sh --unowned-action <action> <slug> "<reason>"` as one call and the bundle as the next. It refuses `POST /api/release` and `POST /api/restart` from a shell with no receipt escape, because each is a person's button. `release` has no board-free command, so its shell route, with or without a board, is the receipt as one call and `plot-deliver.mjs --release <version> <slug>` as the next, and both refusals name that route. The other routes — `idea`, `reslice`, `implement`, `drop`, `claim`, `transition` and the fleet controls — are still HTTP only. `plot-ask.mjs` answers the questions `board`, `fleet`, `deliverable`, `spike` and `shape-drift`, and runs three lifecycle actions, `merge`, `release-approve` and `release-finish`. It also runs `pr-hold <pr>` and `pr-hold-lift <pr>`, which write a person's hold of one PR and refuse an unattended caller; the gate refuses `POST /api/pr-hold` and `POST /api/pr-hold-lift` from a shell with no receipt escape and names these two commands. The `route-decide` command of the package that provides the agent runtime and `POST /api/route-decide {"pr":<pr>,"sha":"<sha>","decision":"accept|fixer"}` record a person's decision on a PR head that holds as `route-next-sprint` at `.plot/state/route-decision/<pr>.json` in the shared state home, through `routeDecide` (`workflows/route-decide.ts`): `accept` lets the next ticket tick write `plot/review` success once an opened ticket covers the head, and `fixer` lets the next fixer tick start a HIGH fixer on the head. Both refuse, in this order, `unattended`, `pr-not-open`, `head-moved`, `not-held`, `already-decided`, `budget-spent` (a `fixer` decision on a spent HIGH budget) and `ticket-not-covering` (an `accept` with no opened ticket covering the head), and `unaskable` where a read or the write fails; the route answers 403 for `unattended`, 500 for `unaskable` and 409 for every other refusal. The gate refuses `POST /api/route-decide` from a shell with no receipt escape and names the package's command. The Delivery tab shows Accept and Send to fixer on a `route-next-sprint` row, each disabled with the reason `routeDecideAction` (`rules/route-decide-action.ts`) gives. `plot-ask.mjs repair-pr <pr>` records a person's fix PR as `repairPr` on the open episode's repair record. An episode whose record reads `exhausted` stays open for this command and for the merge's repair admission while the default branch is still red on its first red commit, because fleetd's own repairs are spent and a person's repair PR is the one way left to end it. It refuses an unattended caller, no open episode, a record with no last green SHA, a PR whose head is not `bug/main-repair-<12 hex of lastGreenSha>`, and a second repair PR, and it leaves no receipt because it writes no `State:` line. `plot-dispatch-command.mjs` and `plot-continue-command.mjs` read the pulse the fleet bridged to `.plot/state/last-pulse.json`, so a brief branch and a desk lookup need a pulse the fleet scan has written, and no board.

**Six person acts append a `person` run-log line when they land**, through the board route and the board-free command alike: `approve` (`approve: <plan slug>`, from `plot-approve.mjs` under any caller but `PLOT_UNATTENDED=1`), `merge` through `plot-ask.mjs merge` (`merge: #<pr>`, beside its `merged by hand` line), `pr-hold-lift` (`pr-hold-lift: #<pr>`), `edit-hold-lift` (`edit-hold-lift: <branch>`), `release-hold-lift` (`release-hold-lift: <head>`) and `route-decide` (`route-decide: #<pr> <decision>`). `encodePersonOutcome` builds the outcome and `personOutcome` reads it. A refused act appends no line, and a failed append leaves the act's answer unchanged.

**`loose-delete` removes the remote ref of a loose branch, and it is a final action.** It runs over `POST /api/loose-delete {"branch":"<branch>"}` and with no board through `plot-loose-delete-command.mjs <branch>`, and the controller gate refuses the HTTP call with no receipt escape. The controller re-reads what the placement reads and refuses `unattended`; `protected` for the default branch, a `sprint/` branch and a `changeset-release/` branch; `named` where a slice of a Draft, Design, Approved or Delivered plan on the default branch or on a sprint branch names the branch, deferred or not, while a Released, Superseded or Rejected plan names no branch (`planNamesBranch`, `rules/plan-names-branch.ts`); `held` where a worktree on this machine or a registry manifest holds it; `claimed` where `origin/<default>..origin/<branch>` carries a claim marker, which `release-claim` gives up instead, unless the branch also holds a commit of work, the host's PR for it is closed and the host merged no PR for it; `unaskable` where such a branch holds a commit of work and the host cannot say whether a PR exists for it, or cannot say whether its closed PR merged (`pr-merged` answers `unknown` while GitHub refuses GraphQL); then `open-pr`, `merged` (a merged branch belongs to `plot-release-refs.sh`), `unpushed` (a local branch ahead of `origin/<branch>`), `unaskable`, `no-remote-branch`, `tip-moved` and `unpinned`. A refusal deletes nothing. It pins the tip at `refs/plot/reaped/<branch>/<sha>` in this clone and then deletes the remote ref with a lease on that tip. A loose branch is one that no plan names by the same rule, so a deferred slice of a finished plan leaves its branch loose, that no worktree on this machine, registry manifest or running worker holds, and whose open PR, if any, has no `inFlight` fixer record; a claim marker alone does not hold it. A worktree listing that fails leaves a planless row unplaced as `unread`. A `changeset-release/` row is a `release` item and is never loose. The Delivery tab places a loose item under You › Unblock with the reason `loose`. A loose branch shows a release button, which calls the existing `release-claim` controller, and a delete button. A loose PR shows neither, because release and delete both refuse a branch with an open PR.

**`amend` hands the agent of a slice in review a new instruction, and `edit-hold` and `edit-hold-lift` mark a hand edit.** `amend` runs over `POST /api/amend {"branch":"<branch>","instruction":"<instruction>"}` and with no board through `plot-amend-command.mjs <branch> <instruction | ->`; both ask `amendTarget` (`rules/amend-target.ts`), write the amendment record, and start one new agent on the slice's desk with the instruction, which pushes to the open PR. They refuse `unattended` before they read anything, then `no-pulse`, `pulse-partial`, `unknown-branch`, `no-worktree`, `no-pr`, `pr-merged`, `pr-closed`, `pr-unanswerable`, `blocked-marker` (a question waits, so Continue answers it), `fixer-in-flight` and `loop-alive`, in that order; the route answers 403 for `unattended`, 409 for every other refusal and 200 with the started pid. `edit-hold` and `edit-hold-lift` run over `POST /api/edit-hold` and `POST /api/edit-hold-lift` and with no board through the `edit-hold` and `edit-hold-lift` commands of the package that provides the agent runtime. The controller gate refuses a shell call of any of the three routes with no receipt escape and names the bundle, and the bundles pass the gate and refuse `PLOT_UNATTENDED=1`, so a master agent working for a person reaches them and a fleet agent does not. The agent panel and the agent row menu show Amend and Hold for edit (or Lift edit hold) always, disabled with the reason `amendAction` and `editHoldAction` (`rules/amend-action.ts`) give.

**`ticket-plan-retry` lets fleetd start one more plan run for a ticket whose run wrote no plan.** It runs over `POST /api/ticket-plan-retry {"key":"<key>"}` and with no board through the `ticket-plan-retry` command of the package that provides the agent runtime; both ask `ticketPlanRetry` (`rules/ticket-plan-retry.ts`) and add `retry: {by, at}` to `.plot/state/ticket-plans/<key>.json`. The record keeps `ended` and `start`, so it stays settled, `ticketPlanRun` reads it `retry-allowed`, and the next ticket-plan pass starts one run, whose new start record holds no `retry`. Both refuse `unattended` before they read anything, then `no-record`, `run-in-flight` (a live or unknown pid, or a record with no pid younger than 10 minutes) and `plan-exists` (fleetd's plan search finds a plan naming the key), and `unaskable` where the record does not read, a read or the write fails, or the plan search could not read a ref. A refusal writes nothing, and a landed retry appends no run-log line. The route answers 403 for `unattended`, 500 for `unaskable` and 409 for every other refusal. The controller gate refuses a shell call of the route with no receipt escape and names that package's command. The Delivery tab shows Retry on every `ticket-plan-missing` row, disabled with the reason `ticketPlanRetryAction` (`rules/ticket-plan-retry-action.ts`) gives, and with `unread` where the board read no ticket key from `.plot/state/tickets/<pr>.json`. A retried run that also writes no plan writes no second `nobody` line, because the run log already holds that episode.

**`admit` is the one sprint write that runs under `PLOT_UNATTENDED=1`.** `node skills/plot/scripts/board/plot-sprint-member.mjs admit <sprint> <slug> --pr <n>` asks `admitByCycle` (`rules/admit-by-cycle.ts`) and adds the plan to Should with the scope-change reason `admitted by the cycle: finding on #<n> of [<item>]`; `add`, `defer` and `remove` still refuse `unattended`. Under `PLOT_UNATTENDED=1` it refuses `auto-admit-off` before it reads a plan while the `Auto-admit` switch is off, read from `.plot/state/fleet-controls.json` first and the `## Plot Config` key second; a person's `admit` does not read the switch. The rule refuses `plan-not-approved`, `unaskable` (an unreadable ticket record), `not-a-finding-ticket` (no opened record of PR `<n>`, a plan whose `Issue:` names another ticket, or no Active sprint's `### Opened tickets` line naming the slice behind the PR), `not-same-sprint`, `sprint-ambiguous`, `item-not-in-sprint`, `already-member`, `removed-by-person` (a struck or deferred line, which only a person adds back) and `done-when-missing`, and the transition's refusals follow. It decides on `origin/<default>`, writes the plan and the sprint file in a disposable booking worktree, and pushes through `commitAndPush` under the push lock; a rejected push re-cuts from the new `origin/<default>` and asks `admitByCycle` again, a lock held for the whole wait refuses `push-locked`, and a push the ladder gives up on refuses `push-refused`. The caller's checkout, index and branch stay as they were. fleetd now calls `admit` (`packages/fleet/src/shared/auto-admit.ts`): with `Auto-admit` on, its admission pass runs `admit` for at most one Approved plan per pass whose `Issue:` names a ticket in this machine's `.plot/state/tickets/<pr>.json` records, routed `same-sprint` on every head, and which no line of the Active sprint holds (`admissionCandidates`, `rules/admission-candidates.ts`); an admission writes one `route` run-log line, and a refusal writes one `admit` line per plan and reason, read back from the run log, so a restart writes no second line.

**fleetd approves a cycle plan only on its decision panel's unanimous `proceed`.** With `Auto-admit` on (`readSwitch`, so `.plot/state/fleet-controls.json` first and the `## Plot Config` key second), the cycle-approval pass (`packages/fleet/src/shared/auto-cycle-approval.ts`) acts on each open draft `idea/` PR whose head adds a Draft plan that main lacks and whose `Issue:` names a ticket with a `.plot/state/ticket-plans/<key>.json` record that reads `ended: plan-written`. It starts at most one `Interrogate command` per pass, for a plan whose record holds no `interrogatedAt` and whose shape round on the same head has settled, and it writes `interrogatedAt` before the spawn and `interrogatePid` and `interrogatePidStartedAt` once the run has a process; while `interrogatedAt` is set, no second panel starts. It decides only after that run is dead, through `cyclePlanApproval` (`rules/cycle-plan-approval.ts`): a head with no `.plot/panels/<plan>/panel.md` waits 10 minutes after the run died, then counts as ended. It approves where `panel.md` and every juror file name `Position: proceed`, no shape refusal holds and `approvalArm` answers `pr`: it runs `plot-approve.mjs --dry-run <slug>`, then the host's `prReady`, then `plot-approve.mjs <slug>`, each under `PLOT_UNATTENDED=1`. Every other answer, a refused dry run and a refused approval write one `nobody` line with the cause `ticket-plan-unapproved` on the plan PR's head, and the plan PR shows under You with the verb Approve. Once the run log holds that line for the plan PR's branch, on any head, the pass decides the plan no more. A failed `prReady` writes no line, and the next pass tries again.

**Measured 2026-09-08, in one session, by the agent that writes these rules:**

| the action | how it was done | the controller that existed |
|---|---|---|
| activate a sprint | `sed` + `ln -s` | `setSprintState` — nine refusals, zero callers |
| approve four plans | `python re.sub` on `State:` | the `approve` endpoint |
| dispatch slices | `plot-dispatch.sh` directly | the `dispatch` endpoint |
| deliver a plan | `plot-deliver.sh` directly | the `deliver` endpoint |

**Four of five actions had a controller and none was used.** The sprint one cost an hour: `State: Planned` is a word `SprintStateSchema` does not contain, the file was written by hand instead of from `templates/sprint.md` so the board parsed none of its nine items, and `commitment-empty` — the refusal for exactly that — never ran.

**Where no controller exists, the gap is the finding.** **Where a rule exists and nothing calls it, that is a defect to report** — never a licence to write the field by hand.

**Opening a slice's PR was that gap, and it is closed.** `skills/plot/scripts/plot-open-pr.sh` asks `board/plot-slice-pr.mjs`, which asks `openSlicePr`. This paragraph read *"Opening a PR has none, and that is worth filing rather than working around silently"* until 2026-09-09 — amended rather than quietly broken, the way the `plot-host.sh` line above it was. **`gh pr create` is not the route**, and the reason is a measurement rather than a preference: three slice PRs were opened that way on 2026-09-08 and each took its title from the last commit subject, which on this estate is routinely `plot: build the board artifact`. A sprint PR is not a slice PR and still goes through `plot-host.sh pr-create` — the adapter, not the controller, because no plan names a sprint branch under a wave heading.

**This binds the master agent specifically**, because a dispatched worker's changes are reviewed as code and a master agent's hand edits are not. Every mistake above was invisible to review: no diff of a script, no test, no PR.

**And since 2026-09-09 a gate sees the one shape review cannot.** `plot-state-gate.sh` refuses a commit that changes a `State:` line in a plan or sprint file unless `plot-approve.sh`, `plot-deliver.sh`, `plot-sprint-state.sh`, `plot-needs-design.mjs` or `plot-supersede.mjs` made the write — proved by a receipt those scripts leave and no editor can forge. It covers the lifecycle FIELD, and the `Spike approved:` record under its own receipt key `<plan path>#Spike approved`, and nothing else: routing an action past a controller that has no `State:` write remains a rule, and the rest of this section is why. What the gate adds is that the four hand edits measured above now stop at the commit, each naming the command that owns the write. **Removal, addition and rename are transitions too (#1611).** Deleting a `State:` line, adding one to a file that had none, and renaming a plan file to a new path with the same slug (read against the deleted file's `HEAD` text) each need a receipt, and a removal's receipt can never exist because no command removes the line, so it stops at the commit. A brand-new file with no same-slug deletion still passes.

**Above about 200k context, the master agent briefs a `general-purpose` subagent instead of forking.** A fork starts with the parent's whole context, so its cost follows the parent's size at spawn time rather than the size of its task; a briefed `general-purpose` agent starts fresh from what the brief states. Measured 2026-10-02 in the master session: 34 `fork` subagents started at a median 336k tokens, 84M weighted, 16% of all spend, against 65 `general-purpose` subagents at a median 100k. Mechanical subtasks — search, git, test runs, verification — take `model: sonnet`, applying `## Model Tiers` above to Agent calls rather than adding a new one; a judgement task (review, design, root cause) keeps the model the task needs. **This is a rule, not a gate**: the spawn decision happens inside a model turn, and no hook reads the parent's context size to compare against. A fork is not banned — below about 200k it is cheaper than writing a brief, and it can see what the parent saw. This binds the master agent specifically, as the rest of this section does; a dispatched worker's own subagents are not covered here.

**Before a hand fix of a pull request, the master agent reads `inFlight` in `.plot/state/fixer-attempts/<pr>.json`.** A mark there means a fleetd fixer runs on that pull request now, bounded to 3600 s, and a second writer on the same head races it.

**Before a hand edit in a slice's desk, the master agent takes an edit hold, and lifts it when the edit is pushed.** The runtime's `edit-hold` command stops fleetd from starting a fresh agent, a fixer or a merge on that branch until its `edit-hold-lift` command ends the hold. A change the slice's agent can make goes through `amend` instead, which holds the branch until the amendment run has ended and pushed a new head. No gate refuses an `Edit` or `Write` into a desk with no hold, so this is a rule.

## Gates Over Rules

**For important agent behaviors, always implement gates, not rules.** ([Reference](https://blog.fsck.com/2026/04/07/rules-and-gates/))

- A **rule** is a guideline the agent can rationalize around. Rules live in `CLAUDE.md` or skill instructions and depend on the agent choosing to follow them.
- A **gate** is a hard stop with objective verification — enforced via hooks (PreToolUse / PostToolUse) where the agent cannot proceed without meeting a concrete, checkable condition.
- **The test:** Can you answer "Did I complete this?" without actually doing the work? If yes, it's a rule. If no, it's a gate.

When writing skills that include critical workflows (state guardrails, branch creation, PR state checks, destructive operations), prefer gates via hooks over prose-only instructions. Even when the user casually says "add a rule for X," evaluate whether it should be a gate and implement accordingly.

**Skill authors:** If your skill includes a "MUST" or "NEVER" instruction, ask: is this enforced by a hook, or just written in prose? If prose-only, it's a rule and will eventually be violated. Convert critical MUSTs to gates.

**`plot-host.sh` is the ONE place that talks to the host CLI — and that is now a gate.** It was prose here throughout, and on 2026-09-05 four scripts violated it: `plot-reconcile-scan.sh`, `plot-agent-monitor.sh`, `plot-pr-state.sh` and `plot-pr-merged.sh` each held their own `gh` call. A second caller does not merely duplicate — every one of those asked about GitHub and nothing else, so a Bitbucket checkout got a helper that was absent rather than wrong. `scripts/check-host-cli-callers.sh` is the gate; its exception list names four scripts, each with the reason it asks a different question.

**Examples in plot:**
- The four state guardrails (cannot approve unreviewed draft, cannot deliver with open impl PRs, cannot release undelivered work, etc.) are rules embedded in spoke commands. Stronger forms would be gates: a PreToolUse hook on `gh pr merge` that reads the plan's state and blocks merges that violate the lifecycle. **What a gate now covers is the write those guardrails protect**: `plot-state-gate.sh` refuses a `State:` line changed by anything but the script that owns it, so a guardrail cannot be skipped by editing the field it guards. The guardrails themselves are still rules — the gate says *who may write*, not *whether this transition is allowed*, which is the domain's answer and only reachable by calling it.
- The "always run `pnpm test`" instruction in Testing above is a rule — a candidate for a gate via a pre-commit / pre-push hook.

## One Answer To "Did This Land"

**The host answers, not git.** `skills/plot/scripts/plot-pr-merged.sh` reads `mergedAt` — never a PR's `state` (a merged PR reports `CLOSED`), and never ancestry. Measured 2026-09-04 on this estate: ten merged branches still carried a remote ref, and `git merge-base --is-ancestor` disagreed with the host on **ten of ten**. Squash-merge rewrites the commits, so a merged branch stays ahead of main forever.

**THE SECTION'S REAL SCOPE, stated 2026-10-01 rather than left implied: this is about DESTRUCTIVE decisions.** Those read the host's `mergedAt`, and nothing else. The **wave gate** also takes a host-written merge subject on the default branch as positive evidence for a branch with NO REF — `Merge pull request #N from <owner>/<branch>` on one host, `Merged in <branch> (pull request #N)` on the other, read through `rules/merge-subject.ts` and keyed by plan, and only where the merge is not contained in the commit that added that plan's file. That has been true for one of the two forms since 2026-08-16 (`6c66b389`) and this section did not say so.

**What makes the two readings coexist is the blast radius, not the confidence.** Opening the next slice is reversible: a slice wrongly settled is re-opened by the next pulse. Flipping a phase, moving an index symlink, removing a desk or deleting a ref is not. So a subject settles a slice and never starts a delivery — `allSlicesConfirmed` reads a subject-only branch as `unknown`, and `plot-reap.sh` and `plot-release-refs.sh` read `pr_merged` as they always have. [docs/domain/merge-subject.md](docs/domain/merge-subject.md) holds the boundary table.

**`scripts/check-ancestry-decisions.sh` is the gate, and it bans the decision rather than the call.** Two ancestry callers here are correct: `plot-merge-queue.sh` skips a branch already in main before predicting a conflict, and `refs-git.ts` answers `unknown` when it cannot tell. Neither asks *did this land* — they ask *can I skip this cheaply*, where a wrong answer costs extra work rather than hiding finished work.

No grep separates them, because the difference is what the answer flows into. So every ancestry call declares its kind within five lines above it, and an undeclared one fails CI:

```
# plot-ancestry: prefilter — the answer only ever SKIPS work. Say what a wrong
#                            answer costs, and why it cannot hide anything.
# plot-ancestry: evidence  — the answer is handed on and something else decides,
#                            including answering `unknown`. Name what decides.
```

There is deliberately no third kind. A site that would need one is a site that should be reading `plot-pr-merged.sh` — or, in TypeScript, the host port's PR state.

**A commit NAMED BY HASH is the one case where ancestry is the right question, and it is `evidence`.** A slice line may name the commits that completed it (`→ commit abc1234`, `→ owner/repo@abc1234`) in a repository that takes direct pushes. Squash-merge cannot rewrite a hash a plan cites, so "is this commit reachable from `origin/<default>`" has no false answer of the kind measured above. `Refs.contains` (delivery gate) and `commits_landed` in `plot-fleet-scan.sh` (wave gate) ask it. The wave gate treats the answer as positive evidence only, like a merge subject; the delivery gate lets the named commits decide the slice. A commit in another repository reads `unknown`, never *landed*.

**A LOCAL REF is the one other sanctioned exception, and it is narrower than it looks.** `plot-reap.sh`'s branch kind deletes a local branch on containment (`git merge-base --is-ancestor <branch> origin/<default>`) alone, with no host call, when the branch also carries a commit of its own — read over `origin/<default>..<branch>`, never raw `merge-base` (`reap.ts`, `sweepable.ts`'s `hasOwnCommits`). Containment answers "yes" just as readily for a branch that never diverged as for a genuinely merged one; a commit of its own is what tells the two apart, and a branch with none is kept for a person. The exception is safe only because the tip is pinned first, at `refs/plot/reaped/<branch>/<sha>`, before the delete — the branch this gets wrong is recoverable by name, the way a remote ref, a desk or a phase flipped on the same mistake would not be. **It never extends past the local ref.** The host still owns `mergedAnswer` for the same branch, and a tip past every merged PR head is kept regardless of containment, by the same reuse of `prMergedHeads`/`unpushedPatches` the worktree kind uses for a checked-out branch.

**A slice claim refuses a branch name that already has a merged PR.** The agent loop's take-up, `plot-dispatch-command.mjs --branch` and `restart`'s origin cut each refuse `branch-merged-before`, naming the branch and, where the PR index answered, the PR number. One rule answers all three (`mergedNameVerdict`, `rules/merged-name.ts`; `askMergedName`, `workflows/merged-name.ts`): a non-draft MERGED index row that `indexMergedPr` settles refuses with no host call, a missing row asks `Host.prMerged` once, and a host that cannot answer refuses `unaskable`, which records nothing, so the next pass asks again. The agent loop reads the name after it keeps a desk holding its own unlanded work on the branch, so a slice mid-run is not refused. The repair and revert claims of fleetd (`repair-start-world.ts`, `revert-start-world.ts`) do not pass through these paths and are not refused. A merged name is therefore never claimed again, which is why a merged index row settles the name.

**A slice that already carries a reused name holds as `branch-name-reused`.** `reusedSliceBranches` (`rules/known-pr.ts`) reads the plan files only and answers each slice branch of a Draft, Design or Approved plan whose name a slice of another plan, in any phase, also names. Where a terminal merged answer exists for that name, the plan walk reads the slice `unknown`, so `allSlicesConfirmed` does not confirm it; the delivery check refuses `cannot-tell` and names `branch-name-reused`; the queue holds it with the reason `branch-name-reused`; the merge memo answers the name as an unanswered call, so the reaper keeps its desk; and `plot-release-refs.sh` keeps its remote ref. `plot-ask.mjs branch-reuse` and `/plot-reconcile` section 14a list each held slice with the plan to rename. Nothing renames a slice automatically: the hold ends when a person renames the branch in one of the plans.

**Two readings answer *what did this merge carry*, and they ask different questions.** `plot-reconcile-scan.sh` §22 diffs `git merge-base "$m^1" "$m^2"` and answers *did the BRANCH ship code while it was open*; `refs-git.ts`'s `commitFiles` reads `git show -m --first-parent` and answers *what did MAIN gain when it landed*. Neither is a fallback for the other, and **agreement is not the contract** — searched over 400 commits they agree on 13 of 14 true merges, and the divergence is `851727039`, a delivery booking commit whose merge-base diff reports 2 plan files while its first-parent diff is empty because main already held those edits. Both answers are right for their own question, so a corpus test asserting they match would fail on the one commit both sides handle correctly.

**`-m` and `--first-parent` are one reading and neither travels alone.** Without `-m`, `git show --name-only` prints nothing at all for a commit with two parents: measured 2026-09-13 over the last 120 commits on `origin/main`, **14 true merges and 14 read as carrying no implementation**, which is how delivery came to report that PR #907 carried none of its 410 insertions. Without `--first-parent`, `-m` emits one diff per parent and returns paths the branch never touched — 6 instead of 5 on `109cce0ac`, the extra one a plan file main gained from the other side.

## Testing

Plot is a pnpm workspace: the skills live at the repo root, and the board is a
package under `packages/`.

**Node 26.** Pinned in `.nvmrc`, declared in every `package.json` `engines`
block, and used by every CI job — run `nvm use` before anything else. Plot has
one pinned major on purpose: the fleet helpers read `.nvmrc` and refuse a
different major, and the contract tests assert that, so CI runs one Node, not a
matrix. A wrong interpreter makes a background job exit silently having
produced nothing, which reads exactly like a hung test run. (Until 2026-10-30
the pin was 24; an older note here said `pnpm` crashed on Node 26 — it does not
on 26.13.0 with pnpm 10.27.0.)

**Node 22.18 is the floor for an adopter, and only for the shipped scripts and bundles.** The shipped `.ts` scripts and the bundles under `skills/plot/scripts/board/` (esbuild target `node22`) run on Node 22.18 or newer, and `plot_node_floor` in `plot-tmp.sh` names that floor to a launcher on an older Node. Dispatch and the fleet still refuse every major but the one `.nvmrc` pins (`node-pin.ts`, `worker-start.ts`, `plot-fleetctl.sh`), so a machine that runs agents needs Node 26.

**Every hand-written source and test file is `.ts`**, which Node runs by type stripping. The only other JavaScript is the generated bundles under `skills/plot/scripts/board/` and `.changeset/changelog-functions.js`; `scripts/check-js-allowlist.sh` refuses every other added `.js`, `.mjs` or `.cjs` file. `scripts/tsconfig.node-ts.json` typechecks the tests, tools and shipped scripts under `strict`, and the gate refuses `@ts-nocheck`, `@ts-ignore`, `@ts-expect-error` and `as any` in them.

```bash
nvm use              # Node 26, per .nvmrc
pnpm install         # install dependencies first if node_modules is missing
pnpm test            # validates all skills parse correctly
pnpm run test:contracts   # contract tests for the helper estate + CI gates (`test/reconcile/*.test.ts`)
pnpm run test:board       # rebuilds the board artifact + runs its tests
pnpm run typecheck        # typechecks @plot-pm/board and scripts/tsconfig.node-ts.json

pnpm run test:e2e         # lifecycle choreography in sandbox repos — CI's job,
                          # NOT part of a local run. See below.
```

**`test:contracts` and `test:board` run in a private `TMPDIR` and `HOME`, and fail on a leaked entry.** `scripts/owned-run.sh` wraps both: it creates one `plot-run.*` root, points `TMPDIR`, `HOME`, `PLOT_BUDGET_HOME` and `PLOT_PR_INDEX_HOME` inside it for the whole process tree, and removes it whatever the exit code. An entry still in that root when the run ends came from the run — nothing else writes there. The wrapper then re-checks the root every 0.5 s for up to 10 s (`PLOT_OWNED_RUN_GRACE_S`, whole seconds, 0 disables it) and stops when the root is empty. An entry still present after that fails the run, and each such entry is named with its prefix. An entry that clears during the wait does not fail the run, and one line names it and the time it took. Measured 2026-10-11 (#1582): five prefixes failed a run within about two hours with every test passing, because a child outlived its test's teardown and removed its entry later. Remove yours by the exact name `mkdtempSync` returned, never by a glob over the shared temp directory. Measured 2026-09-30: one clean run of `test/reconcile/host.test.ts`, 266 of 266 green, left 365 entries in an empty `TMPDIR` and wrote 430 lines into the operator's `~/.plot/state/budget.tsv`.

**`test:e2e` IS CI'S GATE, NOT A LOCAL ONE.** Run it when you are changing the
lifecycle itself and want the feedback; do not run it as a matter of course, and
do not put it in a brief's list of repo gates.

It dispatches **real workers into sandbox repositories** — that is its whole
value and its whole cost. Measured 2026-08-31: two agents running it produced
**53 concurrent `node --test` processes**, load average 8.69, and an operator's
board that could not answer a request in 25 seconds. Three suites here take 5–10
minutes; several agents run them at once, on the one machine the board also
lives on.

**Nothing local depends on it passing.** CI runs it on every PR that selects a
TypeScript or contract suite, and on every push to `main`, bounded by
`timeout-minutes`, and CI is the authority. An agent that runs it locally is
paying the cost twice and starving everything else the second time.

The trade is explicit: skipping it locally means an e2e failure is discovered
after a push, costing one CI round trip. That cost is bounded and serialised. An
unbounded local run is neither, and it takes the machine down with it.

**Always install dependencies and run the checks your change touches.** Before each push, commit, then run `node skills/plot/scripts/board/plot-local-checks.mjs` and run what it prints. It reads the change against the branch's base, not always `main`: a branch cut from a `sprint/*` branch gets only its own changes, and the first output line names the base. A changed source selects the tests that name every bundle holding it, read from `packages/board/dist/bundle-inputs.json`, which `pnpm build:board` writes; without that map it selects by bundle entry sources only, and a `# bundle inputs:` line before the base line names the fallback. It prints the tests that name a changed file, the related tests and typecheck of a changed package, and the gate tests and `scripts/check-*.sh`. On a pull request, CI's `select` job maps the changed paths to the suites in the `CI suites` key through the same rule and runs only those, plus every `scripts/check-*.sh` gate and the typechecks; a push to `main` runs every suite. A pull request whose every changed path lies under the plan, sprint, story or panel directories (`planOnly`) runs `gates` and the estate readers that `planOnlyReaders` names: `test/reconcile/parser.test.ts` and the nine corpus tests in `ESTATE_CORPUS_READERS`, where a changed path lies under the plan or sprint directory, and none for a change limited to `docs/stories/` and `.plot/panels/`. `plot-local-checks.mjs` prints `# plan-only change: CI runs gates and the estate readers` and the reader commands for it, or `# plan-only change: CI runs gates only` where it names no reader. A fleet agent does not run these suites, and the controller gate refuses it at a fleet desk. The corpus tier runs with no host token, locally and in CI: `packages/domain/corpus/no-host-token.ts` removes the token variables and points `GH_CONFIG_DIR` at an empty directory before each corpus file, so a corpus failure that depends on a host answer shows in a local run too. If a check fails because `node_modules` is missing, install and retry — never skip a failing test or dismiss the failure.

**The board is first-class.** Keeping it working — and considering board impact when planning changes to the plan format, template, helper scripts, or `docs/plans` layout — is part of the [Definition of Done](docs/definition-of-done.md), gated in CI.

**On a conflict in `board-server.mjs`, do not read the diff, and do not commit the rebuild.** It is generated output marked `-merge` in `.gitattributes`, so git keeps one version whole rather than splicing markers into it. A PR's diff must carry no generated bundle (`scripts/check-no-bundle-diff.sh`), so the repair is to restore every conflicting generated path from the merge base the commit will have, `git merge-base origin/main HEAD MERGE_HEAD` during a merge, which is `origin/main` itself — the command the gate's own refusal prints, naming the resolved sha — never to take a side and commit a rebuild: `main` builds its own bundles after every merge, and a bundle this branch commits is refused at commit time and again in CI. Run `pnpm build:board` only to test the result locally, then restore the generated paths before you push. Never phrase it as "take ours": *ours* inverts between `git merge` and `git rebase`. Full procedure: [Definition of Done › Resolving a board artifact conflict](docs/definition-of-done.md#resolving-a-board-artifact-conflict).

**Fleet user test:** [docs/fleet-user-test.md](docs/fleet-user-test.md) — a
guided run of `/plot-pulse`, `/plot-dispatch`, and `/plot-merge-queue` in a
real project, covering what the automated flows deliberately cannot (agent
adherence to prose, message clarity, real detached workers).

**Behavioral testing of the skills is manual.** The skills are prose, so a lifecycle walkthrough checks them: the full workflow from `/plot-idea` through `/plot-release`. Any change to a spoke command should be tested with a full lifecycle walkthrough. See `skills/plot/README.md` for documented test runs. The helper estate has contract tests (`test:contracts`), the packages under `packages/` have unit tests, and `test:e2e` runs the lifecycle in sandbox repositories.

## Contributing

- **Issues:** https://github.com/plot-pm/plot/issues
- **Decision criteria:** Does the change pass the [manifesto's 9-question checklist](skills/plot/MANIFESTO.md#making-decisions)?
- **Known gaps & improvements:** tracked in `skills/plot/README.md`
- **Codex:** the repo-root `AGENTS.md` is generated from the file Claude Code loads, with that file's name rewritten. Change the text in the Claude Code file, then run `./scripts/check-agents-md.sh --write`; CI refuses a mirror that differs.
- **Evolution history:** `skills/plot/changelog.md`

## Versioning

Every skill MUST have a `metadata.version` field in its SKILL.md frontmatter.

**Do not edit versions by hand.** Declare the bump in your changeset and let the
release process apply it — **with the description FIRST and the `bumps:` block
LAST:**

```markdown
---
'plot': patch
---

The description, which is what the changelog publishes.

<!--
bumps:
  skills:
    plot-dispatch: minor
-->
```

**The order is not cosmetic.** Changesets publishes the first line after the
frontmatter, whatever it is, so a `bumps:` block written first becomes the
release note and the description behind it never ships. Measured 2026-08-30:
19 of 169 published entries — 11% — printed a bare comment-open marker as
their whole description. `./scripts/check-changeset-packages.sh` now refuses
that, and a description shorter than 20 characters.

**A changeset may name the plan it implements**, on a `plan:` line in the same
block:

```markdown
The description, which is what the changelog publishes.

<!--
plan: docs/plans/2026-09-06-a-changeset-names-its-plan.md
bumps:
  skills:
    plot: patch
-->
```

**It is optional.** A changeset written by hand, or by a contributor with no
plan, is valid without one — 0 of 19 carried one when the field was added, so a
gate demanding it would refuse every changeset in flight. What it buys is
mechanisability: `/plot-release` step 3 cross-checks changesets against plans by
semantic match over descriptions, at Frontier tier, re-derived per changeset per
release. A link makes that a lookup; without one the match runs as before.

**The `plan:` line obeys the same order rule, and for the same reason.** Written
first it IS the published description — and `plan: docs/plans/x.md` is 21
characters, one over the floor, so length alone does not catch it. The gate
refuses it explicitly.

Choose the level the way semver asks:

- **Patch** (`x.y.Z`): bug fixes, wording improvements, minor clarifications
- **Minor** (`x.Y.0`): new sections, new patterns, expanded coverage
- **Major** (`X.0.0`): structural reorganization, removed sections, breaking workflow changes

CI validates that every skill named in a `bumps:` block is a real directory
under `skills/` — a typo fails the build rather than silently bumping nothing.

It also validates the changeset's own **package** name, which must be `plot` or
`@plot-pm/board`. This is a separate check because it fails differently: an
unknown package makes `changeset version` abort the **entire** release rather
than skip the file. Measured 2026-08-26 — six changesets named `@plot-pm/plot`,
`@plot-pm/skills` and `plot-deliver`, so the release PR could not regenerate and
sat at 8 of 98 changesets for four days, 355 commits behind main, with nothing
reporting why. Run `./scripts/check-changeset-packages.sh` locally to check.
The plugin version in the three metadata files (`package.json`,
`.claude-plugin/plugin.json`, `.claude-plugin/marketplace.json`) follows from
the same release, at least as high as the largest skill bump in it.
`./scripts/check-changeset-packages.sh` holds that floor per changeset: it refuses `plot-level-below-bumps` where the `'plot'` frontmatter level is below the highest level in the `bumps:` block, or where the frontmatter names no `'plot'` entry and the block names a skill.

> This section described manual bumps until 2026-08-17, when the practice was
> measured against it: the last six changes to the plugin version all came from
> `release:` commits and none from a feature commit. A rule that every
> contributor is asked to follow and nobody has followed for six releases is a
> rule that misleads — and it did, five times in one evening, through agents
> instructed from this file.

## Commit Conventions

- `plot: <description>` — hub skill or cross-cutting changes
- `plot-<command>: <description>` — spoke-specific changes (e.g., `plot-approve: fix branch creation`)
- Plain description — repo-level files (README, CLAUDE.md, plugin metadata)

## Status

The version is in `package.json`. Experimental, evolving through real-world usage. Originated 2026-02-07 across 5 Claude Code sessions in a private project; migrated to this standalone repo 2026-03-13.
