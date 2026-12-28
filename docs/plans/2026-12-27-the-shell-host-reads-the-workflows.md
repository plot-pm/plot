# The hand merge reads the default branch's workflows on the shell transport

> `plot-ask.mjs merge` merges a PR in a repository with no CI on every host transport, because the shell host answers the workflow read from the fetched default branch instead of `unaskable`.

## Status

- **State:** Released
- **Type:** bug
- **Issue:** #4424
- **Review:** pr
- **Impl:** own branches
- **Shape:** I — one read in one adapter, `hostShell`'s `ciWorkflows`; nobody special
- **Approved:** 2026-12-27, Jan Wloka, plan-PR #4427 merged
- **Started:** 2026-12-27, Jan Wloka, `bug/the-shell-host-reads-the-workflows`
- **Delivered:** 2026-12-27
- **Released:** 2026-12-28, v3.3.1

## Changelog

- `plot-ask.mjs merge` now merges a pull request in a repository with no CI where the host reads run through `gh` or `bb` rather than in process, for example on Bitbucket with no credential in the environment. The command read the default branch's workflow files only in process, so on the shell route it refused with "the host reported no checks", the refusal 3.2.x fixed for the in-process route.

<!-- Board impact: none. No plan format, template, helper script or docs/plans layout changes. The board's merge buttons run the same hand merge and gain the same answer. -->

## Motivation

PR #4387 (#4381) let a hand merge proceed in a repository with no CI: where the `CI` key is empty and the default branch holds no workflow file, checks `none` on the PR and on the default branch head do not refuse, and the merge rests on the host's protection. The workflow read is `Host.ciWorkflows(branch)`. Only the in-process composition answers it (`hostWithCiWorkflows`, `packages/domain/src/adapters/host/host-ci-workflows.ts`). The shell host answers `unaskable` in every case (`packages/domain/src/adapters/host/host-shell.ts:681`), and `unaskable` keeps the refusal.

`hostReadsFor` (`host-reads.ts`) picks the shell transport where `shellReasonOf` gives a reason (the transport override, or a backend outside `IN_PROCESS_BACKENDS`) and on Bitbucket where no credential resolves (`BITBUCKET_NO_CREDENTIAL`). On each of those routes a repository with no CI still gets:

```
the host reported no checks for PR #<n> ('none'). No checks are not green; nothing was merged.
```

Measured on 2026-12-27 in the path eval (PR #4423): outside the eval session the same PR merged with `"gate":"host-protection"`; inside the session the read fell back to the shell transport and the merge refused with the line above.

## Design

### Approach

- **`[decision-git-answers-the-shell]` The shell host reads the workflow files from git, not from the host CLI.** `ciWorkflows(branch)` fetches `origin/<branch>` and lists the tree at that ref: the `.yml` and `.yaml` blobs directly under `.github/workflows/` where the backend is `github`, and `bitbucket-pipelines.yml` at the root where it is `bitbucket`. A fetched default branch answers "does this branch hold a workflow file" exactly: the question asks about the content of one ref, not whether something landed, so `One Answer To "Did This Land"` does not apply. Neither `gh` nor `bb` has a command for the read; `gh api` would reach the same endpoint the in-process reader already uses, and adds nothing on the route where that endpoint cannot be reached.
- **`[decision-same-answers]` The shell read answers what the in-process readers answer.** `answered([])` where the ref holds no workflow file, the sorted paths where it holds some, `['bitbucket-pipelines.yml']` where that file exists. A failed fetch, a ref origin does not hold, and a backend word other than `github` or `bitbucket` answer `failed` or `unaskable`, and either keeps the refusal, as #4387 decided for an unanswered read.
- **`[decision-in-process-first]` The composition is unchanged.** Where `hostReadsFor` composes the in-process reader, it still replaces the shell's read; the shell read answers only on the routes that keep the shell host.
- **The git calls stay in the adapter.** The read goes through the process runner `hostShell` already holds, or through the `Refs` adapter's `listBlobs`; no new `spawn` or `execFile` site appears outside `adapters/` (*One place reaches a process*).

### Kept behaviour

- The in-process workflow reads and their composition — `githubCiWorkflows`, `bitbucketCiWorkflows` and `hostWithCiWorkflows` in `packages/domain/src/adapters/host/host-ci-workflows.ts`, chosen by `hostReadsFor` in `host-reads.ts`.
- The no-CI admission and its refusals — `defaultBranchReadings` and `ciDeclarationOf` in `packages/domain/src/workflows/hand-merge.ts`: `unaskable` on the key or the workflow read keeps the refusal; `failing` and `pending` checks refuse; a declared workflow requires green checks.
- The release approval reads no CI declaration — `handMergeAt` with `release: true`.
- The shell host's other reads, `branchRestrictions` among them, still answer as they do — `packages/domain/src/adapters/host/host-shell.ts`.
- The fixture host's `ciWorkflows` answers — `packages/domain/src/adapters/host/host-fixture.ts`, used by `packages/domain/test/hand-merge.test.ts` and `packages/board/test/integration/merge-with-no-ci.test.ts`.
- `plot-host.sh` remains the one caller of `gh` and `bb` (`scripts/check-host-cli-callers.sh`).

### Open Questions

- [ ] `[question-fetch-cost]` The hand merge already fetches nothing itself. Does the shell read fetch `origin/<branch>` on every merge, or read the ref as the last fetch left it? Recommendation: fetch, because a stale ref that misses a workflow added since would admit a merge the host's checks should gate.

## Slices

### The shell host reads the workflows

- `bug/the-shell-host-reads-the-workflows` — `hostShell`'s `ciWorkflows` reads the workflow files on the fetched `origin/<branch>` per backend, and the hand merge on the shell transport merges a PR in a repository with no CI <!-- builds: the shell host's ciWorkflows read --> <!-- tests: against a sandbox repository with a local bare origin and the shell host, a default branch with no workflow file answers [] and a merge of a PR with checks none answers gate host-protection; a default branch holding .github/workflows/ci.yml answers that path and the merge requires green checks; bitbucket-pipelines.yml answers on the bitbucket backend; a failed fetch keeps the refusal; each test fails against main, where the read answers unaskable --> → #4429

## Notes

- 2026-12-27: planned at jwloka's request from #4424, which the path eval's no-CI fixture found (PR #4423). With this fix that fixture could run again in the eval sandbox, which reaches the host only through the shell transport; restoring it is not part of this plan.
