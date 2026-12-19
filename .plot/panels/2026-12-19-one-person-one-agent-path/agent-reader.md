# Juror: an agent reading the README for a vibe-coder

Position: amend

Lens: Claude Code runs the five steps for a person; Codex only reads and explains them. The test is whether the README this plan produces lets either agent act without guessing.

## 1. Does the slicing make the five-step path work in 30 minutes?

Partly. The measurement slice comes first and turns uncovered stops into slices, which is right. Four stops have no slice:

- **Plugin install is a person-only step.** `/plugin marketplace add` and `/plugin install` (README.md:41-44) are slash commands that only the person can type. An agent cannot run them. The README slice lists "the plugin installed" as a prerequisite but does not say who does it or how an agent checks it.
- **Approval is a person's act, and the plan does not say how the README marks it.** `plot-approve-command.mjs` refuses `PLOT_UNATTENDED=1` (skills/plot-approve/SKILL.md:248). Under `Shape gates`, the script refuses `review-human` until a person is named with `--who` (SKILL.md:309). The plan's `Shape:` line is H, and a fresh repo has no `People` key, so `--who` refuses `reviewer-undeclared`. Nothing tells the agent to stop, ask the person, and pass `--who`.
- **No timed re-walk after the fixes.** The 30-minute claim is measured once, before the fixes (slice 1). No slice measures the path again, so nothing shows the claim holds.
- **The prerequisite list is short.** The README slice names git, `gh` signed in, Node 22.18 and the plugin. The adoption guide also requires git 2.42 and `command -v claude` (docs/adoption-guide.md:17), and plot-board-setup requires bash and curl (skills/plot-board-setup/SKILL.md:15). The adoption guide's own check reads `node --version` starts with `v26` (docs/adoption-guide.md:23), which contradicts the 22.18 floor. An agent that follows both documents gets two answers.

## 2. Slice order

- **Off-path slices sit above the README.** Sprint owner, scripts taking a repo argument, lifecycle pushes, the dated link, board order, MoSCoW tier, passkey replacement and advisories (#4290, #4247, #4244, #4253, #4251, #4295, #4305, #4267) all come before "README leads with the path". So the README waits on a passkey fix the path never touches. Move the README, docs and path-test slices directly after the path fixes, or move the triaged tickets below them.
- **"Init writes the agent commands" (#4288) may not be on the path.** The five steps are slash commands, not the board's Create plan and Start work buttons. If the measurement shows no button on the path, this slice need not block the path.
- **The path test sits last, after the README.** The README states each step's "expected result" before any automated run has confirmed the result. Put the e2e test before the README, or let the README take its expected outputs from the test's assertions.

## 3. Builds/tests lines

- `infra/plot-scripts-take-a-repo-argument`: "the named scripts" names no script. An implementer cannot tell when this is done.
- `infra/one-entry-for-lifecycle-pushes`: names neither the entry point nor the push sites.
- `docs/the-readme-leads-with-the-path`: "a test reads each command the README's path names and finds its skill" passes on main today, because every skill already exists. It does not fail first, and it checks no expected result.
- `feature/plot-init-offers-the-board`: plot-init is prose. A contract test that "drives plot-init's board step" needs a script or bundle to drive. The slice must name the entry point it adds or reuses (for example `plot-board-probe.sh` + the `/plot-board --start` script), or the test cannot exist.
- `infra/bundled-dependencies-without-advisories`: does not say that the audit fails first.
- The others are concrete and fail first.

## 4. Promises the code cannot keep, or omissions

- **Init writing `Implement command` reverses a recorded decision.** The decision is unacknowledged. skills/plot-init/SKILL.md:672 says *"The `Implement command` is not written ... its value ... names a harness, and Plot ships no harness-neutral command for one prompt."* The slice says "the single-session defaults" and does not give the value. This repo's own value is `claude -p ... --permission-mode bypassPermissions` (CLAUDE.md Plot Config). If init writes that value, it writes a harness name and a permission bypass into an adopter's config. The slice must give the exact default, state that it supersedes SKILL.md:672 and why, and say what a Codex-only reader is told.
- **The board start has no failure branch.** The init-offers-the-board slice gives no failure path. plot-board-setup stops on `node.supported` false and on `artifact_source: none` (skills/plot-board-setup/SKILL.md:124,133). The "yes" path must print what failed and the next command, and the README must show that output.
- **Step 5 does not depend on step 4.** `plan:approved` is Development (Workflow phases), so a card is in Development after `/plot-approve` alone. Only the started mark distinguishes step 4. The open question `[question-started-mark]` may defer the slice that the e2e test asserts ("with its started mark"). If the question defers that slice, the e2e assertion has no subject. Tie the e2e assertion to whatever answer the measurement gives.
- **The default implement path reads unclear.** The board's Implement route runs `--brief-only`, which does not push a branch (skills/plot-implement/SKILL.md:34). The README must say which `/plot-implement` form the path uses and what the person or agent does next.
- **The README slice does not require:** a person/agent marker on each step; a "check" command per prerequisite with its expected output; a "when the result differs" line per step (stop, quote the refusal name, do not work around it, which is what "The Master Agent Uses The Controllers" requires of agents); and a note that Codex explains the steps and hands them to Claude Code.

## 5. Most likely way the sprint ends with a README that promises a failing step

The e2e test drives "scripts and bundles", not the skills. So it bypasses exactly the prose steps that fail for a first-time agent: `/plot-init`'s questions and its board offer, `/plot-approve`'s `--who` and shape-gate refusal, and the person-only plugin install. The README states step 1 as "/plot-init … prints the board's URL". The e2e test never runs that prose, and no re-measurement follows the fixes. The README then promises a result that only the one pre-fix manual walk ever saw.

## Amendments

1. Add a final slice `docs/the-30-minute-path-is-measured-again`: re-walk the README as written, by an agent in a fresh repo, with a person answering. The record has the same columns as slice 1, and the slice passes only if the total is at or under 30 minutes. Make the README slice wait for it, or make it the README's acceptance.
2. Reorder: path measurement, then the path fixes (#4289, init offers the board, the started mark if not deferred, #4288 only if the measurement puts the buttons on the path, #4249 if it is on the path), then the path test, then the README and docs. The triaged off-path tickets go below them or into a separate plan.
3. README slice builds line: for each step, give the actor (person or agent), the exact command, and the expected output, quoted from the path test or the re-measurement. Give each prerequisite a check command with its expected answer (`git --version` ≥ 2.42, `gh auth status`, `node --version` ≥ 22.18, `command -v claude`), and mark the plugin install as person-only. Add a "when a step's result differs" line: stop, report the refusal name, do not edit the field by hand. Add a Codex note. The test fails first: it asserts each step's quoted expected output against the e2e suite's recorded output.
4. Init-writes-commands slice: state the exact default value, state that it supersedes skills/plot-init/SKILL.md:672 with the reason, and say whether `--permission-mode bypassPermissions` is in the default. Writing that flag must be a question to the person, never a silent default.
5. Init-offers-the-board slice: name the script entry its contract test drives. Add the failure branch (probe says Node unsupported or artifact none: print the reason and the repair, start nothing) and test it.
6. Approval: add to the path, or to the init slice, how a single-person repo gets a `People` entry, so that `--who` and a shape-H plan do not refuse `reviewer-undeclared` on the first approval. The README marks approval as the person's go, which the agent asks for before it runs the command.
7. Name the scripts in the repo-argument slice and the entry point and push sites in the lifecycle-push slice. Make the README skill-existence test fail first, or replace it with amendment 3's test.
8. Docs slice: fix docs/adoption-guide.md:23 (`v26`) to the 22.18 floor in the same slice that the README states it, so the two documents never disagree.
