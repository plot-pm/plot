## Implementation brief — one-person-one-agent-path (slice: Init asks who owns sprints)

- **Plan (canonical):** `docs/plans/2026-12-19-one-person-one-agent-path.md` on main
- **Approved:** 2026-12-19, jwloka, plan-PR #4306 merged
- **Branch:** `feature/plot-init-asks-who-owns-sprints` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** the repository's PR review (`Review required since` applies)

This is the last slice of the plan. It runs after `bug/plot-ask-merges-without-ci` (#4387, merged 2026-12-21) and waits on nothing else; no other slice of this plan edits init while this branch is open. Check `git log origin/main -- skills/plot-init/SKILL.md packages/domain/src/rules/adoption.ts` for the earlier init slices' merges before you start: both files changed in them.

### What to build

Issue #4290: a repository that adopts Plot with an external `Tracker` (`github-issues`, `jira`, `linear`) cannot use `/plot-sprint`. `sprintOwner(declaredSprintOwner, declaredTracker)` (`packages/domain/src/rules/issue-source.ts:217`) answers `external` for any scheme other than `plot`, so `plot-sprint-release-gate` exits 3 with "sprints are owned by its 'github-issues' tracker" (`packages/board/src/server/entry/sprint-release-gate.ts:343-349`). `/plot-init` never asks the question, so the adopter learns of the key from the refusal of a later command. Measured by hand: adding `- **Sprint owner:** plot` to `## Plot Config` makes the gate exit 0.

Make init ask once, where it has confirmed an external `Tracker`: "Who owns sprints in this repository, Plot or `<tracker>`?" On "Plot" it puts `"sprintOwner": "plot"` in the answers file, and `composeAdoption` writes `Sprint owner: plot`. On any other answer, and where nobody answered, it writes no key.

**Most of the mechanism exists. Build only the missing half.**

- `AdoptionAnswers.sprintOwner` exists (`packages/domain/src/rules/adoption.ts:179-185`), `answersFrom` reads it (`packages/board/src/server/entry/adopt.ts:218`), and `composeAdoption` writes the key when it is non-empty (`adoption.ts:1108-1110`). Step 3 of `skills/plot-init/SKILL.md` (near line 592) states: "an empty `sprintOwner` writes no `Sprint owner` key; `plot` comes only from the branch-name proposal in step 2." That sentence is the one this slice makes false, and it is the only route today (`SKILL.md:262-296`, Bitbucket with a Jira key in branch names).
- The missing half is **the question in step 2** and what the skill does with the answer. Put it next to the existing tracker proposals, after the tracker is confirmed, so the question names the tracker the person just chose.
- **The domain owns the rule that the question applies.** Decide "this tracker is external" with the domain's own reading (`trackerScheme` and `sprintOwner` in `issue-source.ts`), not a second list of tracker words in the skill. If the skill needs to ask the domain whether a confirmed tracker leaves sprints external, route it through the `plot-adopt` entry, not prose. Read how step 2 gets other proposals (`proposeStack`, `composeAdoption`) before you add a path.
- **A repeated proposal must not double-write.** The Bitbucket branch-name proposal already confirms `Sprint owner: plot` together with `Tracker: jira`. On that route the question has an answer already; init does not ask it a second time.
- Update `skills/plot-init/SKILL.md` (step 2, the step 3 sentence above, the guardrails and mistakes tables if they mention the key) and `skills/plot-init/README.md`.

### Decisions the plan and the issue settle — do not re-derive them

**Ask only for an external tracker.** With `Tracker: plot` (the fallback, and any repository that confirmed none) Plot already owns sprints and the key decides nothing: `sprintOwner` documents that `Sprint owner: plot` with no `Tracker` "decides nothing a bare `Tracker` reading didn't already decide" (`issue-source.ts:203-207`). Writing the key there adds a line that does nothing.

**Do not write `Sprint owner: <tracker>` or any value other than `plot`.** The rule reads only `plot`; any other value changes nothing (`plot-sprint/SKILL.md:34-37`). The answer "the tracker owns them" writes no key, and the gate then refuses as it does today, which is the intended outcome of that answer.

**The default follows the tracker's concept of a sprint, and it is a proposal, not a write.** The issue proposes `plot` as the default for `github-issues`, which has no sprint concept, and leaves the key unset as the default for trackers that have sprints (`jira`, `linear`). The plan's slice line says only "asks whether Plot owns its sprints and writes `Sprint owner: plot` on yes". Take the issue's defaults as what the question shows the person, and write the key only from the person's confirmed answer. Never write a key from a default alone: a proposal is not a write (the same rule `adopt.ts:211-214` keeps for `mainBranch`).

**Unattended: write no key and name the question.** Under `PLOT_UNATTENDED=1` step 2 already stops with `PLOT-UNASKED` lines and writes no file (`SKILL.md:292-297`). Add one line for this question in the same form: `PLOT-UNASKED: Who owns sprints, Plot or <tracker>? — default — wrote no Sprint owner; /plot-sprint refuses until Sprint owner: plot is added`. Do not default to `plot` unattended: a wrong yes writes a key a person did not choose, and a missing key is recoverable by the refusal that already names the cause.

**Do not touch the gate's refusal text in this slice.** The issue also asks the `plot-sprint-release-gate` refusal to name the repair. The plan's slice does not list it, and the gate is in `sprint-release-gate.ts`, outside this slice's files. If you judge it worth doing, report it as a follow-up issue in the PR body rather than adding it here.

**The README's five-step path does not change.** The question runs inside `/plot-init`, which is step 1 of the path, and only for a repository that confirmed an external tracker. A single person with no tracker never sees it. Do not edit the root `README.md`: that slice is `docs/the-readme-leads-with-the-path`, already started.

### Done when

The plan's `Tests` line for this slice is the specification: with an external `Tracker` and the answer yes, the written config makes the sprint-owner gate pass. Fails first: run the new tests against the merge base and record the failure in the PR body.

Assertions that exist because a naive implementation would pass without them:

- **The gate itself, not the key.** Run adoption with `tracker: 'github-issues'` and `sprintOwner: 'plot'`, then ask the real gate (`sprintOwner(config('Sprint owner'), config('Tracker'))`, or `plot-sprint-release-gate.sh --stdin` with `{}`) and assert exit 0. A test that only greps for the line `Sprint owner: plot` passes when the key is written under the wrong heading or the wrong name. Run the same adoption with `sprintOwner: ''` and assert exit 3, so the test fails if the key becomes unconditional.
- **No external tracker, no key.** Adoption with `tracker: ''` (written as `Tracker: plot`) and `sprintOwner: 'plot'` in the answers: decide whether the key is written, and assert it. The recommended reading is that init never puts `plot` in the answers there, so the test holds the skill's side: the written config has no `Sprint owner` line for a repository with no external tracker.
- **The Bitbucket branch-name route asks nothing a second time.** The existing test (`packages/domain/test/adoption.test.ts:468`) keeps passing unchanged.
- **Unattended names the question and writes nothing.** With `PLOT_UNATTENDED=1` and an external tracker, the output carries the `PLOT-UNASKED` line and the config has no `Sprint owner` key.
- **The skill text and the rule agree.** The sentence in step 3 and the new question read the same condition. Find which test already reads `skills/plot-init/SKILL.md` against the rule (`test/reconcile/init-worktree-root.test.ts` does this for the worktree root) and hold this question the same way, so a skill edit without the rule (or the reverse) fails.
- **Existing init tests pass unchanged** where they do not touch the key: `init.test.ts`, `init-agent-commands.test.ts`, `init-board-offer.test.ts`, `init-stack.test.ts`, `init-worktree-root.test.ts`, `init-runtime-ignore.test.ts`, and `test/e2e/path.test.ts` (which passes `sprintOwner: ''`). If one reads the written config for `Sprint owner`, say which in the PR body.

Plus the repository gates. Commit, then run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Run no full suite and not `test:e2e`.

- Prefer no `.sh` change. If you must touch one, `scripts/check-shell-lines.sh` refuses a pull request whose shell under `skills/` is longer than at its merge base: remove shell elsewhere in the same change, or write the rule in the domain and ask it through a bundle. The gate counts commands, not lines, and has no override.
- The shipped bundles under `skills/plot/scripts/board/` (`plot-adopt.mjs` among them) are generated. Do not commit a rebuild (`scripts/check-no-bundle-diff.sh`); run `pnpm build:board` only to test.
- New functions are arrows. Docs for exports are factual TSDoc: what it does, its parameters, what it returns, how it fails. Put the reasoning in the commit message with the measurement: *`/plot-init` on a `github-issues` repository wrote no `Sprint owner`, and `plot-sprint-release-gate` exited 3, 2026-12-21 (#4290)*.
- Update the `## Model Guidance` table of `skills/plot-init/SKILL.md` if the step's tier changes. Asking the question is Small; reading the tracker's sprint concept is Mid at most.
- No changeset: the one changeset of this plan, `'plot': minor`, belongs to `docs/the-readme-leads-with-the-path`.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves). It records `→ #<number>` in the plan's `## Slices` line for this branch. Never run `gh pr create` and never edit the plan by hand. Push the first real commit as soon as it exists.

### Scope guard

This branch owns: `skills/plot-init/SKILL.md`, `skills/plot-init/README.md`, `packages/domain/src/rules/adoption.ts` and `packages/board/src/server/entry/adopt.ts` only where the question needs a change there, and the tests that hold them (`packages/domain/test/adoption.test.ts`, `packages/board/test/unit/adopt.test.ts`, `test/reconcile/init*.test.ts`).

It does not own: `plot-sprint-release-gate` and its refusal text, `sprintOwner` in `issue-source.ts` (the rule is right; the gap is the missing question), `skills/plot-sprint/`, the root `README.md`, and `skills/plot-board-setup/SKILL.md` (it writes `Sprint owner: plot` on its own Jira path; leave it).

Other slices of this plan in flight: `docs/the-readme-leads-with-the-path` (README, intro, plugin descriptions, the changeset) and `infra/the-30-minute-path-is-tested` (`test/e2e/`). Neither edits init. Slices of other plans may edit `skills/plot-init/SKILL.md`: run `git fetch origin main` and re-check `git log origin/main -- skills/plot-init/SKILL.md` before the push.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
