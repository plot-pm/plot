# How Plot fits beside CI, review and a release

Plot manages plans: the ceremony, the approval, the lifecycle and the collaboration around them. It is one layer of a delivery pipeline. This page answers three questions in order. The first sections name where Plot stops and the hand-off contracts on either side, so an adopter can wire their own tools to Plot. The next sections name, for each station from an approved plan to a release, how a person runs it and the keys that change it. The last sections hold the one-time setup of the review gate: the `plot/review` required check, the GitHub Apps, their keys, the branch ruleset, the `plot/main` check and the Bitbucket variant.

Code names on this page are anchors: find each one by its text, because line numbers move.

## The three layers

| Layer | Owns | Examples |
|---|---|---|
| **Plan management (plot)** | Which ceremony, who approved, what phase, where implementation lives; the board | `/plot-idea`, `/plot-approve`, `/plot-implement`, `/plot-deliver` |
| **Plan content** | Writing specs and plans, executing them, reviewing code | your brainstorming / spec-writing / plan-execution workflow of choice |
| **Domain knowledge** | How code is actually written here | your stack-, framework-, and project-specific skills and rules |

Plot never writes plan *content* and never implements. When a plot command notices a content gap ("this idea reads unshaped"), it routes out and names the kind of step needed — a discovery interview, a design session — rather than absorbing the work.

## Hand-off contracts

**Inbound (something → plot):** upstream tools deliver a *shaped input* — a ready ticket, a spec, discovery notes. Plot never re-asks what the input already answers; its intake elicits only the missing *problem context* (goal, why, constraints, sources) — still management, not content: writing the plan from that picture remains the content layer's job.

**Outbound (plot → implementation):** `/plot-implement` produces a brief that pre-answers the mechanics — branch and base, PR-or-direct, review channel, done-criteria, canonical plan link. Implementation-side tooling must not re-ask those ("merge, PR, or cleanup?" is answered by the brief's *Ends as* line). The implementing session needs no plot at all in the minimal case: brief + plan link suffice.

**Sideways (tracker):** where a tracker is the system of record, it owns work items, business status, and sprints; plot owns reviewable plans, narrative continuity, and plan phases. Plans reference tickets, never mirror them.

## Where stories sit

Stories (the `story-tracking` companion) are the umbrella layer *above* plans: they hold what neither tickets nor plans structurally can — multi-session narrative, decisions with their reversals, findings, dead ends. The triage rule: a story exists only when no umbrella (ticket → existing story → plan) can hold the effort's knowledge, or when knowledge overflows the one that exists.

## Design intent

The boundary is deliberate (Manifesto: "deliberately small and opinionated"). Plot being vendor-neutral about the content layer is what lets teams keep their own writing and implementation workflows — plot composes with them instead of competing.

## Plot by hand

In Plot's planning core, nothing runs by itself. A person starts every station from an approved plan to a release, either with a command in a Claude Code session or with a button on the board. The board starts a Claude Code session only when a person presses a button whose command key is set. The approval of a plan and the approval of a release stay with a person.

Plot by hand needs the plugin and a `## Plot Config` section. A person writes plans, approves them, implements the slices or asks an agent to, merges the pull requests and cuts the release.

- Write and question a plan: `/plot-idea`, then `/challenge-the-plan` or `/plot-panel`.
- Approve it: `/plot-approve <slug>`.
- Prepare the work: `/plot-implement <slug>` writes the hand-off brief and records the start.
- Land it: a person merges each slice pull request.
- Finish it: `/plot-deliver <slug>`, then `/plot-release`.

The board is optional. It adds the once-per-repository `/plot-board-setup` (or the board question at the end of `/plot-init`), git 2.42 or later and Node 22.18 or later.

## The stations

The table names, for each station, how a person runs it, the keys that change what the station does, their defaults, and what Plot's own repository sets.

| # | Station | A person does it | Keys | Default | Plot's own |
|---|---|---|---|---|---|
| 0 | Write and question the plan | `/plot-idea`, then `/challenge-the-plan` or `/plot-panel`; on the board, Create plan runs `/plot-idea` through `Idea command`, and Interrogate runs through `Interrogate command` | `Idea command`; `Interrogate command`; `Story command` for Create story | absent: each button refuses and names its key | all three set |
| 1 | Approve the plan | `/plot-approve <slug>`: the merge of the plan PR, an in-session go, or a ballot, as `Review:` in the plan says. The board-free approve command refuses a caller that runs with `PLOT_UNATTENDED=1` | `Plan PRs` bounds the review channels a repository allows; where `Shape gates` reads `disagree` or `all`, a plan whose author and juror shape letters disagree needs a named person from `People` (`shapeGatesOf`, `packages/domain/src/rules/shape-gates.ts`); `Approve command` makes the board's Approve button run `/plot-approve` in a session instead of the script | a person always; `Shape gates` absent reads as off; `Approve command` absent: the button runs the script | `Plan PRs: required`; `Shape gates: on`; no `Approve command` |
| 2 | Write the hand-off brief and start the work | `/plot-implement <slug>`; on the board, Write brief and Start work run it through `Implement command` | `Implement command`; `Agent settings` names the settings file the started session runs with | absent: the button refuses and names `Implement command` | `Implement command` and `Agent settings` set |
| 3 | Implement the slice | a person works the branch, or asks a coding agent to, and opens the pull request with `skills/plot/scripts/plot-open-pr.sh` | none | not a key | not a key |
| 4 | Review the slice pull request | a person reads the pull request. `/plot-approve` writes the `plot/review` status on a plan pull request where `Review app` is declared (`plot-review-writer.ts`); the planning core writes it on no other pull request | `Review app`; on Bitbucket `Review identity` | `Review app` absent: the reading of `plot/review` is unchecked ([the writer is checked](#plot-reconciles-bypass-detection-report)) | `Review app` set |
| 5 | Merge the slice pull request | `plot-ask.mjs merge <pr> <sha>` re-reads the head, the checks and the default branch, and merges pinned to `<sha>` or refuses by name (`handMergeAt`, `packages/domain/src/workflows/hand-merge.ts`) | `Merger app` decides the identity: declared, the Merger App merges; absent, the person's own `gh` identity merges. `Review app` adds a passing `plot/review` on the head to the conditions | the person's own `gh` identity | `Merger app` set; `Review app` set |
| 6 | Deliver the plan | `/plot-deliver <slug>` refuses while a slice pull request is open or unmerged | `Claim stale after` decides when a claim with no work reads as stale in `/plot-reconcile` | `Claim stale after` 24 hours | `Claim stale after: 24` |
| 7 | Prepare the release | `/plot-release`: the sprint gate, the RC tag, the checklist, and the changesets release PR (`RELEASING.md`) | `Release directory` names where the checklist goes | `docs/releases/` | not set |
| 8 | Approve and ship the release | the board's passkey button, or `gh pr merge --match-head-commit <sha>` on the release PR after `validate`, with no `--admin`. After the merge the release finish books the plans as Released, and the board's Book as Released button runs the finish again for a plan it missed | none: the board route needs a registered passkey, on the board's own `http://localhost:<port>` or on an `https://` origin that `PLOT_BOARD_ORIGINS` declares and that registered its own passkey with an enrolment code (`passkeySiteOf`, `passkey-origin.ts`) | a person always | not a key |

**`plot/review` with no `Review app`.** Where no `Review app` key is declared, and on Bitbucket without `Review identity: separate`, the reading of `plot/review` is unchecked and the status state passes through ([the writer is checked](#plot-reconciles-bypass-detection-report)). Any writer of the status then satisfies the merge, the operator's own account included.

**A person merges every pull request.** The planning core has no merge that runs without a person's command. An extension can add agents that run stations by themselves; this repository ships none, and an extension documents its own keys.

## Where a setting lives

A key is read in this order, and the first answer wins:

1. The `## Plot Config` section of `CLAUDE.md` or `AGENTS.md`, read through `skills/plot/scripts/plot-config.sh`.
2. The default in the code. An absent key reads as its default.

The other keys that the planning core reads describe the repository and the machine, and they move no station: `CI`, `Git host` and `Tracker` name the services Plot reads from, and the layout keys (`Plan directory`, `Sprint directory` and the like) name where the files are.

## What writes the status today

A PR merges only when a passing `plot/review` commit status sits on its current head, once the ruleset requires the check. `docs/plans/2026-10-14-a-pr-cannot-merge-until-its.md` designs the gate. This section and the ones after it hold the one-time human setup — creating the App, storing its key, and switching the branch rule on — for a repository adopting it and for this repository's own rollout. The section [The `plot/main` check](#the-plotmain-check) covers the `plot/main` status, which holds merges into a red default branch once the ruleset requires it.

The planning core writes `plot/review` at one call site. An extension writes it for the other PR kinds:

| PR kind | Writer | State |
|---|---|---|
| A slice PR | an extension's review run; the planning core writes none | the extension's |
| The plan-PR merge (`/plot-approve`) | `packages/board/src/server/entry/approve.ts` | `success`, description `approved by <who>` |
| A release PR (`changeset-release/`) | an extension's review run; the planning core writes none | the extension's |

Generated bundle commits are never PRs (`main` builds its own bundles after every merge, and `check-no-bundle-diff.sh` refuses one in a PR), so nothing writes a status for them and nothing needs to.

## One-time setup, for a repository adopting the gate

1. **Create a narrow GitHub App.** Not `plot-board-builder` — that App's key lives in CI secrets and sits on `main`'s ruleset bypass list; reusing it would put a bypass-capable key on a workstation. Create a second App (for example `plot-review`) with exactly:
   - *Commit statuses:* write
   - *Pull requests:* read
   - *Contents:* read
   - No webhook, no event subscriptions.

   Install it on the repository only (not the whole org, unless every repo in it adopts the gate).

2. **Store the key outside the repository.** Generate a private key for the App and save it somewhere the repository's `.gitignore` does not need to protect — for example `~/.config/plot/plot-review.<app-id>.private-key.pem`, mode `600`. The key must never be committed.

3. **Record the App in `## Plot Config`:**

   ```
   - **Review app:** <app id>
   ```

   The key path is optional. The resolver reads the key from the first of these that applies: `PLOT_REVIEW_APP_KEY` (`PLOT_WRITER_APP_KEY` and `PLOT_MERGER_APP_KEY` for the other two roles); the path on the config line, where the line still names one (absolute, or relative to the repository root; `~` is not expanded, #1706); then `${XDG_CONFIG_HOME:-$HOME/.config}/plot/plot-<role>.<app id>.private-key.pem`, with `<role>` `review`, `writer` or `merger`. The file name carries no date: a rotated key replaces the file and needs no config change. An unreadable key exits 4 and names the path of the step that applied.

   `plot-host.sh commit-status` and `plot-commit-status.ts` read this key to mint a short-lived installation token per write; neither credential reaches a child process's argv or a log line.

4. **Prove the write before gating anything.** Run `plot-host.sh commit-status` against a scratch PR and confirm the status appears on its head, authored by the App's bot identity (`<app-slug>[bot]`), before touching branch protection. A missing or unreadable key refuses with exit 4 naming what is missing — that refusal is the proof the write path is wired, not yet that the gate is safe to flip.

5. **Confirm every PR kind in the table above has a writer running in this repository**, including the extension that reviews slice and release PRs. A required check with no writer for some PR kind blocks every merge of that kind, forever, until a human disables the rule again.

6. **Only then, add the ruleset rule:** on the repository's branch protection for the default branch, add `plot/review` as a required status check, pinned to the App's integration ID so a status written by any other identity (including the signed-in maintainer) does not satisfy it. This is the switch that makes the rule a gate — flip it last, after step 5 is true, or it blocks merges it was meant to admit.

   A ruleset's required status check takes an `integration_id` beside its context, so the pin is part of the rule. This repository's `main` ruleset pins `plot/review` to the Review App's integration ID, and `gh api repos/<owner>/<repo>/rulesets/<id>` shows the pin under the rule's `required_status_checks`.

7. **Decide the break-glass convention.** A maintainer may merge past a stuck or wrong review as a repository admin, and records why on the PR as a comment starting `review-bypass:`. Nothing enforces the comment's presence — `/plot-reconcile`'s "20a. Review bypass" section (below) is the detection, not a gate.

## `/plot-reconcile`'s bypass-detection report

Section **"20a. Review bypass"** in `plot-reconcile-scan.sh` reports — and never gates — a PR merged after the `Review required since` date with no passing `plot/review` status and no `review-bypass:` comment. The section holds no rule: it prints the answer of `board/plot-review-bypass.mjs`, which lists the merged PRs, reads each one through the Host port, and asks the domain rule `reviewBypasses`.

**The cutoff is a config key.** `Review required since: <ISO date>` in the `## Plot Config` section names the date from which a merge is held to the rule. With no key the report states `(not evaluated — no Review required since key is set …)`, asks the host nothing and counts nothing. Set the key to the date the ruleset rule goes live, never earlier: a PR merged before the rule existed was not required to carry a status.

**The read is per context.** `plot-host.sh pr-review <number>` returns the PR's head SHA, the newest `plot/review` commit status on that head (`absent` when none exists) and whether a comment starts with `review-bypass:`. CI is never read. A PR with green CI and no `plot/review` is reported, which is the shape of #1687.

**A failed read is a finding.** A PR whose read fails is listed as `unread PR #<n>`, is not counted as a bypass, and the report never prints `(none` while any read failed. A merged-PR list that cannot be read at all prints that the section was not evaluated.

Direct pushes to the default branch are not PRs and are not examined.

**The writer is checked.** `pr-review` also returns every `plot/review` status on the head with its `writer`, the login that created it. Merge and release approval treat a `success` as a pass only when the newest status was written by `<slug>[bot]`, the Review app's bot. `plot-review-writer.ts` resolves the slug through `GET /app` and reads `Review app` from `origin/<default>:CLAUDE.md` (then `AGENTS.md`), never from the working tree, so a PR head cannot choose the login its own status is judged against. A foreign status newer than the trusted one refuses `review-foreign-writer`. A writer that cannot be resolved refuses `review-writer-unread`. A release head whose review is not yet checked holds `review-writer-unchecked`. With no `Review app` key the reading is unchecked and the status state passes through. Bitbucket statuses carry no writer, so the writer there is what the status claims: a description ending in ` (operator account)` was written as the operator and reads `writer: 'operator account'` with the marker stripped, and any other reads `writer: 'review account'` (`bitbucketReview`). With no `Review identity` key, or `Review identity: operator`, `plot-review-writer.ts bitbucket` answers nothing and Bitbucket stays unchecked, so a status the operator wrote counts. With `Review identity: separate` it answers `review account`, read from `origin/<default>` like `Review app`, and a status that says it was written as the operator refuses `review-foreign-writer`. A status's description can be forged by anyone with write access, so this keeps the operator's statuses apart from the review account's; it does not prove who wrote one.

`pr-review` reads the `plot/review` commit status on both hosts. On Bitbucket the status words SUCCESSFUL, FAILED, INPROGRESS and STOPPED map to `success`, `failure`, `pending` and `error`.

## For this repository

The App exists (`plot-review` on `plot-pm`, installed on `plot-pm/plot` only) and the `Review app` key is recorded in the `## Plot Config` section of `CLAUDE.md`. The `main` ruleset requires `plot/review`, pinned to the Review App, and `Review required since: 2026-10-15T02:17:59Z` in the same section records the date the rule took effect.

## Setting up the Writer App and the Merger App

Two more GitHub Apps close #1730 — a PR merged four seconds after it opened with no `validate` run and no `plot/review` status, because the merge ran as the maintainer's account, which holds `bypass_mode: always` on the ruleset. A pinned merge by a bypass-capable identity still bypasses every required check; only changing WHO merges closes it. `skills/plot/scripts/plot-github-app.ts` holds the JWT-to-installation-token exchange both Apps share with the `Review app` above — three identities, one exchange, extracted once.

**Each key switches its identity on.** Each App is opt-in, and each `## Plot Config` key works independently of the other:

| `## Plot Config` | Lifecycle push (`plot-push-main.sh`) | `pr-merge` on GitHub (`plot-host.sh`) |
|---|---|---|
| Key absent | Plain `git push origin <branch>:<default>` as the ambient git identity, plus one stderr line: `plot-push-main: Writer app not configured — pushing as the ambient git identity` | Plain `gh pr merge … --match-head-commit <sha>` as the signed-in `gh` identity, plus one stderr line: `plot-host: pr-merge — Merger app not configured — merging as the signed-in gh identity` |
| Key declared and readable | Push as the Writer App installation | Merge as the Merger App installation |
| Key malformed or key file unreadable | Refused by name with exit 4 from `plot-push-writer-app.ts`, no push attempted | Refused by name with exit 4, no merge attempted |
| `Writer app` and `Merger app` name the same App id | — | Refused by name with exit 4, no merge attempted |

Without the keys, the ruleset does not apply to an identity that holds `bypass_mode: always` — the #1730 behaviour. Declare `Merger app` to close it. A repository that is not on GitHub never reads either key.

**Writer App** — authenticates `plot-push-main.sh`'s lifecycle pushes to the default branch (called from `/plot-approve`, `/plot-deliver`, and the ladder's bookkeeping push). It is the one App of the three that legitimately bypasses branch protection, because a lifecycle push IS the bypass case Plot relies on.

1. Create a GitHub App (for example `plot-writer`) with exactly:
   - *Contents:* write
   - No webhook, no event subscriptions.

   Install it on the repository only.

2. **Add it to the branch-protection bypass list for the default branch.** This is the one App in this section that belongs there — it never merges a PR, only pushes bookkeeping commits directly.

3. Generate a private key, save it outside the repository (mode `600`), and record it in `## Plot Config`:

   ```
   - **Writer app:** <app id>
   ```

   The key is found as for the Review App (`PLOT_WRITER_APP_KEY`, an optional path on the line, then `plot-writer.<app id>.private-key.pem` in the config folder).

4. Prove the write before relying on it: run a lifecycle action that pushes to the default branch (`/plot-approve` is the simplest), then run `git log -1 --format='%an <%ae>'` on the new commit and confirm it names the App's bot identity (for example `plot-writer[bot] <...>`), not your own `git config user.name` — and that stderr carries no `Writer app not configured` line. A declared key that is malformed or unreadable refuses with exit 4 naming `Writer app`, and `plot-push-main.sh` attempts no push.

**Merger App** — authenticates every `plot-host.sh pr-merge` call on GitHub. It is NOT on the bypass list, anywhere, ever: a merge by it passes only when `validate` and `plot/review` are green on the pinned head, which is the whole point.

1. Create a third GitHub App (for example `plot-merger`) with exactly:
   - *Contents:* write
   - *Pull requests:* write
   - No webhook, no event subscriptions.

   Install it on the repository only.

2. **Do not add it to the branch-protection bypass list.** A bypass-listed merger recreates #1730 under a different name. If a later change proposes adding it, that change is the regression this section exists to prevent.

3. Generate a private key — a different key from the Writer App's, naming a different App id — save it outside the repository (mode `600`), and record it in `## Plot Config`:

   ```
   - **Merger app:** <app id>
   ```

   The key is found as for the Review App (`PLOT_MERGER_APP_KEY`, an optional path on the line, then `plot-merger.<app id>.private-key.pem` in the config folder).

   `plot-merger-token.ts` refuses with exit 4, naming both keys, if `Merger app` and `Writer app` ever name the same App id: one credential holding both jobs would carry the writer's bypass-list membership into a merge.

4. Prove the write before relying on it: merge a scratch PR through `plot-ask.mjs merge <pr> <sha>` and confirm the merge commit (or the PR's merged-by field) shows the App's bot identity (`<app-slug>[bot]`), not the maintainer's account. A declared key that is malformed or unreadable refuses with exit 4 naming `Merger app` before any `gh pr merge` call. `plot-host.sh` asks `gh repo view` first to learn the repo name, and attempts no merge if the token mint fails.

A declared key follows the same refusal discipline as `Review app`: a key that cannot be used refuses by name and never falls back. An absent key falls back to the ambient identity and says so on stderr. Neither installation token leaves its minting process except through a request header, `GH_TOKEN`, or (for the Writer App's push) a `GIT_ASKPASS` helper reading a mode-600 temp file — never a child's argv, a file committed anywhere, or a log line.

Bitbucket is untouched by either App: `pr-merge` there keeps its own `bb` path and its existing exit-4 refusal on an unpinned merge, and a `Merger app` or `Writer app` key is a GitHub-only concern.

## The `plot/main` check

The planning core writes no `plot/main` status. `checks-of.ts` (`packages/domain/src/rules/checks-of.ts`) leaves a `plot/main` item out of a PR's `checks` and `failing_checks`, so a `plot/main` status that an extension writes never makes a PR read `failing`. The hand merge does not read `plot/main`: `handMerge` (`packages/domain/src/workflows/hand-merge.ts`) asks the host for the default branch head's checks and refuses `default-branch-red` or `default-branch-pending`.

### Bitbucket

`plot-host.sh commit-status` sends a non-GitHub write to `plot-bitbucket-commit-status.ts`, which writes a build status as the account that `BITBUCKET_REVIEW_USER` and `BITBUCKET_REVIEW_APP_PASSWORD` name, not as the `Review app`. Where neither is set and the Plot Config does not declare `Review identity: separate`, it writes as the operator, with the credential Plot's Bitbucket host calls use (`BB_ACCESS_TOKEN`, else `BB_EMAIL` and `BB_TOKEN`), names that on stderr and ends the description with ` (operator account)`. A Bitbucket merge check such as "minimum successful builds" that requires the status is untested, and nobody has proved it on a Bitbucket repository.
