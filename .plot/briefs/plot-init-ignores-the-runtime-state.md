## Implementation brief — one-person-one-agent-path (slice: Init ignores Plot's runtime state)

- **Plan (canonical):** docs/plans/2026-12-19-one-person-one-agent-path.md on main
- **Approved:** 2026-12-19, jwloka, plan-PR #4306 merged
- **Branch:** `bug/plot-init-ignores-the-runtime-state` (base: `main`)
- **Ends as:** one PR to `main`, opened with `plot-open-pr.sh`
- **Review of the code:** per repo convention (PR review; the plan's `Review: pr`)

This slice has no `waits:` line. It follows `bug/plot-idea-writes-an-approvable-plan` (#4372, merged) in heading order and holds the last stop of the measured path (#4360). The slices below it (`infra/the-30-minute-path-is-tested`, the README) wait on it: the path test asserts a clean `git status` after the board and an approval.

### What to build

A fresh repository that ran `/plot-init`, started the board and approved a plan in session shows untracked Plot files in `git status`. The measured run of 2026-12-21 (`docs/internal/path-measurements/2026-12-21.md`, stop 4, #4360) found them: the board writes `.plot/state/board.pid`, `.plot/state/board.port` and `.plot/logs/board.log`, and an in-session approval appends a row to `.plot/state/in-session-approvals.tsv`. The next `git add -A` in that repository commits a pid and a console log.

Today init's only `.gitignore` write is the `Worktree root` line. `plot-write-config.sh` (lines ~197-215) appends `$ignore_line`, which `composeAdoption` returns as the single string `ignoreLine` (`packages/domain/src/rules/adoption.ts`, `ignoreLineFor`). Change init so its `.gitignore` write also covers every path Plot writes as machine-local runtime state.

Start from the measurement, not from a list: in a sandbox repository run init, `plot-boardctl.sh --start`, and an in-session approve, then read `git status --porcelain --untracked-files=all`. Every untracked path Plot wrote is a path the ignore list must cover. The grep over `origin/main` found these writers: `.plot/state/` (board pid, port, `in-session-approvals.tsv`, and more), `.plot/logs/` (`plot-boardctl.sh:98`), and `.plot/agents/` (the registry, where the repository declares one). This repository's own `.gitignore` carries the same lines with the reason for each; mirror its comments in the block init appends. Do not ignore `.plot/briefs/`, `.plot/templates/`, `.plot/panels/`, `.plot/hold` or `.plot/agent-settings.json`: those are project content and stay committed.

The ignore block is written under the same rules as today's line: append, never rewrite; skip a line already present (`grep -qxF`); create the file only when absent; write only on the confirmation step 2 already took (`skills/plot-init/SKILL.md`, "Never write `.gitignore` without the confirmation from step 2"). The runtime-state lines belong to the same confirmed decision as the config section, so the skill's step 2 states them in the `.gitignore` preview and `--dry-run` prints them.

### Decisions the plan settles — do not re-derive them

**The rule lives in the domain, the file write in the script.** `composeAdoption` decides what the ignore list is; `plot-write-config.sh` only appends what the answer carries. Hardcoding the paths in the shell is the defect this repository's layering rule names: a duplicated rule needs a corpus test and the shell pays for it in lines. The answer's `ignoreLine: string` (read at `plot-write-config.sh:139`) becomes a list of lines, or gains a sibling list. Pick one shape, update `packages/board/src/server/entry/adopt.ts` (its documented JSON, line ~29) and every reader of `ignoreLine` together.

**The runtime-state lines are written whether or not a worktree root is.** A single-person repository gets no `Worktree root` (`bug/plot-init-speaks-to-one-person`, #4366) and so, today, gets no `.gitignore` write at all. That is the exact case this slice fixes. A test that only exercises a repository with a worktree root passes with the defect present.

**An absolute worktree root still writes no root line** (`ignoreLineFor` answers `''`; writing a line that matches nothing is the reassuring-but-wrong direction). The runtime-state lines are unaffected by it.

**Ignore the directory, not the file names.** `.plot/state/` and `.plot/logs/`, as this repository does. A list of file names (`board.pid`, `board.port`, …) goes stale the next time Plot writes a new state file.

**Rules carried over unchanged:** absent is not false (a missing `.gitignore` is created, not treated as "already ignored"); read the exit code, not the emptiness of stdout; `git check-ignore -q <path>` is the proof that a path is ignored, and a grep of the `.gitignore` text is not.

### Done when

The plan's slice is the specification: `/plot-init`'s `.gitignore` write covers every path Plot writes as machine-local runtime state, so starting the board and an in-session approval leave `git status` clean. The slice's test fails first.

Assertions that exist because a naive implementation passes without them:

- **After init, `git check-ignore -q` exits 0 for each path the board and the approval write**, taken from a real run (board started, plan approved in session), not from the list the implementation wrote. A test that compares the `.gitignore` text with a constant list passes when the list is incomplete.
- **A repository with no `Worktree root` still gets the runtime-state lines.** Catches the implementation that hangs the new lines on `ignoreLine !== ''`.
- **A second init run appends nothing** (the file is byte-identical). Catches a block that doubles on every run.
- **A `.gitignore` the person wrote keeps every line it had, in order**, and one that lacks a final newline gets one before the block. Catches a rewrite in place of an append.
- **`.plot/briefs/` and `.plot/agent-settings.json` stay unignored** (`git check-ignore -q` exits 1). Catches an over-wide `.plot/` rule.
- **`--dry-run` prints the lines and writes nothing.**

Plus: build artifacts and changeset per the repo's rules (the changeset is the plan's one `'plot': minor` in the README slice, so this slice adds none unless the repo's gate asks). Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints; the suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. List no full suite, and do not run `test:e2e` locally.

`scripts/check-shell-lines.sh` refuses a pull request whose shell under `skills/` is longer than at its merge base. This slice touches `plot-write-config.sh`, so growth is paid for in the same change: remove shell elsewhere, or write the rule in the domain and ask it through a bundle, which is the route above. The gate counts commands, not lines: joining statements with `;` or `&&`, or folding `fi` or `done` onto the line before, is not a payment. The gate stores no number and has no override. If the list needs a loop in the shell, a looped `grep -qxF` append replaces the single-line block rather than adding beside it.

New functions in `packages/domain/src/` are arrow functions (`export const f = (…) => …`), and a function you write anywhere else is an arrow too. The TSDoc states what the function does, takes, returns and how it fails; the reasoning goes in the commit message.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (add `--draft` while the work moves). It records `→ #<number>` in the plan. Do not run `gh pr create`, and do not edit the plan by hand. Push the first real commit as soon as it exists. If a PR project board is configured, set the new PR to "Ready" with `plot-update-board.sh`.

### Scope guard

This branch owns: the ignore decision in `packages/domain/src/rules/adoption.ts` and its tests, `packages/board/src/server/entry/adopt.ts`, `skills/plot/scripts/plot-write-config.sh`, the `.gitignore` passages of `skills/plot-init/SKILL.md` (steps 2 and 3, and the paragraph at ~line 623), and the test that drives init in a sandbox.

Other slices of this plan touch neighbouring files and none runs at once with this one (slices of one plan run in heading order): `bug/plot-init-speaks-to-one-person` (#4366) changed init's proposal for the `Worktree root` and its ignore line, so read its merged diff before you edit the same lines; `infra/the-30-minute-path-is-tested` asserts the clean `git status` this slice delivers.

If you find something the plan did not anticipate (a runtime path the measurement shows and this brief does not name), cover it and name it in the PR body; report anything outside init's `.gitignore` write rather than improvising there. The untracked `.plot/fixer/` directory in the operator's own checkout is a different writer (the runtime's fixer, outside this plan) and is out of scope.
