# plot-init — developer notes

Adoption for a repo that does not have Plot yet. `SKILL.md` is the
agent-facing instruction; this file is why it looks the way it does.

## Where this came from

Adopting Plot used to mean pasting a long prompt into a fresh session — one
that hardcoded per-repo parameters, cited a reference repo to copy from, and
mixed generic Plot setup with one organisation's house rules (a specific git
host wrapper, reviewer agents, session logs, a four-phase process).

That works exactly once per organisation and rots on every Plot release. The
prompt behind this skill still named `plot 1.6.0` and required front-matter
keys the parser no longer reads.

The rewrite splits it along one line: **generic Plot setup is the skill; house
rules are optional extensions, offered only where the repo shows a signal for
them.** A Bitbucket repo gets the `bb`-not-`gh` note; a GitHub repo never
hears about it.

## Probe, don't interview

`plot-detect-repo.sh` answers what is visible: git host, quality-gate scripts,
ticket scheme, commit style, existing planning directories, hub docs, whether
a config already exists.

The skill then presents a **complete proposal** and asks only what the probe
could not read. Asking a user to confirm their own git host teaches them the
tool is not paying attention — and that is how a five-question adoption turns
into a twenty-question interrogation nobody finishes.

Exactly one thing is always asked: the **Definition of Done**. The probe finds
candidate scripts; only a human knows which of them gates a merge.

## The state branch is asked of the host, not guessed

Adoption asks the host one question about the default branch — does it restrict pushes or require a merge check — through `board/plot-state-branch.mjs`, and proposes `State branch: plot/state` only on a yes. The judgement is `proposeStateBranch`'s in `@plot-pm/domain`; the skill words the proposal. A 403, a missing adapter and an empty answer all read `unverified` and propose nothing: an unanswered ask is never `unrestricted`. The delete restriction on the state branch is offered, never applied, and `plot/` is never added to `Branch prefixes`.

## Deliberately conservative detection

Every field is a proposal, so a wrong guess costs one correction — but a guess
dressed up as a fact costs trust. Two rules follow:

- **A ticket prefix must recur.** One stray `ONEOFF-1` in a subject line is
  not a scheme. Without the recurrence check the probe proposes a ticket
  scheme to a repo that has none, and the user has to notice and undo it.
  (Caught by sabotaging the detector: the first version of the test missed it.)
- **Only recognisable gate names count as DoD candidates.** A repo's `deploy`
  or `start` script is not a quality gate; offering it as one undermines the
  whole proposal.

Where a signal is ambiguous the field is empty and the skill asks.

## The stack is proposed, not defaulted

Adoption reads two signals about a team's stack and turns each into a config
key: a recurring ticket prefix proposes `Tracker:`, and `ci_signals` proposes
`CI:`. **Whether a prefix recurs often enough is `proposeTicket`'s answer**, in
`@plot-pm/domain`, reached through `board/plot-propose-stack.mjs` — the probe
reports the prefix and its count and decides neither.

**One measurement seeds two keys.** The prefix that proposes `Tracker: jira`
also seeds `Ticket prefixes`, the list `plot-host.sh issue-list` puts in the
Jira query's `project IN (…)`. The probe reports the most frequent prefix it
counted, so the seed is a **one-element list a person completes**:
`composeAdoption` writes it with its gap named rather than as a complete
answer, because scoping an inbox to one of a repository's three projects hides
the other two under a heading claiming nobody planned them. Declining writes no
key and leaves the inbox instance-wide, and an empty list is never written —
`Ticket prefixes:` holding nothing claims the repository has no projects while
behaving exactly like the absent key.

**The silent default was the defect.** A repository that declares no tracker
gets `trackerNone`, which answers `unaskable` on every issue operation —
correct for a repo with no tracker, and a lie about a team that has Jira.
Nothing distinguished the two: `unaskable` reads the same whether there is no
tracker or nobody asked. Measured 2026-09-07, `jira` and `jenkins` appeared
zero times across the whole adoption path.

**The evidence travels with each proposal.** `jira (QUACDS in 38 of 80
subjects)` is confirmable in one read; a bare `jira` is indistinguishable from
a guess, and one unexplained proposal costs the whole block its credibility.

**One signal proposes, two signals ask — and `proposeCi` is where that lives.**
Where a `Jenkinsfile` and `.github/workflows/` are both present, adoption does
not tie-break on the git host — a team on GitHub running Jenkins is common, and
a wrong `CI:` sends every build-status lookup to the wrong system. The rule
answers `propose`, `ask` or `silent`, and **an `ask` carries no proposed word**:
a field holding `jenkins` beside an `uncertain: true` invites a caller to read
the first half, so there is no half to read. It was prose in two skills until
2026-09-09, which by CLAUDE.md's own test made it a rule rather than a gate —
you could answer *did I complete this?* without doing the work.

**The base URL is the only question added.** A prefix gives `QUACDS` and no
host, and `tracker-jira.ts` needs one. Rather than guessing it from a remote or
leaving the tracker unset, adoption proposes the scheme it measured and asks
for the one thing it cannot read — the smallest honest shape, and the one that
keeps *propose, don't interrogate* intact.

**Unattended, the proposal survives and the question does not.** A measured
prefix still proposes `Tracker: jira` with the URL unset and says the URL is
missing. A half-configured tracker that announces its gap beats one that fails
later saying nothing. Two CI signals refuse the key outright, because a wrong
`CI:` is worse than an absent one.

## Who owns sprints is asked beside an external tracker

With an external `Tracker` (`github-issues`, `jira`, `linear`), `/plot-sprint` refuses unless the config carries `Sprint owner: plot`, because `sprintOwner` (`rules/issue-source.ts`) answers `external` for every scheme other than `plot`. Step 2 asks the question once, after the person confirmed the tracker. `composeAdoption` decides whether it applies: it reads the answers' `tracker` through `sprintOwner`, and its `sprintOwnerQuestion` names the question where the tracker is external and `sprintOwner` is not `plot`, `""` otherwise. The skill reads that field from a `--dry-run`, so the skill holds no list of tracker words. The rule writes `Sprint owner: plot` only beside an external tracker and only for the answer `plot`; any other value, and `plot` beside the `Tracker: plot` fallback, writes no key. The Bitbucket branch-name proposal already carries `plot`, so the question is not asked a second time there. Unattended, the rule writes no key and returns `PLOT-UNASKED: Who owns sprints, Plot or <tracker>? …` in `unasked`. The default the question shows (`Plot` for `github-issues`, none for a tracker with sprints) is the skill's proposal and is never written on its own. `test/reconcile/init-sprint-owner.test.ts` writes the config through `plot-write-config.sh` and runs `plot-sprint-release-gate.sh --stdin` in the adopted repository: exit 0 on a yes, exit 3 with no answer (#4290).

## The config is written by a controller, not composed by prose

**Step 3 stated the whole `## Plot Config` block as markdown until 2026-09-09.**
An agent copied it and filled it in, so there was no invocation to check — no
script diff, no test, no PR, and no rule that could refuse anything. That is the
shape of every mistake `the-master-agent-uses-the-controllers` measured on
2026-09-08: three lifecycle fields written by `sed`, `python re.sub` and
`ln -s`, each invisible to review because none was a code change.

**Adoption is the one command that writes into a repository Plot does not own**,
which makes a wrong write the most expensive one Plot performs. So the write
routes through `composeAdoption` (`packages/domain/src/rules/adoption.ts`),
reached without HTTP through `skills/plot/scripts/board/plot-adopt.mjs` and
performed by `skills/plot/scripts/plot-write-config.sh`.

**The rule decides; the script performs.** `composeAdoption` answers which keys
a repository gets, in which order, with which values, whether the write may
happen at all, and what gaps the result has to announce. It renders no markdown:
the `- **Key:** value` spelling is the performer's, the way `plot-sprint-state.sh`
owns the `awk` that knows where a `## Status` line lives.

**Four refusals, and each writes nothing at all:**

| refusal | the reading behind it |
|---|---|
| `already-adopted` | a hub doc carries a `## Plot Config`. `plot-config.sh` reads the FIRST section it finds, so a second one makes half the config silently the old one |
| `hub-ambiguous` | `CLAUDE.md` and `AGENTS.md` both exist and nobody chose. One hub doc is not a question; two are |
| `answer-missing` | the Definition of Done is unanswered. The probe finds candidate scripts; which gates a merge is stated in no file |
| unreadable input | the answers file is not JSON. Named with the file and the parse error, exit 2 — a caller's bug, not a repository's state |

**Unattended changes what a refusal SAYS and never which fire.** A missing
Definition of Done refuses either way; with `PLOT_UNATTENDED=1` the sentence is
a `PLOT-UNASKED` line. Filling in a default there would be exactly the guess
this slice exists to prevent — a repository adopted with gates nobody chose,
where the wrong ones then gate every merge.

**The evidence rides in a block comment, not on the key lines.** A trailing
`<!-- 38 of 80 subjects -->` was written first, and measured the same day:
`plot-config.sh` strips backticks and `(...)` and nothing else, so
`get "Definition of Done"` answered `test, lint <!-- confirmed -->`. The parser
is the config-format contract and was not widened for a note — so the note moved
to where the parser already ignores it, and every VALUE is exactly what a reader
gets back.

**The rule names no CI system, and that is a gate rather than a preference.**
`ciKey` branched on `'jenkins'` and `'github-actions'` when it was first written,
and CI's *domain names no vendor* step refused it — a rule that knows which
systems exist needs editing when the third one arrives, which is the property
`ports/host.ts` opened its `HostBackend` to keep. The rule now recognises exactly
two words, `both` and `none`, because both are answers ABOUT the reading rather
than systems; every other word is a system it writes without knowing. Step 2 still
names `jenkins` and `github-actions` in what it prints, and correctly: the skill
reads the evidence, and only the domain is held to the gate.

**`entry/stack-readings.ts` exists for a measured reason.** `entry/adopt.ts`
needs the probe-report reader `entry/propose-stack.ts` already had, and imported
it from there — after which `plot-adopt.mjs` printed a `StackProposal` and exited
before its own main block ran. Every entry file ends in an
`import.meta.url === pathToFileURL(process.argv[1])` block, and inside one
bundle the imported module's `import.meta.url` is the bundle's own path, so both
blocks match and the imported one runs first. That is why no entry in that
directory imports another; where two need ONE answer, the answer moves to a
module with no main block.

## The People entry is read, not asked

`entry/adopt.ts` reads the person adopting through two adapters: the host port's `account()` gives the handle and the trees port's `userName()` gives the spelling. `composeAdoption` writes `People: <handle> = <Name>` from them, and writes no entry where either does not read or where one holds `;` or `=`, the characters the `People` format reserves. The missing entry is a gap and a `PLOT-UNASKED:` line, never an invented handle: approve accepts a `People` handle as `--who`.

`account()` reads `gh`'s `hosts.yml` and makes no request. On Bitbucket it exits 4, because no signed-in user is known without an API request, so a Bitbucket adoption reports the gap unless `PLOT_BUDGET_ACCOUNT` names the login.

## No runtime at adoption

Adoption writes no `Worker command`, no `.plot/worker-prompt.sh` and no role definitions under `.claude/agents/`. A single developer with one agent uses none of them. `plot-install-prompt.sh` and `plot-adopt.mjs roles` stay in the scripts directory for a repository that adds a fleet; the skill does not call them.

The board's Create plan, Start work, Create story and Interrogate buttons need `Idea command`, `Implement command`, `Story command` and `Interrogate command`; an installed extension reads `Brief command`, `Verify command` and `Design command`. Step 3 asks once whether the board may start a Claude Code session, and the answer travels as `boardSession` in the answers file. `composeAdoption` writes the seven keys and `Agent settings` only on `true`, after every other key, and returns `.plot/agent-settings.json` in its `files` list. Each command is `PLOT_UNATTENDED=1 claude -p --model <model> ${PLOT_AGENT_SETTINGS:+--settings "$PLOT_AGENT_SETTINGS"} --permission-mode acceptEdits`, with `opus` for Implement and Verify and `sonnet` for the rest (`AGENT_COMMANDS`). The first extension key carries `EXTENSION_KEYS_NOTE`, which `plot-write-config.sh` writes as an HTML comment above it. The settings file's `permissions.allow` list names the `git` subcommands that `/plot-idea` and `/plot-implement` run, `gh pr view`, `gh issue view`, and each script call in `AGENT_SCRIPT_CALLS` under the absolute scripts directory that `shippedScriptsDir` resolves from `PLOT_SCRIPTS_DIR` or the bundle's own location; its `permissions.deny` list refuses forced and deleting pushes, `git reset --hard`, discarding checkouts, forced worktree removal, branch deletes, `gh repo`, `gh api` and every `gh` delete, and every script that merges, closes, holds, delivers, releases, deletes a ref or books a state where a command runs it: by an absolute or dot-relative path, by bare name, or behind `bash`, `sh` or `node` (`agentPermissions`, which builds the forms from the names in `AGENT_DENY_SCRIPTS` and `AGENT_SCRIPT_DENY_CALLS`). A `git add`, `git diff` or `git commit` that names a script matches no deny rule. No deny rule refuses a script run by a relative path with no leading dot, behind an environment or variable prefix, or through `env`, `exec`, `xargs`, `eval` or `$(…)`; under a broader allow rule from another settings file, such as `Bash(*)` or `Bash(skills/plot/scripts/*)`, such a call runs. `ruleMatches` decides whether a `Bash(…)` rule matches one command, and both `packages/domain/test/adoption.test.ts` and `test/reconcile/init-agent-commands.test.ts` use it. The file carries `AGENT_SETTINGS_MARKER` and, under `AGENT_SETTINGS_INSTALL`, the scripts directory it was written for, both under `env`. The board's `primeAgentSettings` reads `Agent settings` through `readConfigAsync` at its start and in every `plot-ask.mjs` run, resolves it against the repository root, and sets `PLOT_AGENT_SETTINGS` where the file exists, or warns with the path where it does not; it never writes the file. `readAgentSettings` reads the recorded directory through `agentSettingsInstall` and whether it exists, and `agentSessionActions` (`controllers/board-answer.ts`) passes Create plan, Start work, Create story and Interrogate through `agentSessionAvailability`, which disables each with `AGENT_SETTINGS_STALE_REASON` where the recorded directory does not exist. `entry/adopt.ts` reads the scripts directory and the existing file's text into `AgentReadings`, and `agentSettingsKind` judges the file: `current` writes nothing, `plot` (the marker, and other content) returns the file with `replaces` set to the text read, and `person` (no marker) or `unreadable` keeps the file and names it in `gaps`. An empty scripts directory writes no file and names the gap. Outside `--dry-run` the entry creates a new file with an exclusive write, and replaces a file only where it still holds the `replaces` text. A missing or non-`true` answer writes none of the eight keys and no file. Under `PLOT_UNATTENDED=1` the rule writes none of them and returns the `PLOT-UNASKED:` line in `unasked`. `test/reconcile/init-agent-commands.test.ts` reads the written config through the board's Create plan, Start work, Create story and Interrogate readers, runs Create plan's and Start work's commands through the board's command runner with a stub `claude`, checks the allow and deny lists against the commands the four skills run, read from their `SKILL.md` text, checks that no allow rule matches a command that only ends with a script call, checks that a board start from install B and a `plot-ask.mjs` run leave a file written for install A unchanged, that a recorded install that no longer exists disables the four actions with the reason, and that a file without the marker is kept, and fails where a script call in the four skills or a skill they link, `plot-panel` included, has no allow rule.

## The board is offered at the end

Step 6 asks one question, yes by default, and runs `skills/plot/scripts/board/plot-board-offer.mjs`. The entry asks `boardOfferAction` what the answer calls for and `boardStartVerdict` whether a start is broken (`packages/domain/src/rules/board-offer.ts`). It reaches `plot-board-probe.sh` and `plot-boardctl.sh` through the scripts adapter. `plot-boardctl.sh --start` proves a start by fetching `/api/board`; the entry reads its exit code together with the absence of the `not this repository` warning, retries once, and names the run its report describes. Where the start refuses because another checkout's board holds the port, `heldByAnotherCheckout` says so, and the same attempt calls the start again with the port `BoardControl.secondPort` chooses: the port this checkout's recorded board listens on (read from `.plot/state/board.pid` with `ps` and `lsof`), else a port bound as 0 on 127.0.0.1 and released. The script then proves that port by `/api/board`. A port held by a process that answers no `/api/board` keeps its refusal, and the entry never stops another board. Unattended, it starts nothing and prints a `PLOT-UNASKED:` line, because a running process is a change to the operator's machine.

## Additive, always

Adoption never moves, rewrites, or deletes anything. A repo with four
overlapping planning systems keeps all four — the skill offers to *describe*
the boundary in a `docs/plans/README.md`, and the human decides what is
canonical.

This is not politeness. Migrating someone's plans destroys both their history
and their own organisation of it, and no probe can tell which of four
directories is the one they still rely on.

## Degrade, never abort

The steps are largely independent, so one blocked file must not sink the rest.
The sharpest case is `.claude/settings.json`: if it is missing, create it; if
it exists, merge and preserve every key; if it is malformed or unwritable,
**print the block, ask, and continue.**

A blocked settings file costs slash-command convenience and nothing else —
the entire lifecycle works with plain git. Aborting the adoption over the
least important step would be the worst possible trade.

## Why adoption writes `.gitignore`

**This is the one file adoption touches that Plot does not own.** Everything
else lands in Plot's own territory — a `## Plot Config` section, `docs/plans/`,
`.plot/`. `.gitignore` is read by every tool the team uses, which is why the
line is appended on the confirmation step 2 already takes, and why the file is
never rewritten.

**The alternative was printing it for a human to paste, and that is the
defect.** `Worktree root: .worktrees` with no ignore rule turns every
desk into untracked files in `git status`, and the operator's next
`git add -A` stages a whole checkout. A line left to a person is a line that
does not get added — so the key and its ignore rule are confirmed together and
written together, and neither is written alone.

Measured 2026-09-06, which is why the slice exists: the skill named
`Worktree root` **zero times** and `.gitignore` **zero times**. An adopting
repository got the layout without being told and without the rule.

**A directory and a plan skeleton are larger commitments than one ignore
line**, and adoption writes both today. The novelty here is the file, not the
size of the write.

## The absent-key default

With no `Worktree root` key, `deskRoot` answers `<repo>/.worktrees`, and the board writes the exclusion for a desk it creates there to `.git/info/exclude`. A relative value resolves inside the repository and desks carry no prefix. Where the key is written, it states the location in the config a person reads, and the ignore line comes with it.

## The key is written only on a signal for several agents

Adoption proposes a worktree root only where the repository shows a signal for several agents: a `Worktree root` key on a re-run, a worktree besides the main checkout in `git worktree list`, or a `.plot/agents/` directory. With no signal, the answers file carries an empty `worktreeRoot`, and `composeAdoption` writes no key and returns no worktree-root entry in `ignoreLines`, so `plot-write-config.sh` appends only the runtime-state lines (`.plot/state/`, `.plot/logs/`, `.plot/agents/`) to `.gitignore`, which every adoption gets. The commit-record offer in step 4 keys on the same signals, so a key adoption itself wrote no longer triggers it.

A failed `git worktree list` reads as no signal. Writing no key is the safe direction, because the absent-key default resolves to the same `.worktrees` location.

The skill does not read installed plugins as a signal. The board decides which plugin installs apply to a repository (`applicableRoots` in `packages/board/src/server/extensions.ts`), but no reading names an extension that reads the `Worktree root` key, and the skill does not add a second reading of `enabledPlugins`.

Measured 2026-12-21 (#4352): a fresh repository with one person and one session got `Worktree root: .worktrees`, a worktree `.gitignore` entry, and the commit-record question.

## A repo with its own convention keeps it

`plot-init`'s guiding rule is *propose, don't interrogate*, and every field
`plot-detect-repo.sh` reports is *a proposal a human confirms*. This joins
them, so the skill reads `git worktree list` before proposing and names what it
found — the same thing `plot-board-setup` does when it counts `plot-wt-*`
siblings.

**The signal is read in the skill, not added to the probe.** The probe's
contract has other callers, and interpreting *where do this repo's worktrees
live* into a proposal is judgment rather than collection — Manifesto Principle
3, the same argument that keeps the ticket prefix out of `plot-board-probe.sh`.

**Relocating is never adoption's.** A person moves existing worktrees; adoption is additive and moves nothing.

## The desk's own exclusion is a different rule

A desk's marker lives in that desk's `.git/info/exclude`. That
is per-clone on purpose: a rule living in branch content is invisible to a
worktree cut from an older branch, and an untracked file there reads as
unlanded work.

Adoption writes the **repository's** line, in the repository's `.gitignore`.
The two look similar and protect different things, and this slice does not move
the second one.

## What is NOT created by default

`docs/sprints/` and `docs/stories/`. Both are optional lenses, and an adopting
repo should not start with empty directories nobody asked for. Same reasoning
for posture keys (`Plan PRs`, `Implementation home`, `Hosts plans`): they
appear only when the answer is not the default, so a new adopter is not
handed a wall of settings they never chose.

## Tests

`test/reconcile/init.test.ts` builds throwaway repos of each shape — GitHub
and Bitbucket remotes, scripts with and without gates, commits with and
without ticket keys, three commit notations, pre-existing planning systems,
both hub docs, an already-configured repo, and a bare repo with nothing in it.

Two properties matter most and are asserted directly: the probe is
**read-only** (a probe that edits the repo it is inspecting is unusable as the
first thing a stranger runs), and it **survives an empty repo** without
crashing.

`test/reconcile/init-worktree-root.test.ts` covers the two cases this
proposal adds, both of them about a skill rather than a script — so what is
asserted is the **instruction**, in the same way `test/reconcile/hooks.test.ts`
asserts what a hook file declares. It checks that the skill proposes the key
with its ignore line as one decision, that it reads the existing convention
before proposing, that it forbids printing the line to paste, and that it
leaves `.git/info/exclude` to the desk. A decline writes neither half, which is
step 2's existing confirmation gate rather than a new mechanism. Since
2026-09-09 its assertions sit where each property lives — the default in
`DEFAULT_WORKTREE_ROOT`, the append in the performer's `>>`, the absolute-root
case in `ignoreLineFor` — because the write stopped being prose an agent had to
follow.

`packages/domain/test/adoption.test.ts` covers `composeAdoption` at 100% of
lines, branches, functions and statements, which the domain package gates.
`packages/board/test/unit/adopt.test.ts` covers the ADAPTATION and nothing the
rule already answers: a comma-separated `hub_docs` becoming a list,
`has_plot_config` arriving as a boolean or a string, an absent `ci_signals`
reading as unread rather than as `none`, and a caller-supplied proposal winning
over one recomputed from the report.

## Known gaps

- The language hint is weak — a keyword count over the hub doc. It only nudges
  template wording, so a wrong guess is cheap.
- No detection for monorepo layouts; a workspace root and a package both look
  like ordinary repos.
- The skill writes the config but does not verify the DoD commands actually
  run. Confirming that is the adopter's first real use of the workflow.
- **`plot-detect-repo.sh` emits `ci_signals` since 2026-09-10, and the field is
  `ci_signals` rather than `ci_system`.** This entry recorded the gap and named
  the wrong field for it: `stack-readings.ts:104` reads `report.ci_signals`, so
  the six prose references to `ci_system` pointed at a name no code has ever
  read. A probe emitting that name produced `ci: null` — *nobody looked* — with
  every downstream consumer already built and tested. Measured against the stack
  the sprint was written for: `{"jenkinsfile":true,"gh_workflows":false}` on a
  Bitbucket repository whose three Jenkinsfiles live at
  `.build/pipelines/<project>/<pipeline>/Jenkinsfile`, which is why the search is
  `git ls-files` over `*Jenkinsfile*` and not a root-only test. `proposeCi` then
  answers `propose: jenkins` and `proposeCiInstance` asks only for the job path.
  Both earlier attempts merged carrying no code — PR #811, zero files.

- **The `Jenkins instance` proposal is complete, and 2026-09-09 connected it.** The probe emits `jenkins_host`, `proposeCiInstance` decides from it, and the section above says what to ask. Its trigger was a literal `false` for one day — `proposeStack` composed `proposeCiInstance(host, false)` and the answer was always *nothing to ask* — and main's own comment named the reason: *"the arrival of `ci.reading` is a one-line change here and nothing else."* `proposesInstanceKey` is that line. Every branch of the rule is asserted, including the two only a CI reading reaches.

  **A question does not trigger it.** Where two signals were found the CI answer is `ask`, which carries no proposed word at all, so no instance is asked for until a person has said which CI runs the repository — the property `proposeCiInstance`'s own header states, now held by the type rather than by prose.

  **The rule names no vendor and the probe does.** CI's *"The domain names no vendor"* gate refuses `jenkins` outside `packages/domain/src/adapters/`, so the word arrives as a reading: the probe keeps `jenkins_host`, the entry sets `instanceKeyedCi` beside it, and the rule compares the CI proposal against that value. Grepping for a Jenkins hostname is a vendor's business; `readingsFrom` is the adapter that bridges the two names.
