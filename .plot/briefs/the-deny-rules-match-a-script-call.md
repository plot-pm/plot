## Implementation brief — the-deny-rules-match-a-script-call (slice: The deny rules match a script call)

- **Plan (canonical):** `docs/plans/2026-12-21-the-deny-rules-match-a-script-call.md` on main
- **Approved:** 2026-12-22, Jan Wloka, plan-PR #4384 merged
- **Branch:** `bug/the-deny-rules-match-a-script-call` (base: `main`)
- **Ends as:** one PR to main
- **Review of the code:** the `plot/review` status and a person; the worker never merges

One slice, one branch, no waits. The patterns, the shared matcher and the table test land together in one change (plan, Notes).

### What to build

The observed failure: the agent settings that `/plot-init` writes deny 23 scripts as `Bash(*S*)` and 7 script calls as `Bash(*S sub)` / `Bash(*S sub *)`. Under Claude Code's matcher, where `*` is any run of characters anchored at both ends, `Bash(*plot-deliver.sh*)` refuses `git add skills/plot/scripts/plot-deliver.sh`, and `Bash(*plot-host.sh pr-merge *)` refuses `git commit -m "fix plot-host.sh pr-merge quoting"`. A deny wins over the `Bash(git add *)` and `Bash(git commit *)` allows, and a `claude -p` session has no person to answer, so a Start work session whose plan edits a Plot script stops (#4339, F5 of the PR #4338 review).

Build, in `packages/domain/src/rules/adoption.ts`:

1. One arrow function that maps a script name, or a `script sub` call, to its command-position forms: absolute path (`/*S`, `/*S *`), dot-relative path (`.*S`, `.*S *`), bare name (`S`, `S *`), and an interpreter in front (`bash *S`, `sh *S`, `node *S`, each also with ` *`). Each form is wrapped as `Bash(…)`.
2. `AGENT_SCRIPT_DENY_CALLS` and `AGENT_DENY_SCRIPTS` hold bare names (`plot-host.sh pr-merge`, `plot-deliver.sh`), not `*`-patterns. `AGENT_DENY` builds both lists through the new function. `AGENT_DENY_RULES` (the `git`/`gh` rules) is unchanged.
3. `ruleMatches(rule, command)`, an exported arrow with factual TSDoc, that moves the matcher now at `test/reconcile/init-agent-commands.test.ts:142-148` (`matches`) into the domain unchanged in behaviour.
4. `test/reconcile/init-agent-commands.test.ts` imports `ruleMatches` from `../../packages/domain/src/rules/adoption.ts` (the file already imports `AGENT_SETTINGS_STALE_REASON` from there, line 27) and deletes its local `matches`; its two callers are `permits` (line 156) and the anchored-allow test (line 387).
5. A table test in `packages/domain/test/adoption.test.ts` (below).
6. Doc text: the TSDoc of `AGENT_DENY_SCRIPTS`, `AGENT_SCRIPT_DENY_CALLS` and `agentPermissions`, the deny paragraph in `skills/plot-init/SKILL.md` and the agent-settings paragraph in `skills/plot-init/README.md`.

The plan is canonical; this brief only orders it and pins the line numbers to today's main.

### Settled decisions — do not re-derive them

**Option (b): command position, with named gaps (`[question-coverage]`, answered by jwloka 2026-12-21).** Option (a), keep `*S*`, is the defect itself: a session cannot stage, diff or commit a Plot script. Option (c), add `*/S` and `*/S *` to cover `skills/plot/scripts/plot-deliver.sh`, refuses `git add skills/…/S` again, so it fails the issue's Done-when. Do not add `*/S`, and do not add any form that starts with `*`: the test asserts no deny rule starts with `*`.

**The deny is the second line, so its gaps are accepted.** The allow list names no merge, delete or release call (`AGENT_SCRIPT_CALLS`, now `adoption.ts:825-845`), so under the written settings a command outside it already stops an unattended session; `plot-approve-command.mjs` and `plot-deliver-command.mjs` refuse `PLOT_UNATTENDED=1`; and `plot-state-gate.sh` refuses a `State:` change without a receipt. The gaps — a no-dot relative path, an env or variable prefix (`FOO=1 …`, `$DIR/…`), `env`/`exec`/`xargs`/`eval`/`$(…)`, any interpreter other than `bash`/`sh`/`node` — stay open. Do not try to close them with more `Bash(…)` patterns: a pattern cannot read the parsed command word. A later hook gate, in a separate plan, closes them.

**Interpreters are exactly `bash`, `sh`, `node` (`[question-interpreters]`).** `zsh`, `python` and others are out; the three are the ones the shipped skills and launchers use.

**A subcommand deny keeps its exact word (`[decision-subcommand-stays]`).** Every call form ends with `sub` or `sub *`, never `sub*`, so `plot-host.sh pr-merge` does not refuse `pr-merged` — the allow list needs `pr-merged` (`AGENT_SCRIPT_CALLS`).

**One matcher, owned by the domain (`[decision-one-matcher]`).** The alternative, a second copy in `adoption.test.ts`, lets the two tests drift on what a rule matches. Name it `ruleMatches`; it is an arrow (`packages/domain/**` style rule), and its TSDoc says what it does, not why.

**One mapping function for both lists (`[decision-command-position]`).** Do not hand-write 30 × 12 literals; the list stays a list of names and the forms are derived, so a new script name gets every form.

**The docs name the reach and the gaps, including a person's broader allow rule (`[question-other-settings]`).** Under `Bash(*)` or `Bash(skills/plot/scripts/*)` from another settings file, `skills/plot/scripts/plot-deliver.sh` or `env /…/plot-deliver.sh` runs and no deny refuses it. The three doc sites must say that, not "in any directory" or "by name".

**Carried-over invariants.** The allow list does not change: no allow rule starts with a wildcard, and each script allow names the install path (existing test at `adoption.test.ts:978-982`). The marker logic (`agentSettingsKind`) is unchanged: a marked file is rewritten with the new deny list, an unmarked one is kept. Plot's own `.plot/agent-settings.json` has no marker; leave it untouched.

### Done when

The plan's Done-when items (the slice's `tests:` comment) are the specification. The assertions a naive implementation passes without:

- **Every one of the 23 scripts, `git add`-ed by its repository-relative path, is permitted** under `agentPermissions(DIR)` and `ruleMatches` — not just `plot-deliver.sh`. Catches a mapping that leaves one name in the old `*S*` form, or a stray `*/S`.
- **`git diff --`, `git log --`, `git show HEAD:` and `git commit -m` naming a script are permitted, and `git commit -m "fix plot-host.sh pr-merge quoting"` is permitted.** Catches a call form that still starts with `*`.
- **Refused, each through a deny rule:** `/opt/x/plot-deliver.sh`, `../plot/scripts/plot-deliver.sh --release 1.0.0 s`, `bash /opt/x/plot-push-main.sh`, `node /opt/x/board/plot-deliver.mjs s`, bare `plot-sprint-state.sh`, `/opt/x/plot-host.sh pr-merge 12`, `node /opt/x/board/plot-ask.mjs merge 12 abc`, and each script in each form with and without arguments. Catches a mapping that drops the no-argument form or one invocation form.
- **A refused call inside `cd /x && <call>` is refused after the test splits the compound as Claude Code splits it** (on `&&`, `||`, `;`, `|`). Keep the split in the test; the plan exports only `ruleMatches`. Catches a test that matches the whole compound line, where `cd` makes no deny match and the row passes for the wrong reason.
- **`/opt/x/plot-host.sh pr-merged 12` matches no deny rule.** Catches `sub*` endings.
- **No deny rule starts with `*`.** Catches a regression to the broad form.
- **The old assertions at `adoption.test.ts:964-975`** (`Bash(*plot-host.sh pr-merge)`, `Bash(*plot-deliver.sh*)` …) are replaced by the new forms; they fail after the change by design. The new rows must fail before the change (the plan says so); check that by running them on main's code first.
- **`test/reconcile/init-agent-commands.test.ts` still passes under the imported matcher:** the `refused`/`needed` lists (lines 342-365) and every script call in the session skills' `SKILL.md` text still match an allow rule and no deny rule.

Plus: no generated bundle in the PR diff (`scripts/check-no-bundle-diff.sh`); a changeset per CLAUDE.md Versioning, because the domain rule ships in `plot-adopt.mjs` — description first, `bumps:` last (`plot-init: patch` is the natural level), with `plan: docs/plans/2026-12-21-the-deny-rules-match-a-script-call.md`. Tests: run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints; CI suites run in CI. List no full suite. `scripts/check-shell-lines.sh` refuses shell growth under `skills/`; this slice should add no shell, and any growth is paid in the same change.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (never `gh pr create`). Never edit the plan by hand. Push the first real commit as soon as it exists.

### Scope guard

This branch owns: `packages/domain/src/rules/adoption.ts` (the deny lists at 857-917, the new mapping function, `ruleMatches`, the `agentPermissions` TSDoc at 934-944), `packages/domain/test/adoption.test.ts` (the agent-commands `describe` at 902 onward), `test/reconcile/init-agent-commands.test.ts` (matcher import only, plus rows if needed), the deny paragraph of `skills/plot-init/SKILL.md` (line 724) and the agent-settings paragraph of `skills/plot-init/README.md` (line 185), and one changeset.

Shared files with other W52 branches:

- **`packages/domain/src/rules/adoption.ts` with `bug/controllers-read-no-email`.** That plan rewrites the `'Bash(git config user.email)'` literal in `AGENT_GIT_RULES` (line 759, block 744-772). This slice edits 857-948. The hunks do not touch, but both change the generated `settings` output only if one changes a rule's value; controllers-read-no-email keeps the value. Do not reorder or reformat `AGENT_GIT_RULES`. If that branch lands first, rebase; expect a clean merge.
- **`bug/local-checks-read-the-definition-of-done`** cites `adoption.ts:1151` only as a reading; its builds name `rules/local-checks.ts`. No overlap expected.
- **`bug/a-merged-release-reads-released`, `bug/a-blind-scan-names-its-error`, `bug/a-lost-localhost-passkey-can-be-replaced`, `bug/approve-decides-on-the-booked-plan`** (plan `every-booking-decides-on-the-booked-plan`): none names `adoption.ts`, the two test files or `skills/plot-init/`.

Unanticipated by the plan; report, do not improvise:

- The absolute-path forms `/*S` and `/*S *` match any command that starts with `/` and ends with or contains `S `, so `/usr/bin/git add skills/plot/scripts/plot-deliver.sh` and `/usr/bin/git commit -m "x plot-deliver.sh y"` are still refused. The same holds for `.*S` (`./scripts/x.sh plot-deliver.sh`) and `bash *S` (`bash -c "git add … plot-deliver.sh"`). The plan's permitted rows all start with bare `git`, so the table passes. Name this in the PR body; do not narrow the forms further without a person.
- All line numbers in the plan drifted after `1bbc5487d` (the Sprint owner change, 2026-12-21) added about 51 lines to `adoption.ts`; see the drift list below.

Line drift, plan → main at `fe7639126`:

- `AGENT_DENY_SCRIPTS` `adoption.ts:827-851` → `878-902`
- `AGENT_SCRIPT_DENY_CALLS` `:812-820` → `863-871`
- `callRules` `:859` → `910`
- `AGENT_DENY` `:862-866` → `913-917`
- `agentPermissions` TSDoc `:885-893` / `:891` → `934-944` / `942`
- `Bash(git add *)`, `Bash(git commit *)` `:716-717` → `767-768`
- `AGENT_SCRIPT_CALLS` `:774-794` → `825-845`
- deny rationale TSDoc `:806-811` → `857-862`
- `adoption.test.ts:900-911` → `964-975`
- `skills/plot-init/SKILL.md:691` → `724`
- `skills/plot-init/README.md:181` → `185`
- `test/reconcile/init-agent-commands.test.ts:142-148` holds.
