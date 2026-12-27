## Implementation brief — the-shell-host-reads-the-workflows (slice: The shell host reads the workflows)

- **Plan (canonical):** docs/plans/2026-12-27-the-shell-host-reads-the-workflows.md on main
- **Approved:** see the plan's `Approved:` record (plan PR #4427)
- **Branch:** `bug/the-shell-host-reads-the-workflows` (base: `main`)
- **Ends as:** one PR to main
- **Review of the code:** the `plot/review` check and a person, per repo convention

The plan has one slice. Nothing waits on it inside this plan. Issue #4424 holds the measurement; the plan's Motivation repeats it.

### What to build

`plot-ask.mjs merge <pr> <sha>` admits a PR in a repository with no CI where the `CI` key is empty and the default branch holds no workflow file (PR #4387, #4381). The workflow read is `Host.ciWorkflows(branch)`, asked in `defaultBranchReadings` (`packages/domain/src/workflows/hand-merge.ts:225-243`). Only the in-process composition answers it (`hostWithCiWorkflows` over `githubCiWorkflows` or `bitbucketCiWorkflows`, `packages/domain/src/adapters/host/host-ci-workflows.ts`). The shell host answers `unaskable` in every case (`host-shell.ts:681`), and `unaskable` keeps the refusal. So on every route where `hostReadsFor` (`host-reads.ts:161-210`) returns the shell host, a repository with no CI still gets "the host reported no checks for PR #<n> ('none')". Measured on 2026-12-27 in the path eval (PR #4423): outside the session the same PR merged with `"gate":"host-protection"`; inside it the read fell back to the shell and refused.

Make the shell route answer the read from git: fetch `origin/<branch>`, then list the tree at that ref. On `github`, the `.yml` and `.yaml` blobs directly under `.github/workflows/`, sorted. On `bitbucket`, `['bitbucket-pipelines.yml']` where that file is at the root, else `[]`. The plan is canonical; this is orientation.

### The decisions the plan settles — do not re-derive them

- **`[decision-git-answers-the-shell]` Git answers, not the host CLI.** Neither `gh` nor `bb` has a command for this read; `gh api` would reach the endpoint the in-process reader already uses, which is the one that cannot be reached on these routes. The question is about the content of one fetched ref, not whether something landed, so *One Answer To "Did This Land"* in `CLAUDE.md` does not apply, and no `plot-ancestry:` declaration is needed (you list a tree; you call no `merge-base`).
- **`[decision-same-answers]` The answers match the in-process readers.** `answered([])` for no workflow file, the sorted paths for some. A fetch that fails, a ref origin does not hold, and a backend word other than `github` or `bitbucket` answer `failed` or `unaskable`, never `[]`. An empty list there would admit a merge the host's checks should gate. Absent is not false.
- **`[decision-in-process-first]` The composition is unchanged where a token resolves.** The in-process reader still replaces the read on those routes. The git read answers only where `hostReadsFor` keeps the shell host: the `shellReasonOf` return (`host-reads.ts:170`), the Bitbucket no-credential return (`:185`) and the shell choice (`:201`).
- **`[question-fetch-cost]` Fetch on every call.** The plan recommends it and nothing contradicts it: a stale ref that misses a workflow added since would admit a merge that should wait for checks. A hand merge runs once per person command, so one `git fetch origin <branch>` is a bounded cost. The plan's `## Open Questions` still lists this question, while `[decision-git-answers-the-shell]` and the slice line already decide it (review of #4427, F2 LOW). The answer is settled: fetch on every call.

**Who runs the fetch — the plan names it wrong.** The plan says the fetch goes "through the process runner `hostShell` already holds, or through the `Refs` adapter's `listBlobs`". Neither fetches (review of #4427, F1 MEDIUM). `listBlobs` reads local refs only (`ports/refs.ts:537`), and `hostShell`'s runner starts `bash plot-host.sh`, which has no fetch op. The new reader must run `git fetch origin <branch>` itself, as its own step, before it lists the tree: through a `Refs` fetch method with its `refs-git.ts` implementation, or through the processes adapter. Do not add a fetch op to `plot-host.sh`. The test *a workflow committed on origin after the clone's last fetch is found* (under Done when) proves this step.

**Where the read lives.** Two shapes satisfy the plan; choose one and say which in the PR body.

1. **Recommended:** a third reader beside the two in-process ones in `host-ci-workflows.ts`, for example `gitCiWorkflows(context, backend)`, and `hostReadsFor` composes it with `hostWithCiWorkflows(shell, …)` at each shell return. `hostShell` then stays what its TSDoc says: it reaches the host through `plot-host.sh` only. `hostReadsFor` already calls `refsGit(context)` (`host-reads.ts:174`), so the module already reaches git through the refs adapter.
2. Replace the `unaskable` line in `hostShell` itself. This mixes a git call into the adapter whose contract is "`plot-host.sh` only"; if you choose it, update that TSDoc.

Either way, every git call stays under `packages/domain/src/adapters/`: through `refsGit`'s reads (`listBlobs`, `entriesAt`) for the tree, and through an existing process runner in the adapters for the fetch. The `Refs` port has no fetch method; adding one is acceptable if you keep it a port method with its adapter implementation. No new `spawn` or `execFile` site may appear outside `adapters/` (*One place reaches a process*, `allowed=6`).

**Rules carried over unchanged:** `plot-host.sh` stays the only caller of `gh` and `bb` (`scripts/check-host-cli-callers.sh`). Read the exit code, not the emptiness: `git ls-tree` on a ref that exists and holds no such path prints nothing and exits 0, which is `[]`; on a ref that does not exist it exits non-zero, which is `failed`.

### Done when

The slice's `<!-- tests: -->` annotation is the specification. A naive implementation passes without each of these assertions:

- **A sandbox repository with a local bare origin, the shell host, and a default branch with no workflow file** answers `ciWorkflows` with `[]`, and `handMergeAt` merges a PR whose checks read `none` with `gate: 'host-protection'`. This is the #4424 case end to end.
- **The same sandbox with `.github/workflows/ci.yml` on the default branch** answers `['.github/workflows/ci.yml']`, and the merge refuses a PR with checks `none`. This catches a reader that always answers `[]`.
- **A workflow committed on origin after the clone's last fetch** is found. This catches a reader that skips the fetch.
- **The `bitbucket` backend** answers `['bitbucket-pipelines.yml']` for that file at the root and `[]` without it; a `.github/workflows/` file on that backend does not count.
- **A failed fetch, an absent ref and an unknown backend word** keep the refusal: the read answers `failed` or `unaskable`, never `[]`.
- **The in-process routes are unchanged:** the existing `packages/domain/test/host-ci-workflows.test.ts`, `packages/domain/test/hand-merge.test.ts` and `packages/board/test/integration/merge-with-no-ci.test.ts` pass as they are.
- **Each new test fails against `main`**, where the shell read answers `unaskable`. Say in the PR body how you ran that: the new tests against `main`'s `host-shell.ts` and `host-reads.ts`, and the failures they printed.

Plus:
- Add a changeset: `'plot': patch`, the description first (the plan's `## Changelog` line is the draft), then a block with `plan: docs/plans/2026-12-27-the-shell-host-reads-the-workflows.md`.
- Commit, then run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push, and run what it prints. The `CI suites` run in CI, and a failure there comes back as a correction. Do not run `pnpm run test:e2e` locally.
- `scripts/check-shell-lines.sh` refuses a PR whose shipped shell under `skills/` is longer than at its merge base. This slice needs no `.sh` change; if one is needed, pay for each added command in the same change. Joining statements with `;` or `&&` is not a payment.
- Do not put a generated bundle in the diff (`scripts/check-no-bundle-diff.sh`). Run `pnpm build:board` only to test locally, then restore the generated paths.
- `packages/domain/**` style: arrow functions, factual TSDoc (what it does, its parameters, what it returns, how it fails), no history in comments.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh`, which records `→ #N` in the plan. Never run `gh pr create`, and never edit the plan by hand. Push the first real commit as soon as it exists.

### Scope guard

**This branch owns:**
- the shell route's `ciWorkflows` read: `packages/domain/src/adapters/host/host-ci-workflows.ts`, its composition in `host-reads.ts`, and, only if you choose shape 2, `host-shell.ts`
- a `Refs` fetch method and its `refs-git.ts` implementation, if you add one
- the tests above and the changeset

**It changes nothing in:**
- `packages/domain/src/workflows/hand-merge.ts` and its refusals, and the release approval
- the in-process readers' answers
- `skills/`, `test/e2e/`, the plan files, and `evals/path/`

**Branches in flight on 2026-12-27:** `infra/the-path-eval-meets-the-measured-shapes` (PR #4423) edits only `evals/path/`, and drops its no-CI fixture. Restoring that fixture once this slice merges is not part of this slice; report it instead of doing it.

If you find something the plan did not anticipate, report it instead of improvising outside scope.
