## Implementation brief — local-checks-read-the-definition-of-done (slice: Definition of Done fallback)

- **Plan (canonical):** `docs/plans/2026-12-22-local-checks-read-the-definition-of-done.md` on main
- **Approved:** 2026-12-22, Jan Wloka, plan-PR #4396 merged
- **Branch:** `bug/local-checks-read-the-definition-of-done` (base: `main`)
- **Ends as:** one PR to main
- **Review of the code:** the `plot/review` status and a person; the worker never merges

The plan has one slice. It waits on no other branch.

### What to build

Issue #4361: in an adopting project with no `Local checks` key, `plot-local-checks.mjs` printed no command and listed the untracked `.omc/` files of another tool as `# untested here, CI runs it:` lines. The session fell back to `npm test` by its own judgement. The plan is canonical; this is the summary.

- **Two domain rules** in `packages/domain/src/rules/local-checks.ts`: `definitionOfDoneChecks` (the `Definition of Done` value, the `package.json` script names or none, the manager → one `<manager> run <name>` per defined entry, in key order, plus the undefined entries) and `packageManager` (the `packageManager` field and the root lock-file names → `pnpm`, `yarn`, `bun` or `npm`). Both are pure: they read no file and spawn nothing.
- **The entry fallback** in `packages/board/src/server/entry/local-checks.ts`: where `parseLocalChecks` gives no check (today `:365`), and only for a change that is neither plan-only nor empty, read `Definition of Done` through `scripts.config`, the root `package.json` and the root lock-file names, ask the two rules, and print the fallback block (plan Approach 3).
- **The untracked filter** in the same entry: outside `--ci` and outside `--files`, read `refs.untrackedPaths(null)` beside `refs.workingChanges()` (`:352`) and remove those paths from the changed set before the merge at `:364`.
- **Docs:** the `board/plot-local-checks.mjs` row in `skills/plot/scripts/README.md:88` (it says the command reads `Refs.workingChanges`) and the Testing paragraph of `CLAUDE.md` (line 388, "Before each push, commit, then run …"). Both must say that an untracked file selects no check. Edit `CLAUDE.md`, then run `./scripts/check-agents-md.sh --write` and commit the regenerated `AGENTS.md` in the same change. Never hard-wrap these paragraphs.

**This slice changes the command the worker runs to test it.** The bundle `skills/plot/scripts/board/plot-local-checks.mjs` on main stays the old one until main rebuilds it after the merge. The contract test `test/reconcile/local-checks.test.ts` spawns that shipped bundle (`:17`), so test the change against the source: run `pnpm build:board` locally, run the contract test and your own fixture against the fresh bundle, then restore every generated path from the merge base before you commit (`scripts/check-no-bundle-diff.sh` prints the restore command). Running `plot-local-checks.mjs` on this branch without a rebuild shows the old behaviour, not yours.

### Settled decisions — do not re-derive them

**The command form is `<manager> run <name>` for every entry, `test` included.** The issue expected `npm test`. The special case was rejected on 2026-12-22 (`[question-run-form]`): both forms run the same script, and one form for every entry and every manager keeps the rule small. The fixture asserts `npm run test`.

**A gate outside `package.json` gets a `# not run:` line and nothing else.** A Maven or Gradle gate format was rejected for this plan (`[question-non-node]`, 2026-12-22); a later plan owns non-Node gates. Do not guess a `mvn` or `gradle` command.

**The fallback runs only where `Local checks` gives no check.** The alternative — merging Definition of Done commands into a declared `Local checks` selection — would change the output in every Plot-configured repository, Plot's own included. The plan keeps that selection byte-identical, and the existing `deepEqual` at `test/reconcile/local-checks.test.ts:108` proves it.

**A plan-only change and an empty change print no Definition of Done command.** The panel (amendment 2) asked for the edges; the plan answers: a plan-only change keeps its `# plan-only change:` output (`PLAN_ONLY_LINE`, entry `:216`, `:451`), and an empty change prints no fallback. The alternative, printing `npm run test` for a plan edit, would contradict the plan-only contract that CI's `planOnly` rule shares.

**Under the fallback, one cover line replaces the per-path `# untested here, CI runs it:` lines.** Keeping them (what `render`, entry `:207`, does today) makes the report contradict the commands above it, and an adopting project may have no CI at all (user juror, finding 3). The line is `# the Definition of Done commands above cover <n> changed path(s)`.

**The fallback lines go after the `# base:` line, not first.** The plan's first draft said "first"; the existing assertion that `# base:` is line 0 (`local-checks.test.ts:109`) killed it. Order: `# base:` → `# Definition of Done: <n> command(s), no Local checks key` → one `# not run: …` per undefined entry → the commands → the report → `summary:`.

**The `# Definition of Done:` and `# not run:` lines start with `#`.** `printedCommands` (`rules/local-checks-run.ts:26-30`) skips every `#` line, so `--run` executes only the commands. Do not print a note without the `#`.

**The manager precedence is fixed.** A `packageManager` field naming `pnpm`, `yarn`, `bun` or `npm` wins (`pnpm@10.27.0` → `pnpm`); any other value (`deno@…`) is ignored. Then lock files in this order: `pnpm-lock.yaml`, `yarn.lock`, `bun.lock`/`bun.lockb`. Else `npm`. Two lock files resolve by that order, not by which one exists "more".

**Entry parsing is fixed.** Split on `,`, trim, drop empty entries, keep the first of each duplicate. A missing or unparseable `package.json` makes every entry undefined; it is not an error and not an empty list. Absent is not false: "no `package.json`" answers every entry `not run`, never "no Definition of Done".

**The untracked filter does not touch the port or the adapter.** Changing `workingChanges` to drop `--untracked-files=all` was the obvious alternative; it was rejected because `gate.ts:271`, `:483` and `:647` read the same port and must keep untracked files. Filter in the entry only.

**The filter compares unquoted paths.** `workingChanges` strips the outer `"…"` but keeps git's octal escapes (`refs-git.ts:802`); `untrackedPaths` returns `git ls-files` lines as git prints them (`refs-git.ts:817-822`, `asLines`). A raw set difference keeps a quoted path. Unquote both readings the same way (C-style unescape of `\NNN`, `\"`, `\\`, `\t`, `\n`) before you compare, or run both with `-z`-equivalent semantics in the entry's own helper. The fixture's path with a space proves the plain case; a non-ASCII name is the case the panel named (estate finding 8).

**`--ci` and `--files` read no working tree and stay as they are.** CI passes `--ci --files "$RUNNER_TEMP/changed.txt"` (`.github/workflows/ci.yml:270-272`), so the filter never reaches CI's selection. Scope the filter to `listed === null && !ci`.

**Read the exit code, not emptiness.** `untrackedPaths` answers a `PortResult`. A failed read is not "no untracked files": where it fails, keep today's changed set and warn, the way the entry already warns where `changedFiles` fails (`:362`).

**Layering and style.** The two rules are arrow functions with factual TSDoc (what, parameters, return, failure) and no history; the reasoning goes into the commit message. The entry already reads files with `readOrNull` and `existsSync`; read `package.json` and the lock-file names the same way and hand the rules values.

### Done when

The plan's Approach 5 test list is the specification. The assertions a naive implementation would pass without:

- **The entry test asserts the full output with `deepEqual`**, as `:108` does. A check for "the untracked file's line is absent" alone passes an implementation that stops reading `workingChanges` and so drops tracked edits too (testability finding 3). The fixture holds a tracked uncommitted edit next to the untracked file with a space in its name; the tracked edit counts toward the cover line's `<n>`, and the untracked file appears nowhere.
- **The fixture must write `packages/board/dist/bundle-inputs.json`** as the existing `sandbox` does (`:80`), or the entry prints a `# bundle inputs: … is missing` line before `# base:` (`readBundleInputs`, entry `:137-145`) and the `deepEqual` carries a line the plan does not list.
- **`lint` is undefined in the fixture**, so the `# not run:` line and `summary: commands=1` both show that an undefined entry is not counted.
- **The plan-only case and the empty-change case** each assert that no `# Definition of Done:` line and no `npm run test` appears.
- **Domain tests in `packages/domain/test/local-checks.test.ts`** cover every case Approach 5 lists: the field, an unknown field value, each lock file, two lock files, no lock file, an undefined entry, a missing `package.json`, entries with spaces, a duplicate, an empty value. The local checks run `test:coverage:changed` on `packages/domain/src/**`, which holds the pure side at 100%, so every branch of both rules needs a case.
- **The existing exact-output test at `:101-120` stays green unchanged.** It is the proof that tracked edits still count in a repository with `Local checks`.

Plus: no generated bundle in the PR diff (`scripts/check-no-bundle-diff.sh`); a changeset per CLAUDE.md Versioning, because the shipped bundle changes — `'plot': patch`, description first, `plan: docs/plans/2026-12-22-local-checks-read-the-definition-of-done.md` and a `bumps:` block last. Tests: run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints (after `pnpm build:board`, see above); CI suites run in CI. List no full suite. `scripts/check-shell-lines.sh` refuses shell growth under `skills/`; this slice should add no shell, and any growth is paid in the same change.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (never `gh pr create`). Never edit the plan by hand. Push the first real commit as soon as it exists.

### Scope guard

This branch owns `packages/domain/src/rules/local-checks.ts`, `packages/domain/test/local-checks.test.ts`, `packages/board/src/server/entry/local-checks.ts`, `test/reconcile/local-checks.test.ts`, the `plot-local-checks.mjs` row of `skills/plot/scripts/README.md`, the Testing paragraph of `CLAUDE.md` with the regenerated `AGENTS.md`, and its changeset.

Shared files with other W52 branches:

- **`CLAUDE.md` / `AGENTS.md`:** `docs/plans/2026-12-21-every-booking-decides-on-the-booked-plan.md` (slice `bug/approve-decides-on-the-booked-plan`) names the "A Booking Decides On The Text It Writes Onto" section as a doc to update once its caller list names no issue. Different section; a conflict, if any, is in `AGENTS.md` and resolves by re-running `./scripts/check-agents-md.sh --write`.
- **`packages/domain/src/rules/adoption.ts`:** `bug/the-deny-rules-match-a-script-call` edits it. This slice only reads its `Definition of Done` key format (`:1151-1152`) and must not edit it.
- No other in-flight plan (`controllers-read-no-email`, `a-merged-release-reads-released`, `a-blind-scan-names-its-error`, `a-lost-localhost-passkey-can-be-replaced`) names a file this slice changes.

Report, rather than fix, what the plan did not anticipate:

- **The `summary:` line's `untested=` field under the fallback is unspecified.** The plan names `commands=1` only. Keep the field as `localChecks` answers it and name the choice in the PR body, so a reviewer settles it.
- **In an adopting project the `# bundle inputs: … run pnpm build:board` line prints on every run**, because `packages/board/dist/bundle-inputs.json` exists only in Plot. It tells an adopter to run a command their project lacks. The plan does not cover it; leave it and name it in the PR body.
- **`plot-config.sh get` strips parentheses and their content** from a value (`lint (fast)` reads as `lint`). A Definition of Done entry with parentheses loses them before the rule sees it. Out of scope.
