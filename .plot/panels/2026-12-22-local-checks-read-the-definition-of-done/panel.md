# Panel — local-checks-read-the-definition-of-done

- **Reconciled:** unanimous amend (estate, testability, user), 2026-12-22
- **Evidence:** all three jurors read the plan and the TypeScript sources; none ran a test.

## Agreed amendments

1. **Line reference.** `Local checks` is read at `local-checks.ts:353`, not `:358`.
2. **The fallback's edges are unstated.** Say whether it prints for a plan-only change and for an empty change set, and where its line goes: after the `# base:` line, before the commands. Add a test for the answer.
3. **The untracked-path filter changes behaviour in every repository, Plot's included.** Move it from silent Kept behaviour into a changed-behaviour line; tracked edits and staged new files stay. Name the updates to `skills/plot/scripts/README.md:88` and the CLAUDE.md Testing paragraph.
4. **`--ci` is unaffected** because CI passes `--files` (`ci.yml:272`); scope the filter to the non-`--ci` run and say so.
5. **Quoted paths.** `git status` quotes a path with a space or non-ASCII; the filter compares unquoted paths or the case is named out of scope. Add a path with a space to the fixture.
6. **Name the test files** (`test/reconcile/local-checks.test.ts` for the entry, `packages/domain/test/local-checks.test.ts` for the rule), and assert the entry's full output with `deepEqual`.

## Raised by one lens

- **testability:** name the manager precedence when several lock files exist, the answer for an unknown `packageManager` value and for a missing or unparseable `package.json`; trim entries and print duplicates once.
- **user:** under the fallback the per-path `# untested here, CI runs it:` lines read as if nothing covers the change. Suppress them, or replace them with one line saying the Definition of Done commands cover it.

## Shared blind spot

None of the jurors reproduced #4361 in a repository without a `Local checks` key; all three read code. The plan's own fixture is the first run of the reported case.
