# The workflow reader names its refusal

> The git workflow reader records a refusal on every failed read, and refuses a default-branch name that is not a ref name before it fetches.

## Status

- **State:** Draft
- **Type:** bug
- **Issue:** #4431
- **Review:** pr
- **Impl:** own branches
- **Shape:** I — one adapter function and one comment; nobody special

## Changelog

- The board-free hand merge names the cause where the git read of the CI workflow files fails: a failed tree read, a checkout whose top level does not read, or a default-branch name that is not a ref name. A default-branch name that holds `*` or another character git refuses in a ref name is refused before any fetch, so it never becomes a glob refspec.

<!-- Board impact: none. The change is in packages/domain/src/adapters/host/host-ci-workflows.ts and a comment in packages/board/src/server/entry/hand-merge-ports.ts; no plan format, template, helper script or docs/plans layout changes. -->

## Motivation

#4431 holds the two LOW findings that the automatic review of #4429 (plan `the-shell-host-reads-the-workflows`, issue #4424) reported at `71aeed573`, plus one stale comment. The PR merged with them open, because no fixer runs on a passing review.

`gitCiWorkflows` (`packages/domain/src/adapters/host/host-ci-workflows.ts:164`) sets `refusal` on one path only, a failed fetch (`:180-182`). Three other paths return `failed()` and leave `refusal` at `null`:

- the branch guard (`:177`), for an empty name, a leading `-` or a `:`;
- the Bitbucket tree read, where `reads.refs.entriesAt` fails (`:186`);
- the GitHub tree read, where `reads.refs.listBlobs` fails (`:190`).

`refsAtTopLevel` (`:122-139`) answers `failed()` through both tree reads where the checkout's top level reads empty (`:128`), so that failure also ends with no refusal. `hostWithCiWorkflows` (`:210`) hands `reader.lastRefusal()` on after a workflow read, so a caller that reads the refusal gets `null` and cannot name the cause. The in-process readers (`githubCiWorkflows`, `bitbucketCiWorkflows`) record the host's refusal on every failure.

The guard at `:177` accepts any other name. A name that holds `*` turns `+refs/heads/<branch>:refs/remotes/origin/<branch>` into a glob refspec, and `git fetch` then force-updates every remote-tracking ref that matches before the tree read fails. The name comes from the host's `default-branch` answer, so the case is unlikely, but the fetch writes refs that the read did not ask for.

`packages/board/src/server/entry/hand-merge-ports.ts:33-34` says that `ciWorkflows` answers `unaskable` where the shell reads. Since #4429 the shell route reads the workflows from git (`gitCiWorkflows`), so the comment is false.

## Design

### Approach

- `[decision-every-failure-names-itself]` Each `failed()` that `gitCiWorkflows` returns after `backend` passes sets `refusal = { kind: 'failed', said }` first. `said` names the read that failed: the guard says the branch name is not a ref name and quotes it; a tree read says `git ls-tree` (or the entries read) of `refs/remotes/origin/<branch>` did not complete, and carries the `reason` of the `PortResult` where it holds one. The top-level failure reaches the same two lines through `refsAtTopLevel`, which returns `failed('the checkout has no top level')`, so the tree-read refusal names it. The fetch refusal keeps its words. `unaskable()` for a backend other than `github` or `bitbucket` keeps `refusal` at `null`: nothing failed, the reader cannot be asked.
- `[decision-the-guard-reads-a-ref-name]` The guard tests `isRefName(`refs/heads/${branch}`)` from `packages/domain/src/rules/ref-files.ts:56`, the rule that already follows `git check-ref-format`, and keeps the leading `-` test, which `check-ref-format` accepts in a ref name and `git fetch` would read as an option. `isRefName` refuses `*`, `:`, `?`, `[`, `\`, `~`, `^`, a space, a control character, `..`, `@{`, `//` and a component that starts with `.` or ends in `.lock`. A guard refusal runs no git command. No second ref-name check is written: `write-target.ts:50` holds a private one, and this plan does not merge the two.
- `[decision-the-comment-states-the-reader]` The comment at `hand-merge-ports.ts:33-34` says that `ciWorkflows` answers in process where a host token resolves, and through `gitCiWorkflows` from the git checkout where the shell reads.

### Kept behaviour

- A workflow read that succeeds answers the same sorted list as today, for both backends (`gitCiWorkflows`, `host-ci-workflows.ts:184-194`); the existing tests in `packages/domain/test/host-ci-workflows-git.test.ts` keep passing unchanged.
- A failed fetch refuses with `git fetch origin <branch> did not complete` (`:181`), and a branch origin does not hold reads `failed` (`host-ci-workflows-git.test.ts:180`).
- A backend word other than `github` or `bitbucket`, and a `null` backend, read `unaskable` and run no git command (`host-ci-workflows-git.test.ts:197`).
- Every call resets `refusal` to `null` first (`:175`), so a refusal never outlives the read that set it.
- `refsAtTopLevel` keeps its first top-level answer for the life of the reader, a failure included (#4431, "Note, no action"): refusing is the safe result.
- `hostWithCiWorkflows` reports the reader's refusal after a workflow read and the host's after any other call (`:210-229`).
- `handMergeAt` reads `ciWorkflows(branch)` and folds the answer into `ciDeclarationOf` (`packages/domain/src/workflows/hand-merge.ts:233-241`); this plan changes neither.
- `isRefName` is not changed; `write-target.ts` keeps its own check.

### Open Questions

- [x] `[question-check-ref-format]` Spawn `git check-ref-format --branch`, as #4431 offers? No: `isRefName` already answers it in process, and a spawn would add a git call to a path whose point is that the name never reaches git.

## Slices

### Named workflow refusals

- `bug/the-workflow-reader-names-its-refusal` — `gitCiWorkflows` records a refusal on every failed read and refuses a name that is not a ref name before it fetches; the `hand-merge-ports.ts` comment states the reader

## Done when

- **Named workflow refusals:**
  - With injected reads, an `entriesAt` failure on `bitbucket` and a `listBlobs` failure on `github` each read `failed`, and `lastRefusal()` returns `{ kind: 'failed' }` with a `said` that names the tree read and the ref. Today both return `null`, and this catches it.
  - With injected reads whose tree reads answer `failed('the checkout has no top level')`, `lastRefusal().said` holds that reason.
  - The names `''`, `-x`, `a:b`, `ma*n`, `a..b`, `a b` and `x.lock` each read `failed`, set a refusal that quotes the name, and run no fetch (the injected `fetch` records no call). Today `ma*n` reaches the fetch, and this catches it.
  - A real clone with remote-tracking refs `origin/main` and `origin/maint`: `ciWorkflows('ma*')` leaves both refs where they were.
  - A read that refuses and then a read that succeeds on the same reader: `lastRefusal()` is `null` after the second.
  - The comment at `hand-merge-ports.ts:33-34` names `gitCiWorkflows` as the shell route's reader.

## Notes

- 2026-12-31: plan written for #4431. The note in #4431 about `refsAtTopLevel` keeping its first answer is kept as it is.
