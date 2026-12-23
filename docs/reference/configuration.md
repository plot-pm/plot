# Configuration

Plot reads its settings from a `## Plot Config` section in the repository's `CLAUDE.md`, or in `AGENTS.md` where `CLAUDE.md` has no such section. Each setting is one list item, `- **Key:** value`. `/plot-init` proposes the block. This page lists every key that the code in this repository reads, with its default and its meaning.

`skills/plot/scripts/plot-config.sh` is the parser: `plot-config.sh get <key> [default]` prints the value or the default. Its header comment describes each key for a maintainer. This page is the list for a person who sets Plot up. The two are separate texts, and `test/reconcile/docs-reference.test.ts` holds this page to the code: it fails where the code reads a key that has no row here, and where a row names a key that no code reads.

The keys that switch a station between a person and an agent are also in [the stations](../how-plot-fits.md#the-stations), with the value that Plot's own repository sets. [The commands reference](commands.md) lists the commands that read these keys.

## Reading the tables

- **Default** is the value that applies where the key is absent or empty.
- **Read by** is `Plot` where the code in this repository reads the key. It is `an installed extension` where only an extension that you install separately reads the key. Plot itself ignores such a key, and it is listed so that a key you find in a `## Plot Config` block has an explanation.
- A key name is not case-sensitive. Backticks around a value and text in parentheses after it are removed when the value is read.

## Which stacks Plot drives

`Git host`, `Tracker` and `CI` are declared independently. A repository whose code is with one vendor and whose tickets are with another is a normal case.

| Key | Values that reach a service | What an undeclared or unsupported value does |
|---|---|---|
| `Git host` | `github`, `bitbucket` | An unrecognised word **refuses** (exit 4) and names itself. It is never silently treated as GitHub. |
| `Tracker` | `github`, `jira` | No tracker declared answers `unaskable` on every operation, including the one write. |
| `CI` | `github-actions`, `jenkins` | Anything else resolves to a connector that reaches nothing and says so. |

`CI: jenkins` reads builds through the Jenkins client, in process in the board and through `jen` in the shell scripts. `Jenkins instance` names the instance.

## Plans and layout

| Key | Default | Meaning | Read by |
|---|---|---|---|
| `Branch prefixes` | `idea/, feature/, bug/, docs/, infra/` | The prefixes of plan and implementation branches. The board and the scripts relate a branch to a plan only where the branch starts with one of these prefixes. | Plot |
| `Plan directory` | `docs/plans/` | The directory that holds the plan files. | Plot |
| `Active index` | `docs/plans/active/` | The directory of links to the plans that are not yet delivered. | Plot |
| `Delivered index` | `docs/plans/delivered/` | The directory of links to the delivered plans. | Plot |
| `Sprint directory` | `docs/sprints/` | The directory that holds the sprint files. | Plot |
| `Story directory` | `docs/stories/` | The directory that holds the story folders. | Plot |
| `Story index` | `README.md` | The name of the index file in each story folder. | Plot |
| `Plan template` | The template that Plot ships | The path, relative to the repository root, of the plan template that `/plot-idea` fills in. | Plot |
| `Worker prompt template` | `skills/plot/templates/worker-prompt.sh` | The path of the prompt file that `plot-install-prompt.sh` copies to `.plot/worker-prompt.sh` at adoption. Nothing reads the template again after adoption. | Plot |
| `Main branch` | `origin/HEAD`, else `main` | The default branch of the repository. | Plot |
| `State branch` | None: lifecycle writes go to the default branch | The branch or full ref (`plot/state`, `refs/plot/state`) that lifecycle writes are pushed to instead of the default branch. | Plot |
| `Plan source` | None: plans are read from this repository | The local clone of a separate planning repository: an absolute path, a `~/` path or a path relative to the repository root. The board reads the plans at the clone's `origin/<default>`. | Plot |
| `Release directory` | `docs/releases/` | The directory from which the board reads the release notes. | Plot |
| `Worktree root` | `<repository>/.worktrees` | The directory under which agent worktrees are created and the board writes its action records. A relative value resolves against the main checkout. | Plot |
| `Deliverable corpora` | `packages/*/src skills/plot/scripts scripts` | The directories, separated by spaces, in which `plot-deliverable-search.sh` searches for the names of a plan's deliverables. A missing directory is skipped. | Plot |
| `Shipped code paths` | `^(packages/[^/]+/src/\|skills/)` | An extended regular expression over repository paths. `/plot-reconcile` asks a merge that changes a matching path for a changeset. | Plot |
| `Claim stale after` | `24` | The hours after which `/plot-reconcile` reports a claim with no work as stale. | Plot |

## Ceremony and approval

| Key | Default | Meaning | Read by |
|---|---|---|---|
| `Plan PRs` | `optional` | `required`, `never` or `optional`: whether a plan gets its own pull request. `never` is a hard limit. `/plot-idea` reads it. | Plot |
| `Implementation home` | `this repo` | Where the implementation of a plan is: `this repo`, a list of repository paths, or `none`. `/plot-idea` reads it. | Plot |
| `Hosts plans` | `yes` | `no` refuses plan files in this repository. `/plot-idea` reads it. | Plot |
| `Shape gates` | `off` | `off`, `on`, `disagree` or `all` (`false` reads as `off`, `true` as `on`). Under `disagree` and `all`, a plan whose author shape letter and blind juror letter disagree needs `--who` with a handle from `People` to be approved. Another word refuses the approval and names itself. | Plot |
| `People` | None | `<handle> = <name>` pairs, separated by `;`. The board shows the name for a handle, and the approval accepts a handle as `--who`. | Plot |
| `Sprint owner` | None | `plot` lets `/plot-sprint` own the sprints while `Tracker` names an external tracker for the issues. Any other value changes nothing: the sprints then follow `Tracker`. | Plot |

## Git host, tracker and CI

| Key | Default | Meaning | Read by |
|---|---|---|---|
| `Git host` | Inferred from the remote | `github` or `bitbucket` (`bb` reads as `bitbucket`). Another word refuses with exit 4. With no key and no remote to infer from, the read refuses. | Plot |
| `Host rate limit` | `800` | The hourly request limit of the git host, as a positive whole number. Only Bitbucket reads it, where a reply states no limit. A value above 800 applies only where the client sends an access token (`BB_ACCESS_TOKEN`). | Plot |
| `Tracker` | None: the plans in this repository are the tracker | Where the issues are: `plot`, `jira`, `github-issues` or `linear`, with an optional URL. | Plot |
| `Project board` | None | The GitHub project board into which the GitHub issues connector writes a status. | Plot |
| `Ticket prefixes` | None: the issue list reads only your own open tickets | The tracker project keys of this repository, separated by commas (`PROJ-A, PROJ-B`). A declared list makes the open and closed issue reads cover every ticket of these projects. Not the same as `Branch prefixes`. | Plot |
| `Tracker approved status` | None: Approved writes no status | The status word in the tracker's own words (`In Progress`) that a plan's issues get when the plan is approved. | Plot |
| `Tracker delivered status` | None: Delivered writes no status | The status word (`In Review`, `Done`) that a plan's issues get when the plan is delivered. | Plot |
| `Tracker released status` | None: Released writes no status | The status word that a plan's issues get when the plan is released. A team whose *Done* means *shipped* sets only this key. | Plot |
| `Tracker issue type` | `Task` | The Jira issue type of an issue that Plot opens. The issue opens in the first project that `Ticket prefixes` names. | Plot |
| `CI` | None | `github-actions`, `jenkins` or `none`: the CI system of the repository. `/plot-board-setup` records it, and the board chooses its build connector from it. | Plot |
| `Jenkins instance` | None | The slug or URL that is given to the Jenkins CLI's `-I` flag. `/plot-board-setup` reads it to verify the authentication. | Plot |
| `Default branch job` | None: the default branch reads the multibranch job | A job path (`<folder>/<job>`) that builds the default branch outside the multibranch job. `PLOT_JENKINS_JOB` overrides it. | Plot |

## Board

| Key | Default | Meaning | Read by |
|---|---|---|---|
| `Board command` | None | The command that starts the board in this repository, such as `pnpm board`. The board names it where it tells a person how to start the board. | Plot |
| `Board port` | `7777` | The port on which `/plot-board --start` starts the board. A value that is not a number is refused. | Plot |
| `Board origins` | None | Comma-separated origins, such as `https://host:7777`, from which the board that `/plot-board --start` starts accepts writes. An exported `PLOT_BOARD_ORIGINS` wins, then a `PLOT_BOARD_ORIGINS=` line in the gitignored `.env`. An entry that is not an exact origin is named and ignored. With no value, the board accepts writes only from loopback. | Plot |
| `Board artifact` | The plugin, then npm, then the checkout | The `board-server.mjs` that this repository runs. A relative value resolves against the main checkout. A declared file that is missing reports `none` and does not fall back to the plugin. | Plot |
| `Workflow phases` | None | `<lane> = <plan states>` pairs, separated by `;`, that map the plan and story states onto the board's workflow lanes. | Plot |
| `Checks wait` | `3600` | The seconds for which a reading of the checks or a hold stays valid when the board merges. | Plot |

## Review identities

The setup of the review gate, with the GitHub Apps and their keys, is in [how Plot fits](../how-plot-fits.md#one-time-setup-for-a-repository-adopting-the-gate).

| Key | Default | Meaning | Read by |
|---|---|---|---|
| `Review app` | None: `plot-commit-status.ts` refuses | `<app id> [<key path>]`: the GitHub App that writes the `plot/review` status. | Plot |
| `Review identity` | `operator` | On Bitbucket, who writes the `plot/review` status where no dedicated review account is set. `operator` uses the operator's own credential and marks the status. `separate` refuses without the dedicated account. Another word exits 4. GitHub ignores the key. | Plot |
| `Merger app` | None | `<app id> [<key path>]`: the GitHub App that a merge runs as (`plot-merger-token.ts`). It must not name the `Writer app` id. | Plot |
| `Writer app` | None: the ambient identity pushes | `<app id> [<key path>]`: the GitHub App that a push runs as (`plot-push-writer-app.ts`). | Plot |

## Agent commands

Each command key holds a shell command. The board appends the prompt as one argument. An absent key, or `none`, means that the action is not available, and the board names the key as the fix.

| Key | Default | Meaning | Read by |
|---|---|---|---|
| `Approve command` | None: the Approve button is disabled | How the board runs `/plot-approve <slug>`. | Plot |
| `Idea command` | None: Create plan refuses | How the board runs `/plot-idea` on a tracker issue. The prompt names a file that the board wrote, so no part of an issue body becomes a shell word. | Plot |
| `Interrogate command` | None: the Interrogate button is disabled | How the board runs `/plot-panel` on a Draft plan. | Plot |
| `Implement command` | None: the action refuses | How the board runs `/plot-implement <slug>`. | Plot |
| `Story command` | None: the action refuses | How the board runs `/story-tracking`. | Plot |
| `Agent runner` | `command` | `command` or `sdk`: how the board runs an agent role. `sdk` refuses a role that has no command. | Plot |
| `Agent models` | None | A `role = model` list (`worker = sonnet`) that chooses the model of each role. | Plot |
| `Agent settings` | None | A JSON settings file that every agent run gets through `--settings`. A file that switches off a `plot` plugin, sets `disableAllHooks` or sets any `env` key is refused, because it switches off Plot's gates. A relative value resolves against the main checkout. | Plot |
| `Agent registry` | `.plot/agents` | The directory that holds the agent manifests. The test-run check `scripts/check-registry-not-leaked.ts` in this repository reads it, and an installed extension writes to it. | Plot |
| `Worker bound` | `28800` | The seconds one agent run may take. `scripts/measure-pass.ts` in this repository reads it, and an installed extension applies it. | Plot |

## Local checks

| Key | Default | Meaning | Read by |
|---|---|---|---|
| `Local checks` | None | `<glob> = <command>` pairs, separated by `;`. `plot-local-checks.mjs` prints the command of each glob that a changed path matches. `{tests}` and `{changed}` expand to the selected files. | Plot |
| `Definition of Done` | None | Gate names, separated by `,`, that `/plot-init` writes. Where `Local checks` declares no check, `plot-local-checks.mjs` prints `<manager> run <name>` for each name the root `package.json` defines as a script, and a `# not run:` line for each other name. The manager comes from the `packageManager` field, else from the lock file, else `npm`. | Plot |
| `Local checks limit` | `20` | The number of test files above which `plot-local-checks.mjs` leaves a changed source to CI. | Plot |
| `CI suites` | None | Commands, separated by `;`, that CI runs. `plot-local-checks.mjs` names them as CI's and does not print them as local checks. | Plot |

## Keys an installed extension reads

The `plot-config.sh` header also describes these keys. No code in this repository reads them. They take effect only where an extension that reads them is installed, and the extension's own documentation is the reference for them.

| Key | Default | Meaning | Read by |
|---|---|---|---|
| `Fleet label` | Set by the extension | The service label under which the extension's supervisor loads for this checkout. | an installed extension |
| `Worker command` | None | How an agent runs headless on a worktree. `none` records that this repository starts its agents by hand. | an installed extension |
| `Brief command` | None | How an agent runs headless to write a missing hand-off brief through `/plot-implement`. | an installed extension |
| `Design command` | None | How an agent writes the specification of a Design plan. | an installed extension |
| `Verify command` | None | How an agent verifies a Delivered plan. | an installed extension |
| `Deliver command` | None: the delivery script delivers | An agent command that delivers a plan in place of the delivery script. | an installed extension |
| `Notify command` | None: nothing is sent | The command that sends a notification, such as a question that waits or a release that is ready to approve. | an installed extension |
| `Agent max turns` | `150` | The turns that one SDK run may take. | an installed extension |
| `Agent context window` | `200000` | The context window of one SDK run. | an installed extension |
| `Agent max spend` | None: no limit | The dollars that one SDK run may spend. | an installed extension |
| `Slice max runs` | `12` | The runs that one slice may start. | an installed extension |
| `Slice max spend` | None: no limit | The dollars that the runs of one slice may spend in total. | an installed extension |
| `Slice max tokens` | None: no limit | The tokens that the runs of one slice may use in total. | an installed extension |
| `Auto-dispatch` | Off | `true` starts agents on the eligible slices of a plan without a person. | an installed extension |
| `Parallel agents` | `3` | How many agents run at once under `Auto-dispatch`. | an installed extension |
| `Machine override` | Off | `true` starts agents although the machine reads as overloaded. | an installed extension |
| `Auto-review` | Off | `true` starts the reviewer on a pull request head with green checks. | an installed extension |
| `Auto-verify` | Off | `true` runs `Verify command` on a Delivered plan. | an installed extension |
| `Auto-design` | Off | `true` runs `Design command` on a Design plan. | an installed extension |
| `Auto-admit` | Off | `true` plans a sprint's tickets and starts a shape round for each plan it wrote. | an installed extension |
| `Default branch checks` | Every workflow | The workflow names, separated by commas, whose runs decide whether the default branch is red (`CI, Lint`, or `CI/validate` for one job). | an installed extension |
| `Merge checks` | None | The check names, separated by commas, that must have a completed `success` on the head before a merge. | an installed extension |
| `Runner steps` | Only GitHub's own steps | CI step names, separated by commas, that fail for a reason outside the change. | an installed extension |
| `Aggregate steps` | None | CI step names, separated by commas, that only report whether other jobs passed. | an installed extension |
| `Review required since` | None | An ISO time after which a merged pull request with no passing `plot/review` and no `review-bypass:` comment is reported. | an installed extension |
| `Correction budget` | `2` | How many red builds go back to an agent as a correction. | an installed extension |
| `Slice idle after` | `2h` | The time after which an open slice pull request is recorded as idle. `none` turns the rule off. | an installed extension |
| `Main repair bound` | `3600` | The seconds that a repair of a red default branch runs before it reverts the merge that broke it. | an installed extension |
| `Question escalation` | `15m, 1h, 4h` | The ages of a `PLOT-BLOCKED` question at which a notification is sent. `none` turns the notifications off. | an installed extension |
| `Release hold` | Off | `auto` holds every other merge into the default branch, for at most `Checks wait`, while the release pull request is ready. | an installed extension |
| `Launched pid bound` | `28800` | The seconds for which a launch with a live process id counts as running. | an installed extension |
