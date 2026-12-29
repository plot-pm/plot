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
- **Checks wait:** 3600
- **Agent registry:** /Users/jwloka/Quatico/Agentic-Tools/plot/.plot/agents
- **Board artifact:** skills/plot/scripts/board/board-server.mjs
- **Agent settings:** .plot/agent-settings.json
- **Workflow phases:** Discovery = story:*; Design = plan:draft, plan:design; Development = plan:approved; Testing = plan:delivered; Released = plan:released
- **Local checks:** ** = ./scripts/check-script-names.sh && ./scripts/check-temp-paths.sh && ./scripts/check-ancestry-decisions.sh && ./scripts/check-host-cli-callers.sh && ./scripts/check-claim-prefix-comparison.sh && ./scripts/check-bundle-resolution.sh && ./scripts/check-marketplace-paths.sh && ./scripts/check-launcher-bundles.sh && ./scripts/check-state-declarations.sh && ./scripts/check-step-bounds.sh && ./scripts/check-bundle-attributes.sh && ./scripts/check-plan-headings.sh && ./scripts/check-changeset-packages.sh && ./scripts/check-desk-markers.sh && ./scripts/check-estate-readers.sh && ./scripts/check-agents-md.sh && ./scripts/check-decision-count.sh pr && ./scripts/check-bash32-syntax.sh && ./scripts/check-entry-exit.sh && ./scripts/check-plan-routes.sh && ./scripts/check-card-presentation.sh && ./scripts/check-helper-table.sh && ./scripts/check-no-bundle-diff.sh && ./scripts/check-sprint-members.sh && ./scripts/check-shell-lines.sh pr && ./scripts/check-repo-root.sh && ./scripts/check-skill-script-paths.sh && ./scripts/check-prose-says-slice.sh && ./scripts/check-js-allowlist.sh && ./scripts/check-ts-specifiers.sh && ./scripts/check-bundle-identity-reads.sh; ** = ./scripts/check-planning-core.sh; packages/domain/src/** = pnpm --filter @plot-pm/domain exec tsc --noEmit -p .; packages/board/src/** = pnpm run typecheck; ** = node --test test/reconcile/*gate*.test.ts; test/reconcile/*.test.ts = node --test {tests}; packages/domain/** = pnpm --filter @plot-pm/domain exec vitest related --run {changed}; packages/board/** = pnpm --filter @plot-pm/board exec vitest related --run --project parallel {changed}; packages/domain/src/** = pnpm --filter @plot-pm/domain run test:coverage:changed {changed}
- **CI suites:** pnpm run test:e2e; pnpm run test:contracts; pnpm run test:board; pnpm --filter @plot-pm/domain exec vitest run --coverage; node --test test/reconcile/*.test.ts
- **Board command:** pnpm board
- **CI:** github-actions
- **Worktree root:** .worktrees
- **People:** jwloka = Jan Wloka; eins78 = Max Albrecht

- **Idea command:** PLOT_UNATTENDED=1 CLAUDE_CODE_AUTO_COMPACT_WINDOW=200000 claude -p --model sonnet ${PLOT_AGENT_SETTINGS:+--settings "$PLOT_AGENT_SETTINGS"} --strict-mcp-config --permission-mode bypassPermissions

<!-- `Idea command` runs `/plot-idea` on a tracker issue for the board's
     `Create plan` action. The board appends ONE argument naming a file it wrote
     — `Read <path> and follow it.` — and exports `PLOT_IDEA_PROMPT` with that
     path plus `PLOT_ISSUE` with the number. Nothing from the issue is ever a
     shell word: an issue body is free text from anyone who can file an issue,
     and a single `"; rm -rf ~` in a value interpolated into a `sh -c` fragment
     would execute. The file is the safety property, not a convenience.

     The command is short because `/plot-idea` IS the instructions, and every
     step of it is judgement. A prompt here that restated the skill would be a
     second, drifting copy of it.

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
- **Design command:** PLOT_UNATTENDED=1 CLAUDE_CODE_AUTO_COMPACT_WINDOW=200000 claude -p --model sonnet ${PLOT_AGENT_SETTINGS:+--settings "$PLOT_AGENT_SETTINGS"} --strict-mcp-config --permission-mode bypassPermissions

<!-- `Brief command`, `Verify command` and `Design command` have no reader in
     the board or the scripts. `test/reconcile/agent-commands-strict-mcp.test.ts`
     reads all seven `claude -p` keys above and asserts each carries
     `--strict-mcp-config`, so the three stay until that test drops them. -->

- **Review app:** 5317669
- **Merger app:** 5599192
- **Writer app:** 5656981
- **Plan PRs:** required
- **Shape gates:** on
<!-- The keys below are read by an installed extension that runs this repository's agents, not by this repository's code. They hold this repository's values for it; public plot ignores them. -->
- **Worker bound:** 28800
- **Main repair bound:** 3600
- **Default branch checks:** CI/validate
- **Merge checks:** validate
- **Runner steps:** Install Playwright system packages
- **Aggregate steps:** Require the selected jobs
- **Correction budget:** 2
- **Slice idle after:** 2h
- **Auto-verify:** false
- **Auto-design:** false
- **Auto-review:** true
- **Release hold:** auto
- **Review required since:** 2026-10-15T02:17:59Z

<!-- `Review app` names the GitHub App `plot-host.sh commit-status` and
     `plot-commit-status.ts` mint an installation token from to write the
     `plot/review` status — the line holds the App id; the key resolves from
     `${XDG_CONFIG_HOME:-~/.config}/plot/plot-<role>.<app-id>.private-key.pem` or from
     `PLOT_<ROLE>_APP_KEY`, outside the repo.
     The App is narrow (statuses: write; pull requests, contents: read), not
     `plot-board-builder`, and is NOT on main's ruleset bypass list. Main's
     ruleset 24412719 requires `plot/review` from this App since
     2026-10-15. One-time setup for this repository and for a repository
     adopting the gate: docs/how-plot-fits.md.

     Where `Review app` is configured, the hand merge (`plot-ask.mjs merge`)
     and the release approval refuse a head with no passing `plot/review`.

     `Merger app` names the App that `plot-host.sh pr-merge` merges as on
     GitHub (`plot-merger-token.ts`); with none declared the merge runs as the
     signed-in `gh` identity. `Writer app` names the App that
     `plot-push-main.sh` pushes a booking commit as (`plot-push-writer-app.ts`).
     The two must name different Apps. -->

<!-- `Implement command` runs `/plot-implement <slug>` for the board's
     `Implement` control and for `WriteBriefButton`, which is the same route
     under the word a refused row is asking. -->

<!-- `Story command` runs `/story-tracking` on a tracker ticket for the board's
     `Create story` action — the twin of `Idea command`, and the same shape down
     to the argument: ONE argument naming a file the board wrote, `PLOT_ISSUE`
     with the number, `PLOT_STORY_PROMPT` with the path. Nothing from the ticket
     is ever a shell word, for the reason stated above.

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
     mechanical steps, while a panel is N agents reading one plan through
     N personas and there is no script to fall back to. The route itself
     decides nothing — it writes the prompt, the log and a state file outside
     the repository, and the SKILL writes the verdict files, `panel.md` and the
     plan's `Rounds:` increment. An unset key looks identical to a broken
     feature, which is why this repository sets it. -->

<!-- Optional: **Approve command:** how to run an agent headless for ONE prompt;
     the board appends `/plot-approve <slug>` and gets the full skill — the
     ceremony questions, the tracer heuristic, the in-session walkthrough.
     Without it the board runs `plot-approve.sh` directly, which does the same
     mechanical steps and refuses what needs a reader. -->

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
| Coordination | `plot-panel/` | Question ONE plan with N lenses at once — one prompt varied only by persona, one verdict file per juror, and a moderator that names disagreements rather than averaging them. **A mechanism, not a lifecycle step**: it moves no phase and decides nothing; `/challenge-the-plan` and `/plot-deliver` are its intended callers and neither is built here. Its gate is the part that is more than parallel subagents — a verdict file naming no position is REFUSED, because fan-out, files and reconciliation all work perfectly with the gate absent and the panel still looks finished. The commitment vocabulary is the CALLER'S (`proceed/amend/reject` for a Draft juror, `supported/refuted` for a delivery one) and the mechanism knows neither; hardcoding one is what makes the second caller impossible, and the second caller is why it is extracted. Named `panel`/`juror` and never `verdict`, which in this estate is a slice's wave eligibility |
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

Plot contains zero hardcoded project names, paths, or configuration. Adopting projects describe their conventions in a `## Plot Config` section of their `AGENTS.md`. Plot discovers and adapts — never enforces.

## Skill Authoring

- Each skill directory: `SKILL.md` (frontmatter + instructions) + `README.md` (dev docs, required)
- **Use `/writing-skills`** when planning, creating, editing, or reviewing skills
- Progressive disclosure: overview in SKILL.md, details in referenced files
- Third person ("Processes files" not "I help you process files")
- Keep skills generic — no account-specific data
- When skills say "ask the user", use `AskUserQuestion` (Claude Code) / `ask_question` (Cursor)
- Keep the root README.md skills table in sync

## The Domain Package

`@plot-pm/domain` is new code and holds a stricter style than the board it was extracted from. These three rules apply to `packages/domain/**` and **not** retroactively to `packages/board/**` — measured 2026-08-29, the board carried 507 `function` declarations against 6 arrows, and rewriting them would produce a repo-wide diff with no behaviour change that destroys `git blame` for every touched line.

**The design spec's terminology is binding.** The specs in `docs/stories/the-master-agent-holds-the-fleet/` define the vocabulary, and code follows them rather than the other way round. In particular a **Slice** holds exactly one branch and belongs to one plan ([DESIGN-slice.md](docs/stories/the-master-agent-holds-the-fleet/DESIGN-slice.md)). The code still says `Wave` where it means `Slice` — that is a known defect with its own plan, and **no new code may add to it.**

**Arrow functions, not declarations.** `export const f = (…) => …` in the domain package. The board's style is not the model here.

**And anywhere else, a function you write or rewrite is an arrow.** The scope above is about what gets CONVERTED, not about what gets written: the board is not migrated wholesale, but a new helper in a board file or a test is an arrow like everything else. The rule follows the diff.

**The unit is the function, not the file.** Renaming a type inside an existing signature does not make its 60 neighbours yours to rewrite — that produces a diff with no behaviour change and destroys `git blame` for every touched line, which is the same measurement that scoped the conversion in the first place. If you are writing the body, it is an arrow; if you are passing through, leave it.

**No gate enforces this outside `packages/domain/src/`**, and the CI check greps only there. Measured 2026-08-30: a new test helper in `test/reconcile/` was written as a declaration, sitting between two arrows in the same file, and what caught it was a person reading the diff. That is the difference this repo draws between a rule and a gate — so this one is a rule, and it needs reviewers who know it.

**Factual API documentation.** A TSDoc block says what an export does, what its parameters mean, what it returns, and how it fails. It does not narrate the history of the decision. Measured on the first rule moved into the package: **28 lines of code carrying 109 lines of comment**, a 4:1 ratio, most of it argument rather than interface.

**Where the reasoning goes instead**: the plan, and the commit message. Both are dated, both are searchable, and neither is read by someone trying to learn what a function returns. A measurement worth keeping — *"a plan with no merged slice read as delivered, 2026-08-20"* — belongs in the commit that introduced the guard, so `git log -S` finds it.

## The Layering Rule

**Settled 2026-08-30.** One direction, no shortcuts:

```
controller  →  domain  →  port  ←  adapter  →  script / git / process
```

- **A controller calls the domain.** It never spawns.
- **The domain owns the port** — an `interface`, no runtime code. It defines what it needs; it does not import an adapter.
- **An adapter implements the port** and is the only place that may reach the world. `adapters/processes/processes-shell.ts` imports `ports/processes.ts`; `ports/processes.ts` names `adapters/` zero times. **The dependency points inward.**
- **Scripts can only be called from an adapter implementation.**
- **A connector is a kind of adapter, and the distinction is load-bearing.** A connector reaches a **remote service**: it has an account, credentials, a rate limit and a transport choice. Every other adapter reaches the local machine, where none of those exist. `host` and `tracker` are connectors; `refs`, `processes`, `plan-store` and the other adapters under `packages/domain/src/adapters/` are not.

  **The rate-limit contract therefore belongs to the connector kind, not to every adapter.** Only a connector answers *what is your limit and how well do you know it* (`limit()` on the `Host` and `Tracker` ports), records what a call spent, and chooses REST versus GraphQL. A filesystem port must not be made to implement any of that.

  **There are two connector ports, and that is the shape rather than an exception.** `host` reaches the git host; `tracker` reaches the issue tracker. `Tracker` is a `## Plot Config` key declared **independently of `Git host`**, so a repository whose code lives with one vendor and whose tickets live with another has two remote services with two accounts, two tokens and two windows. The tracker's vendor-reaching implementations are separate connectors rather than one adapter with a vendor branch: neither sees the other's credentials or budget. A repository that declared no tracker and tracks issues as git-host issues gets `trackerGitHost` (`adapters/tracker/tracker-resolve.ts`), which is not a third connector: it is `trackerReads` built over the git host's existing connector, tagged with that connector's backend word, so its `limit()` reports the `host` bucket. A repository with neither a declared tracker nor a git host to read from gets `trackerNone`, which answers `unaskable` on every operation **including the write** — a silent success there would report a status reaching a tracker while nothing left the machine.

  **The port is open and the adapter is not yet.** `Host` names its questions and no transport, account or bucket, and `ports/host.ts:15` declares `HostBackend = string`. The closed list lives in the adapter: `adapters/host/host-reads.ts:22` declares `IN_PROCESS_BACKENDS = ['github', 'bitbucket']`, and `host-shell.ts:669` answers nothing for any other backend word. So adding GitLab is an adapter change, not a domain change.
- **No domain-specific code or behaviour lives outside the domain.**

**Both boundaries are gated, and the outer one is a ratchet.** The *Domain purity gate* (`ci.yml:1348`) holds the inner boundary: outside `packages/domain/src/adapters/`, the domain may import `zod` and nothing else — measured 0 violations on 2026-12-19. The outer boundary is held by *One place reaches a process* (`ci.yml:1427`), which counts direct `spawn`/`execFile` sites outside `adapters/` in `packages/board/src` and `packages/domain/src`, and fails when the number grows: `allowed=6`, target 0, measured 6 on 2026-12-19.

**No shell script is reached outside an adapter.** All 6 remaining sites call `git`: five in `packages/board/src/server/idea.ts` and one in `packages/board/src/server/entry/deliver.ts`. *One place reaches a script* (`ci.yml:1469`) refuses a new `plot-*.sh` invocation outside an adapter at zero.

**Every rendered state is a domain property.** Settled 2026-08-30, and it is the testability half of the rule above:

> **All existing workflows, and all view states that are rendered in HTML, can be tested through state properties or behaviour on domain objects.** That makes every important thing we can *show* or *manipulate* unit-testable.

**What this rules out** is a decision made in a component. If a row's section, a button's disabled state, or a badge's wording is computed in `.tsx`, the only way to test it is to render it — and rendering is how 42 of this repo's 43 browser tests came to start a full board server.

**What it does not rule out** is browser tests. It changes their subject: they stop being where behaviour is *decided* and become where it is *seen*. A `verdict` computed in the domain and asserted in a unit test still needs one test proving the badge shows it.

**The measurable form:** a view state that cannot be asserted without a browser is a domain property that has not been extracted yet.

**A note on shape.** The domain takes **readings as values**, not ports — `allSlicesConfirmed(meta, pulse, complete)` takes the plan file and the slice readings it judges, not a port that reads them. No rule or workflow imports a port or awaits anything. That keeps the core synchronous and testable without mocks; the cost is that the caller decides what to read. It is a deliberate variant of ports-and-adapters, not a deviation from the rule above.

## A Booking Decides On The Text It Writes Onto

**A booking decides on the plan text it writes onto, not on the caller's checkout.** `commitAndPush` (`packages/board/src/server/entry/ladder.ts`) cuts the booking branch from `origin/<default>` and calls `reapply` on every cut, so the text it writes onto is the default branch's, which can be ahead of the checkout. Every reading that decides the write must be taken again in `reapply`, from the cut's text. A reading taken only from the checkout is an early refusal and nothing more. Measured 2026-12-19 (`docs/domain/model/README.md`, findings 1 and 2): a delivery from a clone that was not pulled booked a plan as Delivered over a slice that had not merged, and `needs-design` moved an Approved plan back to Design.

**The gate is a list.** `test/reconcile/booking-callers.test.ts` names every `commitAndPush` call under `packages/*/src` by file and noun, each with the stale-checkout scenario test that shows it holds or the issue that owns its fix, and fails on a call the list does not name. The list states the verdict; the test proves only that the list is complete. A new caller gets its entry before it merges. The reading behind each entry is the caller table in `docs/plans/2026-12-19-adopt-formal-models.md`.

## A Shell Script Asks The Domain

**The other direction, and it has its own contract:** [docs/shell-and-domain.md](docs/shell-and-domain.md). The layering rule above says a script is reached only from an adapter; this says how a **bash** script reaches a **rule**.

**Settled 2026-09-07, and the cost rule is a measurement.** `node -e ''` starts in 34 ms and a shipped bundle under `skills/plot/scripts/board/` answers in 39 ms. A script that runs **once per operator command** calls the domain — `plot-approve.sh` already does. A script that runs in a loop over many subjects may duplicate the rule, and a corpus comparison holds the pair.

**Duplication is allowed and undeclared duplication is not.** What makes a duplicate safe is not that one side is authoritative — it is that a test says they agree.

**A duplicated rule joins the corpus tier** at `packages/domain/corpus/`, and a disagreement names both answers and the subject: `the-scripts-say-slice :: state :: rule="withdrawn" shell="open"`. `corpus/sprint-score.corpus.test.ts` is the first — `scoreItem` against `plot-sprint-release.sh`'s `item_state`. **On a disagreement the branch stops**; adjusting either side to make the comparison pass is the one move forbidden.

**No gate enforces this**, and it is a rule for the reason the domain's arrow-function rule is one: which of two implementations is right is judgement, and a grep cannot tell a declared duplicate from a forgotten one. What is gated is the pair once declared — the corpus test fails when they drift.

**The target, named by `the-shell-shrinks-into-the-domain`: a command is a JS entry point.** It goes entry → domain → port → adapter, the layering rule above. A `.sh` file that remains is a **launcher**: it resolves its bundle and `exec`s it, and decides nothing. `skills/plot/scripts/README.md`'s *kind* column names which scripts already are one.

**The price: a new declared duplicate pays in lines.** Both seams this section permits — a looped duplicate and a quoted heredoc importing a rule directly — remain allowed, and both cost: `scripts/check-shell-lines.sh` ratchets the shipped shell's line count against its merge base, so a change that adds a new duplicate must remove an equal number of lines elsewhere in the same change. The gate stores no number and grants no exemption for a declared duplicate.

## The Master Agent Uses The Controllers

**Settled 2026-09-08. No shortcuts.** A master agent performs a lifecycle action by calling its controller. Not the script the controller calls, not `sed` over the field the script writes, not `git` where the controller would have used it. **And what the controller refuses does not happen** — a refusal is not advice to weigh, it is the end of that action.

**The two halves are one rule.** Routing through a controller and then proceeding past its refusal is the same failure as never calling it: in both cases the decision was made somewhere no rule could reach.

**These actions exist as controller endpoints today** — `approve`, `deliver`, `release`, `idea`, `implement`, `interrogate`, `story`, `transition`, `needs-design`, `supersede`, `story-status`, `release-approve`, `release-finish`, `pr-hold` and `pr-hold-lift`. They are reachable over the board's HTTP endpoints. `plot-needs-design.mjs <slug>` runs `needs-design` with no board: it leaves a state receipt and no action receipt, and it refuses under `PLOT_UNATTENDED=1`. `plot-supersede.mjs --by <successor-slug> <slug>` marks a Draft, Design or Approved plan Superseded with no board, and the same holds for it: it leaves a state receipt and no action receipt, and it refuses under `PLOT_UNATTENDED=1`. It refuses `same-plan`, and `successor-not-found` where the successor names no plan file. `plot-story-status.mjs [--who <name>] <slug> <status>` moves a story's front-matter `status:` with no board, and `POST /api/story-status {"slug":"<slug>","status":"<status>"}` runs the same move in the board's process: both ask `setStoryStatus`, write only `status:` (and `archived:` on a move to `done`), push to the default branch, leave no receipt, and refuse `unattended`, `slug-invalid`, `story-not-found`, `story-unreadable` and the domain's `status-*` reasons by name. The controller gate refuses an HTTP `POST /api/needs-design`, `POST /api/supersede` or `POST /api/story-status` from a shell with no receipt escape and names that bundle, so an agent reaches none of these moves: the route is the board's button, and the bundle refuses an unattended caller. `POST /api/supersede {"slug":"<slug>","by":"<successor-slug>"}` runs the same supersession in the board's process and answers 200 with the summary, or the refusal's reason and detail: 403 `unattended` where the board runs under `PLOT_UNATTENDED=1`, 404 `plan-not-found`, 409 for a state refusal, 422 for a successor refusal, and 500 for a booking or push that did not complete. Every plan card shows a Supersede action, enabled for a Draft, Design or Approved plan and disabled with the plan's state as its reason otherwise (`supersedeAction`, `rules/plan-card-facts.ts`). **Five actions run with no board and pass the controller gate:** `merge` through `skills/plot/scripts/board/plot-ask.mjs merge <pr> <sha>`, which re-asks the host and merges pinned to `<sha>` or refuses by name (`handMergeAt`, `workflows/hand-merge.ts`): it refuses `unattended`, `pr-not-open`, `release-pr` for a `changeset-release/` PR, `head-moved`, `person-hold`, `checks-failing` or `checks-pending` on the PR, `default-branch-red` or `default-branch-pending` on the default branch head, and, where a Review app is configured, a head with no passing `plot/review`; it reads no stored default-branch reading. `release-approve` through the board's passkey button, `POST /api/release-approve {pr, sha, assertion}`, which needs a user-verified WebAuthn assertion from the registered platform authenticator, bound to that `(pr, sha)`, single-use and valid for 120 s, and refuses `person-unproven` (no verified proof), `passkey-unregistered`, `passkey-refused` (naming the failed check) and `challenge-expired`; `plot-ask.mjs release-approve <pr> <sha>` carries no assertion and so refuses `person-unproven` for every caller. Past the proof it merges a `changeset-release/` PR pinned to `<sha>` after it re-reads the head and `plot/review`, refuses `unattended`, `unaskable`, `not-release-pr`, `head-moved` and `review-missing`, and — once the merge lands — books every Delivered plan the sprint names as Released and tells each one's tracker, through the same shared step `plot-deliver.mjs --release` uses for a single plan (`packages/board/src/server/entry/release-tracker.ts`); a plan this pass misses is repaired by that per-plan call; `release-finish` through `plot-ask.mjs release-finish <version>`, which books every Delivered plan a merged release owes as Released and closes the release's open sprint in one commit unless a Must plan of that sprint is unfinished or a Must item with no plan is unticked, names each unfinished sprint plan with its tier and phase and each unticked item with no plan with its tier, refuses an unattended caller before it reads anything, and needs no passkey because it merges nothing; the board's Book as Released button runs the same entry through `POST /api/release-finish`, which the gate refuses from a shell with no receipt escape; `pr-hold` and `pr-hold-lift` through `plot-ask.mjs pr-hold <pr>` and `pr-hold-lift <pr>`, described in the next paragraph. The gate refuses `gh pr merge` without `--match-head-commit` and `plot-host.sh pr-merge` without `--match-head` on every backend: Bitbucket's merge endpoint takes no head precondition, so its arm re-reads the head immediately before merging and refuses `head-moved` on a mismatch, the same refusal name GitHub uses. `approve` also has a spike mode: `plot-approve.mjs --spike <slug> --who <handle>` or `POST /api/approve {"slug":"<slug>","spike":true}` approves a Design plan's one `<!-- spike -->` branch alone, records `Spike approved:` with the branch it licenses as the record's fourth field, and leaves the phase; it is the same action, so `GATED` and the receipt are unchanged. `approve` and `deliver` run with no board through `plot-approve-command.mjs [--who <handle>] [--spike] <slug>` and `plot-deliver-command.mjs [--branch <name>] <slug>`: neither is gated, neither leaves a receipt, and both refuse `PLOT_UNATTENDED=1` before they read anything; the deliver command refuses `--release` by name, because a release needs the passkey proof. The bundles `plot-approve.mjs` and `plot-deliver.mjs` (`--release` runs `release`) stay gated: the gate refuses both with no controller receipt and names the command. `POST /api/deliver` runs `plot-deliver.mjs` itself where no `Idea command` exists, and the merge check is then its only check. The routes it allows for these actions are `POST /api/approve` and `POST /api/deliver`; with no board, `plot-state-receipt.sh --unowned-action <action> <slug> "<reason>"` as one call and the bundle as the next. It refuses `POST /api/release` from a shell with no receipt escape, because it is a person's button. `release` has no board-free command, so its shell route, with or without a board, is the receipt as one call and `plot-deliver.mjs --release <version> <slug>` as the next, and both refusals name that route. The other routes — `idea`, `implement`, `interrogate`, `story` and `transition` — are HTTP only. `plot-ask.mjs` answers the questions `board`, `fleet`, `deliverable`, `spike`, `shape-drift` and `branch-reuse`, and runs six actions: `merge`, `release-approve`, `release-finish`, `pr-hold`, `pr-hold-lift` and `passkey-remove`. `passkey-remove` deletes the `localhost` passkey credential and no other, refuses `PLOT_UNATTENDED=1` before it reads anything, and is no controller action: no HTTP route removes the `localhost` credential.

**A person's hold of a PR, and only a person writes it.** `.plot/state/pr-hold/<pr>.json` under the state home that every worktree of the clone shares holds a person's last act on one PR, `hold` or `lift`, with `at`, `by` and the reason; it holds no verdict. `prPersonHold` (`rules/pr-hold-person.ts`) derives the hold on every read from the record alone: a `hold` holds however old its `at` is until a person's lift replaces it, a missing file and a lift hold nothing, and a file that exists and does not read holds the PR as `pr-hold-unreadable`, because a merge cannot be undone. The writers are `POST /api/pr-hold {"pr":<pr>,"reason":"<reason>"}` and `POST /api/pr-hold-lift {"pr":<pr>}`, and with no board `plot-ask.mjs pr-hold <pr>` and `pr-hold-lift <pr>`: each refuses `PLOT_UNATTENDED=1`, a hold refuses `already-held` and `pr-not-open`, a lift refuses `not-held`, and the controller gate refuses a shell call of either route with no receipt escape and names these two commands. `handMerge`, and so `plot-ask.mjs merge` and the board's merges, refuse a held PR as `person-hold` or `pr-hold-unreadable` before any check. A hold stops every `handMerge` run and every shell merge the controller gate sees, where the run starts after the hold is written: a run that read the record before the hold and has not yet called the host still merges. The approve flow reads the plan PR's hold once and refuses a held plan PR as `person-hold`, or an unread record as `pr-hold-unreadable`, before its first write (#4421). The controller gate refuses a shell `gh pr merge <n>` and `plot-host.sh pr-merge <n>` for a held PR from any worktree, pinned or not: it reads PR `<n>`'s record through the common git dir, refuses a failed read, and reads no record for a merge that names no number.

**Measured 2026-09-08, in one session, by the agent that writes these rules:**

| the action | how it was done | the controller that existed |
|---|---|---|
| activate a sprint | `sed` + `ln -s` | `setSprintState` — nine refusals, zero callers |
| approve four plans | `python re.sub` on `State:` | the `approve` endpoint |
| dispatch slices | the dispatch script directly | the `dispatch` endpoint |
| deliver a plan | `plot-deliver.sh` directly | the `deliver` endpoint |

**Four of five actions had a controller and none was used.** The sprint one cost an hour: `State: Planned` is a word `SprintStateSchema` does not contain, the file was written by hand instead of from `templates/sprint.md` so the board parsed none of its nine items, and `commitment-empty` — the refusal for exactly that — never ran.

**Where no controller exists, the gap is the finding.** **Where a rule exists and nothing calls it, that is a defect to report** — never a licence to write the field by hand.

**Opening a slice's PR was that gap, and it is closed.** `skills/plot/scripts/plot-open-pr.sh` asks `board/plot-slice-pr.mjs`, which asks `openSlicePr`. **`gh pr create` is not the route**, and the reason is a measurement rather than a preference: three slice PRs were opened that way on 2026-09-08 and each took its title from the last commit subject, which on this estate is routinely `plot: build the board artifact`. A sprint PR is not a slice PR and still goes through `plot-host.sh pr-create` — the adapter, not the controller, because no plan names a sprint branch under a slice heading.

**This binds the master agent specifically**, because a slice's changes are reviewed as code in its PR and a master agent's hand edits are not. Every mistake above was invisible to review: no diff of a script, no test, no PR.

**And since 2026-09-09 a gate sees the one shape review cannot.** `plot-state-gate.sh` refuses a commit that changes a `State:` line in a plan or sprint file unless `plot-approve.sh`, `plot-deliver.sh`, `plot-sprint-state.sh`, `plot-needs-design.mjs` or `plot-supersede.mjs` made the write — proved by a receipt those scripts leave and no editor can forge. It covers the lifecycle FIELD, and the `Spike approved:` record under its own receipt key `<plan path>#Spike approved`, and nothing else: routing an action past a controller that has no `State:` write remains a rule, and the rest of this section is why. What the gate adds is that the four hand edits measured above now stop at the commit, each naming the command that owns the write. **Removal, addition and rename are transitions too (#1611).** Deleting a `State:` line, adding one to a file that had none, and renaming a plan file to a new path with the same slug (read against the deleted file's `HEAD` text) each need a receipt, and a removal's receipt can never exist because no command removes the line, so it stops at the commit. A brand-new file with no same-slug deletion still passes.

## Gates Over Rules

**For important agent behaviors, always implement gates, not rules.** ([Reference](https://blog.fsck.com/2026/04/07/rules-and-gates/))

- A **rule** is a guideline the agent can rationalize around. Rules live in `AGENTS.md` or skill instructions and depend on the agent choosing to follow them.
- A **gate** is a hard stop with objective verification — enforced via hooks (PreToolUse / PostToolUse) where the agent cannot proceed without meeting a concrete, checkable condition.
- **The test:** Can you answer "Did I complete this?" without actually doing the work? If yes, it's a rule. If no, it's a gate.

When writing skills that include critical workflows (state guardrails, branch creation, PR state checks, destructive operations), prefer gates via hooks over prose-only instructions. Even when the user casually says "add a rule for X," evaluate whether it should be a gate and implement accordingly.

**Skill authors:** If your skill includes a "MUST" or "NEVER" instruction, ask: is this enforced by a hook, or just written in prose? If prose-only, it's a rule and will eventually be violated. Convert critical MUSTs to gates.

**`plot-host.sh` is the ONE place that talks to the host CLI — and that is now a gate.** It was prose here throughout, and on 2026-09-05 four scripts violated it: `plot-reconcile-scan.sh`, the agent monitor script, `plot-pr-state.sh` and `plot-pr-merged.sh` each held their own `gh` call. A second caller does not merely duplicate — every one of those asked about GitHub and nothing else, so a Bitbucket checkout got a helper that was absent rather than wrong. `scripts/check-host-cli-callers.sh` is the gate; its exception list names each exempt script with the reason it asks a different question.

**Examples in plot:**
- The four state guardrails (cannot approve unreviewed draft, cannot deliver with open impl PRs, cannot release undelivered work, etc.) are rules embedded in spoke commands. Stronger forms would be gates: a PreToolUse hook on `gh pr merge` that reads the plan's state and blocks merges that violate the lifecycle. **What a gate now covers is the write those guardrails protect**: `plot-state-gate.sh` refuses a `State:` line changed by anything but the script that owns it, so a guardrail cannot be skipped by editing the field it guards. The guardrails themselves are still rules — the gate says *who may write*, not *whether this transition is allowed*, which is the domain's answer and only reachable by calling it.
- The "always run `pnpm test`" instruction in Testing above is a rule — a candidate for a gate via a pre-commit / pre-push hook.

## One Answer To "Did This Land"

**The host answers, not git.** `skills/plot/scripts/plot-pr-merged.sh` reads `mergedAt` — never a PR's `state` (a merged PR reports `CLOSED`), and never ancestry. Measured 2026-09-04 on this estate: ten merged branches still carried a remote ref, and `git merge-base --is-ancestor` disagreed with the host on **ten of ten**. Squash-merge rewrites the commits, so a merged branch stays ahead of main forever.

**The section's scope is DESTRUCTIVE decisions.** Those read the host's `mergedAt`, and nothing else. The **slice gate** also takes a host-written merge subject on the default branch as positive evidence for a branch with NO REF — `Merge pull request #N from <owner>/<branch>` on one host, `Merged in <branch> (pull request #N)` on the other, read through `rules/merge-subject.ts` and keyed by plan, and only where the merge is not contained in the commit that added that plan's file.

**What makes the two readings coexist is the blast radius, not the confidence.** Opening the next slice is reversible: a slice wrongly settled is re-opened by the next plan walk. Flipping a phase, moving an index symlink or deleting a ref is not. So a subject settles a slice and never starts a delivery — `allSlicesConfirmed` reads a subject-only branch as `unknown`, and the steps that remove refs read `pr_merged`. [docs/domain/merge-subject.md](docs/domain/merge-subject.md) holds the boundary table.

**`scripts/check-ancestry-decisions.sh` is the gate, and it bans the decision rather than the call.** An ancestry caller is correct when it only skips work or hands its answer on: `refs-git.ts` answers `unknown` when it cannot tell. Such a caller does not ask *did this land* — it asks *can I skip this cheaply*, where a wrong answer costs extra work rather than hiding finished work.

No grep separates them, because the difference is what the answer flows into. So every ancestry call declares its kind within five lines above it, and an undeclared one fails CI:

```
# plot-ancestry: prefilter — the answer only ever SKIPS work. Say what a wrong
#                            answer costs, and why it cannot hide anything.
# plot-ancestry: evidence  — the answer is handed on and something else decides,
#                            including answering `unknown`. Name what decides.
```

There is deliberately no third kind. A site that would need one is a site that should be reading `plot-pr-merged.sh` — or, in TypeScript, the host port's PR state.

**A commit NAMED BY HASH is the one case where ancestry is the right question, and it is `evidence`.** A slice line may name the commits that completed it (`→ commit abc1234`, `→ owner/repo@abc1234`) in a repository that takes direct pushes. Squash-merge cannot rewrite a hash a plan cites, so "is this commit reachable from `origin/<default>`" has no false answer of the kind measured above. `Refs.contains` asks it for the delivery gate, which lets the named commits decide the slice. A commit in another repository reads `unknown`, never *landed*.

**A slice that carries a reused name holds as `branch-name-reused`.** `reusedSliceBranches` (`rules/branch-reuse.ts`) reads the plan files only and answers each slice branch of a Draft, Design or Approved plan whose name a slice of another plan, in any phase, also names. Where a terminal merged answer exists for that name, the plan walk reads the slice `unknown`, so `allSlicesConfirmed` does not confirm it, and the delivery check refuses `cannot-tell` and names `branch-name-reused`. `plot-ask.mjs branch-reuse` lists each held slice with the plan to rename. Nothing renames a slice automatically: the hold ends when a person renames the branch in one of the plans.

**Two readings answer *what did this merge carry*, and they ask different questions.** `plot-reconcile-scan.sh` §22 diffs `git merge-base "$m^1" "$m^2"` and answers *did the BRANCH ship code while it was open*; `refs-git.ts`'s `commitFiles` reads `git show -m --first-parent` and answers *what did MAIN gain when it landed*. Neither is a fallback for the other, and **agreement is not the contract** — searched over 400 commits they agree on 13 of 14 true merges, and the divergence is `851727039`, a delivery booking commit whose merge-base diff reports 2 plan files while its first-parent diff is empty because main already held those edits. Both answers are right for their own question, so a corpus test asserting they match would fail on the one commit both sides handle correctly.

**`-m` and `--first-parent` are one reading and neither travels alone.** Without `-m`, `git show --name-only` prints nothing at all for a commit with two parents: measured 2026-09-13 over the last 120 commits on `origin/main`, **14 true merges and 14 read as carrying no implementation**, which is how delivery came to report that PR #907 carried none of its 410 insertions. Without `--first-parent`, `-m` emits one diff per parent and returns paths the branch never touched — 6 instead of 5 on `109cce0ac`, the extra one a plan file main gained from the other side.

## Testing

Plot is a pnpm workspace: the skills live at the repo root, and the board is a package under `packages/`.

**Node 26.** Pinned in `.nvmrc`, declared in every `package.json` `engines` block, and used by every CI job — run `nvm use` before anything else. Plot has one pinned major on purpose, so CI runs one Node, not a matrix. A wrong interpreter makes a background job exit silently having produced nothing, which reads exactly like a hung test run. `pnpm` 10.27.0 runs on Node 26.13.0.

**Node 22.18 is the floor for an adopter, and only for the shipped scripts and bundles.** The shipped `.ts` scripts and the bundles under `skills/plot/scripts/board/` (esbuild target `node22`) run on Node 22.18 or newer, and `plot_node_floor` in `plot-tmp.sh` names that floor to a launcher on an older Node. Development in this repository needs the Node major that `.nvmrc` pins.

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

**`test:e2e` IS CI'S GATE, NOT A LOCAL ONE.** Run it when you are changing the lifecycle itself and want the feedback; do not run it as a matter of course, and do not put it in a brief's list of repo gates.

It runs **the lifecycle in sandbox repositories** (`test/e2e/`) — that is its whole value and its whole cost. Measured 2026-08-31: two agents running it produced **53 concurrent `node --test` processes**, load average 8.69, and an operator's board that could not answer a request in 25 seconds.

**Nothing local depends on it passing.** CI runs it on every PR that selects a TypeScript or contract suite, and on every push to `main`, bounded by `timeout-minutes`, and CI is the authority. An agent that runs it locally is paying the cost twice and starving everything else the second time.

The trade is explicit: skipping it locally means an e2e failure is discovered after a push, costing one CI round trip. That cost is bounded and serialised. An unbounded local run is neither, and it takes the machine down with it.

**Always install dependencies and run the checks your change touches.** Before each push, commit, then run `node skills/plot/scripts/board/plot-local-checks.mjs` and run what it prints. An untracked file selects no check, so a file you have not added is not part of the change it reads. It reads the change against the branch's base, not always `main`: a branch cut from a `sprint/*` branch gets only its own changes, and the first output line names the base. A changed source selects the tests that name every bundle holding it, read from `packages/board/dist/bundle-inputs.json`, which `pnpm build:board` writes; without that map it selects by bundle entry sources only, and a `# bundle inputs:` line before the base line names the fallback. It prints the tests that name a changed file, the related tests and typecheck of a changed package, and the gate tests and `scripts/check-*.sh`. On a pull request, CI's `select` job maps the changed paths to the suites in the `CI suites` key through the same rule and runs only those, plus every `scripts/check-*.sh` gate and the typechecks; a push to `main` runs every suite. A pull request whose every changed path lies under the plan, sprint, story or panel directories (`planOnly`) runs `gates` and the estate readers that `planOnlyReaders` names: `test/reconcile/parser.test.ts` and the eight corpus tests in `ESTATE_CORPUS_READERS`, where a changed path lies under the plan or sprint directory, and none for a change limited to `docs/stories/` and `.plot/panels/`. `plot-local-checks.mjs` prints `# plan-only change: CI runs gates and the estate readers` and the reader commands for it, or `# plan-only change: CI runs gates only` where it names no reader. The controller gate refuses a `CI suites` command in a tree that holds `.plot-worker.pid` or `.plot-verify.pid` (`MANAGED_PROCESS_MARKERS`, `rules/ci-suite.ts`) and names the local checks command instead. The corpus tier runs with no host token, locally and in CI: `packages/domain/corpus/no-host-token.ts` removes the token variables and points `GH_CONFIG_DIR` at an empty directory before each corpus file, so a corpus failure that depends on a host answer shows in a local run too. If a check fails because `node_modules` is missing, install and retry — never skip a failing test or dismiss the failure.

**The board is first-class.** Keeping it working — and considering board impact when planning changes to the plan format, template, helper scripts, or `docs/plans` layout — is part of the [Definition of Done](docs/definition-of-done.md), gated in CI.

**On a conflict in `board-server.mjs`, do not read the diff, and do not commit the rebuild.** It is generated output marked `-merge` in `.gitattributes`, so git keeps one version whole rather than splicing markers into it. A PR's diff must carry no generated bundle (`scripts/check-no-bundle-diff.sh`), so the repair is to restore every conflicting generated path from the merge base the commit will have, `git merge-base origin/main HEAD MERGE_HEAD` during a merge, which is `origin/main` itself — the command the gate's own refusal prints, naming the resolved sha — never to take a side and commit a rebuild: `main` builds its own bundles after every merge, and a bundle this branch commits is refused at commit time and again in CI. Run `pnpm build:board` only to test the result locally, then restore the generated paths before you push. Never phrase it as "take ours": *ours* inverts between `git merge` and `git rebase`. Full procedure: [Definition of Done › Resolving a board artifact conflict](docs/definition-of-done.md#resolving-a-board-artifact-conflict).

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
    plot-implement: minor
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
- Plain description — repo-level files (README, AGENTS.md, plugin metadata)

## Status

The version is in `package.json`. Experimental, evolving through real-world usage. Originated 2026-02-07 across 5 Claude Code sessions in a private project; migrated to this standalone repo 2026-03-13.
