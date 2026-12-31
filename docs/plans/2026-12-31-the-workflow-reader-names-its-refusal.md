# The workflow reader names its refusal

> The CI workflow readers return the cause with every failed read, the git reader refuses a default-branch name that is not a ref name before it fetches, and the board-free hand merge shows the cause where that read decided its refusal.

## Status

- **State:** Approved
- **Type:** bug
- **Sprint:** holds-and-releases-run-clean
- **Issue:** #4431
- **Review:** pr
- **Impl:** own branches
- **Shape:** I — the three CI workflow readers (`gitCiWorkflows`, `githubCiWorkflows`, `bitbucketCiWorkflows`), the top-level read the git reader uses, and the hand merge's refusal text; nobody special
- **Approved:** 2026-12-31, Jan Wloka, plan-PR #4460 merged
- **Started:** 2026-12-31, Jan Wloka, `bug/the-workflow-reader-names-its-refusal`

## Changelog

- Where `plot-ask.mjs merge` refuses a PR with no checks and the read of the CI workflow files on the default branch failed, the refusal now names why that read failed, for example a failed `git fetch`, a failed tree read or a branch name that is not a ref name. A default-branch name that holds `*` or another character git refuses in a ref name is refused before any fetch, so it never becomes a glob refspec.

<!-- Board impact: none. The change is in packages/domain/src/adapters/host/host-ci-workflows.ts, packages/domain/src/workflows/hand-merge.ts and a comment in packages/board/src/server/entry/hand-merge-ports.ts; no plan format, template, helper script or docs/plans layout changes. -->

## Motivation

#4431 holds the two LOW findings that the automatic review of #4429 (plan `the-shell-host-reads-the-workflows`, issue #4424) reported at `71aeed573`, plus one stale comment. The PR merged with them open, because no fixer runs on a passing review.

`gitCiWorkflows` (`packages/domain/src/adapters/host/host-ci-workflows.ts:164`) sets `refusal` on one path only, a failed fetch (`:180-182`). Three other paths return `failed()` and leave `refusal` at `null`:

- the branch guard (`:177`), for an empty name, a leading `-` or a `:`;
- the Bitbucket tree read, where `reads.refs.entriesAt` fails (`:186`);
- the GitHub tree read, where `reads.refs.listBlobs` fails (`:190`).

`refsAtTopLevel` (`:122-139`) answers `failed()` through both tree reads where the checkout's top level reads empty (`:128`), so that failure also ends with no refusal. The in-process `githubCiWorkflows` has the same gap twice: it returns `failed()` with no refusal where the origin has no slug (`:47`) and where the reply body is not a list (`:59`). `bitbucketCiWorkflows` records the host's refusal on its one failure path (`:96`), and returns `failed()` with no reason there.

No caller shows a person any of these causes. The one caller of `ciWorkflows` is `defaultBranchReadings` (`packages/domain/src/workflows/hand-merge.ts:237`), which maps every failure to `'unaskable'` through `asked` (`:204`) and never reads `lastRefusal()`; `HandMergePorts.host` (`:119`) does not hold it. Where a PR has no checks and the CI declaration reads `unaskable`, `handMerge` refuses with "the host reported no checks for PR #N ('none')" (`:183`), and the person cannot tell that a failed workflow read, not the host's checks, decided it.

The guard at `:177` accepts any other name. A name that holds `*` turns `+refs/heads/<branch>:refs/remotes/origin/<branch>` into a glob refspec, and `git fetch` then force-updates every remote-tracking ref that matches before the tree read fails. The name comes from the host's `default-branch` answer, so the case is unlikely, but the fetch writes refs that the read did not ask for.

`packages/board/src/server/entry/hand-merge-ports.ts:33-34` says that `ciWorkflows` answers `unaskable` where the shell reads. Since #4429 the shell route reads the workflows from git (`gitCiWorkflows`), so the comment is false.

## Design

### Approach

- `[decision-every-failure-names-itself]` Every `failed()` that `gitCiWorkflows` or `githubCiWorkflows` returns becomes `failed(said)`, and the same call sets `refusal` to `{ kind: 'failed', said }`, or to the host's refusal where one came back (`githubCiWorkflows` `:55`, `bitbucketCiWorkflows` `:96`, which then return `failed(refusal.said)`). `said` names what failed: the guard quotes the branch name and says it is not a ref name; a tree read names the read and `refs/remotes/origin/<branch>`, and adds the `PortResult`'s `reason` where it holds one; `githubCiWorkflows` says the origin has no repository slug, or that the contents reply was not a list. `refsAtTopLevel` returns `failed('the checkout has no top level')` where the top-level read fails or answers empty (`:126-128`), so a tree-read refusal names it. The fetch refusal keeps its words. `unaskable()` for a backend other than `github` or `bitbucket` sets no refusal and carries no reason: nothing failed.
- `[decision-the-guard-reads-a-ref-name]` The guard tests `isRefName(`refs/heads/${branch}`)` from `packages/domain/src/rules/ref-files.ts:56`, the rule that already follows `git check-ref-format`, and keeps the leading `-` test, which `check-ref-format` accepts in a ref name and `git fetch` would read as an option. `isRefName` refuses `*`, `:`, `?`, `[`, `\`, `~`, `^`, a space, a control character, `..`, `@{`, `//` and a component that starts with `.` or ends in `.lock`. A guard refusal runs no git command. No second ref-name check is written: `write-target.ts:50` holds a private one, and this plan does not merge the two.
- `[decision-the-merge-shows-the-cause]` `defaultBranchReadings` keeps the `reason` of a failed `ciWorkflows` answer, and `HandMergeReadings` carries it as `ciUnread?: string`. `handMerge` appends `The CI workflow read failed: <reason>.` to the two refusals where the CI declaration decides the outcome: "the host reported no checks for PR #N" (`:183`), where the PR's checks read `none`, and "the host reported no checks on the default branch head" (`:187`), only where the default-branch read answered and its checks read `none` (`main !== 'unaskable' && main.checks === 'none'`). Each sentence also needs `ci` to read `unaskable` and `ciUnread` to hold a reason. A `:187` refusal because the default-branch read itself answered `unaskable` gets no sentence: the CI declaration does not decide it. The refusal word stays `unaskable`, and no other refusal changes. The reason travels in the `PortResult`, so `HandMergePorts.host` gains no `lastRefusal`.
- `[decision-the-comment-states-the-reader]` The comment at `hand-merge-ports.ts:33-34` says that `ciWorkflows` answers in process where a host token resolves, and through `gitCiWorkflows` from the git checkout where the shell reads.

### Kept behaviour

- A workflow read that succeeds answers the same sorted list as today, for all three readers (`host-ci-workflows.ts`); the success-path tests in `packages/domain/test/host-ci-workflows-git.test.ts` keep passing unchanged. Three failure tests compare the result exactly with `toEqual({ ok: false, why: 'failed' })` and must change, because the result now carries a `reason`: `:183` (a branch origin does not hold), `:190` (a failed fetch) and `:222` (the names `''`, `-main` and `main:other`). Each moves to `toMatchObject({ ok: false, why: 'failed' })` or also asserts the new `reason`.
- `githubCiWorkflows` reads a 404 `Not Found` as no workflow files (`:54`).
- A failed fetch refuses with `git fetch origin <branch> did not complete` (`:181`), and a branch origin does not hold reads `failed` (`host-ci-workflows-git.test.ts:180`).
- A backend word other than `github` or `bitbucket`, and a `null` backend, read `unaskable` and run no git command (`host-ci-workflows-git.test.ts:197`).
- Every call resets `refusal` to `null` first, so a refusal never outlives the read that set it.
- `refsAtTopLevel` keeps its first top-level answer for the life of the reader, a failure included (#4431, "Note, no action"): refusing is the safe result.
- `hostWithCiWorkflows` reports the reader's refusal after a workflow read and the host's after any other call (`:210-229`).
- `ciDeclarationOf` (`hand-merge.ts:56`) and every refusal word `handMerge` returns stay as they are; the merge gate, the host-protection lift and the release path do not change.
- `isRefName` is not changed; `write-target.ts` keeps its own check.

### Open Questions

- [x] `[question-check-ref-format]` Spawn `git check-ref-format --branch`, as #4431 offers? No: `isRefName` already answers it in process, and a spawn would add a git call to a path whose point is that the name never reaches git.
- [x] `[question-reader-only]` Fix the readers and leave the merge text alone? No: no caller reads the refusal today, so a reader-only change shows a person nothing. jwloka chose on 2026-12-31 to carry the cause into the merge refusal.

## Slices

### Named workflow refusals

- `bug/the-workflow-reader-names-its-refusal` — the CI workflow readers return the cause with every failed read, the git reader refuses a name that is not a ref name before it fetches, the hand merge shows the cause, and the `hand-merge-ports.ts` comment states the reader → #4462

## Done when

- **Named workflow refusals:**
  - With injected reads, an `entriesAt` failure on `bitbucket` and a `listBlobs` failure on `github` each read `failed` with a `reason`, and `lastRefusal()` returns `{ kind: 'failed' }` with a `said` that names the tree read and the ref. Today both return `null`, and this catches it.
  - A `gitCiWorkflows` built with its default reads in a bare clone (`git clone --bare`), where the fetch succeeds and `git rev-parse --show-toplevel` fails, reads `failed`, and `lastRefusal().said` names the missing top level. This reaches `refsAtTopLevel`, which injected tree reads skip.
  - `githubCiWorkflows` with an origin that has no slug, and with a contents reply that is an object, each read `failed` with a `reason` and a refusal. Today both return `null`.
  - `bitbucketCiWorkflows` with a request the host refuses reads `failed` with the host's `said` as its `reason`, and `lastRefusal()` returns that refusal. Today the result carries no `reason`.
  - The names `''`, `-x`, `a:b`, `ma*n`, `a..b`, `a b` and `x.lock` each read `failed`, set a refusal that quotes the name, and run no fetch (the injected `fetch` records no call). Today `ma*n` reaches the fetch, and this catches it.
  - A real clone, where origin then gains a new commit on `main` and on `maint` that the clone has not fetched: `ciWorkflows('ma*')` leaves `refs/remotes/origin/main` and `refs/remotes/origin/maint` at their old commits. Today the glob refspec moves both, and this catches it.
  - A read that refuses and then a read that succeeds on the same reader: `lastRefusal()` is `null` after the second.
  - `handMerge` with a PR whose checks read `none`, `ci` `unaskable` and `ciUnread` `git fetch origin main did not complete` refuses `unaskable`, and its text holds `The CI workflow read failed: git fetch origin main did not complete.` The same readings with `ci` `declared` give today's text with no such sentence.
  - `handMerge` with green PR checks, default-branch checks `none`, `ci` `unaskable` and a `ciUnread` refuses `unaskable`, and the default-branch text holds the sentence. The same readings with the default-branch read `unaskable` give the default-branch text with no such sentence. This catches a sentence that blames the CI read for a failed checks read.
  - `handMergeAt` over a host whose `ciWorkflows` answers `failed('x')` passes `x` to `handMerge` as `ciUnread`.
  - The comment at `hand-merge-ports.ts:33-34` names `gitCiWorkflows` as the shell route's reader.

## Notes

- 2026-12-31: plan written for #4431. The note in #4431 about `refsAtTopLevel` keeping its first answer is kept as it is.
- 2026-12-31: hand review on `9fe4d3b` (H0 M2 L2): no caller read the refusal, so the hand merge now shows the cause; `githubCiWorkflows` has the same two gaps and is fixed in this slice; the `*` test needs origin ahead of the clone; a test reaches `refsAtTopLevel` through the default reads.
- 2026-12-31: hand review on `dbb3413` (H0 M1 L1): three exact failure assertions in the git reader tests change with the new `reason`; the Shape line and a Done-when criterion now name `bitbucketCiWorkflows`.
- 2026-12-31: hand review on `ad26c87` (H0 M1 L0): the default-branch sentence is limited to a default-branch read that answered `none`, and a criterion tests both cases.
