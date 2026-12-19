#!/usr/bin/env bash
# Plot helper: read a key from the adopting project's `## Plot Config`.
# Usage: plot-config.sh get <key> [default]
#        plot-config.sh get-raw <key> [default]
# Output: the configured value, or the default (possibly empty). Exit 0 always
#         for `get` — missing file, missing section, and missing key all fall
#         back to the default so callers can rely on the output unconditionally.
# Designed for small-model consumption: one value on stdout, no interpretation.
#
# This is the ONE place that knows where plot configuration lives (a
# `## Plot Config` section in the repo-root CLAUDE.md or AGENTS.md).
# CLAUDE.md is checked first for backwards compatibility; AGENTS.md is the
# fallback for repos that have migrated to a hub-and-spoke agent-rules layout.
# Helpers must call this instead of grepping either file themselves, so the
# storage location/format can evolve without touching every consumer.
#
# Grammar accepted inside the section (case-insensitive key, bold optional):
#     - **Plan directory:** docs/plans/
#     - Plan directory: docs/plans/
#     - **Plan directory:** `docs/plans/` (with a backticked value + prose note)
#     - **Branch prefixes:** `idea/` (plans), `feature/`, `bug/`   (list + prose)
# Backticks (markdown decoration) and `(...)` (human prose) are stripped from
# the value, and a comma gains one following space. `get-raw` keeps `(` and
# `,`, for a key whose value is a pattern — `Shipped code paths` holds an
# extended regex, where both are syntax. A value that opens with a backtick
# span reads as that span alone, and every other backtick is dropped. Lines
# outside the `## Plot Config` section never match (no prose false positives),
# and neither do HTML-commented example lines.
#
# Known keys (see the plot skill's Setup section):
#   Project board | Branch prefixes | Plan directory | Active index |
#   Delivered index | Sprint directory | Story directory | Story index |
#   Plan template | Worker prompt template | Main branch | Board command
#   Worktree root       the desk root; see its entry under the agent keys below.
#   Worker bound        seconds one prompt run, and one wait for work, may
#                       take in the worker loop before the loop ends it and
#                       the worker exits (no hop). Default 28800 (eight
#                       hours). `0` turns the limit off in the worker loop. An
#                       absent, empty or non-numeric value gives the default.
#                       `PLOT_WORKER_BOUND` in the environment overrides the
#                       key. The limit is the floor under the worker monitor's
#                       idle reading: a worker that stops working ends
#                       earlier, and at 28800 no honest run reaches the floor.
#                       The same key bounds a free agent's wait for work,
#                       which then ends `free-wait-expired`, and the automatic
#                       verify and design runs, which read `0` as the default.
#   Agent registry     the directory the dispatcher writes agent manifests to,
#                       read by the board's registry. Default `.plot/agents`
#                       (repo-relative, gitignored, hence per-worktree). A board
#                       served from a worktree the dispatcher never wrote to
#                       reads an empty directory and synthesizes the whole fleet
#                       with no session ids; point this at a shared location so
#                       the board finds the registry wherever it was started.
#                       Absent = the default, so a single-checkout project is
#                       unaffected.
#   Board artifact      the board-server.mjs this repository runs, read by
#                       plot-board-probe.sh. Declared, it is resolved FIRST and
#                       reported as `artifact_source: checkout`; absent, the
#                       order stays plugin, npm, checkout — the adopting
#                       project's case, unchanged. It exists because a
#                       repository that BUILDS the artifact must run the one it
#                       built: without it `pnpm build:board` writes a file the
#                       board never reads whenever a plugin is installed, and
#                       the symptom looks like the fix not working.
#                       A relative value resolves against the MAIN CHECKOUT (the
#                       parent of `--git-common-dir`), never `--show-toplevel`,
#                       so a dispatch desk resolves the same file rather than
#                       its own copy; an absolute one is taken as given.
#                       A declared file that is missing reports `none` and does
#                       NOT fall back to the plugin — the key names which
#                       artifact runs, so a silent substitution is the wrong
#                       answer it removes. Absent = today's order.
#   Agent settings      a JSON settings file every `claude -p` the fleet starts
#                       is given, through `--settings`. It names the plugins this
#                       project's agents start WITHOUT. Every dispatched agent
#                       inherits every `SessionStart` hook the operator's plugins
#                       declare, and the fleet starts a session on every worker
#                       start, restart, retry and hop plus every agent-runner
#                       command the board runs: measured 2026-09-30, one plugin's
#                       lockless sync ran three times at once, the 1-minute load
#                       reached 195, and the supervisor did not tick for 12
#                       minutes.
#                       Resolved by `plot-agent-settings.sh`, which prints an
#                       absolute path (exit 0), nothing for an absent or empty key
#                       (exit 0), or nothing with the reason on stderr (exit 3)
#                       for a missing, unparseable or gate-disabling file. A
#                       relative value resolves against the MAIN CHECKOUT (the
#                       parent of `--git-common-dir`), never `--show-toplevel`,
#                       for `Board artifact`'s reason: a desk must resolve the
#                       same file, and one cut from an older main may not hold it.
#                       The path travels to every consumer as
#                       `PLOT_AGENT_SETTINGS`, and each command key interpolates
#                       `${PLOT_AGENT_SETTINGS:+--settings "$PLOT_AGENT_SETTINGS"}`
#                       itself — Plot rewrites no configured command.
#                       A file setting any `plot@…` plugin false, `disableAllHooks`
#                       true, or ANY `env` key is REFUSED: those switch Plot's own
#                       four gates off, and a settings `PATH` hiding the gates'
#                       tools makes them fail open. It is a check against an
#                       accidental switch-off, not a boundary — the file is
#                       project-owned and reviewed like this one.
#                       Absent or empty = no change, so an adopting project that
#                       sets nothing behaves exactly as today.
#   Worktree root       the desk root: where /plot-dispatch creates fleet
#                       worktrees and the board writes its action records. A
#                       relative value resolves against the MAIN checkout, an
#                       absolute one is taken as given. Absent or empty =
#                       `<repo>/.worktrees`. The rule is `deskRoot`, asked through
#                       `plot-desk-root.sh`; no script resolves it itself. Desks
#                       carry no prefix; `plot-wt-*` desks an older dispatch made
#                       beside the repo stay there. Every "which worktree holds
#                       this branch" read asks `git worktree list` instead.
#   Fleet label         the launchd/systemd label this checkout's supervisor
#                       loads under. Read by `plot-fleetctl.sh --start`, which
#                       checks `PLOT_FLEET_LABEL` first when set and non-empty,
#                       then this key, then the default `com.plot-pm.fleetd` —
#                       so a second checkout can declare the key instead of
#                       exporting the env var. Absent or empty = the default,
#                       unaffecting a single-checkout project.
# Agent-runner keys (optional; Plot hardcodes no agent tooling, Principle 5):
#   Worker command      how /plot-dispatch runs an agent headless on a worktree.
#                       /plot-init writes `PLOT_UNATTENDED=1 plot-worker-loop.sh`;
#                       the bare name resolves to the loop beside
#                       plot-dispatch.sh, which puts its own directory first on
#                       PATH. A free agent (`--start`) refuses a command that
#                       does not run the loop, because only the loop waits for a
#                       slice. Absent = not set up: nothing starts, and
#                       /plot-dispatch offers to write the loop. `none` = asked,
#                       and this repo starts workers by hand — a DELIBERATE
#                       absence, never run as a command.
#   Approve command     how the board runs `/plot-approve <slug>`; the prompt is
#                       appended as one argument. Absent = the board's Approve
#                       button renders disabled, naming this key as the fix.
#   Idea command        how the board runs `/plot-idea` on a tracker issue; the
#                       prompt is appended as one argument, and it names a FILE
#                       the board wrote (an issue body is free text from anyone
#                       who can file an issue, so no part of it is ever a shell
#                       word). REQUIRED for the issue row's `Create plan`
#                       action, unlike `Approve command`: approving has a
#                       script to fall back to, and creating a plan does not —
#                       every step of /plot-idea is judgement, and no script
#                       here can invoke a skill. Absent (or `none`) = the button
#                       refuses and names this key as the fix, rather than
#                       accepting the click and doing nothing.
#   Interrogate command how the board runs `/plot-panel <plan path>` on a Draft
#                       plan (the card's `Interrogate` button); the prompt is
#                       appended as one argument and names a FILE the board
#                       wrote. REQUIRED for the same reason as `Idea command`:
#                       a panel fans out N agents reading a plan, and no script
#                       can do that. Absent (or `none`) = the button renders
#                       disabled and names this key as the fix.
#   Brief command       how /plot-dispatch runs an agent headless to WRITE a
#                       missing hand-off brief. The prompt is appended as one
#                       argument and asks for `/plot-implement <slug>`, whose
#                       step 4 owns brief authorship — this key adds no second
#                       brief writer. Absent (or `none`) = the capability is
#                       unavailable, never an error: the brief gate refuses as
#                       it does today and names `no-brief-command` as the
#                       reason, so a project that has never set the key behaves
#                       exactly as before.
#   Agent runner        command | sdk: how the JS loop runs a worker's prompt.
#                       Absent = command.
#   Agent models        `role = model` list (`worker = sonnet`); a charter wins.
#   Agent max turns     turns one SDK run may take. Absent = 150.
#   Slice max runs      runs one slice may start, on either runner. Absent = 12.
#   Agent context window  an SDK run's `autoCompactWindow`. Absent = 200000.
#   Agent max spend     dollars one SDK run may spend (`maxBudgetUsd`); the run
#                       then ends `spend-limit`. `$` and `USD` read, e.g. `$20`.
#   Slice max spend     dollars one slice's runs may total, read from the slice-
#                       spend record before each run. Both: absent/blank = no
#                       limit; present and unreadable (0, negative, text) refuses
#                       the worker's start.
#   Slice max tokens    tokens one slice's runs may total on either runner:
#                       input + output + cache-creation; cache reads count 0.
#                       Read before each run from the slice-spend record plus
#                       the desk's unsealed transcripts; at the cap the slice
#                       ends `spend-limit`. Absent/blank = no limit; present and
#                       not a positive whole number refuses the worker's start.
# Plot 2 posture keys (repo-declared ceremony bounds; all optional):
#   Plan PRs            required | never | optional   (never = hard gate)
#   Shape gates         off | on | disagree | all     (case-insensitive;
#                       `false` = off, `true` = on). Read by the approval
#                       (`shapeGatesOf`, packages/domain/src/rules/
#                       shape-gates.ts). Under `disagree` and `all`, a plan
#                       whose author shape letter and blind juror letter
#                       disagree takes the person arm: `--who` must name a
#                       handle in `People`. Any other word refuses the
#                       approval by name. Absent, empty or unread = off, and
#                       the approval behaves as before. See
#                       docs/automation-spectrum.md row 1.
#   Implementation home this repo | <repo/path list> | none
#   Hosts plans         yes | no                      (no = refuse plan files)
#   Tracker             plot | jira | github-issues | linear  (+ URL)
#                       (plot = plans in this repo ARE the tracker; absent = same)
#   Sprint owner        plot                        (absent = same as unset)
#                       Independent of `Tracker`: who owns /plot-sprint, as
#                       opposed to where issues live. Absent, or any value but
#                       `plot`, changes nothing — sprints follow `Tracker` alone,
#                       same as before this key existed. `Sprint owner: plot`
#                       is the one declaration that lets plot own sprints
#                       while `Tracker` still names an external tracker for
#                       issues (e.g. a Bitbucket repo with Jira tickets).
#   Tracker approved status
#                       the status word a plan's issues are set to when the plan
#                       reaches Approved, in the tracker's own vocabulary
#                       (`Approved`, `In Progress`). Read by plot-issue-status.sh.
#                       Absent or empty = Approved writes nothing. Unlike the
#                       `plan:*` label `plot-plan-state.sh` writes at every
#                       phase including Approved, this status word is optional
#                       and Jira-shaped — the two writes are separate paths.
#   Tracker delivered status
#                       the status word a plan's issues are set to when the plan
#                       reaches Delivered, in the tracker's own vocabulary
#                       (`In Review`, `Done`). Read by plot-issue-status.sh.
#                       Absent or empty = Delivered writes nothing — never an
#                       empty status, and never the released word instead.
#   Tracker released status
#                       the same for Released. A team whose *Done* means
#                       *shipped* sets only this one; a team watching progress
#                       sets both.
#   Tracker issue type  the Jira issue type `issueOpen` opens an issue as, in
#                       the project's own vocabulary (`Bug`, `Task`). Absent or
#                       empty = `Task`. The issue opens in the first project
#                       `Ticket prefixes` names.
#   Shipped code paths  an extended regex over repo-relative paths; a merge
#                       that changes a matching path ships code, and reconcile
#                       section 22 asks it for a changeset. Read with `get-raw`.
#                       Default `^(packages/[^/]+/src/|skills/)`, Plot's layout.
#   Ticket prefixes     the tracker project keys this repository's work lives
#                       in, comma-separated (`PROJ-A, PROJ-B`). NOT
#                       `Branch prefixes`, which sits next to it and holds
#                       `idea/`, `feature/`, `bug/` — that key is structural and
#                       names git branches; this one names tracker projects.
#                       Read by plot-host.sh's `issue-list`. ABSENT keeps
#                       today's query, byte for byte: person- and state-scoped,
#                       unchanged by this key's introduction. DECLARED turns the
#                       open and closed reads project-wide — every ticket of
#                       the named projects, not just the reader's own, which is
#                       what a shared instance needs; the unscoped default
#                       returned other customers' tickets. A LIST, because a
#                       repository mapping to several projects is the normal
#                       case; adoption seeds ONE prefix and a person adds the
#                       rest. `PLOT_JIRA_JQL` overrides the open and closed
#                       reads together. The reader's own open tickets are a
#                       SEPARATE read once this key is declared — the `issue-list
#                       --state inbox` call, today's exact old query, kept
#                       alive under its own name so *Waiting on you* still
#                       shows them once the lanes turn project-wide.
#                       NEVER WRITTEN EMPTY: an empty list reads as *this
#                       repository has no projects* and changes nothing about
#                       the query, so adoption omits the key instead.
#   Git host            github | bitbucket            (resolves gh vs bb)
#   Host rate limit     the git host's hourly request limit, as a positive
#                       whole number in digits (`2000`). Read for Bitbucket
#                       only: the budget record and `plot-host.sh limit`
#                       predict it where a reply states no `X-RateLimit-Limit`,
#                       and a stated limit outranks it. Absent or not a whole
#                       number = 800, the ceiling `bb` keeps. A value above 800
#                       takes effect where the client sends an access token
#                       (`BB_ACCESS_TOKEN`).
#   CI                  jenkins | github-actions | none — which CI system this
#                       project uses. Recorded by /plot-board-setup. Read by
#                       the board and by fleetd to choose the build connector
#                       (packages/domain/src/adapters/build/build-resolve.ts).
#   Default branch checks
#                       comma-separated workflow names whose runs decide whether
#                       the default branch is red (`CI, Lint`). Read by fleetd
#                       where it writes `.plot/state/default-branch.json`; a run
#                       of any other workflow is not folded, so a publishing or
#                       release workflow cannot raise the `default-branch-red`
#                       hold or the board's red-branch status. Names match a run's
#                       workflow name exactly; a bare name folds the whole run.
#                       `<workflow>/<job>` (`CI/validate`) folds that one job of
#                       that workflow, under GitHub Actions only: a job name no
#                       job carries matches no run and reads `unknown`, never
#                       green. Absent = every workflow's runs.
#   Merge checks        comma-separated check names (a job's check run or a
#                       status context, `validate`) that `plot-ask.mjs merge`
#                       and fleetd's merge arm require to have a completed
#                       `success` on the pinned head. A named check with no run
#                       on the head, or a queued or running one, reads
#                       `pending` and refuses `checks-not-green`; of several
#                       completed runs of one name, the latest decides. Name the job
#                       that aggregates the selected jobs: a re-run removes a
#                       job from the rollup until it runs again, so the rest of
#                       the rollup can read green without it. Bitbucket reports
#                       no check runs, so a named check refuses there. Absent =
#                       no named check is required.
#   Runner steps        comma-separated CI step names, matched exactly, that
#                       fail for a reason outside the change (`Install
#                       Playwright system packages`). `runFailureCause`
#                       (packages/domain/src/rules/run-failure-cause.ts) reads
#                       a job that first failed or was cancelled in one of
#                       these steps as a `runner` failure, as it reads GitHub's
#                       own `Set up job`, `Complete job` and `Post …` steps.
#                       Absent = only GitHub's own steps.
#   Aggregate steps     comma-separated CI step names, matched exactly, that
#                       only report whether other jobs passed (`Require the
#                       selected jobs`). `runFailureCause` ignores a job whose
#                       every failed step is one of these where another failed
#                       job of the same run names the cause, and reads it as
#                       `change` where none does. Absent = no step is ignored.
#   Jenkins instance    the slug or URL passed to a Jenkins CLI's -I flag.
#                       Read back by /plot-board-setup to verify auth against
#                       the right instance — without it the only runnable
#                       check verifies nothing.
#   Default branch job  a job path (`<folder>/<job>`) that builds the default
#                       branch outside the multibranch job `Jenkins instance`
#                       names. Read by `jenkins_sha_runs` only for the
#                       repository's own default branch (`git symbolic-ref
#                       refs/remotes/origin/HEAD`); every other branch still
#                       reads the multibranch job. `PLOT_JENKINS_JOB` overrides
#                       it, as it overrides `Jenkins instance`. Absent: the
#                       default branch reads the multibranch job like any
#                       other branch, unchanged.
# Fleet and station keys (each station's switch, default and Plot's own value
# are mapped in docs/automation-spectrum.md; the defaults below are the ones
# the readers named here fall back to):
#   Auto-dispatch       true | anything else = off: fleetd starts agents on a
#                       plan's eligible slices by itself. Default off
#                       (`AUTO_DISPATCH_DEFAULT`). Read by
#                       `defaultFleetSettings` in
#                       packages/fleet/src/shared/fleet-settings-store.ts,
#                       after the machine-local `.plot/state/fleet-controls.json`
#                       the board's switch writes. See
#                       docs/automation-spectrum.md row 3.
#   Parallel agents     how many agents auto-dispatch keeps running at once, a
#                       whole number of at least 1. Default 3
#                       (`PARALLEL_AGENTS_DEFAULT`, fleet-settings-store.ts);
#                       a value below 1 or not a whole number reads the
#                       default. See docs/automation-spectrum.md row 3.
#   Machine override    true | anything else = off: dispatch proceeds although
#                       the machine reads `starved`. Default off
#                       (`MACHINE_OVERRIDE_DEFAULT`, fleet-settings-store.ts).
#                       See docs/automation-spectrum.md row 3.
#   Auto-review         true | anything else = off: fleetd starts the reviewer
#                       on a green PR head. Default off: an absent key reads as
#                       off (`AUTO_REVIEW_SWITCH_KEY`, fleet-settings-store.ts;
#                       `AUTO_REVIEW_KEY`, packages/fleet/src/shared/auto-review.ts),
#                       and the arm answers `auto-review-off`. See
#                       docs/automation-spectrum.md rows 6 and 12.
#   Auto-verify         true | anything else = off: fleetd runs `Verify command`
#                       on a Delivered plan. Default off (`AUTO_VERIFY_SWITCH_KEY`,
#                       fleet-settings-store.ts; `AUTO_VERIFY_KEY`,
#                       packages/fleet/src/shared/auto-verify.ts). See
#                       docs/automation-spectrum.md row 11.
#   Auto-design         true | anything else = off: fleetd runs `Design command`
#                       to write a Design plan's spec. Default off
#                       (`AUTO_DESIGN_SWITCH_KEY`, fleet-settings-store.ts;
#                       `AUTO_DESIGN_KEY`, packages/fleet/src/shared/auto-design.ts).
#                       See docs/automation-spectrum.md row 0.
#   Auto-admit          true | anything else = off: fleetd plans a sprint's
#                       tickets (`Idea command`, auto-ticket-plan.ts) and starts
#                       one shape round per plan head it wrote (`Interrogate
#                       command`, auto-shape-round.ts). `AUTO_ADMIT_SWITCH_KEY`.
#   Review app          `<app id> [<key path>]`: the GitHub App that writes the
#                       `plot/review` status. Read by `resolveApp` in
#                       skills/plot/scripts/plot-github-app.ts, for
#                       plot-commit-status.ts and plot-review-writer.ts, and
#                       by `APP_KEY_CONFIG_KEYS`
#                       (packages/domain/src/rules/app-key-start-lines.ts).
#                       Absent = no App: `plot-commit-status.ts` refuses, and
#                       the reading of `plot/review` is unchecked. See
#                       docs/automation-spectrum.md row 6.
#   Review identity     operator | separate (case-insensitive): who writes the
#                       `plot/review` status on Bitbucket when no dedicated
#                       review account (BITBUCKET_REVIEW_USER and
#                       BITBUCKET_REVIEW_APP_PASSWORD) is set. Absent, empty or
#                       `operator` = the operator's own Bitbucket credential
#                       (BB_ACCESS_TOKEN, else BB_EMAIL and BB_TOKEN, the one
#                       Plot's host calls use) writes it, named on stderr and
#                       marked ` (operator account)` in the description, and
#                       that status counts. `separate` = the strict rule:
#                       plot-bitbucket-commit-status.ts exits 4 without the
#                       dedicated pair, and plot-review-writer.ts answers
#                       `review account`, so `checkedReview` refuses an
#                       operator-marked status as `review-foreign-writer`. The
#                       writer reads the working tree; the check reads
#                       `origin/<default>`. Any other word exits 4 in both.
#                       GitHub ignores the key. See docs/automation-spectrum.md
#                       row 6.
#   Merger app          `<app id> [<key path>]`: the GitHub App fleetd's merge
#                       arm merges as (`MERGER_APP_KEY`,
#                       packages/fleet/src/shared/auto-merge.ts;
#                       plot-merger-token.ts). It must not name the `Writer app`
#                       id. Absent = on GitHub the arm holds every PR as
#                       `merger-app-missing`; on Bitbucket it holds nothing. See
#                       docs/automation-spectrum.md row 8.
#   Writer app          `<app id> [<key path>]`: the GitHub App a fleet push
#                       runs as (plot-push-writer-app.ts, through
#                       `resolveApp`). Absent = the ambient identity pushes.
#                       See docs/automation-spectrum.md row 8.
#   Review required since
#                       an ISO time: a PR merged after it with no passing
#                       `plot/review` and no `review-bypass:` comment is
#                       reported by plot-reconcile-scan.sh section 20a, through
#                       board/plot-review-bypass.mjs. Report only, never a gate.
#                       Absent = section 20a reports nothing. See
#                       docs/automation-spectrum.md row 6.
#   Checks wait         seconds a reading or a hold stays valid. The readers
#                       disagree on the default: 1800 in the worker loop
#                       (`configKey(worktree, 'Checks wait')`,
#                       packages/fleet/src/server/entry/worker-loop.ts, which
#                       `PLOT_CHECKS_WAIT_SECONDS` overrides), and 3600 in
#                       fleetd (packages/fleet/src/shared/auto-merge.ts,
#                       registryd-main.ts) and on the board (merge-ports.ts,
#                       release-hold.ts). Plot's own repository sets 3600. See
#                       docs/automation-spectrum.md, "Defaults on which
#                       readers disagree".
#   Correction budget   how many red builds the worker loop hands back to an
#                       agent as a correction. Default 2 in the worker loop
#                       (worker-loop.ts; `PLOT_CORRECTION_BUDGET` overrides)
#                       and in fleetd (`CORRECTION_BUDGET_KEY`,
#                       registryd-main.ts); a spent budget starts a fresh
#                       session. See docs/automation-spectrum.md rows 4 and 5.
#   Slice idle after    a duration (`2h`) after which fleetd records an open
#                       slice PR as idle; `none` turns the rule off. Default
#                       `2h` (`DEFAULT_SLICE_IDLE_AFTER`,
#                       packages/domain/src/rules/slice-idle.ts), read by
#                       `SLICE_IDLE_AFTER_KEY` in registryd-main.ts. See
#                       docs/automation-spectrum.md, "Where a setting lives".
#   Main repair bound   seconds the main-repair episode runs before it reverts
#                       the breaking merge. Default 3600
#                       (`MAIN_REPAIR_BOUND_DEFAULT_SECONDS`,
#                       packages/domain/src/rules/default-branch.ts); a value
#                       that is not a positive number reads the default. Read
#                       by registryd-main.ts. See docs/automation-spectrum.md
#                       row 9.
#   Claim stale after   hours after which a claim with no work reads as stale.
#                       Default 24 in plot-reconcile-scan.sh, auto-review.ts and
#                       auto-fixer.ts; in fleetd a value that is not a positive
#                       number makes no claim stale (`claimStaleMsOf`,
#                       packages/domain/src/rules/fleet-scope.ts). See
#                       docs/automation-spectrum.md, "Where a setting lives".
#   Notify command      the command a fleetd `notify` write runs (a question
#                       escalation, a release ready to approve). Absent or
#                       empty = `notifierNone`, which sends nothing
#                       (`NOTIFY_COMMAND_KEY`, `notifierFor`,
#                       registryd-main.ts). See docs/automation-spectrum.md
#                       row 12.
#   Question escalation comma-separated ages of a `PLOT-BLOCKED` question at
#                       which fleetd notifies; `none` turns notification off.
#                       Default `15m, 1h, 4h` (`DEFAULT_QUESTION_ESCALATION`,
#                       packages/domain/src/rules/question-escalation.ts), read
#                       by `QUESTION_ESCALATION_KEY` in registryd-main.ts. See
#                       docs/automation-spectrum.md, "Where the fleet hands
#                       back to you".
#   Release hold        auto | anything else = off: with `auto`, fleetd's merge
#                       pass holds every other merge into the default branch
#                       for at most `Checks wait` while the release PR head is
#                       ready. Default off (`RELEASE_HOLD_KEY`, auto-merge.ts;
#                       `releaseHoldModeOf`,
#                       packages/domain/src/rules/release-hold.ts). See
#                       docs/automation-spectrum.md row 12.
#   Launched pid bound  seconds a launch with a stamped, live pid counts as
#                       running in fleetd. Default 28800; a value that is not
#                       a positive whole number reads the default
#                       (`boundSecondsOfKey`,
#                       packages/fleet/src/shared/fleet-run.ts, called from
#                       registryd-main.ts). Not on docs/automation-spectrum.md:
#                       it moves no station.
# Agent-run commands the fleet or the board starts (each takes the prompt as
# one argument; absent or `none` = the capability is not there):
#   Design command      how fleetd runs a spec run for a Design plan under
#                       `Auto-design` (`DESIGN_COMMAND_KEY`, auto-design.ts).
#                       Absent = no spec run. See docs/automation-spectrum.md
#                       row 0.
#   Verify command      how fleetd runs a verify run for a Delivered plan under
#                       `Auto-verify` (`VERIFY_COMMAND_KEY`, auto-verify.ts).
#                       Absent = no verify run. See docs/automation-spectrum.md
#                       row 11.
#   Deliver command     an agent command fleetd's auto-deliver runs in place of
#                       plot-deliver.sh (`DELIVER_COMMAND_KEY`,
#                       packages/fleet/src/shared/auto-deliver.ts). Absent =
#                       the script delivers. See docs/automation-spectrum.md
#                       row 10.
#   Implement command   how the board runs `/plot-implement <slug>`
#                       (`IMPLEMENT_COMMAND_KEY`,
#                       packages/fleet/src/shared/implement-run.ts;
#                       packages/board/src/server/implement.ts). Absent = the
#                       action refuses and names this key. See
#                       docs/automation-spectrum.md, "Where a setting lives".
#   Story command       how the board runs `/story-tracking`
#                       (`STORY_COMMAND_KEY`, packages/board/src/server/story.ts).
#                       Absent = the action refuses and names this key. See
#                       docs/automation-spectrum.md, "Where a setting lives".
# Local-check keys (read by plot-local-checks.mjs,
# packages/board/src/server/entry/local-checks.ts; not on
# docs/automation-spectrum.md):
#   Local checks        `<glob> = <command>` pairs, separated by `;`, that
#                       plot-local-checks.mjs prints for a changed path;
#                       `{tests}` and `{changed}` expand to the selected files.
#                       Absent = no configured command. `Local checks limit`
#                       (default 20, `DEFAULT_LOCAL_CHECKS_LIMIT`,
#                       packages/domain/src/rules/local-checks.ts) is the number
#                       of test files above which a changed source is left to
#                       CI.
#   CI suites           `;`-separated commands CI runs; plot-local-checks.mjs
#                       names them as CI's and CI's `select` job maps the
#                       changed paths onto them. Absent = none named.
# Board and layout keys (not on docs/automation-spectrum.md: they move no
# station between a person and the fleet):
#   Board port          the port plot-boardctl.sh starts the board on, a
#                       number. Default 7777 (`DEFAULT_PORT`).
#   Board origins       comma-separated origins (`https://host[:port]`, as a
#                       browser reports them) plot-boardctl.sh passes the board
#                       it starts as `PLOT_BOARD_ORIGINS`, which admits writes
#                       from them. An exported `PLOT_BOARD_ORIGINS` wins, then a
#                       `PLOT_BOARD_ORIGINS=` line in the gitignored `.env`
#                       (plot-board-origins.ts); a machine's own address belongs
#                       there, not here. Absent = loopback only.
#   Workflow phases     `<lane> = <plan states>` pairs, separated by `;`, that
#                       map plan and story states onto the board's workflow
#                       lanes (`declaredPhaseMap`, read in
#                       packages/board/src/server/discovery-lanes.ts, board.ts
#                       and fleet.ts). Absent = no declared lanes.
#   People              `<handle> = <name>` pairs, separated by `;`, that the
#                       board shows for a handle and that approve accepts as
#                       `--who` (`PEOPLE_KEY`,
#                       packages/board/src/server/server-info.ts;
#                       packages/board/src/server/entry/approve.ts). Absent =
#                       no declared handles.
#   State branch        the branch or full ref (`plot/state`, `refs/plot/state`)
#                       lifecycle writes are pushed at instead of the default
#                       branch (`writeTarget`,
#                       packages/domain/src/rules/write-target.ts; read by
#                       plot-dispatch.sh and the board). Absent, empty or
#                       blank = writes go to the default branch.
#   Release directory   the directory the board reads release notes from.
#                       Default `docs/releases/` (`DEFAULT_RELEASE_DIR`,
#                       packages/domain/src/rules/state-sync.ts; board.ts).
#   Plan source         the local clone of a separate planning repository:
#                       an absolute path, a `~/` path, or a path relative to
#                       the repository root. fleetd and the board read plans
#                       at the clone's `origin/<default>`
#                       (packages/domain/src/adapters/plan-store/
#                       planning-clone-git.ts; board.ts). Absent or blank =
#                       plans are read from this repository.
#
# `Plan template` is a repo-root-relative path to the plan template /plot-idea
# instantiates; when absent, /plot-idea falls back to the shipped template.
#
# `Worker prompt template` is the same shape for the worker prompt
# plot-install-prompt.sh writes into `.plot/worker-prompt.sh` at adoption: a
# repo-root-relative path (an absolute one is taken as given), falling back to
# the shipped `skills/plot/templates/worker-prompt.sh`. It names a STARTING
# POINT, never the file the loop runs — the loop always sources
# `.plot/worker-prompt.sh`, and nothing re-reads the template after adoption.

set -uo pipefail

cmd="${1:?Usage: plot-config.sh get|get-raw <key> [default]}"
key="${2:?Usage: plot-config.sh get|get-raw <key> [default]}"
default="${3:-}"

# Parenthetical prose, markdown backticks, list separators — in that order.
prose='s/\([^)]*\)//g; s/`//g; s/[[:space:]]*,[[:space:]]*/, /g;'
case "$cmd" in get) ;; get-raw) prose='s/^`([^`]*)`.*/\1/; s/`//g;' ;; *) echo "plot-config: unknown subcommand '$cmd' (only 'get' and 'get-raw' are supported)" >&2; exit 1 ;; esac

# THE CALLER'S ROOT IS TAKEN WHERE IT OFFERS ONE. `git rev-parse` is ~5 ms and
# this script runs once per config key, so a caller reading several keys pays
# for the same constant repeatedly. Measured on CI 2026-09-25: one board build
# spawned `git rev-parse --show-toplevel` 21 times out of 42 git processes
# total, which `plan-read-shape.test.ts` caught as the spawn count crossing
# its bound. The board already exports `PLOT_REPO_ROOT` (`index.ts:65`) and
# `plot-deliver.sh` and `plot-issue-status.sh` already read it.
#
# IT MUST BE A DIRECTORY, and a wrong one falls back rather than failing: an
# exported stale path would otherwise make every config read answer from a
# repository that is not this one, silently. Asking git is the safe answer and
# stays the default for every caller that offers nothing.
root="${PLOT_REPO_ROOT:-}"
[ -n "$root" ] && [ -d "$root" ] || root=$(git rev-parse --show-toplevel 2>/dev/null) || root="."

# Find the first repo-root file that contains a ## Plot Config section.
# CLAUDE.md wins for backwards compatibility; AGENTS.md is the modern fallback.
config_file=""
for _candidate in "$root/CLAUDE.md" "$root/AGENTS.md"; do
  if [ -f "$_candidate" ] && grep -qi "^##[[:space:]]*plot config" "$_candidate" 2>/dev/null; then
    config_file="$_candidate"
    break
  fi
done

value=""
if [ -n "$config_file" ]; then
  # Extract the `## Plot Config` section (case-insensitive, portable awk).
  section=$(awk '
    /^##[[:space:]]/ { in_section = (tolower($0) ~ /^##[[:space:]]+plot config[[:space:]]*$/) ; next }
    in_section { print }
  ' "$config_file")
  # Value extraction. `get` treats backticks as markdown decoration and `(...)`
  # as human prose, stripping both, so real-world config written like
  #     - **Plan directory:** `docs/plans/` (date-prefixed, never moved)
  #     - **Branch prefixes:** `idea/` (plans), `feature/`, `bug/`, `docs/`
  # reads without truncating a multi-value list to its first backtick span.
  # `get-raw` keeps parentheses and commas, so a regex keeps its groups and
  # quantifiers: a value that opens with a backtick span reads as that span
  # alone, and every other backtick is dropped.
  value=$(printf '%s\n' "$section" \
    | grep -m1 -iE "^[[:space:]]*[-*]?[[:space:]]*\**${key}[:*]" \
    | sed -E '
        s/^[^:]*:[[:space:]]*//;               # drop list marker, bold, "key:"
        s/^\**[[:space:]]*//;                   # drop leading bold before value
        '"$prose"'
        s/[[:space:]]+/ /g;                     # collapse internal whitespace
        s/^[[:space:]]+//; s/[[:space:]]+$//')  # trim ends
fi

printf '%s\n' "${value:-$default}"
