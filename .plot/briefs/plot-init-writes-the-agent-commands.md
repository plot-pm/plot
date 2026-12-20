## Implementation brief — one-person-one-agent-path (slice: Init writes the agent commands)

- **Plan (canonical):** `docs/plans/2026-12-19-one-person-one-agent-path.md` on `main`
- **Approved:** 2026-12-19, jwloka, plan-PR #4306 merged
- **Branch:** `bug/plot-init-writes-the-agent-commands` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** the `plot/review` gate (`Review: pr`)

This slice has no `waits:` marker and sits fifth in `## Slices`. The four slices above it have merged (`plot-host.sh pr-merged` answered `merged` for each on 2026-12-20): #4319, #4323, #4325 and #4332 (`feature/plot-init-offers-the-board`). The last one matters: it edited the same skill and the same rule file, so read `main` as it stands now and build on its `People` entry, its removal of `Worker command`, and its board step. Do not redo any of them. The slice below it, `docs/the-docs-index-serves-readers`, moves files under `docs/`; it does not touch what this slice owns.

### What to build

A first-time adopter who clicks **Create plan** or **Start work** on a fresh board gets a refusal, because `/plot-init` writes neither `Idea command` nor `Implement command` (#4288). `skills/plot-init/SKILL.md` says so on purpose: "**The `Implement command` is not written, and the report names it**" (step 3, near the `People` paragraph), on the ground that Plot ships no harness-neutral one-prompt command. The plan reverses that for the one harness the single-developer path runs, Claude Code, and only with the person's consent.

Build four changes, on top of what exists:

1. **The question.** `/plot-init` asks once whether the board's Create plan and Start work buttons may start a Claude Code session. The answer is a field of `AdoptionAnswers` (`packages/domain/src/rules/adoption.ts:147`), the way `sprintOwner` is, so the decision stays in `composeAdoption`. Default to no: starting a session is a change the person has not asked for until they say yes.
2. **The two keys.** On yes, `composeAdoption` adds `Idea command` and `Implement command`, both with the value `PLOT_UNATTENDED=1 claude -p --permission-mode acceptEdits --settings <Agent settings>`, where `<Agent settings>` is the path of the file in change 3, and `Agent settings` as a key beside them. Show the two values to the person before the write; init asks rather than writes what it was not told (Kept behaviour in the plan). On no, write none of the three keys.
3. **The `Agent settings` file.** Write `.plot/agent-settings.json` with a `permissions.allow` list that admits the commands the session's skills call: `git`, `gh`, and Plot's scripts (the shipped scripts directory, resolved from the plugin root rather than a literal user path). The file is content, so the rule produces it (`composeAdoption` returns it beside `keys`, or a sibling rule does) and the entry writes it. Write it only on yes. Never overwrite a file that exists: a repository that already has one keeps it, and the report names that it was kept. This repository's own `.plot/agent-settings.json` holds only `enabledPlugins`; it is not the shape to copy, it is the shape `PLOT_AGENT_SETTINGS` already reads.
4. **The skill text.** Replace the "not written" paragraph in `skills/plot-init/SKILL.md` (the plan cites line 672; the paragraph moved when #4332 landed, so find it by its bold lead) with the rule: asked once, written on yes, never `bypassPermissions`. Update the Model Guidance row for the step, the Guardrails and Common Mistakes rows that say init writes no agent command, and `skills/plot-init/README.md`. Under `PLOT_UNATTENDED=1` skip the question, write none of the keys, and print a `PLOT-UNASKED:` line in the form of the skill's other lines: `PLOT-UNASKED: May the board start a Claude Code session? — refused — a session runs commands on the operator's machine; no Idea command or Implement command written, declare them in ## Plot Config`.

### Settled decisions — do not re-derive

- **`acceptEdits`, never `bypassPermissions`.** jwloka decided this on 2026-12-19 (plan, Panel amendments). `bypassPermissions` lets a session started from a button run any command with no list to refuse from; with `acceptEdits` plus an allow list, a command outside the list stops the session, and the stop is a visible refusal rather than a silent action. This repository's own `Idea command` uses `bypassPermissions`: that is the fleet operator's choice for their machine, and init does not copy it into an adopter's config.
- **Why the allow list exists at all (plan review F5).** `claude -p` has no person to answer a permission prompt. Under `acceptEdits` alone, `/plot-idea` stops at its first `git` or `gh` call. The file is what lets the session run the commands its skill calls. Test the list against the commands the skills call, not against what looks reasonable: an allow list that omits `plot-*.sh` passes review and fails on the first button click.
- **Plot ships no harness-neutral command, and this slice does not add one.** The values name `claude`. A person on another harness answers no and declares their own keys. Codex reads the README and does not run Plot.
- **`usableCommand` reads `none` as absent.** `packages/board/src/server/usable-command.ts` treats `none` as the deliberate absence of a command and never runs it. On no, write no key at all. Do not write `none`: `none` says "decided not to run", and this person was never asked a second time.
- **A repository that already declares a key keeps its value.** The shipped paragraph says so for `Implement command`, and `composeAdoption` refuses an adopted repository (`already-adopted`) before it composes anything. Keep both: init writes into a fresh `## Plot Config` and never edits an existing one.
- **The board's action rule is the oracle, not a string match.** `idea.ts` and `implement.ts` refuse `no-idea-command` and `no-implement-command` through `usableCommand(readConfig(...))`. The test asserts through that path that Create plan and Start work are enabled after yes, and that the button's reason names the missing key after no. A test that greps the written config for the key proves the write and not the buttons.
- **`Worker command` stays out.** #4332 removed it from what init writes. This slice writes no runtime config either: no `Worker command`, no role files, no `.plot/worker-prompt.sh`.
- **Absent is not false; read the exit code, not the emptiness.** An unreadable answer (the question skipped, the answers file missing the field) is "not asked", never yes. The default for a missing field is no.
- **Arrow functions.** New and rewritten functions are arrows (`export const f = (…) => …`). TSDoc states what the export does, its parameters, its return and its failure, and carries no history. Put reasoning in the commit message.

### Done when

The plan's `## Slices › Init writes the agent commands` `tests:` list is the specification. Lifted, with what each assertion catches:

- **Fails first.** Run the new tests against the merge base and record the failing output in the PR body.
- **After yes, both keys, no `bypassPermissions`.** Assert the written config carries `Idea command` and `Implement command`, and that neither value contains `bypassPermissions`. It catches copying this repository's own command.
- **After yes, the settings file admits git, gh and a Plot script.** Parse `.plot/agent-settings.json` and assert the `permissions.allow` list admits an entry for each of the three. It catches a file that exists and allows nothing, and the path in `--settings` that names a file nobody wrote: assert the path in the key resolves to the file.
- **After yes, the board's action rule enables Create plan and Start work.** Assert through `usableCommand` and the `no-idea-command` / `no-implement-command` refusals, as above. It catches keys written under a name the board does not read.
- **After no, neither key, no file, and the buttons name the missing key.** It catches a default of yes and a settings file written with no command to use it.
- **Unattended asks nothing and writes no key.** With `PLOT_UNATTENDED=1`, assert neither key and no file, and the `PLOT-UNASKED:` line. It catches a default that fires with nobody to answer.
- **An existing `Agent settings` file survives.** Seed one with a marker, answer yes, assert the marker. It catches an overwrite of a person's own list.

Plus the repository's gates. A source change in `packages/` rebuilds a bundle: do not commit it (`scripts/check-no-bundle-diff.sh` refuses a generated bundle in a PR, and `main` builds its own after each merge). Add no changeset: the plan's one changeset, `'plot': minor`, belongs to `docs/the-readme-leads-with-the-path`. Before each push, commit, then run `node skills/plot/scripts/board/plot-local-checks.mjs` and run what it prints. The suites in the `CI suites` key run in CI, and a failure there comes back as a correction. Run no full suite locally, and do not run `pnpm run test:e2e`. Tests that make temp paths remove them by the exact name `mkdtempSync` returned: `scripts/owned-run.sh` fails the run on a leaked entry.

The shell gate applies: `scripts/check-shell-lines.sh` refuses a pull request whose shell under `skills/` is longer than at its merge base. Write this slice in TypeScript, so it adds no shell. The gate counts commands, not lines, and stores no number.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (add `--draft` while the work moves). It records `→ #<number>` on this slice's line in the plan. Never run `gh pr create`, and never edit the plan by hand. Push the first real commit as soon as it exists. Commit message form: `plot-init: <description>`.

### Scope guard

This branch owns:

- `skills/plot-init/SKILL.md` and `skills/plot-init/README.md`
- `packages/domain/src/rules/adoption.ts` and `packages/domain/test/adoption.test.ts`
- the init entry that #4332 added under `packages/board/src/server/entry/` (the entry that writes the config), and its unit test beside `packages/board/test/unit/adopt.test.ts`
- a contract test under `test/reconcile/`, beside `init-board-offer.test.ts`
- a row in `skills/plot/scripts/README.md` only if the slice adds a script (it should not)

This branch does not own the board's action rule (`idea.ts`, `implement.ts`, `usable-command.ts`: read them, do not change them; a gap there is a finding to report), the sprint-owner question (`feature/plot-init-asks-who-owns-sprints`), `skills/plot-approve/`, the README and the adoption guide (`docs/the-readme-leads-with-the-path`, `docs/the-docs-index-serves-readers`), or the stack rule (`proposeNode`). Two slices of one plan never run at once, so no other branch of this plan is in flight beside this one; confirm with `plot-host.sh pr-merged` on `feature/plot-init-offers-the-board` before you start.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
