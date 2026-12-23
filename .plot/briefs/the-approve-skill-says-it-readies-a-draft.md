## Implementation brief — one-person-one-agent-path (slice: Approve skill says what approval does)

- **Plan (canonical):** `docs/plans/2026-12-19-one-person-one-agent-path.md` on `main`
- **Approved:** 2026-12-19, jwloka, plan-PR #4306 merged
- **Branch:** `docs/the-approve-skill-says-it-readies-a-draft` (base: `main`)
- **Ends as:** one PR to `main`, opened with `skills/plot/scripts/plot-open-pr.sh`
- **Review of the code:** per repo convention — the PR is reviewed as code; CI is the authority for e2e

Slice 3 of the plan's slice list. It waits on nothing and nothing waits on it. The path test (`infra/the-30-minute-path-is-tested`) drives approve over a draft plan PR, and this slice makes the skill say what that run does.

### What to build

`skills/plot-approve/SKILL.md` says in three places that approval refuses a draft plan PR. The code does the opposite. Under `Review: pr`, `none` or `ballot`, `approve.ts` runs `pr-ready` on an open draft PR, writes the approval status, then merges pinned to the head (`packages/board/src/server/entry/approve.ts:1397-1404`; the `--dry-run` arms at `:1361` and `:1376` print `would mark PR #N ready for review`). `test/reconcile/approve-entry.test.ts:343-350` asserts it: a draft is made ready first, then merged. jwloka decided on 2026-12-19 that approval readies a draft, so the skill changes and the code does not. The path stays five steps.

The three places, read on `origin/main` at dispatch (the plan cites `:102,143`; line numbers drift, so find them by text):

- Step 2, `Review: pr` paragraph (`:102`): "It reads the PR state itself and refuses a draft, a closed, or an absent PR". Drop `a draft` from the refusals.
- The Unattended block (`:125`, `:143-145`): `Review: pr` says "the approval is the PR's non-draft state", and "The gates do not move. A draft PR, a closed PR, an incomplete ballot, a non-Draft phase — each refuses identically in both modes." A draft PR no longer refuses, in either mode. The approval under `Review: pr` is the person's go in this session or a reviewed plan PR, and the command readies the PR as part of approving.
- Step 3, "On a refusal" (`:295-296`): "a PR that is draft, closed, or absent". Same edit.

Step 3's script list (`:410`) already says it takes an open draft plan PR out of draft, so it stays. Step 2's closing sentence, "**is this draft ready?**", is about the plan's content and stays, but check it does not now read as the PR's draft flag.

Where a rewritten sentence describes behaviour, state it with a subject and a verb: "`plot-approve.sh` marks an open draft PR ready, writes the approval status, and merges pinned to the reviewed head." Keep each paragraph on one line.

### Decisions the plan settles — do not re-derive them

**The skill changes, the code does not.** The alternative is to make approval refuse a draft, so a person readies the PR first. It is rejected: jwloka's decision of 2026-12-19, and it would add a hand step to a path measured in minutes. Do not touch `approve.ts` or `approve-entry.test.ts`.

**The refusals that stay.** A closed PR, an absent PR, an incomplete ballot, a non-Draft phase, a Design plan under `PLOT_UNATTENDED=1`, and a plan that two open PRs both change still refuse. Edit only the draft arm. Read `approve-entry.test.ts:199-202` for the refusal table the code keeps: a delivered plan, a non-PR channel, a closed PR and an unnamed slice branch each refuse, and no row refuses a draft.

**`PLOT_UNATTENDED` still skips no check.** The sentence "it never says a check may be skipped" stays true and stays in the skill. Only its list of examples loses the draft PR.

**Same-branch and in-session merge nothing.** Under `Impl: same branch` or `Review: in-session` the command does not ready or merge (`approve.ts` `skipped-same-branch`, `skipped-in-session`). Do not write the skill as if readying happens on every channel.

### Done when

The plan's slice line is the specification: `SKILL.md` states that approval readies a draft plan PR and then merges it, as `approve.ts` does. The plan names one test: a test reads the skill and fails where it says a draft is refused.

- Add that test to `test/reconcile/skill-prose.test.ts`, which already holds skill-prose contract tests and a `step()` helper. Read `skills/plot-approve/SKILL.md` and assert two things. No sentence in it says a draft PR is refused: match `refuses a draft`, `PR that is draft`, `A draft PR, a closed PR` and `non-draft state` and require none. And a sentence in step 3 says approval takes a draft PR out of draft. The second assertion catches an edit that deletes the false sentences and says nothing in their place.
- Fails first: run the new test against `origin/main`'s skill and record that it fails, in the PR body.
- Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. List no full suite, and do not run `test:e2e`.
- `skills/plot-approve/SKILL.md` has a `## Model Guidance` table. No step changes, so the table stays.
- Changeset: the plan's one changeset, `'plot': minor`, belongs to the README slice (`docs/the-readme-leads-with-the-path`). Add none here. Do not edit `metadata.version` by hand. If `./scripts/check-changeset-packages.sh` or a CI gate refuses the PR without one, report that in the PR instead of adding a second `'plot'` changeset.
- No `.sh` file changes, so `scripts/check-shell-lines.sh` has nothing to pay for.
- `AGENTS.md` mirrors `CLAUDE.md` only; this slice touches neither.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves), never `gh pr create`. The opener records `→ #<number>` in the plan's slice line. Never edit the plan by hand. Push the first real commit as soon as it exists. Commit message: `plot-approve: the skill says approval readies a draft plan PR`.

### Scope guard

This branch owns `skills/plot-approve/SKILL.md` and `test/reconcile/skill-prose.test.ts`. `skills/plot-approve/README.md` line 7 describes the old approval flow in general terms and does not mention a draft refusal; leave it unless the new test needs it.

Branches in flight in the same plan: `docs/the-30-minute-path-is-measured` (a record under `docs/internal/path-measurements/`), `bug/the-stack-rule-names-the-node-floor` (`packages/domain/src/rules/stack.ts`, `skills/plot-board-setup/SKILL.md`) and `bug/the-board-shows-an-unpushed-plan` (board card reads). None touches `skills/plot-approve/` or `skill-prose.test.ts`; `docs/the-docs-index-serves-readers` later moves files under `docs/` and none of those is in this scope. If you find something the plan did not anticipate, report it rather than improvising outside scope.
