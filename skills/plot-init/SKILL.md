---
name: plot-init
description: Adopts Plot in a repository. It probes what the repository holds, proposes the `## Plot Config` block, creates the plan and story directories, and offers an optional extension only where the repository shows that it needs one.
globs: []
license: CC0-1.0
metadata:
  author: eins78
  repo: https://github.com/plot-pm/plot
  version: 0.12.4
compatibility: >-
  Designed for Claude Code and Cursor. Requires git; python3 improves
  detection. Works in an empty repo and in one with existing planning
  systems.
---

# Plot: Init

Set Plot up in a repository that does not have it yet.

**The guiding rule: propose, don't interrogate.** Most of what an adoption
needs — git host, quality gates, ticket scheme, commit style, what planning
already exists — is visible in the repo. Ask only about what genuinely cannot
be read, and let the user correct a proposal rather than compose an answer.

**Adoption is additive.** Nothing existing is moved, rewritten, or deleted.
A repo with four overlapping planning systems keeps all four; Plot slots
alongside and the user decides what becomes canonical.

**Input:** `$ARGUMENTS` is optional; `--dry-run` reports what would be created
and changes nothing.

## Model Guidance

| Steps | Min. Tier | Notes |
|-------|-----------|-------|
| 1. Probe | Small | One script call, JSON out |
| 2. Propose and confirm | Mid | Turning signals into a proposal is judgment. The thresholds and the default-branch comparison are `proposeStack`'s, and reading its answers is transcription. Whether the sprint-owner question applies is `composeAdoption`'s; asking it is Small, and choosing its default from the tracker's sprint concept is Mid |
| 3. Write config and skeleton | Small | One question and one script call: `plot-write-config.sh` owns the config section, the `People` entry, the `.gitignore` lines, and on a yes the agent commands and `.plot/agent-settings.json`. Composing the answers file from step 2 and the one answer is transcription; every decision inside the write is `composeAdoption`'s |
| 2. The bb CLI | Small | Reading `bbCli` from the `plot-propose-stack.mjs` answer is transcription; the state is `proposeBbCli`'s. The install runs only on a yes, and `shadowed` runs nothing |
| 2b. State branch | Mid | One script call, JSON out. Wording the proposal and the delete offer is judgment; every decision — restricted, unverified, non-branch warning — is `proposeStateBranch`'s, and an unverified answer is never read as unrestricted |
| 4. Offer extensions | Mid | Deciding what the repo actually needs |
| 5. Verify and summarise | Small | Read back what landed |
| 5. Commit the adoption | Small | One dry run, one question and one command call. Which paths go to `committed` and `left` is `sortAdoption`'s, and whether the commit may run is `adoptionCommitRefusal`'s; naming the paths that differ on `list-changed` is a comparison of two lists |
| 6. Offer the board | Small | One question and one script call: `plot-board-offer.mjs` probes, starts and proves the board. What the answer calls for, when a start is broken and whether another checkout's board holds the port are `boardOfferAction`'s, `boardStartVerdict`'s and `heldByAnotherCheckout`'s |

> **User interaction:** Use `AskUserQuestion` (Claude Code) / `ask_question` (Cursor).
>
> **No user present?** If `PLOT_UNATTENDED=1` is set, do not call the question tool — each question below declares what to do instead, and every skipped question is named in the output. See [Running unattended](../plot/docs/unattended.md).

## Steps

### 1. Probe the repo

```bash
../plot/scripts/plot-detect-repo.sh
```

Read-only. It reports the git host, Definition-of-Done candidates from
`package.json`, the most frequent ticket prefix and how often it occurred, how
many subjects match each commit notation, the CI system it found evidence for,
planning directories that already exist, which hub docs are present, whether a
`## Plot Config` is already there, and how many German words the hub docs
carry.

**Every count is a measurement and none is an answer.** The probe reports a
prefix seen once as a prefix seen once; whether that is a scheme is a rule's
decision, not a collector's.

**Then ask the domain what the readings propose:**

```bash
../plot/scripts/plot-detect-repo.sh | ../plot/scripts/board/plot-propose-stack.mjs
```

It answers four questions, each carrying its evidence: `commitStyle` (the
notation and how many of how many subjects carried it), `ticket` (the prefix or
`null`, with the same two numbers), `language`, and `node`. `branchTicket` is
`ticket`'s reading over branch names instead of subjects, under the same
threshold. **The thresholds
live in `packages/domain/src/rules/stack.ts` and must not be recomputed here**
— *two matching subjects make a style*, *two occurrences make a scheme*, *three
German words make a German repository* were prose an agent was asked to follow
until 2026-09-08, and a rule an agent is asked to follow is eventually
violated. A missing bundle names its repair (`pnpm build:board`); all fifteen
are tracked in git, so it can only be missing from a broken install.

**`ticket` and `ci_signals` are the stack's two signals**, and step 2 turns each
into a config key. They are readings, not answers: a recurring prefix says a
ticket scheme is in use, and a `Jenkinsfile` says a Jenkins pipeline is
described here. Neither says which system a team actually uses, which is why
both are proposed and neither is written unconfirmed.

**If `has_plot_config` is true, stop and say so.** Offer to show what is
configured and what could be added, but do not re-run adoption over a working
setup.

### 2. Propose, then confirm

Turn the probe into a **complete proposal** and present it in one block, so
the user corrects rather than composes:

> Detected: GitHub · gates `test`, `lint`, `typecheck` · `QUACDS` in 38 of 80
> commit subjects · conventional commits · a `Jenkinsfile` · `docs/plans/` and
> `.omc/` already present · hub `CLAUDE.md`.
>
> Proposed Plot Config: plan directory `docs/plans/`, branch prefixes
> `idea/ feature/ bug/ docs/ infra/`, Definition of Done = those three gates,
> tracker `jira` (from `QUACDS` in 38 of 80 subjects), CI `jenkins` (from the
> `Jenkinsfile`), git host `github`.
>
> `.gitignore` gains `.plot/state/`, `.plot/logs/` and `.plot/agents/`, each
> with a comment: the board's pid, port and log, the in-session approval log
> and the agent registry are machine-local runtime state.

**The runtime-state lines are part of every proposal**, whether or not a
worktree root is proposed. Name them in the `.gitignore` preview, so the one
confirmation covers them. Without them, starting the board and one in-session
approval leave untracked files in `git status`, and the next `git add -A`
commits a pid and a console log. The rest of `.plot/` (briefs, templates,
panels, the review hold, `agent-settings.json`) is project content, and the
command does not ignore it.

Then ask only what the probe **could not** answer:

- **Definition of Done** — the probe finds candidate scripts, not which of
  them gates a merge. Always confirm; this is the one answer worth asking for
  every time.
- **The tracker's base URL** — and only that. A recurring prefix says the
  scheme is Jira; **the base URL is nowhere in git history**, and
  `tracker-jira.ts` takes one. So adoption proposes `Tracker: jira` from what
  it measured and asks for the single thing it has no way to read. See *The
  tracker* below.

- **Who owns sprints** — only where the confirmed tracker is external, and
  only where no proposal already answered it. See *Who owns sprints* below.

- **Which CI runs the PRs** — only when both signals are present. See *The CI
  system* below; one signal proposes and never asks.

- **Ticket scheme** — only when the probe found none *and* the repo looks
  like it might have one elsewhere (e.g. a Jira URL in the hub doc).
- **What is canonical** — only when `existing_systems` shows other planning
  systems. Ask which stays authoritative; **never propose moving files.**
- **The worktree root** — where the desks sit, one git worktree for each branch in work. Propose it **only where the repository shows a signal for several agents**, and put `worktreeRoot` in the answers file only then. A person with one repository and one session uses no worktree root, so with no signal the proposal names no worktree root, no worktree-root `.gitignore` line, and no commit record (step 4). Do not ask the person whether they run several agents: the repository already shows it.

  Read the signals, in this order:

  1. a `Worktree root` key already in the config (on a re-run);
  2. `git worktree list` naming a worktree besides the main checkout;
  3. a `.plot/agents/` directory.

  ```bash
  git worktree list
  ```

  Read its exit code, not whether its output is empty. Where it fails (not a git worktree, no `git`), the answer is "no signal": absent is not a signal, and the desk root still resolves without the key.

  Where a signal is present, propose the worktree root and say that the `.gitignore` line comes with it. Confirm both together: they are one decision, and the config key without the ignore rule is the defect this proposal exists to prevent.

  **A repository with its own convention keeps it.** Where worktrees already sit somewhere — beside the checkout as `plot-wt-*` siblings, or under a directory of their own — say how many were found and where, and propose **that** location rather than `.worktrees`. The ignore line then follows whatever the repo chose. Moving existing worktrees is
  a person's job, never adoption's. With only `.plot/agents/` as the signal, propose `.worktrees`.

  **The absent-key default is `.worktrees` too.** With no key, the desk root
  is `<repo>/.worktrees` — `deskRoot`'s answer, which every script and the
  board ask, and the board keeps a desk it creates there out of `git status` through `.git/info/exclude`. So writing no key moves nothing. Where the key is written, it states the location in the
  config a person reads, and it comes with the `.gitignore` line. A relative
  value resolves inside the repo and desks carry no prefix.

  **This question declares no unattended shape of its own.** Step 2 already
  stops and writes nothing when `PLOT_UNATTENDED=1` is set, and its existing
  `PLOT-UNASKED` line covers the whole proposal — this key is named in what is
  printed, and no file is touched, the `.gitignore` write least of all. A
  second declaration here would be a second disclosure for one stop.

#### The tracker

**A recurring ticket prefix proposes `Tracker: jira`, and the evidence travels
with it.** When the proposal carries a `ticket.prefix`, say what was found and
what it proposes in one line:

> Found `QUACDS` in 38 of 80 commit subjects → propose `Tracker: jira`.

A bare `jira` teaches nothing; the count is what lets a reader confirm or
reject in one read. `/plot-init` already prints the ticket scheme this way.

**Read `ticket.prefix`, never the probe's `ticket_prefix`.** The probe reports
every prefix it saw, a lone `ONEOFF-1` included, with the count beside it;
`ticket.prefix` is `null` where no count cleared the bar, and `ticket.matched` /
`ticket.outOf` are the two numbers to print.

**The prefix is one-directional.** `ABC-123` is Jira's convention, and Linear
and GitHub issues carry prefixed keys too — so it proposes and a person
confirms. **Absence proves nothing:** a `null` `ticket.prefix` is not evidence
against a tracker, so it falls to the *Ticket scheme* question above — or, on
Bitbucket with a recurring `branchTicket.prefix`, to *A Jira key in branch
names only* below — and **never proposes `Tracker: none` from silence**.

**Then ask for the base URL, and nothing else.** `tracker-jira.ts` takes a base
URL, and no commit subject carries one. That question is the only one this
proposal adds:

> Which Jira instance? (e.g. `https://acme.atlassian.net`)

**Write it beside the key**, as `plot-config.sh` documents (`Tracker: jira
(+ URL)`):

```markdown
- **Tracker:** jira https://acme.atlassian.net
```

> **Unattended (`PLOT_UNATTENDED=1`):** the *proposal* survives and the
> *question* does not. A measured prefix is a structural signal, so propose
> `Tracker: jira` with the URL unset — and **say the URL is missing**. A
> half-configured tracker that announces its gap beats `trackerNone` answering
> `unaskable` for a reason nobody can see.
> `PLOT-UNASKED: Which Jira base URL? — default — proposed Tracker: jira from QUACDS in 38 of 80 subjects, URL unset; issue operations stay unavailable until it is added`
>
> The refusal is for the *absence* of a signal, never for its presence. With a
> `null` `ticket.prefix` there is nothing to propose, and step 2's own stop
> covers it.

#### The ticket prefixes

**The same measured prefix seeds `Ticket prefixes`, and the seed is one
element of a list a person completes.** `Ticket prefixes` is what
`plot-host.sh issue-list` puts in the Jira query's `project IN (…)`, so a
repository that declares nothing keeps today's person-scoped inbox, unchanged,
and one that declares it turns its lanes and closed read project-wide — every
ticket of the named projects, not just the reader's own — with the reader's own
open tickets kept alive as a separate inbox read. Ask for the whole list:

> Found `QUACDS` in 38 of 80 commit subjects. Which Jira projects hold this
> repository's tickets? (`QUACDS`, or `QUACDS, QUAWEB, QUAPI`)

**Ask for the rest, because the probe knows of one.** `plot-detect-repo.sh`
counts every prefix and reports the most frequent, so the seed is complete only
where the repository maps to a single project. Measured on the repository issue
#850 reports: scoping to the measured prefix alone shows 3 of 12 issues and
hides two other projects' work under a heading claiming nobody planned it —
which is the same lie an unscoped, instance-wide query tells with the projects
reversed.
`composeAdoption` names that gap on a one-element list; the question is what
lets a person close it before it is written.

**Declining writes no key, and that is an answer.** The inbox stays
instance-wide, which is what every repository had before the key existed. Put
the confirmed list in the answers file's `ticketPrefixes`; an empty list is the
decline, and the rule omits the key rather than writing it blank.

**This key is not `Branch prefixes`.** They will sit near each other in the
adopted repository's config and they are unrelated: `Branch prefixes` holds
`idea/, feature/, bug/` and shapes branch names; `Ticket prefixes` holds Jira
project keys and shapes one query.

> **Unattended (`PLOT_UNATTENDED=1`):** the *proposal* survives and the
> *question* does not — as for the tracker. Put the measured prefix in
> `ticketPrefixes` alone and let the rule announce its gap:
> `PLOT-UNASKED: Which Jira projects hold this repository's tickets? — default — seeded Ticket prefixes from QUACDS in 38 of 80 subjects; the inbox hides every issue in this repository's other projects until the rest are added`
>
> With a `null` `ticket.prefix` there is nothing to seed, so `ticketPrefixes`
> stays empty and no key is written — the inbox is instance-wide, which is
> today's behaviour and needs no disclosure.

#### A Jira key in branch names only, on Bitbucket

**This proposal fires on three readings together:** the probe's `git_host` is
`bitbucket`, `ticket.prefix` is `null`, and `branchTicket.prefix` is not
`null`. Where `ticket.prefix` recurs, the commit-subject proposal above fires
instead, so the two never overlap.

**The fallback is the reason it exists.** With no confirmed tracker,
`composeAdoption` writes `Tracker: plot`. On Bitbucket that tells `bb` to list
issues, and `bb` has no issue command: `plot-host.sh issue-list` exits 4 and
names `Tracker: jira <base URL>` with `Sprint owner: plot` as the remedy. This
proposal offers that pair at adoption instead of after the first refusal.

**The signal is the branch name, not the commit subject.** A squash-merge
habit common on Bitbucket can leave every commit subject ticket-free while the
source branch still carries the Jira key. **Read `branchTicket.prefix` from the
proposal, never the probe's `branch_ticket_prefix`.** `proposeStack` applies
the same two-occurrence threshold to both populations, and
`branchTicket.matched` / `branchTicket.outOf` are the two numbers to print:

> Found `QUACDS` in 5 of 40 branch names, on a Bitbucket remote → propose
> `Tracker: jira` with `Sprint owner: plot`, in place of the `Tracker: plot`
> fallback that cannot list issues there.

**Then ask for the base URL, as for the commit-subject proposal**, and put the
confirmed pair in the answers file: `"tracker": "jira"`, the URL in
`"trackerUrl"`, and `"sprintOwner": "plot"`. `Sprint owner: plot` keeps
`/plot-sprint` running beside the external tracker; this step cannot see
whether the repository runs sprints, so the pair is proposed together, as the
exit-4 sentence names it.

> **Unattended (`PLOT_UNATTENDED=1`):** the proposal is part of what step 2's
> stop prints, and no file is written. Name the URL as unset — `<base URL>` is
> words for the reader and never a value, because the parsers take the second
> word of `Tracker` as the URL:
>
> `PLOT-UNASKED: Which Jira base URL? — default — proposed Tracker: jira with Sprint owner: plot from QUACDS in 5 of 40 branch names, URL unset; issue operations stay unavailable until it is added`
>
> With a `null` `branchTicket.prefix` this proposal does not fire, and the
> `Ticket scheme` question above applies as before.

#### Who owns sprints

**Ask once, after the person confirmed the tracker, and only where the rule
says the question applies.** With an external `Tracker`, `/plot-sprint`
refuses unless the config carries `Sprint owner: plot`. The rule decides
which trackers are external, not this skill: put the confirmed tracker in the
answers file, run the step 3 command with `--dry-run`, and read
`sprintOwnerQuestion` from its JSON. Where it is `""`, ask nothing: the
tracker is the `Tracker: plot` fallback, or the answers already carry `plot`.
Where it is non-empty, ask it as it stands:

> Who owns sprints in this repository, Plot or `github-issues`?

**The default follows the tracker's concept of a sprint, and it is a
proposal, not a write.** Show `Plot` as the default for a tracker with no
sprint concept, such as `github-issues`. Show no default for a tracker that
has sprints, such as `jira` or `linear`. On "Plot", put `"sprintOwner":
"plot"` in the answers file. On any other answer, put `""`: the command writes
no key, and `/plot-sprint` refuses as it does without the question, which is
the outcome of that answer. Never write `Sprint owner` with any value other
than `plot`.

**The branch-name proposal already answers it.** On Bitbucket with a Jira key
in branch names, the confirmed pair carries `"sprintOwner": "plot"`, and
`sprintOwnerQuestion` is `""`. Do not ask a second time.

> **Unattended (`PLOT_UNATTENDED=1`):** do not ask, and do not default to
> `plot`. Put `""` in `sprintOwner`; the command writes no key, and its
> `unasked` list carries the line to print:
>
> `PLOT-UNASKED: Who owns sprints, Plot or <tracker>? — default — wrote no Sprint owner; /plot-sprint refuses until Sprint owner: plot is added`

#### The default branch

**Where the host and this clone disagree about the default branch, propose
`Main branch` — and where they agree, say nothing.** Agreement is every healthy
repository, so a line here on every adoption would be noise; a *disagreement* is
the failure this proposal exists for.

Read `defaultBranch` from the proposal, which answers one of three states. **Do
not compare the probe's two fields here** — `proposeDefaultBranch` in
`packages/domain/src/rules/stack.ts` owns that comparison, and a string
comparison written into this file is a second answer to a question the rule
already settles.

- `differs` — say both values and propose the key:

  > The host's default branch is `develop`; this clone's `origin/HEAD` says
  > `main` → propose `Main branch: develop`. Your clone's cache is stale:
  > `git remote set-head origin -a` refreshes it.

  **Both values, never the winner alone.** The host owns the fact and
  `origin/HEAD` is a clone-time cache of it, so the host's answer is the one to
  write — but an operator told only *use `develop`* cannot tell a moved default
  from a tool that misread their repository.

  **Name the repair and do not run it.** `git remote set-head` rewrites the
  operator's own clone, which is theirs to do.

  Why it matters, and it is the reported failure: with no key the board reads
  plans from `origin/main`, which on such a clone showed one untitled group,
  `develop` listed as a branch, and two of three plans missing.

- `agree` — print nothing. There is no question and no gap.

- `unverified` — the host was **not asked**: no `git_host`, no adapter, or a
  lookup that failed. Propose no key, and say so once:

  > The host's default branch went unverified; this clone's `origin/HEAD` says
  > `main`, which is what the board will read.

  **Silence here would read as confirmation**, which is the direction
  `plot-board-probe.sh` already refuses for auth: *report that we cannot tell,
  never that it is fine.*

**A repository that already carries `Main branch` gets no proposal.** An
existing key is the operator's decision, and adoption refuses an adopted
repository outright.

> **Unattended (`PLOT_UNATTENDED=1`):** propose nothing and write no key. A
> default branch is a fact about a shared repository, and a `Main branch` key
> written with nobody present changes where every later command looks for plans:
> `PLOT-UNASKED: Which branch is the default — the host says develop, this clone says main? — refused — no Main branch key written; run 'git remote set-head origin -a' to refresh the clone, or add the key`

#### The bb CLI

**Show the `bbCli` reading from the `plot-propose-stack.mjs` answer, and act on its `state`.** On Bitbucket, `plot-host.sh` reaches the host through Quatico's `bb`, and a wrong or missing `bb` otherwise fails only at the first host call of a later command. `proposeBbCli` (`packages/domain/src/rules/stack.ts`) decides the state. Read `state` and branch on it; never judge the version line in this skill, because a prose test would be a third copy of `bbLineIsOther` and `bb_identity_check`.

**`bbCli` is `null` off Bitbucket.** Then the proposal block carries no `bb` line and this subsection asks nothing.

- `quatico` — print one line with `version` in the proposal block, and ask nothing:

  > `bb` 1.12.0 (Quatico's) answers on PATH.

- `absent` with `brew: true` — say that no `bb` answered, and ask before you install:

  > No `bb` answered on PATH, and `plot-host.sh` needs Quatico's `bb`. Run `brew install quatico-solutions/tap/quatico-bb`?

  On a yes, run `install` exactly as the proposal carries it, and read its exit code. On a no, or a non-zero exit, name the command and continue: the gap line that `composeAdoption` writes already names it.

- `other` with `brew: true` — print `line`, say that it is not Quatico's `bb`, and ask the same question. On a yes, run `install` exactly as the proposal carries it, and read its exit code.

- `absent` or `other` with `brew: false` — no Homebrew answered, so name the formula `quatico-bb` and the tap `quatico-solutions/tap`, and run nothing:

  > No `brew` on PATH. Install Homebrew, then install the formula `quatico-bb` from the tap `quatico-solutions/tap`.

- `shadowed` — name `first` and `others`, and run nothing. An install does not fix a shadow, because the Homebrew `bb` is already installed. The operator reorders `PATH` or removes the file at `first`:

  > `bb` at `~/.local/bin/bb` shadows the Homebrew `bb` at `/opt/homebrew/bin/bb` on PATH. Remove it, or put `$(brew --prefix)/bin` first.

**Never run `install` without a yes.** An install changes the operator's machine, which is theirs to decide.

**No version is too old.** Report the version and refuse nothing: `plot-host.sh` keeps no floor, and a floor here would refuse a `bb` that every later host call accepts.

> **Unattended (`PLOT_UNATTENDED=1`):** ask nothing and install nothing. Print the reading in the proposal block, and print this line for an `absent` or `other` state with `brew: true`:
> `PLOT-UNASKED: Install Quatico's bb with brew install quatico-solutions/tap/quatico-bb? — refused — an install changes the operator's machine; nothing installed, run the command to add it`

#### The state branch

**Where the default branch restricts pushes or requires a merge check, propose `State branch: plot/state` — and where it holds neither, say nothing.** The lifecycle writes (`State:` lines, claims, briefs) push at the default branch unless a `State branch` key names another ref. A protected default branch refuses those pushes; a state branch is the ref they can go to. Ask the host, and let the rule judge:

```
node ../plot/scripts/board/plot-state-branch.mjs --default <default branch> [--key <State branch value>]
```

Pass `--key` only where the Plot Config already carries one. **Do not read a restriction word yourself** — `proposeStateBranch` in `packages/domain/src/rules/state-branch.ts` owns the judgement, and a word list written into this file is a second answer to a question the rule settles. The output is one JSON object, and `state` is one of five:

- `restricted` — say what the host reported and propose the key:

  > The default branch `main` is protected (`protected`) → propose `State branch: plot/state`, so lifecycle writes go to a ref the restriction does not cover. Then offer the delete restriction below.

- `unrestricted` — print nothing. There is no question and no gap.

- `unverified` — the host was **not asked or did not answer**: a 403, no adapter, or an empty answer. Propose no key, and say so once:

  > The host's branch restrictions went unverified; no `State branch` key is proposed.

  **Silence here would read as "unrestricted"**, which is the direction this command refuses everywhere: *report that we cannot tell, never that it is fine.*

- `declared` — the key is already set, so there is no proposal. Where `warning` is not null, the value names a ref outside `refs/heads/`: say what `warning.givesUp` lists and recommend `warning.recommended`. Where `offerDelete` is true, make the delete offer below.

- `invalid` — the key is not a usable ref name: print `reason` and propose nothing.

**The delete-restriction offer is an offer and never an action.** Name the host's own setting — on GitHub, a branch protection or ruleset for `plot/state` that leaves *Allow deletions* off; on Bitbucket, a branch restriction of kind `delete` on `plot/state` — and say that a person adds it in the host's settings. This command runs no write against the host and adds no restriction.

**`plot/` is never added to `Branch prefixes`.** The state branch is not a work branch, and a prefix entry would make Plot list it as one.

**A repository with no restriction and no key runs exactly as before.**

> **Unattended (`PLOT_UNATTENDED=1`):** propose nothing, write no key and run no question tool. A state branch changes where every later lifecycle write lands:
> `PLOT-UNASKED: Which branch takes lifecycle writes — the default branch is protected? — refused — no State branch key written; add 'State branch: plot/state' to Plot Config to route them to plot/state`

#### The CI system

**`ci_signals` proposes `CI:`, with its evidence — and `proposeCi` decides
which.** The probe reports which signals it found; the domain turns them into
one of three answers, and adoption reads `ci` from the proposal rather than
re-deriving it:

| `ci.answer` | Proposal | Evidence to print |
|---|---|---|
| `propose`, `proposed: 'jenkins'` | `CI: jenkins` | a `Jenkinsfile` |
| `propose`, `proposed: 'github-actions'` | `CI: github-actions` | `.github/workflows/` |
| `ask` | **ask**, naming every string in `ci.found` | both were found |
| `silent` | write no key | no CI evidence in the tree |

**One signal proposes, two signals ask, and the rule holds it.** Where both
signals are present, do **not** tie-break on the git host — a team on GitHub
running Jenkins is common, and a silently wrong `CI:` sends every build-status
lookup to the wrong system:

> Found a `Jenkinsfile` and `.github/workflows/`. Which runs your PRs?

**A question carries no proposed word.** An `ask` has no `proposed` field, so
there is nothing to read past the question — which is why the rule is a value
rather than a `jenkins` beside an `uncertain: true`. The thresholds and this
rule both live in `packages/domain/src/rules/stack.ts` and must not be
recomputed here.

**`none` is a reading, not a key.** The rule answers `silent` where it found no
evidence, and adoption writes nothing rather than recording a `CI: none` the
repo never chose. Say what was read.

**It reads files and asks nothing about credentials.** Whether `jen`
authenticates is `/plot-board-setup`'s question, and it already asks it.

**An absent `ci_signals` writes no key and says so.** Where the probe reports no
`ci_signals` at all, `ci` is `null` — a fourth answer, and not the `silent` the
rule gives for a tree that shows neither signal. A probe that did not look
leaves adoption with nothing to propose — which is not the same as `none`. Say
the CI system was not read, and continue; every other step is independent of
it.

> **Unattended (`PLOT_UNATTENDED=1`):** a single signal still proposes; two
> signals refuse rather than guess, for the reason above.
> `PLOT-UNASKED: Which CI runs the PRs? — refused — both signals found, no CI key written`

#### The Jenkins instance

**Where `CI: jenkins` is proposed, propose `Jenkins instance` too.** Without
this key the connector refuses: `plot-host.sh:677` exits 3 naming three
repairs, which is right behaviour and not the outcome the goal describes — *a
teammate clones a repository, runs `/plot-init`, and sees real build status,
without being told which keys to set*. A green adoption and a blank board is the
failure this question prevents, so it belongs beside the `CI:` proposal rather
than in `/plot-board-setup`.

**Read `ciInstance.slug` and `ciInstance.ask`, never the probe's
`jenkins_host`.** The probe reports the host a self-describing doc names; the
rule decides what that proposes and what is left to ask. **The rule names no
vendor** — `packages/domain/src/rules/stack.ts` calls it a CI instance because a
connector belongs in `adapters/`, and CI's *"The domain names no vendor"* gate
refuses the other spelling. The probe is a shell script and says `jenkins_host`,
because grepping for a Jenkins hostname is exactly a vendor's business.

| `ciInstance.ask` | What to do |
|---|---|
| `path` | propose the slug with its evidence, ask the container path only |
| `both` | ask for the instance and the job, naming why |
| `none` | nothing to ask — the CI is not Jenkins, or is still undecided |

**The value is `<slug>/<job/path>`, and only the slug is measurable.** The
container path is a fact about the Jenkins job tree; reading it would need
credentials adoption does not have. That is the same split adoption already
makes for Jira, whose base URL is asked for the same reason.

**One question where the slug was found:**

> Found `jenkins.example.com` in your README. Which job
> builds this repository? (e.g. `quaweb/continuous-build`)

**Two where it was not — and this is the normal case, not the edge one.** A
`Jenkinsfile` says *Jenkins builds this* without saying *which Jenkins*, and
nothing requires a repository to link its pipeline:

> A `Jenkinsfile` says Jenkins builds this repository. Which instance, and
> which job?

**The fallback is a question, never a default.** There is no plausible instance
to invent — a slug is site-specific, and a wrong one produces `NOT reachable`,
which a reader cannot tell from a Jenkins that is down.

**An unanswered question writes what is left.** With a slug and no path, write
the slug alone: `plot-host.sh:566` treats a bare-host instance as *list at the
root scope*, so a half-answer degrades to a reading that is wrong but visible.
With neither, write no key and say so — a `Jenkins instance` invented to fill
the field is the silent misconfiguration `/plot-init` refuses everywhere else.

**Write it beside the `CI:` key:**

```markdown
- **CI:** jenkins
- **Jenkins instance:** jenkins.example.com/quaweb/continuous-build
```

> **Unattended (`PLOT_UNATTENDED=1`):** the *proposal* survives and the
> *question* does not, as for the tracker. A measured slug is written alone and
> the gap is named; an unmeasured one writes nothing.
> `PLOT-UNASKED: Which Jenkins job builds this? — default — proposed the slug from the README, job path unset; builds list at the root scope until it is added`
> `PLOT-UNASKED: Which Jenkins instance, and which job? — refused — a Jenkinsfile was found and no doc names an instance; no key written, the connector will refuse at the first build lookup`

#### The plan source

**Propose no `Plan source` key from the probe.** The key names a local clone of a separate planning repository, and only a person knows that such a repository exists and where its clone lives. Write it only where the person names one:

```markdown
- **Plan source:** ~/work/acme-plans
```

The path is absolute, starts with `~/`, or is relative to this repository's root. With the key, Plot fetches the clone's default branch and reads plans at the clone's `origin/<default>`, through the clone's own `Plan directory`, indexes and `Branch prefixes`. It never reads the clone's working tree. A slice line is started here only where its `owner/repo:` prefix or an `owner/repo#N` arrow names this repository. A line that names no repository belongs to the planning repository and is never started here.

The board reads no plans and names the reason where the clone does not answer: a missing path, a clone with no origin, a failed fetch, a clone of this repository (`same-repository`), or an unfinished plan still in this repository's own plan directory (`two-homes`). Move or finish this repository's own plans before you add the key.

The slice's records land in the clone: the `Started:` record, the brief and the long `→ owner/repo#N` reference go into the plan file there and are pushed to the clone's default branch, or to its `State branch` where it declares one. Delivery stays an action of the planning repository: once every slice has merged, the delivery changes the `State:` line in the clone. This repository's board lists the plan source's plans, and each card names the planning repository. The refusals and the native rule are in the hub skill's [Plans from a planning repository](../plot/SKILL.md#plans-from-a-planning-repository).

Three cases stay out: a plan source on another machine or reached only through the host API, two plan sources in one repository, and a repository that holds its own unfinished plans and a plan source at once (`two-homes`).

Do not ask about anything the probe answered confidently. A user who is asked
to confirm their own git host learns that the tool is not paying attention.

> **Unattended (`PLOT_UNATTENDED=1`):** stop, and create nothing. Adoption is
> the one command whose entire output is a set of answers a team has to live
> with — and the Definition of Done question above says it is *always* worth
> asking, because the probe finds candidate scripts but cannot see which one
> gates a merge. Print the proposal in full so a person can accept it in one
> pass, and write no files.
> `PLOT-UNASKED: Confirm the proposed Plot Config (Definition of Done, ticket scheme, what stays canonical)? — stopped — proposal printed; no files created`
>
> **The tracker and CI disclosures above are part of what that stop prints**,
> not a second stop. The proposal a person accepts must carry its own gaps, so
> a `Tracker: jira` with no base URL and a refused `CI:` are named in the block
> rather than discovered when an issue operation answers `unaskable`.

### 3. Write the config and skeleton

**Do not write `## Plot Config` by hand.** Put the answers in a file and call
the command that owns the write:

```bash
cat > /tmp/plot-answers.json <<'JSON'
{
  "hub": "",
  "definitionOfDone": ["test", "lint", "typecheck"],
  "tracker": "jira",
  "trackerUrl": "https://acme.atlassian.net",
  "sprintOwner": "",
  "ticketPrefixes": ["QUACDS", "QUAWEB"],
  "ci": "",
  "worktreeRoot": "",
  "mainBranch": "",
  "boardSession": false
}
JSON

../plot/scripts/plot-write-config.sh --answers /tmp/plot-answers.json
```

**Every field is what step 2 confirmed, and `""` means *nobody answered*.** An
empty `hub` lets the command read the probe's own list — one doc is not a
question; two are, and it refuses. An empty `worktreeRoot` writes no key and no worktree-root ignore line: it is the answer where step 2 read no signal for several agents. An empty `definitionOfDone` is **not** an
empty Definition: it is the unanswered question, and the command refuses. An
empty `ticketPrefixes` is a **declined** proposal and refuses nothing: no
`Ticket prefixes` key is written and the inbox stays instance-wide. `sprintOwner` writes a `Sprint owner: plot` key only beside an external tracker, and only where its value is `plot`: from the branch-name proposal or from the *Who owns sprints* answer in step 2. Any other value writes no key.

**An empty `mainBranch` is a declined proposal too, and it is the normal case.**
The key is written only from a confirmed answer: where the two readings agree
there was nothing to confirm, and where they disagree the operator may
legitimately refresh their clone instead. `composeAdoption` reports the
disagreement it did not write rather than writing it — adoption is the one
command that writes into a repository Plot does not own.

**IT ASKS `composeAdoption` AND STOPS ON ITS ANSWER.** The keys, their order,
their values and whether the write may happen at all are the rule's
(`packages/domain/src/rules/adoption.ts`), and the proposals inside them are
`proposeStack`'s. **This step composed that section as prose until 2026-09-09**
— an agent copied a markdown block and filled it in, so there was no
invocation to check and no rule that could fire. Adoption is the one command
that writes into a repository Plot does not own, which makes a wrong write the
most expensive one Plot performs.

**Read what it printed and say it.** The JSON on stdout carries the keys that
landed, the `.gitignore` entries (`ignoreLines`) and the text appended for them
(`ignoreAppend`, empty where the file held every line), and a `gaps` list — a `Tracker:` with no base
URL, a `CI:` refused because both signals were found. Those are what the
adopted repository has to announce; report each one.

**Four refusals, each naming what would end it:**

| refusal | what it means | what ends it |
|---|---|---|
| `already-adopted` | a hub doc carries a `## Plot Config` | edit that section; adoption is done |
| `hub-ambiguous` | `CLAUDE.md` and `AGENTS.md` both exist | put the choice in `hub` |
| `answer-missing` | the Definition of Done is unanswered | put the gates in `definitionOfDone` |
| unreadable input | the answers file is not JSON | it names the file and the parse error |

A refusal writes nothing at all — not the section, not the `.gitignore` lines.
`--dry-run` prints both, the `.gitignore` text under `--- would append to
.gitignore:`, without writing either.

**The posture keys are still yours to add** (`Plan PRs`, `Implementation
home`, `Hosts plans`), and only where the answers are not the default: an
adopting repo should not start with a wall of settings it never chose. The
command writes the keys the rule decides and no others, so these are a
deliberate second edit rather than a gap.

**The `.gitignore` line comes with the `Worktree root`** and the command writes
it — the half of that decision that cannot be skipped. The runtime-state lines
(`.plot/state/`, `.plot/logs/`, `.plot/agents/`) come with every adoption,
with or without a root. It appends and never
rewrites, skips a line already there, ends a last line that has no newline
before it appends, and writes no root line at all for an absolute
root, which lies outside the repository and needs no rule.

**THIS IS A FILE ADOPTION HAS NEVER TOUCHED**, and it is worth pausing on.
Everything else in this step lands in Plot's own territory — a config section,
`docs/plans/`, `.plot/`. `.gitignore` is read by every tool the team uses, so
it is written only on the confirmation step 2 already took, and only appended
to.

**Do not print it for the user to paste.** A configured root with no ignore
rule turns every desk into untracked files in `git status`, and the
operator's next `git add -A` stages a whole checkout. Leaving the line to a
human is the most likely way to arrive at that.

**The desk's own exclusion is separate and is not written here.**
A desk's marker belongs in `.git/info/exclude` inside that desk,
because a rule living in branch content is invisible to a worktree cut from an
older branch. That one is per-clone and belongs to the desk; this line is the
repository's.

**Skeleton**, each empty index anchored with `.gitkeep` (git does not track
empty directories, so they vanish on clone otherwise):

```bash
mkdir -p docs/plans/active docs/plans/delivered
touch docs/plans/active/.gitkeep docs/plans/delivered/.gitkeep
```

**Plan template** at `.plot/templates/plan.md`, copied from
`skills/plot/templates/plan.md` and adapted: the Definition of Done from step
2, and the repo's own content language if `language.language` says so. A
`null` there means there was no hub doc to sample, which is not the same
reading as English — leave the template's wording alone.

**Copy the template only where `.plot/templates/plan.md` is absent, and adapt only a copy made in this run.** An existing template is the repository's own file: leave it as it is. An edit to it would also put it in the `left` list of step 5's commit rather than in the commit.

**The agent commands are asked once, and written only on a yes.** The board's Create plan runs `/plot-idea` through `Idea command`, Start work runs `/plot-implement <slug>` through `Implement command`, Create story reads `Story command`, and Interrogate reads `Interrogate command`. With no key, each button refuses and names the key. `Brief command`, `Verify command` and `Design command` are read by an installed extension. Ask the person once, before the write, for all seven: *May the board start a Claude Code session?* The default is no. Run the command with `--dry-run` first and show the person the values it would write:

```
- **Idea command:** PLOT_UNATTENDED=1 claude -p --model sonnet ${PLOT_AGENT_SETTINGS:+--settings "$PLOT_AGENT_SETTINGS"} --permission-mode acceptEdits
- **Implement command:** PLOT_UNATTENDED=1 claude -p --model opus ${PLOT_AGENT_SETTINGS:+--settings "$PLOT_AGENT_SETTINGS"} --permission-mode acceptEdits
- **Story command:** PLOT_UNATTENDED=1 claude -p --model sonnet ${PLOT_AGENT_SETTINGS:+--settings "$PLOT_AGENT_SETTINGS"} --permission-mode acceptEdits
- **Interrogate command:** PLOT_UNATTENDED=1 claude -p --model sonnet ${PLOT_AGENT_SETTINGS:+--settings "$PLOT_AGENT_SETTINGS"} --permission-mode acceptEdits
- **Agent settings:** .plot/agent-settings.json
<!-- The keys below are read by an installed extension -->
- **Brief command:** PLOT_UNATTENDED=1 claude -p --model sonnet ${PLOT_AGENT_SETTINGS:+--settings "$PLOT_AGENT_SETTINGS"} --permission-mode acceptEdits
- **Verify command:** PLOT_UNATTENDED=1 claude -p --model opus ${PLOT_AGENT_SETTINGS:+--settings "$PLOT_AGENT_SETTINGS"} --permission-mode acceptEdits
- **Design command:** PLOT_UNATTENDED=1 claude -p --model sonnet ${PLOT_AGENT_SETTINGS:+--settings "$PLOT_AGENT_SETTINGS"} --permission-mode acceptEdits
```

On a yes, put `"boardSession": true` in the answers file. The command then writes the eight keys and creates `.plot/agent-settings.json`. All seven commands share that file. At its start, the board reads `Agent settings`, resolves a relative path against the repository root, and sets `PLOT_AGENT_SETTINGS` to the absolute path when the file exists; each command passes it to `--settings`. Where the file is missing, the board logs a warning that names the path, and the sessions start without `--settings`. On a no, put `false`: the command writes none of the eight keys and no file, and every button keeps its refusal.

**The settings file allows what the four sessions run, and denies the destructive calls where a command runs them.** Its `permissions.allow` list names the `git` subcommands that `/plot-idea` and `/plot-implement` run (`status`, `diff`, `log`, `show`, `cat-file`, `ls-tree`, `ls-remote`, `rev-parse`, `merge-base`, `fetch`, `checkout`, `switch`, `worktree add`, `worktree list`, `worktree remove`, `add`, `commit`, `push`, and the reads of `git config`), the reads `gh pr view` and `gh issue view`, and each shipped script call that `/plot-idea`, `/plot-implement`, `story-tracking`, `challenge-the-plan` and the skills they link make, by script and subcommand: `plot-host.sh backend`, `default-branch`, `pr-list`, `pr-merged` and `pr-create`, `plot-config.sh get`, `plot-ask.mjs spike` and `shape-drift`, `plot-panel.mjs check` and `reconcile`, and the other scripts those skills call. Each script rule starts with the absolute path of the scripts directory of the install that wrote it, and no allow rule starts with a wildcard, so a command that only ends with a script call matches none. Its `permissions.deny` list refuses a forced or deleting `git push`, `git reset --hard`, a discarding checkout or switch, a forced `git worktree remove`, `git branch -d` and `-D`, every `gh repo` and `gh api` call, and every `gh` delete. It also refuses every script that merges, closes, holds, delivers, releases, deletes a ref or books a state where a command runs it: `plot-host.sh pr-merge` and `pr-close`, `plot-ask.mjs merge`, `release-approve`, `release-finish`, `pr-hold` and `pr-hold-lift`, and the deliver, approve, release and state scripts and bundles. A deny rule matches the script by an absolute path, by a dot-relative path (`./`, `../`), by bare name, or behind `bash`, `sh` or `node`, with or without arguments. A command that only names the script as an argument, such as `git add <dir>/plot-deliver.sh` or `git commit -m "fix plot-host.sh pr-merge quoting"`, matches no deny rule. No deny rule refuses a script run by a relative path with no leading dot (`<dir>/plot-deliver.sh`), behind an environment or variable prefix (`FOO=1 …`, `$DIR/…`), through `env`, `exec`, `xargs`, `eval` or `$(…)`, or by another interpreter. The allow list names none of these calls, so the written settings alone stop the session on them; under a broader allow rule from another settings file, such as `Bash(*)` or `Bash(<dir>/*)`, such a call runs. A deny rule wins over an allow rule. A Create plan session reads issue text that anyone can write on a public repository, so the list grants no command that destroys work or merges it. A `claude -p` session has no person to answer a permission prompt, so a command outside the list stops the session.

**The permission mode is `acceptEdits`, never `bypassPermissions`.** `bypassPermissions` lets a session that a button started run any command, with no list to refuse from. Plot ships no harness-neutral command, so the values name `claude`. A person on another harness answers no and declares their own keys in `## Plot Config`.

**A file Plot wrote carries a marker, and only such a file is rewritten.** The file has `"env": { "PLOT_AGENT_SETTINGS_WRITER": "plot" }`, which a session sees as an environment variable. The command reads the existing file. A file that holds exactly what this install writes stays as it is, and the command says nothing. A file with the marker that differs, written by another install path or another version, is rewritten for this install. A file without the marker is a person's and is kept, as is a file that does not parse as JSON; the command names it in `gaps`, and you report that line. To keep your own edits in a file Plot wrote, remove the marker. The file also records the scripts directory it was written for, as `PLOT_AGENT_SETTINGS_INSTALL` under `env`. Only `/plot-init` writes or rewrites the file; the board and `plot-ask.mjs` read it and never change it. Where the recorded directory no longer exists, for example after a plugin update, the board disables Create plan, Start work, Create story and Interrogate with the reason *agent settings point to an install that no longer exists — run /plot-init again*. Run `/plot-init` again to rewrite the file for the current install. A file without the marker is used as it is. The rules name a path on this machine: where `.plot/agent-settings.json` is committed, run `/plot-init` on each machine that starts sessions. The JSON's `created` list names the files this run wrote.

**Unattended, skip the question.** Put `false` in the answers file. The command writes none of the keys and no file, and its `unasked` list carries the line to print:

> `PLOT-UNASKED: May the board start a Claude Code session? — refused — a session runs commands on the operator's machine; no Idea, Implement, Story, Interrogate, Brief, Verify or Design command written, declare them in ## Plot Config`

**The `People` entry names the person adopting**, so the first approval in the repository names its reviewer. The command reads it and the answers file carries nothing for it: the handle is the host login (`plot-host.sh account`, through the host port) and the spelling is `git config user.name`. The entry is `<handle> = <Name>`, the format `plot-config.sh` documents.

**A login that does not read writes no entry.** `composeAdoption` then puts the reason in `gaps` and an unasked line in `unasked`; print each `unasked` line as it stands:

> `PLOT-UNASKED: Which host login and name identify you? — refused — <reason>; no People entry written, add '<handle> = <Name>' to ## Plot Config`

Never invent a handle: approve accepts a `People` handle as `--who`, so an invented one names a person who never approved. On Bitbucket, `plot-host.sh account` has no answer without an API request, so the gap is the normal result there; the person adds the entry by hand.

**Init writes no runtime.** It writes no `Worker command` key, no `.plot/worker-prompt.sh` and no role definitions under `.claude/agents/`. A single developer and one agent use none of them. `plot-install-prompt.sh` and `plot-adopt.mjs roles` stay in the scripts directory for a repository that adds a fleet later; init does not call them.

Sprints and stories are **not** created by default. They are optional lenses;
create them when asked.

### 4. Offer extensions — only what the repo shows it needs

Each is gated on a detected signal. **Offer nothing the probe did not
justify**, and say what triggered the offer:

| Signal | Offer | Why |
|---|---|---|
| `git_host: bitbucket` | A `bb`-not-`gh` note in the hub | Plot's host adapter handles both, but agents reach for `gh` by habit |
| `existing_systems` non-empty | A `docs/plans/README.md` recording what stays frozen and what is canonical now | Several planning systems without a written boundary is where drift starts |
| `commitStyle.style` proposed | Record it in the Plot Config, with its count | A reviewer agent aligned to the wrong notation flags correct commits |
| `has_settings: false` and Plot is used as a plugin | The `.claude/settings.json` block enabling the plugin | Merge into an existing file, never overwrite |
| Repo has `docs/stories/` | Note that `story-tracking` pairs with it | It is a companion, not a spoke — it works standalone |
| Repo has `docs/sessionlogs/` (or a session-wrap tool is in use) | A `## Session Wrap Up` section in the hub | Session-scoped tools write the log; Plot only supplies the plot-shaped facts |
| Repo dispatches agents (a `Worktree root` key, a worktree besides the main checkout in `git worktree list`, or `.plot/agents/`) — the signals step 2 read, not a key this adoption just wrote | The `post-commit` commit record | Several writers to one plan estate is where a commit silently reverts a file it never edited; the record is what makes the next one diagnosable |
| **Plot is being adopted at all** | **Plot's gates as `PreToolUse` hooks** | `hooks/hooks.json` is `${CLAUDE_PLUGIN_ROOT}`-relative, so any install that is not the plugin gets no gates and nothing says so |

**The commit record**, when offered, is installed by the script and never by
hand:

```bash
../plot/scripts/plot-install-commit-record.sh
```

**It is a `post-commit` hook, so it can never block or slow a commit**, and it
is silent on ordinary work: it writes only when a commit sets a file to content
that path already held. That is the signature of a defect measured three times
on this estate — a commit reverting a plan annotation its author never looked
at — whose cause is still unknown after three explanations were proposed and
disproved. The record exists so the next occurrence arrives with evidence
rather than a reconstruction.

**Ask before installing, and say why it is a question.** A git hook is a change
to every contributor's machine, and git deliberately ships none on clone. An
existing `post-commit` is reported and never touched — show the one line to add
and let the operator decide.

> **Unattended (`PLOT_UNATTENDED=1`):** a git hook changes the operator's
> machine, so it is NOT installed without an answer.
> `PLOT-UNASKED: Install the post-commit commit record? — refused — a git hook is a change to every contributor's machine; run plot-install-commit-record.sh from the scripts directory you resolved to add it`

**The gates**, when offered, are installed by the script and never by hand:

```bash
../plot/scripts/plot-install-hooks.sh --check   # ask first; writes nothing
../plot/scripts/plot-install-hooks.sh           # then install
../plot/scripts/plot-install-hooks.sh --verify  # then prove it fires
```

**Offered on every adoption, because the signal is the adoption.** Unlike the
commit record, whose value depends on a measured defect, the gates protect the
lifecycle this command is installing. `hooks/hooks.json` ships with the plugin
and every path in it is `${CLAUDE_PLUGIN_ROOT}`-relative — a repository that
vendors the skills, or clones the repo, gets **no gates at all**. A missing
gate does not error; it permits, and the first evidence is a plan whose phase
disagrees with its record.

**State what they refuse, plainly, and let the operator decline.** A repository
without gates works. Being told it has none is the deliverable:

- `plot-phase-gate.sh` blocks an implementation commit while the governing plan
  is Draft. Plan-only commits pass, and it fails open.
- `plot-state-gate.sh` blocks a commit that **changes** a `State:` line in a
  plan or sprint file unless the script that owns that write made it, proved by
  a receipt no editor can forge.
- Whatever else `hooks/hooks.json` registers — the set is read from that file,
  never hardcoded, so a gate added later is installed by the same command.

**It writes a repository-relative gate only for vendored skills.** Each entry it
writes names `"$CLAUDE_PROJECT_DIR"/skills/plot/scripts/<gate>`, so it writes
one only where that script exists in the repository. A plugin install takes its
gates from the plugin's own `hooks/hooks.json`: there `--check` and the install
report `present`, write nothing, name `/plugin install` and the vendoring path,
and exit 3. Report that line and continue.

**It never overwrites.** A repository may run its own `PreToolUse` hooks for
its own reasons, and the script cannot tell an important one from an abandoned
one. It reports `present`, names the entries to add, keeps the rest, exits 3.

**A gate already registered by the plugin reports `current` and is not added
again**, and that is correctness rather than tidiness: the state gate spends
its receipt when it clears, so two registrations mean the second reader finds
it spent and refuses a write that was properly owned.

**If `.claude/settings.json` cannot be written, print the block and continue.**
An unwritable settings file already costs slash-command convenience and nothing
more — never fail the whole adoption on one blocked step.

**The written file is not the evidence — the block is.** `--verify` builds a
guarded condition in a scratch repository and requires the refusal. Report what
it says, per gate.

`plot-state-gate.sh` shipped registered in `hooks/hooks.json` and no plugin
release ever carried it, so the gate documented as closing four measured hand
edits had never enforced anything on any machine. Nobody noticed, because a
missing gate does not error — it permits. A step that writes a file and reports
success reproduces that exactly.

**`unverified` is never `installed`.** Measured: `plot-state-gate.sh` exits 0
with empty stderr both when it was never invoked and when it failed open, so
"the commit worked" cannot tell an installed gate from an absent one. Only the
refusal is evidence. A gate reported `unprobed` — `plot-phase-gate.sh` needs a
remote a scratch repo has no way to supply — went unproved, and saying so is
the honest answer rather than a gap. A gate reported `missing` is registered at
a script that does not exist, so nothing runs it: report the path the line
names, which is the entry to remove or the place to vendor the skills.

**A failed verification does not fail the adoption**, the same rule as the line
above: report `unverified`, name the gate and the reason, and continue. A
repository with unproved gates works; being told is the deliverable.


> **Unattended (`PLOT_UNATTENDED=1`):** a hook changes how the operator's own
> tool behaves, so it is NOT installed without an answer. `--verify` asks
> nothing and writes nothing, so it still runs where the gates were already
> installed, and reports `unverified` where they were not — which is the true
> answer for a repository that just declined them.
> `PLOT-UNASKED: Install Plot's gates as PreToolUse hooks? — refused — a hook changes the operator's own tool; run plot-install-hooks.sh from the scripts directory you resolved to add them`


**The `## Session Wrap Up` section**, when offered, tells whatever writes
session logs which Plot facts belong in one:

```markdown
## Session Wrap Up

When writing a session log, include the Plot context for this session:

    <plot-scripts>/plot-context.sh

It reports the governing plan (if the current branch belongs to one), its
phase, its slice (the `wave` key), and its PRs — as JSON. An empty `plan_slug` means the branch
belongs to no plan; say that rather than guessing, since a durable log
attributed to the wrong plan outlives the session that mis-attributed it.

Record decisions and their **rejected alternatives** in the log, not in the
plan: a plan is frozen on approval and says what will be built, while a log
stays amendable and says why it was built that way.
```

Write the absolute path of `plot-context.sh`, as you resolved it, in place of
`<plot-scripts>`: the section lands in the adopting repository, where a path
relative to this skill means nothing.

Plot deliberately does **not** write session logs. Tools scoped to a session
(such as a wrap-up skill) reconstruct compacted history, classify session
types, and guard against parallel sessions — none of which a plan-shaped tool
can know. Supplying facts to a better-placed writer beats competing with it.

**On writing `.claude/settings.json`:** if it exists, merge and preserve every
key. If it is malformed or unwritable, **print the block and ask the user to
add it — then continue.** A blocked settings file costs slash-command
convenience, nothing else; the whole lifecycle works with plain git.

### 5. Verify and summarise

```bash
../plot/scripts/plot-config.sh get "Plan directory" "docs/plans/"
```

It should echo the configured value — that proves the config parses, which is
the one thing worth checking mechanically.

**Commit what init wrote.** `plot-write-config.sh` stored a snapshot of `git status` and a content hash per listed path in `.plot/state/adoption.json` before its first write. The commit takes the difference from that snapshot, so it holds every path that steps 3 and 4 wrote, whoever wrote it, and no writer has to name its paths. First run the dry run:

```bash
node ../plot/scripts/board/plot-adopt.mjs commit --dry-run
```

It prints one JSON line, `{committed, branch, left, listId}`, and commits nothing:

- `committed` holds each path that is new or changed now and that the snapshot did not list.
- `left` holds each path that was already dirty before the snapshot and whose content changed after it, with the reason `dirty-before`: for example the person's own uncommitted edit in `CLAUDE.md` that the config section was appended to, or an edited `.claude/settings.json` that step 4 merged into. Such a file holds the person's work and Plot's work together, so the commit leaves it out.
- A path that was dirty before the snapshot and did not change after it is in neither list, and the summary does not name it. An ignored path is in neither list.

**On a refusal, ask no question.** The dry run applies the commit's refusals and exits 1 with `{reason, detail, …}`: `unattended`, `no-record` (no snapshot, for example after a refused write), `head-moved` (a commit was made after the snapshot), and `nothing-to-commit` (no path to commit, also where every changed path is in `left`). Name the refusal in the summary, name each `left` path with `git add <path> && git commit`, and continue to step 6.

**Otherwise ask once**, with yes as the default, and show the `committed` list:

> Commit these files Plot wrote?

On a yes, run the commit with the dry run's `listId`. The subject is `chore: adopt Plot` where step 2 found conventional commits, otherwise `Adopt Plot`:

```bash
node ../plot/scripts/board/plot-adopt.mjs commit --expect <listId> --subject "chore: adopt Plot"
```

It stages the `committed` paths and runs `git commit -- <paths>`, so a change the person staged on another path stays staged and out of the commit. It prints `{committed, sha, branch, left, listId}`. Name the branch and the commit in the summary. **Nothing is pushed:** the default branch can be protected, and the push is the person's, by a PR or otherwise.

Where the commit refuses, nothing is committed and every file stays where it is:

- `list-changed`: a path changed after the dry run, for example a file saved while the question was open. The refusal prints the current `committed` list. Compare it with the dry run's list and name each path that differs.
- `commit-failed`: `git commit` exited non-zero, for example where a commit hook refused the subject. `detail` holds git's first error line. Report it.
- `head-moved` and `nothing-to-commit`, as above.

On a no, commit nothing, and name each `committed` path with the one command that commits them: `git add <paths> && git commit`.

In every case, the summary names each `left` path with `git add <path> && git commit`.

> **Unattended (`PLOT_UNATTENDED=1`):** step 2 already stopped before any write, so init does not reach this question. The command itself refuses `unattended` before it reads anything.

Then orient (Principle 11): what exists now, what falls out next, and why.

> Plot is set up. `docs/plans/` is empty and that is the normal starting
> state. `/plot-idea <slug>: <title>` writes the first plan; `/plot` tells
> you where things stand at any point.
>
> Deferred to you: <anything the user must add by hand>.

### 6. Offer the board

Ask once, after the verify, with yes as the default:

> Set up the board and start it now?

Then run the entry with the answer:

```bash
node ../plot/scripts/board/plot-board-offer.mjs --answer yes   # or --answer no
```

**Print what it prints, and read its exit code.** It performs `/plot-board-setup`'s steps and `/plot-board --start`, and decides nothing in this skill:

- **On yes** it runs `plot-board-probe.sh`, prints the artifact source, and names the git host's CLI where its sign-in failed (`Run \`gh auth login\``) or could not be read. It runs `plot-boardctl.sh --start`, which proves the start by fetching `/api/board`, and prints `Board: <url> (run <n> of 2)`. Exit 0. Where the port is held by a board that serves another checkout, the same attempt starts this checkout's board on another port: the port this checkout's recorded board already listens on, else a free port on 127.0.0.1. The entry never stops the other board, and it does not rewrite `Board port`. It then prints the line `Pass --port <N> to /plot-board --status and --stop.`; report that line, because both commands read the key and the default and answer about the other board without it.
- **Where the board does not answer**, it retries the start once, because a cold first start can exceed the fetch bound. A start on another port is a second call of the same attempt, not a third attempt. A port held by a process that answers no `/api/board` keeps its refusal: whose process it is cannot be told. After the second failure it prints which run the report describes, the start's own output, what `plot-boardctl.sh --status` says, and `Retry: /plot-board --start`. Exit 1. A board that did not start does not fail the adoption: report the lines and continue.
- **On no** it prints the two commands and starts nothing:

  > Next, when you have work in flight:
  >   /plot-board --start   — the local board; <prerequisite>
  > /plot-board-setup adopts the board properly — it verifies that it serves.

  The prerequisite comes from the probe's `artifact_source`.

**The keys are already written.** `Git host` and `CI` are keys step 3 wrote, so the entry records none. `/plot-board-setup` stays the command for a later setup, and `/plot-board --start|--stop|--status` stay the commands for the process.

**Never run a login.** `gh auth login` and `bb auth login` open a browser tab. The entry names the command and runs none, and a failed sign-in never stops the board.

> **Unattended (`PLOT_UNATTENDED=1`):** ask nothing. The entry ignores the answer, starts nothing and prints:
> `PLOT-UNASKED: Set up the board and start it now? — refused — a running process is a change to the operator's machine; nothing started, run /plot-board-setup then /plot-board --start`

## Guardrails

- **Never move, rewrite, or delete existing files.** Adoption is additive.
  Existing planning systems get *described*, not migrated.
- **Never write `## Plot Config` by hand.** `plot-write-config.sh` owns that
  write and `composeAdoption` decides it. The section was skill prose until
  2026-09-09 — a markdown block an agent copied — so no rule could refuse an
  already-adopted repository, and nothing recorded which keys a repository was
  meant to get.
- **Never proceed past a refusal from that command.** Four are named and each
  says what would end it. A refusal is the end of the write, not advice: an
  `already-adopted` repository worked around by hand gets two `## Plot Config`
  sections, and `plot-config.sh` reads the first.
- **Never overwrite a hub doc.** The command appends the config section and
  preserves everything else verbatim.
- **Never fail the whole adoption on one blocked step.** Steps are largely
  independent: if a file cannot be written, say exactly what the user should
  add and where, then continue.
- **Never invent a Definition of Done.** The probe finds candidates; only a
  human knows which gate a merge.
- **Never commit the adoption without a yes, and never push it.** Step 5 asks once and commits only the paths the dry run showed. A `git add -A` commits the person's own edits with Plot's files.
- **Never start the board without a yes.** Step 6 asks once; unattended, the entry prints the step's unasked line and starts nothing.
- **Never invent a `People` handle.** A login that does not read writes no entry, and the gap is reported.
- **Never write an agent command without a yes, and never with `bypassPermissions`.** Step 3 asks once and the default is no; unattended, nothing is written and the unasked line is printed. `acceptEdits` with the allow and deny lists in `.plot/agent-settings.json` is the only mode init writes.
- **Never claim a detected value is certain.** Everything from the probe is a
  proposal.
- **Never propose `Tracker` or `CI` without the evidence behind it.** A bare
  `jira` teaches nothing and cannot be checked; `jira (QUACDS in 38 of 80
  subjects)` is confirmable in one read.
- **Never write `Tracker: none` from silence.** A `null` `ticket.prefix` is
  not evidence against a tracker — half of repositories carry no prefix. Ask,
  or leave the default.
- **Never recompute a threshold the rule owns.** *Two occurrences make a
  scheme* is `proposeTicket`'s, and a second copy in an agent's head is the
  defect this seam removed.
- **Never tie-break the CI system on the git host.** A team on GitHub running
  Jenkins is common, and a wrong `CI:` key sends every build-status lookup to
  the wrong system. Two signals ask.
- **Never guess the Jira base URL.** It is nowhere in git history. Ask for it,
  or — unattended — write the key without it and say the URL is missing.
- **Never adopt a Bitbucket repository onto the `Tracker: plot` fallback when
  `branchTicket.prefix` recurs.** Propose `Tracker: jira` with `Sprint owner:
  plot`, naming the branch-name evidence — the pair the exit-4 refusal names,
  offered before the refusal rather than after it. Never write `<base URL>` as
  a value.
- **Never write `Sprint owner` from a default.** Write `plot` only from a
  person's answer or the confirmed branch-name pair, and never write another
  value: the rule reads only `plot`. Unattended, write no key and print the
  `PLOT-UNASKED` line.
- **Never write the measured prefix as the whole of `Ticket prefixes`.** The
  probe reports the most frequent of the prefixes it counted, so a repository
  mapping to three Jira projects seeds one. Ask for the list; a one-element
  answer is written with its gap named.
- **Never write `Ticket prefixes` empty.** An empty key reads as *this
  repository has no projects* and changes nothing about the query. A decline
  writes no key — put an empty `ticketPrefixes` in the answers file.
- **Never install a git hook without an answer.** `post-commit` runs on every
  commit on the operator's machine, and git ships no hooks on clone for that
  reason. The record is offered; it is never a side effect of adoption.
- **Never write `.gitignore` without the confirmation from step 2**, and never
  rewrite it — append. Every tool the team uses reads that file.
- **Never write the `Worktree root` key without the matching ignore line**, or
  the other way round. They are one decision, `plot-write-config.sh` performs
  both, and a key on its own is what turns a desk into untracked work in the
  repository root.
- **Never move existing worktrees.** A repo with its own convention keeps it
  and the ignore line follows it; relocating is a person's job.
- **Never touch a desk's `.git/info/exclude`.** That rule is per-clone and belongs to the desk; adoption writes the repository's line only.

## Common Mistakes

| Mistake | Effect | Prevention |
|---------|--------|------------|
| Asking the user to confirm facts the probe read | Reads as inattentive; buries the questions that matter | Ask only what the probe could not answer |
| Creating `docs/sprints/` and `docs/stories/` by default | An adopting repo starts with empty directories nobody asked for | Both are optional; create on request |
| Migrating existing plans into `docs/plans/` | Destroys history and the user's own organisation | Describe what is frozen; move nothing |
| Overwriting `.claude/settings.json` | Silently drops the user's hooks and permissions | Merge, or ask and continue |
| Aborting when the settings file is unwritable | The whole adoption fails over the least important step | Print the block, continue |
| Adding every posture key to the config | A new adopter faces settings they never chose | Defaults stay implicit |
| Installing the `post-commit` record because adoption ran | A git hook changes every contributor's machine, and nothing in the probe asked for it | Offer it on the dispatch signal, and let the operator answer |
| Writing `Worktree root` and printing the ignore line to paste | Every desk becomes untracked work; the next `git add -A` stages a whole checkout | Adoption writes both, on one confirmation |
| Proposing a worktree root to a repo with no signal for several agents | A single person answers a question about desks, and gets a key and a `.gitignore` line the path never uses | Propose it only on a signal step 2 read; an empty `worktreeRoot` writes neither |
| Proposing `.worktrees` to a repo whose worktrees already live elsewhere | Adoption relocates a working arrangement nobody asked it to touch | Read `git worktree list` first; propose what is there |
| Rewriting `.gitignore` rather than appending | Silently drops rules the team depends on | Append a block; create the file only when absent |
| Writing an ignore line for an absolute worktree root | The line matches nothing — the desks are outside the repository | Say no rule is needed and write none |
| Printing the board URL from the start's exit code | The server exits 0 on a busy port, so a URL is printed for a board that never started | `plot-board-offer.mjs`; `plot-boardctl.sh --start` proves the start by fetching `/api/board` |
| Writing `.plot/worker-prompt.sh`, role files or `Worker command` at adoption | A single developer gets files for a fleet the one-person path does not run | Init writes none of them; `plot-install-prompt.sh` and `plot-adopt.mjs roles` stay for a later fleet |
| Writing an agent command with `bypassPermissions`, or with no settings file | A button starts a session that runs any command; or, under `acceptEdits` alone, the session stops at its first `git` call | Ask once; on a yes the command writes all seven commands, `acceptEdits`, and the allow and deny lists together |
| Leaving `Tracker` at the default when a prefix recurs | The team gets `trackerNone`, which answers `unaskable` on every issue operation and reads the same as having no tracker | Propose `Tracker: jira` from the measured prefix, with its count |
| Proposing `Tracker: jira` as a bare word | A reader cannot tell a measurement from a guess, so the whole proposal loses trust | Print the evidence: `jira (QUACDS in 38 of 80 subjects)` |
| Asking which tracker when the prefix already recurs | Interrogates the user about something the probe read | Propose from the signal; ask only for the base URL |
| Guessing the Jira base URL from the git remote | A wrong URL fails later saying nothing about adoption | Ask; unattended, write the key and name the gap |
| Adopting a Bitbucket repo onto the `Tracker: plot` fallback when its branch names carry a Jira key | `issue-list` exits 4 — the repository adopted Plot and never heard the remedy for a gap its own config created | Propose `Tracker: jira` with `Sprint owner: plot` from `branchTicket`; ask for the base URL |
| Adopting an external tracker without asking who owns sprints | `/plot-sprint` refuses later, and the person learns of the key from that refusal | Read `sprintOwnerQuestion` from `--dry-run` and ask it once |
| Writing `Sprint owner: plot` from the default, or unattended | A key a person did not choose keeps a second sprint board beside the tracker's | Write `plot` only from an answer; unattended, write no key |
| Writing `Tracker: jira <base URL>` literally | The parsers read `<base` as the URL, the missing-URL guard passes, and every Jira call fails against `<base/rest/...` | Write `Tracker: jira` with no URL and name the gap |
| Writing the measured prefix as the complete `Ticket prefixes` | The inbox shows one project's issues and hides the rest under a heading claiming nobody planned them | Ask for the whole list; a one-element answer carries the rule's gap |
| Writing `Ticket prefixes:` with nothing after it | Reads as *this repository has no projects* while behaving exactly like the absent key | Decline writes no key; an empty `ticketPrefixes` is the decline |
| Choosing a CI system when both signals are present | A wrong `CI:` key sends every build-status lookup to the wrong system | Ask, naming both; refuse the key unattended |
| Writing `CI: none` because the probe said `none` | Records a choice the repo never made | `none` is a reading; write no key and say what was read |
| Writing the `## Plot Config` block by hand | No rule can refuse an already-adopted repository, and nothing records which keys the repo was meant to get — the defect this step's own history is | `plot-write-config.sh --answers <file>`; the block is `composeAdoption`'s |
| Appending a second `## Plot Config` beside an existing one | Every key has two answers and `plot-config.sh` reads the first, so half the config is silently the old one | The command refuses `already-adopted`; edit the section that is there |
| Filling in a Definition of Done to get past the refusal unattended | A repository is adopted with gates nobody chose, and the wrong ones gate every later merge | An empty `definitionOfDone` refuses and prints `PLOT-UNASKED`; that is the answer |
| Reading the command's exit code and not its output | A write that landed with two open gaps reports as a clean adoption | The JSON carries `gaps`; report each one |
