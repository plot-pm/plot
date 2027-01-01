## Implementation brief — a-protected-adoption-opens-a-pr (slice: Shell protection read)

- **Plan (canonical):** `docs/plans/2027-01-01-a-protected-adoption-opens-a-pr.md` on `main`
- **Approved:** 2027-01-01, plan PR #4465
- **Branch:** `bug/the-shell-reads-branch-protection` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** the Review app's `plot/review` on the PR, then a person's merge

This is the first of three slices. `bug/a-protected-adoption-opens-a-pr` and `bug/the-path-eval-tests-a-protected-branch` come after it, and they also wait on #4416's two slices. This slice waits on nothing.

### What to build

On the shell transport, the protection read always answers `unaskable`: `host-shell.ts:675-678` has no op to run, so `plot-state-branch.mjs` says `unverified`. A repository with no host token, or with `PLOT_HOST_TRANSPORT=shell`, never gets the `State branch` proposal. The path eval has the same problem and cannot reach the in-process read at all. In the 2026-12-27 run (PR #4423), the stub answered `protected: true`, and init ran no protection read.

Build these three parts:

1. `plot-host.sh branch-restrictions <branch>`.
   - On `github` it runs `gh api repos/<slug>/branches/<branch>`, with the slug from `gh_origin_slug` (`plot-host.sh:2233`).
   - It prints `protected` where the reply's `protected` is `true`, and prints nothing where it is `false`.
   - It exits 3 where the reply has no boolean `protected`, where the slug is empty, or where `gh` fails.
   - On `bitbucket` it exits 4 and calls no CLI. Exit 4 already means "this backend has no answer" (`plot-host.sh:12-18`).
2. `host-shell.ts` `branchRestrictions` runs the op and maps the result:
   - `protected` → `answered(['protected'])`;
   - empty output with exit 0 → `answered([])`;
   - exit 4 → `unaskable()`;
   - any other exit → `failed()`.
3. `plot-detect-repo.sh` sets `git_host` from `PLOT_HOST` where the origin URL names no host and `PLOT_HOST` is `github` or `bitbucket`. An origin URL that names a host keeps deciding.

The plan is canonical. This brief only points the way.

### Settled decisions: do not re-derive them

- **A real shell read, not a test-only override.** jwloka chose this on 2027-01-01. An `EVAL_*` variable or a stub-only flag in shipped code is the rejected option.
- **No Bitbucket arm in shell.** `bitbucketProtection` walks up to 20 pages of `branch-restrictions` (`host-protection.ts:16`, `:62-89`). A second walk in shell is a declared duplicate that `check-shell-lines.sh` charges for. The Bitbucket arm exits 4, so the rule keeps reading `unverified` there, as today.
- **No boolean is never `[]`.** `githubProtection` states this rule at `host-protection.ts:25-26` and enforces it at `:44`. A reply of `{}`, a `null` or a string must exit 3, not print nothing. A naive `jq -r '.protected'` prints `null`, and a `[ "$x" = true ]` test then reads the branch as unprotected. That is the defect to avoid.
- **`PLOT_HOST` never overrides a real remote in the probe.** It fills the gap only where the URL names no host. With no `PLOT_HOST`, a local-path origin still reads no host (the probe's comment "NO HOST MEANS NO QUESTION").
- **`restricted` stays broad.** `restrictsPushOrMerge` (`packages/domain/src/rules/state-branch.ts:86-87`) counts GitHub's `protected` for any rule. This slice does not narrow it (`[question-protected-means-a-pr]`).
- **The eval pin comes later.** Slice 3 carries `PLOT_HOST` and `PLOT_HOST_TRANSPORT` through a shim `bash` in the eval's `PATH`. This slice changes nothing under `evals/`.

Invariants carried over: absent is not false, so read the exit code and not the emptiness of the output. `plot-host.sh` is the only caller of `gh` (`scripts/check-host-cli-callers.sh`).

### Done when

The plan's `## Done when` list for **Shell protection read** is the specification. These items catch a naive implementation:

- The stub `gh` test for `{"protected":true}`, `{"protected":false}` and `{}` expects: `protected` with exit 0, empty output with exit 0, and exit 3. The `{}` case catches the `null`-reads-as-false defect above. With `PLOT_HOST=bitbucket` the op exits 4 and the stub log is empty.
- The `host-shell.ts` test maps those four outcomes to `answered(['protected'])`, `answered([])`, `failed()` and `unaskable()`.
- `plot-state-branch.mjs --default main` with `PLOT_HOST_TRANSPORT=shell` and the `true` stub prints `state: restricted`. Today it prints `unverified`.
- `plot-detect-repo.sh` with a local-path origin reports `git_host: github` under `PLOT_HOST=github`, and `""` without it. With a GitHub origin URL and `PLOT_HOST=bitbucket`, it still reports `github`.
- The PR body records, against one real GitHub repository, what `gh api repos/<slug>/branches/<branch>` answers for a branch that only a ruleset protects. Where it answers `protected: false`, the PR links a new issue for a ruleset read. This slice does not read rulesets.
- A changeset names `'plot': patch`, with the description first.

For tests, run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` key run in CI, and a failure there comes back as a correction. Do not run `test:e2e` locally.

`scripts/check-shell-lines.sh pr` refuses a PR whose shell under `skills/` is longer than at its merge base. This slice adds shell to `plot-host.sh` and `plot-detect-repo.sh`, so it must remove as many shell commands elsewhere under `skills/` in the same change, and the PR body must name where. The gate counts commands. Joining statements with `;` or `&&`, or folding `fi` or `done` onto the line before, is not a payment. The gate stores no number and has no override.

### Bookkeeping

- Open the PR with `skills/plot/scripts/plot-open-pr.sh`. It records `→ #<number>` in the plan. Do not edit the plan by hand, and do not run `gh pr create`.
- Push the first real commit as soon as it exists.
- Add a row to `skills/plot/scripts/README.md` only if a new script file is added. A new op in an existing script needs no row, but the op list in `plot-host.sh`'s header must name it.

### Scope guard

This branch owns:
- `skills/plot/scripts/plot-host.sh` (the new op and its header line);
- `skills/plot/scripts/plot-detect-repo.sh` (the `PLOT_HOST` fallback);
- `packages/domain/src/adapters/host/host-shell.ts` (`branchRestrictions`);
- their tests under `test/reconcile/` and `packages/domain/`;
- the shell removed elsewhere under `skills/` to pay for the growth;
- one changeset.

It does not touch:
- `plot-adopt.mjs`, `skills/plot-init/SKILL.md` or `README.md:68`, which belong to slice 2;
- `evals/path/`, which belongs to slice 3;
- `host-protection.ts`, `host-reads.ts` or `rules/state-branch.ts`, which stay unchanged.

Other work in flight: #4416's `bug/init-commits-what-it-wrote` (PR #4461) changes `plot-adopt.mjs` and `skills/plot-init/SKILL.md`, not the files above.

If you find something the plan did not expect, report it. Do not change things outside this scope.
