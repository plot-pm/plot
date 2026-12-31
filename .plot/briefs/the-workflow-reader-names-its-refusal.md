## Implementation brief — the-workflow-reader-names-its-refusal (slice: Named workflow refusals)

- **Plan (canonical):** `docs/plans/2026-12-31-the-workflow-reader-names-its-refusal.md` on `main`
- **Approved:** 2026-12-31, Jan Wloka, plan PR #4460 merged
- **Issue:** #4431
- **Branch:** `bug/the-workflow-reader-names-its-refusal` (base: `main`)
- **Ends as:** one PR to `main`, opened with `plot-open-pr.sh`
- **Review of the code:** the PR's `plot/review` status; a person merges

This is the plan's only slice. Nothing waits on it.

### What to build

`plot-ask.mjs merge` refuses a PR with no checks as "the host reported no checks for PR #N ('none')" where the read of the CI workflow files on the default branch failed. The person cannot see that the failed read decided it. Today no caller reads the reader's refusal: `defaultBranchReadings` (`packages/domain/src/workflows/hand-merge.ts:228-242`) maps every failure to `'unaskable'` through `asked` (`:204`).

Build four things:

1. In `packages/domain/src/adapters/host/host-ci-workflows.ts`, every `failed()` that `gitCiWorkflows` (`:164`) and `githubCiWorkflows` (`:41`) return becomes `failed(said)`, and the same call sets `refusal` to `{ kind: 'failed', said }`. The paths are the guard (`:177`), the `entriesAt` read (`:186`), the `listBlobs` read (`:190`), the missing slug (`:47`) and the reply that is not a list (`:59`). Where the host refused (`:55`, and `bitbucketCiWorkflows` `:96`), return `failed(refusal.said)`. `refsAtTopLevel` returns `failed('the checkout has no top level')` where the top-level read fails or answers empty (`:126-128`). The fetch refusal keeps its words (`:181`).
2. The guard at `:177` tests `isRefName(\`refs/heads/${branch}\`)` from `packages/domain/src/rules/ref-files.ts:56` and keeps the leading `-` test. A refused name runs no git command.
3. `defaultBranchReadings` keeps the `reason` of a failed `ciWorkflows` answer as `HandMergeReadings.ciUnread?: string`. `handMerge` appends `The CI workflow read failed: <reason>.` to two refusals, only where `ci` reads `unaskable` and `ciUnread` holds a reason:
   - `:183`, "the host reported no checks for PR #N". The PR checks can only be `none` there.
   - `:187`, "the host reported no checks on the default branch head", only where `main !== 'unaskable' && main.checks === 'none'`.
4. The comment at `packages/board/src/server/entry/hand-merge-ports.ts:33-34` says that `ciWorkflows` answers in process where a host token resolves, and through `gitCiWorkflows` from the git checkout where the shell reads.

The plan is canonical. This brief is orientation.

### Settled decisions — do not re-derive them

**The reason travels in the `PortResult`, not through `lastRefusal()`.** `failed(reason)` already builds `{ ok: false, why: 'failed', reason }` (`port-result.ts:33`). Adding `lastRefusal` to `HandMergePorts.host` (`hand-merge.ts:119`) would widen a port for a value the result already carries. Do not add it.

**The refusal word stays `unaskable`.** Only the text changes. `ciDeclarationOf` (`hand-merge.ts:56`) and every refusal word `handMerge` returns stay as they are; the merge gate, the host-protection lift and the release path do not change.

**No `git check-ref-format` spawn.** `isRefName` already follows it in process. A spawn adds a git call to the path whose point is that the name never reaches git. `isRefName` accepts a leading `-`, which `git fetch` reads as an option, so the `-` test stays.

**No second ref-name check, and `isRefName` does not change.** `write-target.ts:50` holds a private one. This plan does not merge the two.

**The `:187` sentence needs a default-branch read that answered.** Line `:187` also refuses where `main === 'unaskable'`, which happens even where `ci` reads `undeclared`. Text appended there would blame the CI read for a failed checks read.

**`refsAtTopLevel` keeps its first answer for the life of the reader**, a failure included (#4431, "Note, no action"). Do not make it retry.

**`unaskable()` for a backend other than `github` or `bitbucket` stays without a reason and sets no refusal.** Nothing failed.

Rules carried over: every call resets `refusal` to `null` first, so a refusal never outlives its read. A 404 `Not Found` from `githubCiWorkflows` still reads as no workflow files (`:54`). `hostWithCiWorkflows` (`:210-229`) still reports the reader's refusal after a workflow read and the host's after any other call.

### Done when

The plan's `## Done when` list is the specification. These criteria exist because a naive implementation passes without them:

- Injected `entriesAt` (bitbucket) and `listBlobs` (github) failures each read `failed` with a `reason`, and `lastRefusal().said` names the tree read and the ref. This catches a refusal set without a reason, or a reason without a refusal.
- A `gitCiWorkflows` with its default reads in a `git clone --bare`: the fetch succeeds, `--show-toplevel` fails, and `lastRefusal().said` names the missing top level. Injected tree reads skip `refsAtTopLevel`, so only this test reaches it.
- `githubCiWorkflows` with no slug, and with an object reply, each read `failed` with a `reason` and a refusal.
- A refused `bitbucketCiWorkflows` request reads `failed` with the host's `said` as its `reason`.
- The names `''`, `-x`, `a:b`, `ma*n`, `a..b`, `a b` and `x.lock` each read `failed`, quote the name, and record no fetch call.
- A real clone with origin ahead on `main` and `maint`: `ciWorkflows('ma*')` leaves both remote-tracking refs at their old commits. An injected fetch cannot show a glob refspec moving refs, so this test needs real git and an origin ahead of the clone.
- A refusing read followed by a succeeding read: `lastRefusal()` is `null` after the second.
- `handMerge`, PR checks `none`, `ci` `unaskable`, `ciUnread` `git fetch origin main did not complete`: the text holds `The CI workflow read failed: git fetch origin main did not complete.` With `ci` `declared` there is no such sentence.
- `handMerge`, green PR checks, default-branch checks `none`, `ci` `unaskable`, a `ciUnread`: the default-branch text holds the sentence. With the default-branch read `unaskable` it does not.
- `handMergeAt` over a host whose `ciWorkflows` answers `failed('x')` passes `x` as `ciUnread`.
- The comment at `hand-merge-ports.ts:33-34` names `gitCiWorkflows`.

Three existing failure assertions in `packages/domain/test/host-ci-workflows-git.test.ts` compare exactly with `toEqual({ ok: false, why: 'failed' })` and fail once a `reason` is added: `:183`, `:190` and `:222`. Move each to `toMatchObject({ ok: false, why: 'failed' })` or also assert the `reason`. The success-path tests stay unchanged. `host-ci-workflows.test.ts` checks only `.ok`, and `hand-merge.test.ts` and `merge-with-no-ci.test.ts` use `toContain` on `detail`, so they keep passing.

Plus the repo gates:
- Domain code is written as arrow functions with factual TSDoc.
- Add a changeset with `'plot': patch` and a description first. The changelog wording is in the plan's `## Changelog`.
- The PR diff carries no generated bundle.

For tests, run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. `scripts/check-shell-lines.sh` refuses a PR whose shell under `skills/` grows. This slice should touch no `.sh` file.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh`, which records `→ #<number>` in the plan. Never edit the plan by hand. Push the first real commit as soon as it exists.

### Scope guard

This branch owns:
- `packages/domain/src/adapters/host/host-ci-workflows.ts`
- `packages/domain/src/workflows/hand-merge.ts`
- the comment at `packages/board/src/server/entry/hand-merge-ports.ts:33-34`
- their tests under `packages/domain/test/`
- one changeset

Other slice branches open at dispatch:
- `bug/init-commits-what-it-wrote`: `/plot-init`'s adopt entry.
- `bug/the-index-lookup-is-one-join`: the PR index lookup.

Neither touches these files.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
