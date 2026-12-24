## Implementation brief — a-rerun-finishes-what-a-crash-left (slice: The docs say what a hold promises)

- **Plan (canonical):** docs/plans/2026-12-19-a-rerun-finishes-what-a-crash-left.md on main
- **Approved:** 2026-12-23, Jan Wloka, plan-PR #4322 merged
- **Branch:** `docs/the-docs-say-what-a-hold-promises` (base: `main`)
- **Ends as:** one PR to main
- **Review of the code:** the `plot/review` check and a person, per repo convention

The slice above it, `bug/a-rerun-finishes-what-a-crash-left`, merged as #4414. No slice waits on this one. It is the last slice of the plan: when it merges, the plan can be delivered.

### What to build

Three docs edits and one regenerated file. No code, no test, no changeset (Type `bug`, but this slice changes prose only; add a changeset only if `scripts/check-changeset-packages.sh` or CI asks for one).

1. **`CLAUDE.md`, the paragraph "A person's hold of a PR, and only a person writes it."** (line 288 on main at 2026-12-24). Add one sentence that states what a hold promises: a hold stops every merge run that starts after it is written. Put it after the sentence that says `handMerge` refuses a held PR as `person-hold` or `pr-hold-unreadable` before any check. Do not add a sentence about the Bitbucket head limit: `CLAUDE.md` already states it beside the merge command (`[decision-hold-promise-in-words]`).
2. **`AGENTS.md`.** Regenerate it with `./scripts/check-agents-md.sh --write`. Never edit it by hand; CI refuses a mirror that differs.
3. **`skills/plot-sprint/SKILL.md`, the `state-unchanged` line of the Start subcommand** (line 502 on main at 2026-12-24: "`state-unchanged` — it is already Active. Nothing to do."). Keep "Nothing to do" for the normal case, and add the repair of a crashed transition: where a transition died after its write, so that the file reads the new state with no receipt and no active link, restore the sprint file with `git checkout -- <file>` and run the command again. `plot-sprint-state.sh` commits nothing, so the restore loses nothing, and the rerun writes the receipt and the link. Check whether the Commit and Close subcommands list `state-unchanged` too; where they do, say the same repair there or point to this line, so the three places agree.

The plan is canonical. Where this brief and the plan differ, the plan wins.

### The decisions the plan settles — do not re-derive them

**The hold's promise is stated as the model shows it, and no wider `[decision-hold-promise-in-words]`.** A hold written while a merge run is between its read and its merge call does not stop that run. No rule that reads a record and then calls the host can prevent that. So the sentence must say "every merge run that starts after it is written", not "a held PR cannot merge". The race is out of scope: `adopt-formal-models` `[question-host-side-hold]` owns a hold that the host enforces. Do not add a sentence that promises more, and do not change `handMerge`, `prPersonHold` or the controller gate.

**A crashed sprint transition stays a person's repair `[decision-sprint-repair-stays-with-a-person]`.** `plot-sprint-state.sh` and `packages/domain/src/transitions/sprint.ts` do not change, and `state-unchanged` stays a refusal (`sprint.ts:238`). The rejected alternative was a rerun that writes the receipt because the file already reads the new state: that receipt would also pass a hand edit of `State:`, which `plot-state-gate.sh` exists to refuse. So the docs name the restore-and-rerun repair. They must not suggest a hand edit of `State:`, a hand-made symlink, or `plot-state-receipt.sh --unowned`.

**`CLAUDE.md` is the source and `AGENTS.md` is generated.** Change the text in `CLAUDE.md` only, then run the generator.

### Done when

The plan's slice line names the three edits, and its `tests:` annotation reads `none; read in review`. Plus these checks, which a naive edit fails:

- `./scripts/check-agents-md.sh` passes: an edit of `CLAUDE.md` without the regenerated `AGENTS.md` fails CI.
- The hold sentence names "starts after it is written" (or the same limit in other words): a sentence that says a hold stops every merge overstates the rule.
- The sprint repair names `git checkout -- <file>` and the rerun, and names no hand edit.
- Prose follows the repo style: one paragraph or list item per line, no hard wrap, ASD-STE100 present tense for behaviour and the imperative for the repair.

For checks, commit, then run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. `scripts/check-shell-lines.sh` refuses a pull request whose shell under `skills/` is longer than at its merge base; this slice touches no `.sh` file, so it must not change one.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh`, which records `→ #<number>` in the plan. Do not run `gh pr create`, and never edit the plan by hand. Push the first real commit as soon as it exists.

### Scope guard

This branch owns `CLAUDE.md` (the one hold paragraph), `AGENTS.md` (generated) and `skills/plot-sprint/SKILL.md` (the `state-unchanged` lines). Nothing else.

In flight on 2026-12-24: the slices of `the-path-is-evaluated` after its tracer (#4418 merged), which own `evals/path/` and test harness files. They do not touch these three files.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
