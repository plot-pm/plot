# The local checks read the Definition of Done

> In a project with no `Local checks` key, the local-checks command prints the commands the `Definition of Done` key names, and it lists no untracked file.

## Status

- **State:** Approved
- **Type:** bug
- **Sprint:** path-to-release
- **Issue:** #4361
- **Review:** pr
- **Impl:** own branches
- **Shape:** I — the local-checks rule and its entry; nobody special
- **Approved:** 2026-12-22, Jan Wloka, plan-PR #4396 merged

## Changelog

- In an adopting project, the local-checks command prints the commands of the project's Definition of Done (for example `npm run test`) where the project declares no `Local checks`, and it no longer lists untracked files as changes.

<!-- Board impact: none. The change touches the local-checks rule and its entry; the board reads neither. -->

## Motivation

Issue #4361 comes from the second measured run of the 30-minute path on 2026-12-21. The implementing session in the adopting project ran `node <plugin>/skills/plot/scripts/board/plot-local-checks.mjs`, as the brief asks. The command printed no command. It listed changed files only, and the untracked `.omc/` files of another tool were among them. The session fell back to `npm test` by its own judgement.

A reading of `main` at `fd2ede20f` gives two causes:

- **No fallback for the commands.** `packages/board/src/server/entry/local-checks.ts` reads `Local checks` with the default `''` (line 358). `parseLocalChecks('')` gives no check, so `localChecks` (`packages/domain/src/rules/local-checks.ts:745`) selects nothing. `/plot-init` writes `Definition of Done` as a comma-separated list of gate names (`packages/domain/src/rules/adoption.ts:1151`, `value: definitionOfDone.join(', ')`), and no reader of that key exists outside adoption.
- **Untracked files count as changes.** The entry merges `refs.changedFiles('HEAD', against)` with `refs.workingChanges()` (line 352). `workingChanges` runs `git status --porcelain --untracked-files=all` (`refs-git.ts:796`), so every untracked file is a changed path. The contributor guide asks the session to commit before it runs the command, so an untracked file is never part of the change under check.

## Design

### Approach

1. **A rule turns the Definition of Done into commands.** Add `definitionOfDoneChecks` to `packages/domain/src/rules/local-checks.ts`. It takes the `Definition of Done` value, the `scripts` names of `package.json`, and the package manager. It answers one command per entry that `package.json` defines, `<manager> run <name>`, in the key's order, and the list of entries it does not define. It splits the value on `,`. It reads no file and spawns nothing.
2. **The package manager comes from the repository.** Add `packageManager` to the same file. It takes the `packageManager` field of `package.json` and the names of the lock files at the root. The field wins (`pnpm@10.27.0` gives `pnpm`). Else `pnpm-lock.yaml` gives `pnpm`, `yarn.lock` gives `yarn`, `bun.lock` or `bun.lockb` gives `bun`, and anything else gives `npm`.
3. **The entry asks the rule only where `Local checks` is empty.** `local-checks.ts` reads the `Definition of Done` key and the root `package.json` only where `parseLocalChecks` gives no check. It prints the rule's commands, one per line, before the report. For each entry `package.json` does not define, it prints `# not run: the Definition of Done names <entry>, which package.json does not define`. It prints `# Definition of Done: <n> command(s), no Local checks key` first, so a reader can tell the source of the commands. The summary line counts these commands in `commands=`. `--run` runs them like any other printed command.
4. **The entry drops untracked files.** It reads `refs.untrackedPaths(null)` (`ports/refs.ts:426`) beside `workingChanges` and removes those paths from the changed set. `--files` mode reads no working tree and does not change.
5. **Tests.** A domain unit test covers `definitionOfDoneChecks` and `packageManager`: the field, each lock file, no lock file, an entry `package.json` does not define, and an empty value. An entry test in a fixture repository with `Definition of Done: test`, no `Local checks`, a `package.json` with a `test` script, no lock file and one untracked file checks that the command prints `npm run test` and lists no untracked file.

### Kept behaviour

- The selection in a repository with a `Local checks` key, Plot's own included — `localChecks` in `packages/domain/src/rules/local-checks.ts` and the entry's call to it. The fallback runs only where `parseLocalChecks` gives no check.
- The CI selection — `--ci` and `ciSelection` (`rules/local-checks.ts:804`). CI's `select` job reads it, and it takes no Definition of Done commands.
- The controller gate's reading of the working tree — `packages/board/src/server/entry/gate.ts:271`, `:483` and `:647` call `workingChanges` and keep untracked files. The plan does not change the port or the adapter.
- The plan-only output — `planOnlyChange` and the `# plan-only change:` lines.
- `--files`, `--base`, `--run` and `--push-base`, and exit 0 always, 2 outside a git repository.

### Open Questions

- [x] `[question-run-form]` The issue expects `npm test`. The rule prints `<manager> run <name>` for every entry, so it prints `npm run test`. Both run the same script, and one form for every entry and every manager keeps the rule small. Accept `npm run test`, or special-case `test`. → 2026-12-22, jwloka: accept `npm run test`; the rule prints `<manager> run <name>` for every entry.
- [x] `[question-non-node]` A project whose Definition of Done names gates outside `package.json` (a Maven or Gradle project) gets only `# not run:` lines. Confirm that this is enough for this plan, and that another plan owns a non-Node gate format. → 2026-12-22, jwloka: `# not run:` lines are enough here; a later plan owns non-Node gates.

## Slices

### Definition of Done fallback

- `bug/local-checks-read-the-definition-of-done` — the rule, the entry fallback, the untracked filter and their tests <!-- builds: definitionOfDoneChecks and packageManager, rules in rules/local-checks.ts -->

## Notes

From the W52 sprint triage on 2026-12-21. The fix is in the public plugin: the local-checks command ships in `skills/plot/scripts/board/`.
