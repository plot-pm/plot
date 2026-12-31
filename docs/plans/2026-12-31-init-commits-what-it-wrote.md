# Init commits what it wrote

> `/plot-init` asks once whether to commit the files it wrote, and on a yes it makes one local commit of exactly those paths, so the first `/plot-idea` commit holds only the plan.

## Status

- **State:** Draft
- **Type:** bug
- **Issue:** #4416
- **Review:** pr
- **Impl:** own branches
- **Shape:** I — one command's writes and one commit step; nobody special

## Changelog

- `/plot-init` asks whether to commit the files it wrote and, on a yes, commits exactly those files in one local commit. It pushes nothing. A file that had uncommitted changes before the adoption stays out of the commit, and the summary names it with the command that commits it.

<!-- Board impact: none. The change is in skills/plot-init/SKILL.md, skills/plot/scripts/plot-write-config.sh, skills/plot/scripts/plot-install-hooks.sh, the plot-adopt.mjs entry (packages/board/src/server/entry/adopt.ts) and the adoption rule; the board reads none of the new record. -->

## Motivation

#4416: `/plot-init` leaves every file it writes uncommitted. The path eval's tracer ran the init case three times with `claude plugin eval` 2.1.352 on 2026-12-24. After each run, `git status` in the sandbox showed `M .gitignore`, `M CLAUDE.md` and three untracked skeleton files. `skills/plot-init/SKILL.md` names no step that commits the adoption.

The next step on the path is `/plot-idea`, which commits a plan. A person who has not committed the adoption gets the adoption files in the plan's commit, or in a later `git add -A`. The init case passes 3 of 3 today only because its grader accepts every uncommitted path that the closing summary names (`evals/path/run.ts:196-202`, written for #4416).

Today the writes come from three places:

- `plot-write-config.sh` appends `## Plot Config` to the hub doc, appends the `.gitignore` lines, and through `plot-adopt.mjs` creates the files the adoption rule decides (`createFiles`, `adopt.ts:345`), which includes `.plot/agent-settings.json` on a yes to the board-session question. The entry prints the paths it created as `created`.
- The skill's prose: an agent runs `mkdir -p` and `touch` for `docs/plans/active/.gitkeep` and `docs/plans/delivered/.gitkeep`, and copies and adapts `.plot/templates/plan.md` (`skills/plot-init/SKILL.md:694-705`).
- `plot-install-hooks.sh`, on a yes in step 4, writes `.claude/settings.json` in the repository (`plot-install-hooks.sh:144`).

No list names all of them, so a commit step that trusted the agent's memory would be a rule, not a gate.

Decided with jwloka on 2026-12-31 from the two outcomes #4416 offers: init commits on a yes.

## Design

### Approach

- `[decision-a-record-names-the-writes]` Every adoption writer appends the paths it wrote to one record, `.plot/state/adoption.json`, which lists each path once with `wrote` and, where the path was not clean before the write, `dirty-before`. `.plot/state/` is ignored by the `.gitignore` lines the adoption writes, so the record is never committed. Each writer reads `git status --porcelain -- <path>` for every path it is about to write, before it writes it. A path is `dirty-before` where that reading prints any line: a modified or staged tracked file, and also an existing untracked file (`??`), so a person's never-committed `CLAUDE.md` never goes into the adoption commit whole. A path that did not exist reads as clean. `plot-write-config.sh` records every path it wrote: the hub doc, `.gitignore` where it appended text, and each path in `created`. `plot-install-hooks.sh` merges its entries into an existing `.claude/settings.json` (`plot-install-hooks.sh:144-168`), so it takes the same reading for that file before it writes and records it. A dry run and a refusal record nothing.
- `[decision-the-skeleton-is-the-command-s]` The two `.gitkeep` files and the plan template copy move from the skill's prose into the adoption: the rule decides them as adoption files, the entry creates them with its exclusive write, and they arrive in `created`. The entry reads the shipped template and hands its text to the rule as a reading. The skill keeps the adaptation (the Definition of Done, and the content language where the probe found one), and it edits the template only where the command's `created` list names `.plot/templates/plan.md`. An existing file at any of the three paths is kept, as `createFiles` already keeps an existing file, and the skill does not edit an existing template.
- `[decision-one-commit-on-a-yes]` After step 5's verify and before step 6's board offer, the skill asks once: *Commit the files Plot wrote?*, default yes, and lists the paths. On a yes it runs `node plot-adopt.mjs commit`. The entry reads the record and sorts each recorded path into one of two lists. A path goes to `left`, with its reason, where it is `dirty-before`, or where `git check-ignore` reports it ignored (a repository that ignores `.claude/`, for example): `git add` refuses an ignored path without `-f`, and one such path would otherwise stop the whole commit. Every other path is staged and committed with `git commit -- <paths>`, so changes the person staged elsewhere stay out. The entry prints `{committed, sha, branch, left}` as one JSON line, where `left` holds `{path, reason}` with the reason `dirty-before` or `ignored`. The subject follows the commit style step 2 confirmed: `chore: adopt Plot` for conventional commits, `Adopt Plot` otherwise. It pushes nothing: on a protected default branch the push is the person's, by a PR or otherwise. On a no, the entry is not run, and the summary names each path and the one command that commits them.
- `[decision-the-commit-refuses-by-name]` `plot-adopt.mjs commit` refuses `unattended` under `PLOT_UNATTENDED=1` before it reads anything, `no-record` where the record is absent or does not parse, `nothing-to-commit` where every recorded path is `dirty-before` or unchanged, and `commit-failed` with git's first error line where `git commit` exits non-zero (a commit hook that refuses the subject, for example). A refusal commits nothing and leaves the files where they are. The summary names each path in `left` with its reason: a `dirty-before` path with `git add <path> && git commit`, and an ignored path with no command, because the repository chose to ignore it. Unattended, init already stops in step 2 before it writes anything, so it never reaches the question.
- `[decision-the-eval-reads-a-clean-tree]` The init case's persona (`evals/path/mocks/person/_server.md`) answers yes to the commit question, and states its answer to the board-session question: no, the default, because Ada starts no agents from the board. The grader at `run.ts:196-202` changes from "every uncommitted path is one the summary reports" to three readings: the work clone has no uncommitted or untracked path; `HEAD` is one commit past the scaffold's last commit; and that commit's files equal the `committed` list that `plot-adopt.mjs commit` printed, read from the trace, which holds at least the hub doc, `.gitignore`, the two `.gitkeep` files and the template. The expected set comes from the record, so a yes to the board-session question, which adds `.plot/agent-settings.json`, does not fail a correct run. The `node22` case varies the init case and takes the same readings.

### Kept behaviour

- `plot-write-config.sh` prints the entry's JSON answer on stdout whatever the outcome, and an unattended caller reads `unasked` from it (`plot-write-config.sh:120-135`). A refusal writes nothing, not the section and not the `.gitignore` lines, and `--dry-run` writes nothing.
- The hub doc is appended to and never spliced, and the `.gitignore` lines are appended and never rewritten (`plot-write-config.sh:170-205`).
- `createFiles` keeps an existing file and replaces a file only where it still holds the text the rule names (`adopt.ts:345-365`). `.plot/agent-settings.json` keeps its marker rule (`skills/plot-init/SKILL.md:728`).
- `plot-adopt.mjs roles` writes no record and commits nothing; init does not call it (`skills/plot-init/SKILL.md:742`).
- Step 2's unattended stop creates no file (`skills/plot-init/SKILL.md:584-590`), and step 6's board offer and its unattended line stay as they are.
- `plot-install-hooks.sh` reports an existing hook entry and changes nothing it did not write.
- The other path cases (`idea`, `approve`, `implement`, `board`, `second-install`, `reused-name`) read their own scaffolds and keep their readings.

### Open Questions

- [x] `[question-push]` Does init push the commit? No: the default branch may be protected, and a refused push after a local commit leaves the person to repair a state they did not ask for. The summary names the branch and the commit.

## Slices

### Adoption commit

- `bug/init-commits-what-it-wrote` — every adoption writer records its paths in `.plot/state/adoption.json`, the skeleton and template become adoption files, and `plot-adopt.mjs commit` commits the recorded paths on the skill's yes <!-- builds: the adoption record, and the commit subcommand of plot-adopt.mjs -->

### Init eval

- `bug/the-init-eval-reads-a-clean-tree` — the init and node22 cases answer yes to the commit question and read a clean work clone and one adoption commit <!-- builds: the init case's clean-tree reading in evals/path/run.ts -->

## Done when

- **Adoption commit:**
  - A test runs `plot-write-config.sh` in a scratch repository whose `CLAUDE.md` holds an uncommitted edit, then `plot-adopt.mjs commit`: the commit holds `.gitignore`, the two `.gitkeep` files and the template, `CLAUDE.md` is in `left`, and the person's edit is still uncommitted in it. A naive `git add -A` commits the edit, and this catches it.
  - A file the person staged before the adoption stays staged and out of the commit.
  - An existing untracked `CLAUDE.md` is `dirty-before` and goes to `left`.
  - `plot-install-hooks.sh` run over a `.claude/settings.json` with an uncommitted edit records it `dirty-before`, and the commit leaves the file and the edit out.
  - In a repository whose `.gitignore` ignores `.claude/`, the commit leaves `.claude/settings.json` in `left` with the reason `ignored` and commits every other recorded path.
  - An existing `.plot/templates/plan.md` is kept unchanged and is not in the record.
  - `--dry-run` and a refused adoption write no record; `plot-adopt.mjs commit` then refuses `no-record`.
  - `PLOT_UNATTENDED=1` refuses `unattended` and reads no record; a commit hook that exits 1 gives `commit-failed` with its first line, and the files stay uncommitted.
  - `plot-install-hooks.sh` on a yes adds `.claude/settings.json` to the record, and the commit holds it.
  - `skills/plot-init/SKILL.md` states the question, the commit, what stays out and why, and that nothing is pushed; it edits the template only where `created` names it; its Model Guidance table names the new step; the prose `mkdir`/`touch`/copy lines are gone.
- **Init eval:**
  - The init case passes 3 of 3 against `main` with the clean-tree readings, and `evals/path-results.md` holds the row. The init scaffold holds no `.plot/templates/plan.md`, so the case covers the template the skill adapts after the command created it.
  - With step 5's commit question removed from `/plot-init`'s skill in a scratch copy, the case scores at most 1 of 3.
  - `evals/path/README.md` no longer says `/plot-init` commits nothing (`README.md:28`) and names the readings.

## Notes

- 2026-12-31: plan written for #4416. jwloka chose the commit on a yes over a summary that names the paths.
- 2026-12-31: hand review on `d9b3516` (H0 M4 L1): every writer reads each path before it writes, an untracked path counts as dirty, ignored paths go to `left`, the skill edits only a template the command created, and the eval's expected files come from the commit's own list.
