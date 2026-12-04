## Implementation brief — a-bitbucket-run-reads-what-the-repository-has (slice: Guide)

- **Plan (canonical):** `docs/plans/2026-12-03-a-bitbucket-run-reads-what-the-repository-has.md` on `main`
- **Approved:** 2026-12-03, jwloka, plan-PR #3858 merged
- **Branch:** `docs/the-bitbucket-guide-names-its-keys` (base: `main`)
- **Ends as:** one PR to `main`, opened with `skills/plot/scripts/plot-open-pr.sh`
- **Review of the code:** per repo convention — the PR is reviewed as code; CI is the authority for the suites

This slice sits second in heading order. It starts once `bug/a-repository-without-changesets-owes-none` (#3865) has merged, and the slices below it (`Stop`, `Merged`, `Messages`) start after this one. No slice depends on another in code, and the files do not overlap: #3865 touches `agent-finding.ts`, `gates.ts` and `acting.ts`, and this slice touches the guide, `/plot-init` and the adoption rule.

### What to build

A second person following the guide's Bitbucket section stops at four keys it never names. The run of 2026-12-03 (Plot 2.40.0, run record on `docs/bitbucket-person-run`) needed `Implement command` for the board's Write brief and Start work, `Brief command` (it briefs every approved plan that has no brief), `Default branch job` (a default branch that builds in a job other than the multibranch job `Jenkins instance` names), and a `jen` file store that fleetd can read. `docs/adoption-guide.md` names none of the three keys, and `/plot-init` proposes no `Implement command`.

Three edits:

1. **`docs/adoption-guide.md`, section `## A Bitbucket code repository`.** Name `jen` 0.5.0 in the `Check:` lines of `### The CI key`, name `JEN_SECRET_BACKEND=file`, `Implement command`, `Brief command` and `Default branch job`, each with one `Do:` and one `Check:` where the guide's own pattern calls for them. Keep the section's rule that it holds no numbered step and that the guide keeps fourteen.
2. **`packages/domain/src/rules/adoption.ts` and `skills/plot-init/SKILL.md`.** `composeAdoption` pushes `Worker command` at `:563` from `ADOPTED_WORKER_COMMAND`. It proposes `Implement command` beside it, with a TSDoc'd constant of the same kind and a matching paragraph in the SKILL's fleet-keys section. Update `packages/domain/test/adoption.test.ts` and the SKILL's `## Model Guidance` table where a step changes.
3. **`test/reconcile/adoption-guide.test.mjs`.** The key list at `:347` (`['CI', 'State branch', 'Worker command']`) gains the four keys the section now names, and each must match a `plot-config.sh` documentation row (`^#\s+<key>\s{2,}`). All four rows exist: `Brief command` (`plot-config.sh:154`), `Default branch job` (`:284`), `Implement command` (`:433`).

The plan is canonical; this is orientation.

### Decisions the plan settles — do not re-derive them

**The guide names the file store; it does not point fleetd at the keychain.** `[question-jen-keychain]` recommends no. A keychain read spawns `security` on every token read, and two copies of one rotating refresh token end one of the two sessions. fleetd's in-process Jenkins client probes `${JEN_CONFIG_DIR:-${XDG_CONFIG_HOME:-$HOME/.config}/jen}` for `keycloak-token.secret` and runs no `security` (`docs/plans/2026-11-16-jenkins-reads-in-process.md`, the credentials decision). `JEN_SECRET_BACKEND=file` is therefore a variable the operator sets for `jen auth login` so that `jen` writes that store. fleetd does not read it, because its unit carries `PATH` and `PLOT_REPO_ROOT` only. Write it that way: `JEN_SECRET_BACKEND=file jen auth login`. A file store that `jen` no longer uses reads as a dead session, and the refusal names the same command.

**`Brief command` is documented as it behaves.** It briefs every approved plan with `no-brief` (`docs/automation-spectrum.md:29`), one run per missing brief, and no key caps it. The guide states that fact. No slice changes the behaviour, so do not scope a cap here.

**`Implement command` runs a person's button.** The board's Write brief and Start work run `/plot-implement <slug>` through it (`packages/board/src/app/components/WriteBriefButton.tsx`, `IMPLEMENT_COMMAND_KEY` at `packages/fleet/src/shared/implement-run.ts:49`). Absent, the action refuses and names the key. It starts no automatic pass (`docs/automation-spectrum.md:77`), so the guide does not put it beside the fleet's switches.

**The guide does not quote a log line the next slice rewrites.** The guide's CI paragraph quotes `default-branch read skipped — CI did not answer`. Slice `bug/the-bitbucket-run-messages-name-the-repair` changes that line to name `Default branch job`. Name the key and what it fixes, and drop the quoted text or the guide drifts the day that slice merges.

**Part of the plan's text is already in the guide.** The `### The CI key` section already says `jen` 0.5.0 and `JEN_TOKEN` in prose (`docs/adoption-guide.md:269-271`). The missing part is the `Check:` line naming 0.5.0 and the file store. Edit in place and do not add a second paragraph that says the same thing.

**The test's credential map has a rule.** `CREDENTIALS` in `adoption-guide.test.mjs` maps each variable to the component that reads it, and asserts that component still contains the name. `jen` is not in this repository, so `JEN_SECRET_BACKEND` is not a `CREDENTIALS` entry. Do not point it at a file that merely mentions it (`packages/domain/corpus/record-jenkins-reads.mjs` sets it for a test, and reading it is not what the guide claims). If the test has no honest place for it, assert that the section names it, and say in the PR that `jen` owns it.

### Not settled by the plan — report it, do not improvise

**The value of the proposed `Implement command`.** The plan says `/plot-init` proposes the key and names no value. `Worker command` is a bare script name, harness-free, because the harness call lives in `.plot/worker-prompt.sh`. This repository's own `Implement command` is a `claude -p --model opus …` line, which names a harness. Do not invent a wrapper script and do not hardcode `claude -p` into the domain rule without a decision. Check whether a shipped, harness-neutral value exists (`skills/plot/scripts/`, `skills/plot/templates/`). If none does, write the guide, the test and the SKILL paragraph for the part that is settled, and report the missing value in the PR description for the next plan. A proposal that names a harness is a design call.

Rules carried over, unchanged:

- `packages/domain/**` is arrow functions and factual TSDoc. Decision history belongs in the commit message.
- The adoption proposal writes only keys the rule decides. A repository that already declares `Implement command` keeps its value: `/plot-init` refuses `already-adopted` on a second `## Plot Config`.
- Prose in the guide, the SKILL and the commit is ASD-STE100: imperative for a `Do:` line, present tense for a `Check:`. No hard-wrapped paragraphs.

### Done when

The plan's `## Done when` list is the specification: `test/reconcile/adoption-guide.test.mjs` passes with every key the Bitbucket section names known to `plot-config.sh`. Assertions that exist because a naive edit would pass without them:

- The key loop names `Implement command`, `Brief command` and `Default branch job` and fails when the section drops one. Without that, the guide can lose a key and stay green.
- The section still holds no numbered step and still ends the CI paragraph without a quoted log line the Messages slice changes.
- `composeAdoption`'s output contains `Implement command` for a repository adopted with a git host, and the key does not appear twice. A second push would give `plot-config.sh` two answers, and it reads the first.

Plus: add a changeset (`'plot': patch`, description first, `bumps:` block last, `plan:` line inside it naming this plan, `plot-init: patch` and no other skill unless its SKILL changes), run `./scripts/check-changeset-packages.sh`, and run `./scripts/check-agents-md.sh --write` only if `CLAUDE.md` changes (it does not here). Do not commit a rebuilt board bundle: `scripts/check-no-bundle-diff.sh` refuses it.

For tests, run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` key run in CI, and a failure there comes back as a correction. List no full suite, and do not run `test:e2e` locally.

`scripts/check-shell-lines.sh` refuses a pull request whose shell under `skills/` is longer than at its merge base. This slice edits no `.sh` file. If you find yourself touching one, stop: growth is paid for in the same change by removing shell elsewhere or by asking the domain through a bundle, and the gate counts commands, not lines.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh`, which records `→ #<number>` on this slice's line in the plan. Never edit the plan by hand, and never run `gh pr create`. Use `--draft` while the work still moves. Push the first real commit as soon as it exists. Commit subject: `plot-init: …` for the rule and SKILL, plain description for the guide.

### Scope guard

This branch owns `docs/adoption-guide.md` (the Bitbucket section only), `test/reconcile/adoption-guide.test.mjs`, `skills/plot-init/SKILL.md` and its `README.md`, `packages/domain/src/rules/adoption.ts` with `packages/domain/test/adoption.test.ts`, and one changeset. In flight beside it: `bug/a-repository-without-changesets-owes-none` (#3865: `agent-finding.ts`, `gates.ts`, `acting.ts`) and the plan `the-fleet-reviews-a-bitbucket-pull-request`, which shares no code with this slice. The Bitbucket section's `Open question:` blockquotes and its Credentials, `State branch` and review sections stay untouched.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
