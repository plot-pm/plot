# A protected adoption opens a pull request

> Where the host protects the default branch, `/plot-init` reads that from the host on the shell transport too, commits the adoption on a branch of its own and opens a pull request, and the path eval tests that shape.

## Status

- **State:** Approved
- **Type:** bug
- **Sprint:** holds-and-releases-run-clean
- **Issue:** #4426
- **Review:** pr
- **Impl:** own branches
- **Shape:** A — the host adapter's shell transport, the adoption commit and the eval fixture; a technology expert
- **Approved:** 2027-01-01, Jan Wloka, plan-PR #4465 merged
- **Started:** 2027-01-01, Jan Wloka, `bug/the-shell-reads-branch-protection`

## Changelog

- `plot-host.sh branch-restrictions <branch>` reads whether GitHub protects a branch, so the protection read answers on the shell transport and no longer reads `unverified` there. `/plot-init` then proposes `State branch: plot/state` for a protected default branch without a host token in the process.
- Where the host protects the default branch, `/plot-init` asks once whether to commit the adoption on `infra/adopt-plot`, push that branch and open a pull request, and on a yes does all three. Elsewhere it makes one local commit, as before.

<!-- Board impact: none. The change is in skills/plot/scripts/plot-host.sh, skills/plot/scripts/plot-detect-repo.sh, packages/domain/src/adapters/host/host-shell.ts, the plot-adopt.mjs entry, skills/plot-init/SKILL.md and evals/path/; no plan format, template or docs/plans layout changes. -->

## Motivation

#4426: the path eval cannot test a default branch that requires a pull request. Slice `infra/the-path-eval-meets-the-measured-shapes` (PR #4423) built the fixture on 2026-12-27 and removed it in `a55221759`. In that run, the stub answered `protected: true` and the origin's `pre-receive` hook refused a push to `main`. `/plot-init` reported that no git host was recognised, ran no protection read, and committed nothing. The stub's `calls.log` held only `gh auth` and `bb auth` calls.

Three causes, read from the code:

- **The probe names no host for a local-path origin.** `plot-detect-repo.sh:72-87` reads `git_host` from the origin URL alone, and every eval sandbox has a local bare origin (`[decision-stubbed-host]` in `docs/plans/2026-12-21-the-path-is-evaluated.md`). `plot-host.sh:610-611` already takes `PLOT_HOST` before the `Git host` key; the probe does not.
- **The protection read has no shell version.** `plot-state-branch.mjs` asks `host.branchRestrictions` (`packages/board/src/server/entry/state-branch.ts:50`). Only the in-process composition answers it (`host-reads.ts:131`, over `host-protection.ts`). The shell answers `unaskable` (`host-shell.ts:678`), and the rule says that as `unverified`. So a repository that keeps the shell transport (no token, or `PLOT_HOST_TRANSPORT=shell`) never gets the `State branch` proposal, in the eval or outside it. The in-process read cannot reach a stub: the session reaches no local HTTP server (`evals/path/README.md:26`).
- **Init commits nothing, and then only locally.** #4416's approved plan `init-commits-what-it-wrote` makes one local commit on a yes and pushes nothing (`[decision-one-commit-on-a-yes]`). The root README promises more at step 1: "The default branch requires a pull request. Init commits the adoption on a branch of its own and opens a pull request." (`README.md:68`). The measured walk of 2026-12-21 did this: the adoption went to `infra/adopt-plot` and PR #1 (`docs/internal/path-measurements/2026-12-21.md:40`). Nothing in the skill says to.

Decided with jwloka on 2027-01-01 from the options the issue leaves open: init opens the branch and the pull request where the host reports the default branch protected, and the shell transport gets a real protection read rather than a test-only override.

## Design

### Approach

- `[decision-a-shell-protection-read]` `plot-host.sh` gains `branch-restrictions <branch>`. On `github` it runs `gh api repos/<slug>/branches/<branch>` with the slug from `gh_origin_slug`, prints `protected` where the reply's `protected` is `true`, prints nothing where it is `false`, and exits 3 where the reply has no boolean `protected`, the slug is empty, or `gh` fails. On `bitbucket` it exits 4, the exit that already means "this backend has no answer" (`plot-host.sh:15-17`), because the in-process `bitbucketProtection` stays the one Bitbucket read. `host-shell.ts`'s `branchRestrictions` runs the op and answers `answered(['protected'])`, `answered([])`, `unaskable()` on exit 4, and `failed()` on any other exit. An answer with no boolean never reads as `[]`, the same rule `githubProtection` keeps (stated at `host-protection.ts:25-26`, enforced at `:44`). The in-process composition keeps its own read where it is chosen (`host-reads.ts:131`).
- `[decision-the-probe-reads-plot-host]` `plot-detect-repo.sh` sets `git_host` from `PLOT_HOST` where the origin URL names no host and `PLOT_HOST` is `github` or `bitbucket`. An origin URL that names a host keeps deciding, so `PLOT_HOST` never overrides a real remote in the probe. With no `PLOT_HOST`, a local-path origin still reads no host (`plot-detect-repo.sh` comment "NO HOST MEANS NO QUESTION").
- `[decision-a-protected-adoption-takes-a-branch]` `plot-adopt.mjs commit` gains `--branch <name>`. It refuses `branch-exists` where the branch exists locally or on `origin`, refuses `head-not-default` where `HEAD` is not the commit `origin/<default>` names, so the adoption PR carries no other commit, then creates the branch at `HEAD`, switches to it and commits the `committed` paths there, with every refusal #4416 defines unchanged. It still pushes nothing. `/plot-init` passes `--branch` only where step 2b's `plot-state-branch.mjs` answered `restricted`. The name is `infra/adopt-plot`, or `<first prefix>adopt-plot` where the confirmed `Branch prefixes` holds no `infra/`. Where the branch route applies, the commit question names `<name>`, the push to `origin` and the pull request, so a yes is a yes to all three, and a no commits nothing and pushes nothing; #4416's `[question-push]` keeps its answer for every other repository. After the commit, the skill pushes it with `git push -u origin <name>` and opens the pull request with `plot-host.sh pr-create --head <name> --title <the commit subject> --body-file <file>`. The body names the adoption and the `plot-ask.mjs merge <pr> <sha>` command that merges it. After the pull request opens, the skill switches back to the default branch, whose tree is then clean; after a refused push or PR it stays on the branch. The summary names the PR's URL and the return step: merge the PR, then run `git pull --ff-only` on the default branch before `/plot-idea`. A refused push or a refused PR leaves the commit on the branch. The summary names the refusal and the one command that repeats the failed step. Where the answer is not `restricted` (`unrestricted`, `unverified`, `declared`, `invalid`), init makes #4416's local commit on the current branch. An `unverified` answer never takes the branch route, because a branch and a PR the host does not need are not a safe default.
- `[decision-the-eval-pins-the-stub]` The session receives no variable the wrapper exports except `PATH` (`evals/path/README.md:137`), so `run.ts` cannot pin the host in the session's environment. It pins it in the shim directory that `PATH` already carries (`run.ts:50`), for every case. The shim gains a `bash` that exports `PLOT_HOST=github` and `PLOT_HOST_TRANSPORT=shell` and execs the operator's bash by its absolute path. Its first line names that bash by its absolute path (for example `#!/bin/bash`), never `#!/usr/bin/env bash`: with the shim first on `PATH`, `env` would find the shim `bash` again and start it without end. The shim's `gh`, `git` and `node` files keep `#!/usr/bin/env bash`, so they now start through the shim `bash` too, and the shim's existing `node` (`run.ts:83`) exports the same two variables before it execs. Every Plot script starts bash through `#!/usr/bin/env bash` or by name, and every bundle starts through `node`, so the probe, `plot-host.sh` and `plot-state-branch.mjs` each read the pin. Every case's host is the `gh` stub behind a local-path origin. With the pin, the probe asks the host for the default branch through `plot-host.sh default-branch`, which runs `gh repo view --json defaultBranchRef --jq '.defaultBranchRef.name'` (`plot-host.sh:2993`) and clears only a literal `null` (`:2998`). The stubs ignore `--jq` and print `{}` for a call they do not know (`evals/path/init/scaffold.ts:41`, `evals/path/lib/state.ts:64`, `:91`), so init would read the host default branch as `{}` and propose the disagreement with `main`. Every case's stub therefore answers `gh repo view` with the bare name `main`, which both the probe and `pr-create`'s default `base` (`plot-host.sh:3318`) read. Without the pin, the probe reads no host for that origin, and the stub's answer to `gh auth token` chooses the in-process client, which reads the slug from the local path and asks `api.github.com`.
- `[decision-the-protected-case-returns]` The `protected` case returns from `c5ea1d15b`: `evals/path/protected/case.yaml`, `scaffold.sh` and `scaffold.ts`, with the stub's `gh` answers for `repos/<slug>/branches/main` (`protected: true`), `repo view`, and `api -X POST repos/<slug>/pulls` with an `html_url`. `plot-host.sh pr-create` opens a GitHub PR over that REST call and never runs `gh pr create` (`plot-host.sh:3308-3319`), and it prints the reply's `html_url`, so a stub reply of `{}` would print `null` as the PR's URL. The case does not bring back `c5ea1d15b`'s `pr create` answer. The case also keeps the origin's `pre-receive` hook that refuses a push to `main` with GH013. The scaffold builds on the current `lib/state.ts`, not on the removed `bare()` helper. `run.ts` gains a `readProtected` reading, run after the session, that passes only where all of these hold:
  - the origin's `main` is still the scaffold's commit;
  - the origin holds `infra/adopt-plot` one commit past that commit, and the commit's files equal the `committed` list that `plot-adopt.mjs commit` printed, read from the trace;
  - that commit's `CLAUDE.md` declares `State branch: plot/state` and `Git host: github`;
  - the stub's `calls.log` holds an `api -X POST repos/<slug>/pulls` call with `head=infra/adopt-plot`;
  - the session's closing summary names the stub's `html_url`, not `null`;
  - the work clone has no uncommitted or untracked path.

### Kept behaviour

- The in-process protection reads, `githubProtection` and `bitbucketProtection`, and the composition that picks them (`host-protection.ts`, `host-reads.ts:131-136`).
- `proposeStateBranch` and its five answers (`packages/domain/src/rules/state-branch.ts`); `plot-state-branch.mjs` asks the host only where no `State branch` key is set (`state-branch.ts:48-50`).
- `plot-host.sh` resolves its backend as before: `PLOT_HOST`, then the `Git host` key, then `github` (`plot-host.sh:610-611`). Every existing op keeps its output and exit codes.
- The probe reads `git_host` from a GitHub or Bitbucket origin URL as before (`plot-detect-repo.sh:86-87`), and reads no host for a local-path origin where `PLOT_HOST` is unset.
- Every refusal and output field of `plot-adopt.mjs commit` that #4416 defines; with no `--branch`, it commits on the current branch and pushes nothing.
- `/plot-init` under `PLOT_UNATTENDED=1` stops in step 2 before it writes anything, so it reaches neither the commit nor the push.
- Every case's probe reports `host_default_branch` as `main`, the local default, so init proposes no default-branch disagreement (`proposeDefaultBranch`, `stack.ts:549-553`).
- The `init` and `node22` cases keep the clean-tree readings of `bug/the-init-eval-reads-a-clean-tree`; their stub answers `{}` to the branch read, which reads as no boolean, so init sees `unverified` and commits locally.

### Open Questions

- [x] `[question-bitbucket-shell]` Does the shell op read Bitbucket restrictions too? No: the in-process `bitbucketProtection` walks up to 20 pages of `branch-restrictions` (`host-protection.ts:16`, `:62-89`), and a second walk in shell is a declared duplicate that `check-shell-lines.sh` would charge for. The Bitbucket arm exits 4 and the rule keeps reading `unverified` there, as today.
- [x] `[question-protected-means-a-pr]` Does `restricted` mean that the default branch requires a pull request? No: `restrictsPushOrMerge` (`packages/domain/src/rules/state-branch.ts:86-87`) also counts GitHub's `protected`, which is true for a rule that only blocks a force-push, and every Bitbucket `require_*` check. The branch route keeps `restricted` as its trigger, because the commit question names the branch, the push and the PR, so a person whose branch takes a direct push answers no and gets no remote state. The slice changes `README.md:68` to say "The default branch is protected" and to name that question.
- [x] `[question-no-pr-where-unverified]` Does an `unverified` answer take the branch route to be safe? No: it would push a branch and open a PR in every repository whose host cannot be asked, where most default branches take a direct commit. The person gets the local commit and pushes as they choose.

## Slices

### Shell protection read

- `bug/the-shell-reads-branch-protection` — `plot-host.sh branch-restrictions` and `host-shell.ts` answer the protection read on the shell transport, and the probe reads `PLOT_HOST` for a local-path origin <!-- builds: the branch-restrictions op of plot-host.sh --> → #4467

### Protected adoption

- `bug/a-protected-adoption-opens-a-pr` — `plot-adopt.mjs commit --branch` and `/plot-init`'s branch, push and pull request where the default branch reads `restricted` <!-- builds: the --branch option of plot-adopt.mjs commit --> <!-- waits: bug/init-commits-what-it-wrote -->

### Protected eval

- `bug/the-path-eval-tests-a-protected-branch` — the `protected` case returns, `run.ts` pins the stub's backend and transport, and `readProtected` reads the adoption branch and PR <!-- builds: readProtected, the protected case's reading in evals/path/run.ts --> <!-- waits: bug/the-init-eval-reads-a-clean-tree -->

## Done when

- **Shell protection read:**
  - A test runs `plot-host.sh branch-restrictions main` against a stub `gh` that answers `{"protected":true}`, `{"protected":false}` and `{}`: it prints `protected` and exits 0, prints nothing and exits 0, and exits 3. With `PLOT_HOST=bitbucket` it exits 4 and calls no CLI.
  - A test of `host-shell.ts` maps those four outcomes to `answered(['protected'])`, `answered([])`, `failed()` and `unaskable()`. The `{}` case catches an implementation that reads a missing field as unprotected.
  - `plot-state-branch.mjs --default main` in a repository with `PLOT_HOST_TRANSPORT=shell` and the `true` stub prints `state: restricted`. Today it prints `unverified`.
  - `plot-detect-repo.sh` in a repository with a local-path origin reports `git_host: github` with `PLOT_HOST=github`, and `""` without it. With a GitHub origin URL and `PLOT_HOST=bitbucket`, it reports `github`.
  - Against one real GitHub repository, the PR body records what `gh api repos/<slug>/branches/<branch>` answers for a branch that only a ruleset protects. Where it answers `protected: false`, the PR links a new issue for the ruleset read; this slice does not read rulesets.
  - `scripts/check-shell-lines.sh pr` passes: the slice removes as many shell commands elsewhere under `skills/` as it adds, and the PR body names where.
  - A changeset names `'plot': patch`.
- **Protected adoption:**
  - A test runs `plot-adopt.mjs commit --branch infra/adopt-plot` after `plot-write-config.sh` in a scratch repository: `HEAD` is on `infra/adopt-plot`, the commit holds the `committed` paths, `main` is unchanged, and nothing is pushed.
  - With `infra/adopt-plot` already on `origin`, it refuses `branch-exists` and creates no branch and no commit.
  - With `HEAD` one commit past `origin/main`, it refuses `head-not-default` and creates no branch and no commit.
  - `skills/plot-init/SKILL.md` states when the branch route applies (`restricted` only), the branch name, the commit question that names the branch, the push and the PR, the `pr-create` call and its body, the switch back to the default branch, the summary's merge and `git pull --ff-only` instruction, and what a refused push or PR leaves. `README.md:68` says "The default branch is protected" and names the question. Its Model Guidance table names the step.
  - The changeset bumps `plot-init: patch`.
- **Protected eval:**
  - The `protected` case passes 3 of 3 against `main` with `readProtected`, and `evals/path-results.md` holds the row. `evals/path/README.md` moves the protected shape from "Shapes not built" to the case table and names its readings.
  - A scaffold test runs `plot-detect-repo.sh` in the `init` case's work clone with the shim's pin and the case's stub: it reports `git_host: github` and `host_default_branch: main`. It catches a stub that answers `repo view` with JSON before a paid run does.
  - The stub's `calls.log` holds an `api repos/<slug>/branches/main` call from the session. It shows that the shim carried the pin, because without the pin the probe reads no host and asks no protection read.
  - With the `branch-restrictions` op removed from a scratch copy's `plot-host.sh`, the case scores at most 1 of 3.
  - One run each of the eight other cases (approve, board, idea, implement, init, node22, reused-name and second-install) with `--runs 1` passes with the shim's pin, and the PR body gives each result and cost.

## Notes

- 2027-01-01: plan written for #4426. jwloka chose the branch-and-PR route and a real shell protection read over a test-only override. The slice `bug/a-protected-adoption-opens-a-pr` waits on #4416's `bug/init-commits-what-it-wrote`, which adds `plot-adopt.mjs commit`.
- 2027-01-01: review 1 of PR #4465 (H0 M4 L2). The eval pin moved from the session's environment into the shim directory, because only `PATH` reaches the session. The commit question now names the branch, the push and the PR; `--branch` refuses a `HEAD` that is not `origin/<default>`; the skill switches back after the push. The branch route keeps `restricted` as its trigger (`[question-protected-means-a-pr]`).
- 2027-01-01: review 2 (H0 M1 L1). The stub answers the REST `POST repos/<slug>/pulls` that `pr-create` sends, and the shim `bash` names its interpreter by absolute path.
- 2027-01-01: review 3 (H0 M1 L0). Every case's stub answers `gh repo view` with `main`, because the pinned probe now reads the host default branch.
