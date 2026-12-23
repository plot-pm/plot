## Implementation brief — one-person-one-agent-path (slice: Agent settings name their scripts)

- **Plan (canonical):** `docs/plans/2026-12-19-one-person-one-agent-path.md` on main
- **Approved:** 2026-12-19, jwloka, plan-PR #4306 merged
- **Branch:** `bug/the-agent-settings-name-their-scripts` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** PR review, per the plan's `Review: pr`
- **Ordering:** the slice sits below `bug/plot-init-writes-the-agent-commands` (#4333, merged), whose settings file it changes. No later slice waits on it.

### What to build

The settings file that `/plot-init` writes for board-started sessions (`.plot/agent-settings.json`) allows `Bash(<scriptsDir>/*)` and `Bash(node <scriptsDir>/*)`, where `<scriptsDir>` is the absolute path of the installed bundle (`shippedScriptsDir()` in `packages/board/src/server/entry/adopt.ts`). Two failures follow (#4335):

1. **Too wide.** The two rules allow every shipped script with any arguments, `plot-host.sh pr-merge`, `plot-sprint-release.sh`, `plot-deliver.sh` and `plot-ask.mjs merge` among them. A session started by a button can merge a PR or release.
2. **Tied to one path.** After a plugin update (the install path carries the version) or in another checkout, no rule matches the scripts the session runs, and the session stops on a permission prompt with nobody present. `/plot-init` keeps an existing file, so running it again does not repair the list.

The change is in `packages/domain/src/rules/adoption.ts`: `agentPermissions` (line 705) and `agentSettingsContent` (line 716), called from `agentCommandKeys` (line 749, which writes the file only where `agent.settingsPresent` is false). Replace the two directory rules with rules per script, and add the deny rules. Then change `agentCommandKeys` and the init step in `entry/adopt.ts` so a file that `/plot-init` wrote earlier is rewritten and a file a person wrote is kept. Update `skills/plot-init/SKILL.md` and `skills/plot-init/README.md` (line 181 describes the directory rule) to the new behaviour.

Close by reading the plan's slice: it is canonical, this is orientation.

### Settled decisions — do not re-derive them

**The rules name no install path.** The plan decided this, and the issue's other option (a per-machine file that init rewrites when the path moves) is rejected: nothing would run init after a plugin update, so the file would stay wrong until a person noticed the prompt. Write the rules as patterns that match the script by its name and subcommand whatever directory holds it. `scriptsDir` can then leave `agentPermissions`' signature; the `AgentReadings.scriptsDir` reading and the `scriptsDir === ''` gap in `agentCommandKeys` exist only because the rules needed it, so check what still needs it before removing either. Skills call scripts as `../plot/scripts/<name>` relative to the plugin's skill directory, so a pattern that starts with `*/` and ends in the script name and its arguments covers the real call. Verify against Claude Code's permission syntax how `*` matches a path separator before relying on it; the test helper `matches` in `test/reconcile/init-agent-commands.test.ts:138` treats `*` as any run of characters and is a model of the rule, not proof of the product.

**Allow what the four sessions run, and nothing else.** Measured against the skills at `394c25300`:

| Session | Scripts its skill calls |
|---|---|
| Create plan (`plot-idea`) | `plot-host.sh` (`backend`, `default-branch`, `pr-list`, `pr-merged`, `pr-create`), `plot-config.sh`, `plot-update-board.sh`, `plot-plan-state.sh`, `plot-plan-meta.sh`, `plot-deliverable-search.sh`, `board/plot-state-cut.mjs`, `board/plot-plan-checks.mjs` |
| Start work (`plot-implement`) | `plot-host.sh` (`default-branch`, `pr-merged`), `plot-open-pr.sh`, `board/plot-ask.mjs` (`spike`, `shape-drift`), `plot-update-board.sh`, `plot-plan-meta.sh` |
| Create story (`story-tracking`) | `plot-config.sh` |
| Interrogate (`challenge-the-plan`) | `board/plot-plan-checks.mjs`, `plot-plan-meta.sh` |

Re-read the four `SKILL.md` files for the exact subcommands before you write the list; this table was gathered at dispatch and a skill may have changed. `plot-approve-command.mjs` appears in `plot-implement` as advice to the person (re-approve a spike), not as a command the session runs: do not allow it. For `plot-host.sh` and `plot-ask.mjs`, allow by subcommand (`plot-host.sh pr-merged *`), never the bare script.

**Deny by name what merges, deletes or releases, and deny wins over allow.** The existing `AGENT_DENY_RULES` already relies on that order. Add rules for `plot-host.sh pr-merge`, `pr-close`, `plot-ask.mjs merge`, `release-approve`, `release-finish`, `pr-hold`, `pr-hold-lift`, `plot-deliver.sh`, `plot-undeliver.sh`, `plot-release-gate.sh`, `plot-release-refs.sh` (it deletes remote refs), `plot-sprint-release.sh` and `plot-sprint-release-gate.sh`, and the `plot-deliver`, `plot-approve` and `plot-release` bundles. `plot-host.sh pr-merge --delete-branch` runs `gh api -X DELETE` internally; the `gh api` deny rule does not see that, so the script-level deny is the only guard. Check `skills/plot/scripts/` and `skills/plot/scripts/board/` for any other script that merges, deletes a ref or books a state, and deny it.

**A file init wrote earlier has no marker, so recognise it by content.** #4333 wrote settings with no field that says "generated". A marker added now would not cover the files already written, which are the ones that hold the path. The recogniser compares an existing file with what the previous generator produced: the `AGENT_GIT_RULES` and `AGENT_DENY_RULES` of #4333 plus exactly the two directory rules, for whatever directory. A match means "init wrote this", so rewrite it. Anything else means a person edited or wrote it, so keep it and name it in `gaps` as today. Do not treat "contains `Bash(<dir>/*)`" as the test: a person who kept those rules and added their own must keep their file. Decide whether a marker is also worth adding for the new shape (a JSON file has no comment, and Claude Code's tolerance of an unknown top-level key is unverified); if you add none, the recogniser also has to recognise the new generated shape, so a second `/plot-init` run is a no-op rather than a rewrite.

**Absent is not false.** `settingsPresent` today is a boolean from `existsSync`. A file that exists and does not parse as JSON is a person's file: keep it and say so in `gaps`. Never rewrite it as "an old generated file".

### Done when

The plan's slice is the specification: the generated settings replace the two directory rules with per-script rules, deny every script that merges, deletes a branch or releases (`plot-host.sh pr-merge` among them), depend on no install path, are rewritten where `/plot-init` wrote the earlier file, and are kept where a person wrote them; resolves #4335. Its tests fail first. Assertions that exist because a naive implementation would pass without them:

- **Not any script with any arguments.** Assert that `permits(…, 'plot-host.sh pr-merge 12 --match-head abc')`, `plot-ask.mjs merge 12 abc`, `plot-deliver.sh` and `plot-sprint-release.sh` are refused, and that `plot-host.sh pr-merged feat/x` and `plot-config.sh get "Plan directory"` are allowed. A pattern like `*/plot-host.sh*` passes the allowed cases and fails the refused ones; a bare `Bash(*)` passes neither.
- **No absolute path.** Assert that the generated JSON contains none of the strings `/opt/`, `/Users/`, the temp scripts directory the test passes in, or any string that starts with `/`. Without it a rule written as `Bash(${dir}/plot-config.sh *)` passes every allow case on the machine that wrote it.
- **The path changes and the file keeps working.** Write the settings for install path A, then run the permission check with the scripts at install path B (`.../plot/3.1.0/...` against `.../plot/3.2.0/...`) and assert the same commands are allowed and the same are denied. This is the #4335 "done when" and the failing case today.
- **The rewrite is selective.** Three cases: a file in #4333's generated shape (build it from the old content, with a path) is rewritten to the new shape; a file with one added person rule is kept and named in `gaps`; a file that does not parse is kept and named. A fourth: running the step twice on a fresh repository writes once.
- **The allow list covers what the skills run.** Extend `test/reconcile/init-agent-commands.test.ts` (it already checks allow and deny against the two skills' commands) with the four sessions' scripts, read from the `SKILL.md` text where it can be, so a skill that gains a script call and a settings file that does not allow it fail together.
- **The unit tests state the rule.** `packages/domain/test/adoption.test.ts:824` compares `agentSettingsContent('/opt/plot/skills/plot/scripts/')` with the written file; it changes with the signature.

Plus the repo gates. Commit, then run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints; the suites in the `CI suites` config key run in CI and a failure there comes back as a correction. Do not run `test:e2e` locally. The slice touches no `.sh` file, so `scripts/check-shell-lines.sh` has nothing to charge; if you touch one, pay for growth in the same change. Write functions you add or rewrite as arrows, and write TSDoc that states what an export does, its parameters, its result and how it fails, with no history of the decision. Add one changeset (`'plot': patch`, description first, the `bumps:` block last, `plot-init: patch` inside it) — the plan names `'plot': minor` for the README slice, so this one stays a patch. Do not commit a rebuilt `board-server.mjs` or any other generated bundle.

### Bookkeeping

Open the PR with `../plot/scripts/plot-open-pr.sh` (add `--draft` while the work moves), which records `→ #<number>` in the plan. Never run `gh pr create` and never edit the plan by hand. Push the first real commit as soon as it exists. Put "resolves #4335" in the PR body.

### Scope guard

This branch owns `packages/domain/src/rules/adoption.ts`, its tests (`packages/domain/test/adoption.test.ts`), `packages/board/src/server/entry/adopt.ts` and its test (`packages/board/test/unit/adopt.test.ts`), `test/reconcile/init-agent-commands.test.ts`, `skills/plot-init/SKILL.md` and `skills/plot-init/README.md`, and a changeset. `feature/plot-init-offers-the-board` (#4332) merged and changed the same files (`adoption.ts`, `adopt.ts`, both `plot-init` skill files and their tests), so read its version of each before you edit. The later slices of the plan (`infra/the-30-minute-path-is-tested`, `docs/the-readme-leads-with-the-path`) read the settings file only through the path test. Check `git log origin/main -- packages/domain/src/rules/adoption.ts` before you start.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
