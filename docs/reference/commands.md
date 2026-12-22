# Commands

This page lists every command that Plot ships, one row for each skill directory under `skills/`. Each row gives the command, what it does and its arguments and flags. Each skill's `SKILL.md` holds the full steps. [The guide](../guide.md) shows the order in which a person runs the lifecycle commands, and [the configuration reference](configuration.md) lists the `## Plot Config` keys that the commands read.

`test/reconcile/docs-reference.test.ts` fails where a skill directory has no row on this page, and where a row names a skill directory that does not exist.

## Lifecycle and board

| Command | What it does | Arguments and flags |
|---|---|---|
| `/plot` | Reads the git state of plans, branches and pull requests, and suggests the next action. | None. |
| `/plot-init` | Adopts Plot in a repository. It probes what the repository holds, proposes the `## Plot Config` block, creates the plan and story directories, and offers an optional extension only where the repository shows that it needs one. | `--dry-run` reports what the command would create and changes nothing. |
| `/plot-board-setup` | Sets up the board in a repository that already uses Plot. It probes the prerequisites, records the git host and CI keys, and proves that the board serves. It does not start the board. | `--dry-run` reports what the command would write and changes nothing. |
| `/plot-board` | Starts, stops and reports on the local board. It finds the board by the recorded process id and by the port, and refuses where the two disagree. | `--start`, `--stop` or `--status` selects the action. `--port N` names the port for this run. `--wait S` gives the seconds `--stop` waits before it kills the process (default 10). `--dry-run` with `--start` reports the artifact, the port and the command, and starts nothing. |
| `/plot-idea` | Creates a plan. It answers the two ceremony questions (the review channel and the implementation home) within the bounds the repository declares, then writes the plan file on an idea branch with a draft pull request, on the work branch, or on the default branch. | `<slug>: <title>`. |
| `/plot-approve` | Records the approval of a plan through its declared review channel. It merges the plan pull request, records an approval given in the session, or counts a ballot. Then it stops. | `<slug>`. `--spike` approves the one spike branch of a Design plan and leaves the phase. `--branch <name>` names the integration branch that holds the plan. |
| `/plot-implement` | Starts or resumes the implementation of an approved plan. It checks the plan for staleness, sets up the branches that the plan's ceremony answers ask for, and writes a hand-off brief and a `Started:` record. It does not write the implementation. | `<slug>`, optional where only one approved plan is ready. `--brief-only` writes the brief and the `Started:` record and creates no branch. `--branch <name>` names the integration branch that holds the plan. `--at <sha>` reads the plan from that commit. |
| `/plot-deliver` | Checks that every implementation pull request of a plan has merged, also in other repositories, then moves the plan to Delivered. | `<slug>`. `--branch <name>` names the integration branch that holds the plan. |
| `/plot-reject` | Moves a plan that was delivered too early from Delivered back to Approved. | `<slug> [reason]`. |
| `/plot-reconcile` | Lists the drift between plans and branches. It names each phase that disagrees with its index link, each merged plan that is not delivered, and each stale branch. It prints the commands that repair each item and runs none of them. | `--no-fetch` skips `git fetch`. `--no-pr` skips the git host's pull request list. `--offline` skips both. |
| `/plot-release` | Checks that the delivered plans are ready to release, then guides the release through the version, the changelog and the tag. | `rc` cuts a release candidate. `<version>` or `major`, `minor` or `patch` cuts the release. `--ignore-sprint` clears the sprint check and nothing else. |
| `/plot-sprint` | Manages a time-boxed sprint with MoSCoW priorities. It creates the sprint, commits its contents, starts it, changes its scope and closes it. | `<slug>: <goal>` creates a sprint, and `--all` lists every candidate plan. `<slug>` shows its status. `<slug> commit`, `<slug> start` and `<slug> close` move its phase. `<slug> add`, `remove` and `reprio` change its scope. |
| `/plot-panel` | Lets N agents question one plan, each through a different lens. Each agent writes a verdict file that must name a position, and a moderator lists the disagreements. It moves no plan between phases. | The caller supplies the plan file, the lenses, the commitment labels and the rubric. A prefix for the file names is optional. |

## Companions

The companions work without the rest of Plot. They are not lifecycle steps.

| Command | What it does | Arguments and flags |
|---|---|---|
| `/challenge-the-plan` | Questions a plan, a specification or a story in rounds of an interview that cover the technical, domain, user experience and non-functional dimensions, to find gaps and to confirm decisions. | `<path to plan>`, optional: without it the command searches for a plan file. `consistency <plan>` checks each claim that the plan takes from another source against that source. |
| `/story-tracking` | Tracks work over several sessions in markdown story folders. A story holds the research, the decisions and the session notes around one or more plans. | `<story or ticket>`, optional. |
| `/tracer-bullets` | Builds one thin slice through every layer first, to prove an uncertain architecture before the work spreads out layer by layer. | None. |
| `/feature-shapes` | Cuts a feature or a plan into slices with the five feature shapes (V, A, H, I, O), checks a plan's slices for overlap and for gaps, and finds whether the hard part of a feature is its interface, its technology or its domain rules. | None. |
