## Implementation brief — one-person-one-agent-path (slice: Merge without CI)

- **Plan (canonical):** `docs/plans/2026-12-19-one-person-one-agent-path.md` on main
- **Approved:** 2026-12-19, jwloka, plan-PR #4306 merged
- **Branch:** `bug/plot-ask-merges-without-ci` (base: `main`)
- **Ends as:** one PR to `main`, opened with `plot-open-pr.sh`
- **Review of the code:** the plan's `Review: pr` — the PR is reviewed as code

Nothing waits on this slice and it waits on nothing: the slice above it (`docs/the-30-minute-path-is-measured-again`, #4382) has merged. `feature/plot-init-asks-who-owns-sprints` comes after it and touches `/plot-init`, not the merge. Verified at dispatch on `origin/main` f7fb68d3b: no remote branch exists for this slice or for that one.

### What to build

In a repository with no CI, `plot-ask.mjs merge <pr> <sha>` refuses every pull request, and the README's step 1 sends the person to that command for the adoption PR. Measured in the second run of the path (2026-12-21, `docs/internal/path-measurements/2026-12-21-second.md`, stop 1, #4381): the first attempt answers `the host reported no checks for PR #4 ('none'). No checks are not green; nothing was merged.` The session added a workflow to the adoption PR to get a check; the second attempt then answers `the host reported no checks on the default branch head; nothing was merged.`, because `main` cannot have run a check before the workflow merges. The person merged with `gh pr merge`, outside Plot's check. Cost: about 12 minutes of a 17m39s path.

The change is in `handMerge` and `handMergeAt` (`packages/domain/src/workflows/hand-merge.ts`), and in what `plot-ask.mjs merge` hands them (`packages/board/src/server/entry/main.ts`, the `merge` arm, and `hand-merge-ports.ts`):

- The two refusals above are both `unaskable` today: the PR's `checks !== 'green'` branch (reads `'none'` as not green) and `main.checks === 'none'` on the default branch head.
- Add a reading, "the repository declares no CI", taken for this call and passed in like every other reading. It holds where the `CI` config key is empty **and** the default branch holds no workflow. Where it holds, `checks: 'none'` on the PR and `checks: 'none'` on the default branch head no longer refuse; the host's own protection (the ruleset, the required reviews) is the gate, and the merge result says so in words, for example a field on the success result and a line the command prints.
- Where the repository does declare CI, the refusals stay as they are, `no checks` included.
- The README's "Who merges, and who does not" paragraph (`README.md:196`) and step 1's adoption-PR bullet (`README.md:64`) name what changes once CI exists: with no CI the merge rests on the host's protection; once a workflow lands on the default branch, the same command requires green checks on the PR and on the default branch head.

The plan is canonical; this is orientation.

### Settled decisions — do not re-derive them

- **Lift only `none`, never a bad reading.** A PR whose checks read `failing` or `pending` still refuses `checks-failing` or `checks-pending`, and a default branch head that reads `failing` or `pending` still refuses `default-branch-red` or `default-branch-pending`, with no CI declared or with it. The plan lifts the absence of a check and nothing else. A check that exists and is red is information; the absence of a check is not.
- **Absent is not false.** "No CI" is a positive reading made of two answers (the `CI` key empty, no workflow on the default branch), not the failure of a read. Where either answer is `unaskable` (the host did not answer, the tree did not read), the repository does not read as "no CI" and the old refusal stands. A fixture where the workflow read fails must still refuse. This is why the lift cannot be "`checks === 'none'` plus `unaskable` means merge".
- **Why both answers.** The `CI` key alone is wrong: a repository can carry a workflow and declare no key, and then `none` on a PR means checks have not been reported yet, not that none exist. A workflow alone is wrong: the key names the CI a repository means to have. Both empty is the plan's definition (#4381, Expected).
- **The measured first-CI case must merge.** The PR that adds the first workflow runs with the default branch holding no workflow, so the repository reads "no CI" at that moment and the PR merges. The second attempt's refusal in the measurement is the case a test must cover. Once that workflow is on the default branch, the repository reads "has CI" and the next PR needs green checks on its head and on the default branch head.
- **Review gate and hold are untouched.** `Review app` set still requires a passing `plot/review`; a person hold still refuses `person-hold`; `unattended`, `head-moved`, `pr-not-open` and `release-pr` still refuse in the same order. Only the two `none` branches change.
- **The release approval keeps its refusals.** `releaseApproveAt` calls `handMergeAt(ports, pr, sha, { release: true })` (`release-approve.ts:230`). Do not lift for `input.release`: a release PR merges only behind a passkey and green checks. (This is a reading of the plan's scope, which names `plot-ask.mjs merge` only.)
- **Where the workflow is read.** The `CI` key reads through `readConfigAsync(opts, 'CI', '')` as `handMergePortsFor` already reads `Checks wait`; the same entry reads `Checks wait` and `approve.ts:1073` reads `CI` through `configured(scripts, 'CI', '')`. For the workflow, a host-adapter read of the default branch tree is the route the layering rule allows (`host` is a connector; the domain asks a port and takes the reading as a value). `plot-host.sh` is the one place that talks to the host CLI (`scripts/check-host-cli-callers.sh` is the gate), so a new question about the tree is a new subcommand there or a method on the `Host` port, not a `gh` call from the entry. Read it on every host the merge supports (`github`, `bitbucket`: `IN_PROCESS_BACKENDS` in `adapters/host/host-reads.ts`); a backend that cannot answer reads `unaskable`.
- **The domain takes readings as values.** `handMerge` stays synchronous and takes the new reading in `HandMergeReadings`; `handMergeAt` asks for it with the other reads, in the same `Promise.all`. No rule imports a port.
- **Shell grows only by payment.** If the workflow question needs a `plot-host.sh` subcommand, `scripts/check-shell-lines.sh` refuses a PR whose shell under `skills/` is longer than at its merge base. It counts commands, not lines, and joining statements with `;` or `&&` is not a payment. Prefer the in-process host adapter; if the shell must grow, remove an equal number of commands elsewhere in the same change or write the rule in the domain and ask it through a bundle. The gate stores no number and has no override.

### Done when

The plan's slice line is the specification: a fixture repository with no CI merges a PR through `plot-ask merge`, and a fixture with CI and no reported checks refuses `no checks`. Lift these, which a naive implementation passes without:

- **Fails first.** Write the tests, run them against `origin/main`'s `hand-merge.ts` and watch the no-CI case fail with the two measured refusal texts; record that run in the PR body.
- **The test goes through `plot-ask merge`, not only `handMerge`.** `packages/board/test/unit/merge-refuses-a-held-pr.test.ts` already captures the ports `run(['merge', pr, sha], …)` composes and runs the real `handMergeAt` over them (`mergeOver`); follow it. A domain test of `handMerge` alone passes with the ports never composing the reading, which is the defect the measurement hit. Domain cases go in `packages/domain/test/hand-merge.test.ts`, on both backends in its `HOSTS` loop.
- **The four-way case.** With the repository reading "no CI": PR `none` and default branch `none` merges; PR `failing` refuses `checks-failing`; PR `green` and default branch `failing` refuses `default-branch-red`; PR `pending` refuses `checks-pending`. With CI declared (key set, or a workflow on the default branch): PR `none` refuses `unaskable` naming `no checks`, and default branch `none` refuses. A naive "skip the checks when no CI" passes the first and fails the rest.
- **`unaskable` stays a refusal.** A fixture where the `CI` key reads but the workflow read fails refuses; a fixture where the tree read answers but the config read fails refuses.
- **The result says so.** The success result and the command's printed line name that the merge rested on the host's protection with no CI declared. A test asserts the field, so a silent success is a failure.
- **The README names the change**, and `test/reconcile/readme-path.test.ts` (reads the README by section title) and the README skill-table check still pass.

Plus: a `docs/domain/model/HandMerge.tla` check is a judgment call. The model leaves out refusals that need no second actor; read it and add a line to `docs/domain/model/README.md` only if the new lift changes what it says. Add a changeset for `plot` with the description first and the `bumps:` block last (`./scripts/check-changeset-packages.sh`); a patch on `plot` with no skill in `bumps:` is enough unless you edit a skill's prose. The release 3.2.0 changeset of the plan's last README slice is its own; do not edit it. Do not commit a rebuilt `skills/plot/scripts/board/*.mjs` bundle (`scripts/check-no-bundle-diff.sh`); `main` builds its own. A new function you write is an arrow. A TSDoc block states what the export does, its parameters, its return and how it fails, and keeps the reasoning for the commit message: put the measurement (2026-12-21, #4381, 12 of 17m39s) there.

For tests, run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. List no full suite and do not run `test:e2e` locally.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves), never `gh pr create`. The opener records `→ #<number>` in the plan; do not edit the plan by hand. Push the first real commit as soon as it exists. Close #4381 with the PR.

### Scope guard

This branch owns `packages/domain/src/workflows/hand-merge.ts`, its test, the `merge` arm of `packages/board/src/server/entry/main.ts`, `hand-merge-ports.ts`, the new host reading (the `Host` port and its adapter, or one `plot-host.sh` subcommand with its row in `skills/plot/scripts/README.md`), the board test beside `merge-refuses-a-held-pr.test.ts`, the changeset, and the two README paragraphs named above.

It does not own the five-step path's other text (the README slice `docs/the-readme-leads-with-the-path` has merged), `/plot-init`, the release approval's checks, the board's merge buttons' domain decisions beyond what `handMergeAt` returns, or the plan file. If you find something the plan did not anticipate, report it rather than improvising outside scope.
