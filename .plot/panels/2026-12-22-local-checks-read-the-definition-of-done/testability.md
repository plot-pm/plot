Position: amend

## Findings

1. One cited line is wrong. `scripts.config('Local checks', '')` sits at `packages/board/src/server/entry/local-checks.ts:353`, not 358, on this tree and at `fd2ede20f`. Every other cited line, symbol and behaviour checks out, and `git grep` finds no reader of the key outside `adoption.ts`.
2. The approach fixes both causes. With no `Local checks`, every changed path ends up in `untested` (`localChecks`, `rules/local-checks.ts:739`), and `render` prints those paths as `# untested here, CI runs it: <path>` (`entry/local-checks.ts:207`). That is the "listed changed files" the Motivation describes. Nothing in the tree turns the Definition of Done into commands today.
3. The entry test cannot be asserted as written, because "lists no untracked file" names no output line. The entry prints no file list. An untracked file shows up only as a `# untested here, CI runs it:` line. A naive implementation that stops reading `workingChanges` would pass a check for that line's absence, and it would drop the tracked edit that `test/reconcile/local-checks.test.ts:90,113` asserts.
4. The ordering conflicts with an existing assertion. Step 3 says the entry prints `# Definition of Done: …` "first". But `head` puts the base line first (`entry/local-checks.ts:452`), and `local-checks.test.ts:109,534` asserts `# base: …` as line 0.
5. Plan-only interaction is unspecified. The Kept list keeps the `# plan-only change:` lines (`:450`), but step 3 does not say whether Definition of Done commands print for a plan-only change or for an empty change. Without that, a test can assert either result.
6. Unspecified inputs leave the domain test open: a missing or unparseable `package.json`; whitespace and duplicate entries; a `packageManager` field with no `@` or with an unknown manager (`deno@…`); and two lock files at once, such as `pnpm-lock.yaml` and `yarn.lock`, where step 2 gives no precedence.
7. The untracked filter compares two differently quoted readings. `workingChanges` removes only the outer `"…"` and keeps git's octal escapes (`refs-git.ts:802`). `untrackedPaths` returns `asLines` as git prints them (`:817-822`). An untracked path that git quotes, such as a non-ASCII name, therefore survives the set difference.
8. `--ci` with no `--files` reads the working tree too (`:351-352, 364`). The filter changes that selection locally, even though the Kept list claims `--ci` unchanged. CI passes `--files` (`ci.yml:270-272`).
9. No other `workingChanges` caller changes behaviour; `gate.ts` keeps its reading.

## Amendments

- Step 3: replace "first" with "after the `# base:` line and before the commands".
- Step 3: state whether the fallback applies to a plan-only change and to an empty change.
- Step 2: name the precedence when several lock files exist, and the answer for an unknown `packageManager` value.
- Step 1: name the answer for a missing or unparseable `package.json`. Name that entries are trimmed and that duplicates print once.
- Step 4: scope the filter to the non-`--ci` run, or move `--ci` without `--files` out of the Kept list.
- Step 4: name the quoted-path case, or filter with a reading that quotes the same way.
- Step 5, entry test: assert the full output with `deepEqual`, as `local-checks.test.ts:108` does. It must contain `npm run test`, the `# Definition of Done: 1 command(s), no Local checks key` line, a `# not run:` line for a second undefined entry, and `summary: commands=1`. Add a tracked uncommitted edit next to the untracked file. Assert that its `# untested here` line stays and that the untracked file's line is absent.
- Step 5, domain test: add the cases from finding 6.
- Motivation: change line 358 to 353.

## What I looked at

The plan; `entry/local-checks.ts`; `rules/local-checks.ts`; `rules/local-checks-run.ts`; `ports/refs.ts`; `refs-git.ts`; `rules/adoption.ts`; `skills/plot-init/README.md`; `test/reconcile/local-checks.test.ts`; `ci.yml:262-272`; `git show fd2ede20f`; `git grep` for the key and both port methods.
