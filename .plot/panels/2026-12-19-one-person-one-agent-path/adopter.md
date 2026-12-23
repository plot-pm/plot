# Juror: first-time adopter

Position: amend

Lens: a developer who has never used Plot, with an existing GitHub project, who follows the README exactly. I walked the five steps against the skills and code in this worktree.

## 1. Does the sliced plan make the five-step path work in 30 minutes?

Not yet. The measurement slice can surface new stops, but the plan does not name several stops that the current skills already show:

- **The adopter's own `.nvmrc` stops board setup.** `plot-board-probe.sh:122-132` reads the *project's* `.nvmrc` as `node_floor`, and `skills/plot-board-setup/SKILL.md:124` says "If `node.supported` is false, stop". A project that pins Node 20 for its own app (a common case) stops at step 1 even with Node 22.18+ installed for Plot. The README slice names "Node 22.18 or newer" as the prerequisite, so the README and the probe will disagree. No slice covers this. The "Init offers the board" slice reuses `/plot-board-setup`'s steps unchanged, so it inherits the stop.
- **A draft plan PR must be marked ready between step 2 and step 3.** `/plot-idea` opens a draft PR (`skills/plot-idea/SKILL.md:476-508`, README:51), and `/plot-approve` refuses a draft (`skills/plot-approve/SKILL.md:102`). The five steps as written do not include "mark the PR ready". The README slice must name it, or `/plot-idea` must offer the in-session channel for one person. No slice decides which one.
- **The value of the agent commands is undecided.** `skills/plot-init/SKILL.md:672` states that `plot-init` writes no `Implement command` on purpose, because "Plot ships no harness-neutral command for one prompt". The slice "Init writes the agent commands" says "single-session defaults" and gives no value. The plan must name the default (for example `claude -p` with flags) and record that it reverses the line-672 rule because Claude Code is the only harness that runs Plot.
- **A protected default branch.** `/plot-implement` and `/plot-approve` push lifecycle records to the default branch. `plot-init` proposes `State branch` only where the host reports protection (`SKILL.md:376-406`). The plan does not say whether the measurement repository has branch protection. Measure both, or state the assumption in the README prerequisites.

The five-step path itself does not use the board's Create plan or Start work buttons (step 4 is `/plot-implement` in a session). So #4288 makes the board look broken at step 5 but does not block it.

## 2. Slice order

- The order puts every triaged ticket (sprint owner #4290, repo argument #4247, lifecycle pushes #4244, dated link #4253, board order #4251, MoSCoW #4295, passkey #4305, advisories #4267) above the README and the path test. None of these is on the five-step path. Under "each slice waits for every slice above it", the README and the path test wait on a passkey fix and a dependency bump. Move "README leads with the path", "Docs serve readers" and "Path test" directly after the path fixes, and put the triaged tickets after them or in a separate plan.
- The path test must come **before** the README slice, not last. Design step 5 says the test locks the path; the README then promises only what the test proves.
- "Plan state without hand steps" (#4249) describes hand steps on the single-agent path. If the measurement confirms that, it belongs with the path fixes, above "Init asks who owns sprints".
- "Scripts take a repository argument" (#4247) affects permission prompts during the path. Keep it low unless the measurement records prompts as a stop.

## 3. Builds/tests lines

- Most slices say "fails first" and name a checkable assertion. Good.
- "Path measurement": the done-condition is a record, which is right. Add that every stop it records names a slice or an issue number, so "file an issue for each stop" is checkable.
- "Init offers the board": the test starts a real board from a contract test. State the port handling and teardown, or the test conflicts with an operator's board on 7777 (`skills/plot-board/SKILL.md:103-114`).
- "Bundled dependencies without advisories": "the audit step reports no advisory" does not fail first in a way the implementer controls. Name the audit command and the two package versions.
- "Path test": "fails on main before the fixes" is not a test the suite can keep. Name the assertion that fails first (no card for the unpushed plan, #4289) and the payload field it reads for "in Development" and for the started mark.
- "Started mark": the card already carries start facts. `plan-card-facts.ts:383-393` sets the assignee from the newest `Started:` record with `source: 'started'`. The open question has an answer from the code now: the card shows who started the plan. Decide now whether that is the mark. If yes, defer the slice now, and the path test asserts `source: 'started'` instead of a property that will not exist.

## 4. Promises the code cannot keep, or missing pieces

- **README prerequisites vs. the probe**: "Node 22.18 or newer" against a probe that compares with the project's `.nvmrc` (see 1).
- **plot-init offering the board**: the slice reuses `/plot-board-setup`, which also asks about git host, CI, tracker and state branch (`skills/plot-board-setup/SKILL.md:176-430`). Several of these questions repeat what `/plot-init` just asked. On the 30-minute clock, state which questions the init path skips or pre-answers.
- **Artifact source**: `/plot-board --start` refuses when `artifact_source` is `none` (`skills/plot-board/SKILL.md:99`). For a plugin install it should answer `plugin`. The measurement must record which source it got, and the README must not tell anyone to run `pnpm build:board`.
- **The started mark**: see 3. The path test promises "its started mark" whether or not that slice is deferred.
- **Docs sorting**: the adoption guide currently leads "to the first autonomous run" (README:59). The docs slice rewrites it, but README:59 links it by that title. The README slice must change the link text in the same release.
- **README positioning**: README:25 still says "A person lands it with `plot-ask.mjs merge`" and names `plot/review`. The README slice must list each runtime sentence it removes, or a test must grep for `plot/review`, `fleet` and `plot-ask.mjs merge` in reader-facing text.

## 5. Most likely way the sprint ends with a README that promises a failing step

The README slice is written from the design, the path test is the last slice and is blocked by eight unrelated tickets, and the release ships with the README promising "Node 22.18 or newer" and five steps. A first-time adopter whose project pins Node 20 in `.nvmrc` then stops at step 1 in board setup, or stops at step 3 because the plan PR is still a draft. The path test does not catch either: its sandbox has no `.nvmrc` and drives approval "through the approve command", which skips the draft-ready step a person meets.

## Amendments

1. Add a slice (or extend "Init offers the board"): the board's Node check reads Plot's floor (22.18, `plot_node_floor`), not the adopting project's `.nvmrc`; a test with a project `.nvmrc` of `20` and Node 22.18+ passes the probe.
2. Decide the draft-to-ready step: either the README's step 2 or 3 names "mark the plan PR ready" with its command, or `/plot-idea` recommends `Review: in-session` for one person. The path test drives the same step a person takes.
3. Name the default `Idea command` and `Implement command` values in the agent-commands slice, and amend `skills/plot-init/SKILL.md:672` in the same slice.
4. Reorder: path fixes, then Path test, then README, then Docs, then the triaged tickets (or move those to a second plan). Move #4249 up if the measurement confirms it is on the path.
5. Answer `[question-started-mark]` from `plan-card-facts.ts:383-393` now; make the path test assert the field that exists.
6. Give the path test's sandbox a project `.nvmrc` that differs from Plot's pin, and record in the measurement whether the test repository has branch protection.
7. Add a reader-text check to the README slice: no `plot/review`, `plot-ask.mjs merge` or fleet sentence in README.md, and README:59's link title matches the rewritten adoption guide.
