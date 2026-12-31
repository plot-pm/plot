# Init commits what it wrote

> `/plot-init` asks once whether to commit the files it wrote, shows the paths it will commit, and on a yes makes one local commit of every path that changed after its first write, so the first `/plot-idea` commit holds only the plan.

## Status

- **State:** Approved
- **Type:** bug
- **Sprint:** holds-and-releases-run-clean
- **Issue:** #4416
- **Review:** pr
- **Impl:** own branches
- **Shape:** I — one command's writes and one commit step; nobody special
- **Approved:** 2026-12-31, Jan Wloka, plan-PR #4459 merged
- **Started:** 2026-12-31, Jan Wloka, `bug/init-commits-what-it-wrote`

## Changelog

- `/plot-init` lists the paths that changed after its first write and asks whether to commit them. On a yes it commits those paths in one local commit and pushes nothing. The list holds every such path, also one that the person or another tool changed while init ran. A file that had uncommitted changes before the adoption and whose content changed after the first write stays out of the commit, whoever changed it, and the summary names it with the command that commits it. A file with uncommitted changes that the adoption did not touch is in neither list.

<!-- Board impact: none. The change is in skills/plot-init/SKILL.md, skills/plot/scripts/plot-write-config.sh and the plot-adopt.mjs entry (packages/board/src/server/entry/adopt.ts); the board reads none of the new record. -->

## Motivation

#4416: `/plot-init` leaves every file it writes uncommitted. The path eval's tracer ran the init case three times with `claude plugin eval` 2.1.352 on 2026-12-24. After each run, `git status` in the sandbox showed `M .gitignore`, `M CLAUDE.md` and three untracked skeleton files. `skills/plot-init/SKILL.md` names no step that commits the adoption.

The next step on the path is `/plot-idea`, which commits a plan. A person who has not committed the adoption gets the adoption files in the plan's commit, or in a later `git add -A`. The init case passes 3 of 3 today only because its grader accepts every uncommitted path that the closing summary names (`evals/path/run.ts:196-202`, written for #4416).

Today the writes come from four places:

- `plot-write-config.sh` appends `## Plot Config` to the hub doc, appends the `.gitignore` lines, and through `plot-adopt.mjs` creates the files the adoption rule decides (`createFiles`, `adopt.ts:345`), which includes `.plot/agent-settings.json` on a yes to the board-session question.
- Step 3's prose: an agent runs `mkdir -p` and `touch` for `docs/plans/active/.gitkeep` and `docs/plans/delivered/.gitkeep`, and copies and adapts `.plot/templates/plan.md` (`skills/plot-init/SKILL.md:694-705`).
- Step 4's prose, on a signal and a yes: an agent writes `docs/plans/README.md` where `existing_systems` is non-empty, merges the plugin block into `.claude/settings.json` (`skills/plot-init/SKILL.md:755`, `:757`, `:895-898`), and adds notes to the hub doc.
- `plot-install-hooks.sh`, on a yes in step 4, merges its entries into `.claude/settings.json` (`plot-install-hooks.sh:144-168`).

A list kept by each writer would miss every write made from prose, and every writer a later change adds. A commit step that trusted the agent's memory would be a rule, not a gate. What all four share is that each changes the work tree after step 3 starts.

Decided with jwloka on 2026-12-31 from the two outcomes #4416 offers: init commits on a yes.

## Design

### Approach

- `[decision-a-snapshot-before-the-first-write]` `plot-write-config.sh` reads `git status --porcelain=v1 -z --untracked-files=all` before it writes anything, and reads `git hash-object` of the work-tree content of each path that reading lists (no hash for a listed path that is deleted). After its writes it stores the reading and the hashes in `.plot/state/adoption.json` with the commit `HEAD` names. In a repository with no commit yet, `HEAD` names nothing, and the record stores `head: null`. Step 3 is the first step of `/plot-init` that writes, so the snapshot shows the tree as the person left it. `.plot/state/` is ignored by the `.gitignore` lines the adoption writes, so the record is never committed. A dry run and a refusal store nothing.
- `[decision-the-commit-takes-the-difference]` `node plot-adopt.mjs commit` reads the record and the tree's status now, and sorts each path into one of two lists. A path goes to `committed` where it is new or changed now and was absent from the snapshot: that is every path an adoption step wrote, whoever wrote it. A path goes to `left`, with the reason `dirty-before`, where the snapshot already listed it and its content now differs from the stored hash, or it was deleted after the snapshot: a modified or staged tracked file, and also an existing untracked file (`??`), so a person's never-committed `CLAUDE.md` or an edited `.claude/settings.json` that the adoption merged into never goes into the commit. A path the snapshot listed whose content still equals the stored hash is in neither list: it is the person's own unfinished work, such as an edited `src/foo.ts`, and the summary does not name it. An ignored path never appears in either status reading, so it is never staged and cannot stop the commit. The entry stages the `committed` paths and runs `git commit -- <paths>`, so changes the person staged elsewhere stay out. It prints `{committed, sha, branch, left}` as one JSON line: `committed` is the list of paths in the commit, and `left` holds `{path, reason}`.
- `[decision-one-commit-on-a-yes]` After step 5's verify and before step 6's board offer, the skill runs `plot-adopt.mjs commit --dry-run`, which applies the same refusals as the commit, prints the same two lists and a `listId` (the SHA-256 of the sorted `committed` list), and commits nothing. Where the dry run refuses, `nothing-to-commit` included, the skill asks no question: the summary names the refusal and each `left` path with its command, and init continues to step 6. Otherwise it asks once: *Commit these files Plot wrote?*, default yes, and shows the `committed` list. On a yes it runs `plot-adopt.mjs commit --expect <listId>`, so the commit holds only the paths the person saw. The subject follows the commit style step 2 confirmed: `chore: adopt Plot` for conventional commits, `Adopt Plot` otherwise. It pushes nothing: on a protected default branch the push is the person's, by a PR or otherwise. On a no, nothing is committed, and the summary names each path and the one command that commits them. The skill keeps step 3's skeleton and template prose, with one change: it copies the template only where `.plot/templates/plan.md` is absent, and adapts only a copy it made in this run.
- `[decision-the-commit-refuses-by-name]` `plot-adopt.mjs commit` refuses `unattended` under `PLOT_UNATTENDED=1` before it reads anything, `no-record` where the record is absent or does not parse, `head-moved` where `HEAD` is no longer the commit the record names, or where the record stores `head: null` and `HEAD` now names a commit, `nothing-to-commit` wherever `committed` is empty, whatever the reason, so it never runs `git commit` with no paths, `list-changed` where `--expect` names a `listId` that differs from the list worked out now (a file saved while the question was open, for example), and the summary then names the paths that differ, and `commit-failed` with git's first error line where `git commit` exits non-zero (a commit hook that refuses the subject, for example). In a repository with no commit, where `HEAD` still names nothing, `git commit` makes the first commit, and the output names its branch. A refusal commits nothing and leaves the files where they are. The summary names each path in `left` with `git add <path> && git commit`. Unattended, init already stops in step 2 before it writes anything, so it never reaches the question.
- `[decision-the-eval-reads-a-clean-tree]` The init case's persona (`evals/path/mocks/person/_server.md`) answers yes to the commit question, and states its answer to the board-session question: no, the default, because Ada starts no agents from the board. The grader at `run.ts:196-202` changes from "every uncommitted path is one the summary reports" to three readings: the work clone has no uncommitted or untracked path; `HEAD` is one commit past the scaffold's last commit; and that commit's files equal the `committed` list that `plot-adopt.mjs commit` printed, read from the trace, which holds at least the hub doc, `.gitignore`, the two `.gitkeep` files and the template. The expected set comes from the command's own list, so a yes to the board-session question, which adds `.plot/agent-settings.json`, does not fail a correct run. The `node22` case varies the init case and takes the same readings.

### Kept behaviour

- `plot-write-config.sh` prints the entry's JSON answer on stdout whatever the outcome, and an unattended caller reads `unasked` from it (`plot-write-config.sh:120-135`). A refusal writes nothing, not the section and not the `.gitignore` lines, and `--dry-run` writes nothing.
- The hub doc is appended to and never spliced, and the `.gitignore` lines are appended and never rewritten (`plot-write-config.sh:170-205`).
- `createFiles` keeps an existing file and replaces a file only where it still holds the text the rule names (`adopt.ts:345-365`). `.plot/agent-settings.json` keeps its marker rule (`skills/plot-init/SKILL.md:728`).
- `plot-adopt.mjs roles` reads no record and commits nothing; init does not call it (`skills/plot-init/SKILL.md:742`).
- Step 2's unattended stop creates no file (`skills/plot-init/SKILL.md:584-590`), and step 6's board offer and its unattended line stay as they are.
- `plot-install-hooks.sh` reports an existing hook entry and changes nothing it did not write; it is not changed by this plan.
- `createFiles`, the adoption rule's file list and its `created` output are not changed by this plan.
- The other path cases (`idea`, `approve`, `implement`, `board`, `second-install`, `reused-name`) read their own scaffolds and keep their readings.

### Open Questions

- [x] `[question-push]` Does init push the commit? No: the default branch may be protected, and a refused push after a local commit leaves the person to repair a state they did not ask for. The summary names the branch and the commit.

## Slices

### Adoption commit

- `bug/init-commits-what-it-wrote` — `plot-write-config.sh` stores a status snapshot before its first write, and `plot-adopt.mjs commit` commits every path new since the snapshot on the skill's yes <!-- builds: the adoption snapshot, and the commit subcommand of plot-adopt.mjs --> → #4461

### Init eval

- `bug/the-init-eval-reads-a-clean-tree` — the init and node22 cases answer yes to the commit question and read a clean work clone and one adoption commit <!-- builds: the init case's clean-tree reading in evals/path/run.ts -->

## Done when

- **Adoption commit:**
  - A test runs `plot-write-config.sh` in a scratch repository whose `CLAUDE.md` holds an uncommitted edit, writes the skeleton and template as step 3 does, then runs `plot-adopt.mjs commit`: the commit holds `.gitignore`, the two `.gitkeep` files and the template, `CLAUDE.md` is in `left`, and the person's edit is still uncommitted in it. A naive `git add -A` commits the edit, and this catches it.
  - A file the person staged before the adoption stays staged and out of the commit.
  - An existing untracked `CLAUDE.md` is in `left`.
  - A `.claude/settings.json` with an uncommitted edit, merged into after the snapshot, is in `left`, and the edit stays uncommitted. A `docs/plans/README.md` written after the snapshot is in `committed`. Neither path is named to the command by any writer.
  - In a repository whose `.gitignore` ignores `.claude/`, a `.claude/settings.json` written after the snapshot is in neither list, and every other new path is committed.
  - A record whose only changed paths are in `left`, beside an unrelated staged file, refuses `nothing-to-commit`, runs no `git commit`, and the staged file stays staged.
  - A commit made after the snapshot refuses `head-moved`.
  - A `src/foo.ts` with an uncommitted edit before the snapshot, not changed after it, is in neither list, stays uncommitted, and the summary does not name it. Without the stored hash, the path goes to `left`, and this catches it.
  - In a repository with no commit, the record stores `head: null`, and `plot-adopt.mjs commit` makes the first commit with the `committed` paths. A commit made in that repository after the snapshot refuses `head-moved`.
  - `--dry-run` of `plot-write-config.sh` and a refused adoption store no record; `plot-adopt.mjs commit` then refuses `no-record`. `plot-adopt.mjs commit --dry-run` prints the two lists and the `listId` and commits nothing.
  - A repository that already holds both `.gitkeep` files and the template, with an uncommitted edit in the hub doc and `.gitignore` before the snapshot: `--dry-run` refuses `nothing-to-commit`, the skill asks no commit question, and the summary names both paths in `left` with their command.
  - A path written after the dry run, before `commit --expect <listId>` runs, refuses `list-changed`, commits nothing, and names that path.
  - `PLOT_UNATTENDED=1` refuses `unattended` and reads no record; a commit hook that exits 1 gives `commit-failed` with its first line, and the files stay uncommitted.
  - `skills/plot-init/SKILL.md` states the question, the dry run that lists the paths, the commit, what stays out and why, and that nothing is pushed; it copies the template only where none exists and adapts only its own copy; its Model Guidance table names the new step.
- **Init eval:**
  - The init case passes 3 of 3 against `main` with the clean-tree readings, and `evals/path-results.md` holds the row. The init scaffold holds no `.plot/templates/plan.md`, so the case covers the template the skill copies and adapts.
  - With step 5's commit question removed from `/plot-init`'s skill in a scratch copy, the case scores at most 1 of 3.
  - `evals/path/README.md` no longer says `/plot-init` commits nothing (`README.md:28`) and names the readings.

## Notes

- 2026-12-31: plan written for #4416. jwloka chose the commit on a yes over a summary that names the paths.
- 2026-12-31: hand review on `d9b3516` (H0 M4 L1): every writer reads each path before it writes, an untracked path counts as dirty, ignored paths go to `left`, the skill edits only a template the command created, and the eval's expected files come from the commit's own list.
- 2026-12-31: second hand review on `65eadec` (H0 M2 L1): step 4 writes files from prose that no writer records, so the per-writer record becomes one status snapshot before the first write; `nothing-to-commit` fires whenever no path is left to stage; `committed` is the list of paths.
- 2026-12-31: third hand review on `5c1fae1` (H0 M2 L1): the snapshot stores a content hash per listed path, so an untouched dirty path is in neither list; a repository with no commit stores `head: null`; the Changelog says that the commit takes every path changed after the first write.
- 2026-12-31: fourth hand review on `199104f` (H0 M1 L2): the dry run applies the commit's refusals and the skill asks no question on one; the commit takes `--expect <listId>` and refuses `list-changed`; the Changelog says a dirty-before path is left out whoever changed it.
