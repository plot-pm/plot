## Implementation brief — the-shape-gates-hold-approval (slice: Drift after approval)

- **Plan (canonical):** `docs/plans/2026-12-08-the-shape-gates-hold-approval.md` on main
- **Approved:** 2026-12-08, jwloka, plan-PR #4043 merged
- **Branch:** `feature/implement-reports-shape-drift` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** per repo convention (`plot/review` status; a person merges)

This slice waits on `feature/a-plan-names-its-shape-field` and `feature/a-plan-names-its-shape-lens`, both landed (`shapeReadingAt`, `planShape` and the shape-round contract are on `main`). The slices `feature/the-shape-gates-read-the-juror-letter` and `feature/the-plan-card-names-the-shape-refusal` also read the letters; this slice shares no file with them beyond importing `shapeReadingAt`.

### What to build

`/plot-implement` today reports age, base drift, reference drift and assumption drift (`skills/plot-implement/SKILL.md`, step 2). It does not report that the shape letters changed after approval, which story point 6 of "Who sets the shape" requires. Add three things:

1. **`shapeDrift(atApproval, now)`** in `packages/domain/src/rules/shape-drift.ts`, an arrow function (`export const shapeDrift = (…) => …`), pure, no I/O. It takes two `ShapeReading` values (`rules/shape-reading.ts`) and answers `clean`, `drift` with each changed letter named (author, juror, and every slice letter by branch), or `no-reading` where the approval-time reading holds no letter at all (author `NONE`/`UNKNOWN`, no juror letter, no slice letter). TSDoc states what it returns and how it fails, and carries no argument.
2. **`plot-ask.mjs shape-drift <slug>`**, a new question in `packages/board/src/server/entry/main.ts` beside `spike` (`:658`). It finds the commit that wrote the plan's `Approved:` line, reads both readings through `shapeReadingFrom(ctx, ref, planFile)` (`packages/board/src/server/entry/approve.ts:419`) at that commit and at `origin/<default>`, and prints one line of words. Follow `spike`'s contract: exit 0 for `clean`, `drift` and `no-reading` (the test names exit 0 for drift), exit 2 with `unaskable <why>` where a read fails. Never print an empty line for "no answer".
3. **`skills/plot-implement/SKILL.md` step 2** gains a shape-drift bullet: it names `plot-ask.mjs shape-drift <slug>`, reports `drift` as drift and stops under `PLOT_UNATTENDED=1` with the existing `PLOT-UNASKED` line, and says `clean` and `no-reading` do not stop it. Update the Model Guidance row for step 2.

Also, from the plan's Notes: `CLAUDE.md` `## The Master Agent Uses The Controllers` names the `shape-drift` question of `plot-ask.mjs` beside `board`, `fleet`, `deliverable`, `release-claim` and `spike`; regenerate `AGENTS.md` with `./scripts/check-agents-md.sh --write`.

### Decisions the plan settles — do not re-derive them

- **The check reads letters whatever `Shape gates` reads** (`[decision-shape-drift]`). It refuses nothing, so the opt-in switch does not apply. Do not call `shapeGatesOf` and do not gate the question on the config key.
- **The approval-side tree is the commit that wrote the `Approved:` line, not `HEAD` and not the plan PR head.** Find it with `git log -S'**Approved:**' --format=%H -- <plan file>` oldest-first on `origin/<default>` and take the commit that first added a non-empty `Approved:` value. Read the plan and `.plot/panels/<plan basename>/` at that one commit, through `shapeReadingFrom`, so author and juror letters come from one tree. Reading the panel directory from `HEAD` while reading the plan at the approval commit mixes two trees; the plan's own `[decision-gate-reads-the-head]` forbids it.
- **The juror letter is the newest round at each tree, and nothing older** (`[decision-letter-is-the-newest-round]`). `shapeReadingAt` already does this; do not re-implement round selection.
- **`ambiguous` and `unreadable` juror readings are not letters here.** For drift they count as no juror letter, as `shapeAgreement` counts them. A reading that moved from `letter V` to `ambiguous` is not a changed letter; do not report it as drift.
- **`no-reading` does not stop `/plot-implement`.** A plan approved before step 2 existed has no letter at its approval commit; stopping it would block every old plan. `[decision-approval-fixes-the-shape]` says such a plan keeps its approval.
- **An `UNKNOWN` or `NONE` author letter is absent** (`[decision-unknown-is-absent]`). A change from `NONE` to `V` is a letter appearing, not a letter changing; decide it explicitly and test it. The plan's examples name only changed letters, so a letter that appears or disappears is yours to state: report it as `drift` where either side held a letter and the sides differ, and say so in the TSDoc.
- **Offline is not `clean`.** A failed git read answers `unaskable`, never `clean`. An absent answer is not a false answer; this repo has been burned by an empty result read as "no change" (the PR-index rule: absent is not false).
- **Read the exit code, not the emptiness** of `plot-ask.mjs shape-drift`. The skill step branches on the first word of the line and on the exit code, as the `spike` step does.

### Done when

The plan's `Drift after approval` slice tests are the specification:

- `packages/domain/test/shape-drift.test.ts` (new): author V at approval and O now answers `drift` naming the author letter; juror V and juror H answers `drift` naming the juror letter; a slice letter added after approval answers `drift`; equal letters answer `clean`; no letter at approval answers `no-reading`.
- `packages/board/test/unit/ask-shape-drift.test.ts` (new): `plot-ask.mjs shape-drift` on a fixture repo whose plan changed `Shape:` after its `Approved:` commit prints `drift` and exits 0. Model it on `ask-spike.test.ts`. The fixture needs two commits: one that adds `Approved:` with the letter, one that changes the letter. A fixture with one commit passes for the wrong reason.
- `test/reconcile/skill-prose.test.mjs` (new): `skills/plot-implement/SKILL.md` step 2 names `plot-ask.mjs shape-drift`, the stop under `PLOT_UNATTENDED=1` for drift, and that `no-reading` does not stop it.

Assertions a naive build passes without, and what each catches:

- A drift test whose both readings come from the same commit passes while the code reads one tree twice. Build the fixture with the letter changed between the two commits.
- A `drift` case with the juror letter changed and the author unchanged. A build that compares only the author letter passes the author case and misses this one.
- An approval commit that holds a juror file added after the `Approved:` line. The approval-time reading must not see it.
- An unreadable `git` call answers `unaskable` with exit 2, not `clean`.

Plus the repo gates: this slice adds no shell and edits no `.sh` file, so `scripts/check-shell-lines.sh` has nothing to charge. Add a changeset (description first, `bumps:` block last) bumping `plot-implement` minor and `plot` as the repo's changesets do; run `./scripts/check-changeset-packages.sh`. Do not commit a rebuilt board bundle (`scripts/check-no-bundle-diff.sh`). Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints; the suites in the `CI suites` key run in CI and a failure there comes back as a correction. Do not run `pnpm run test:e2e` locally.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (use `--draft` while the work moves); it records `→ #<number>` in the plan. Never edit the plan by hand and never run `gh pr create`. Push the first real commit as soon as it exists.

### Scope guard

This branch owns: `packages/domain/src/rules/shape-drift.ts` and its test, the `shape-drift` question in `packages/board/src/server/entry/main.ts` and its test, `skills/plot-implement/SKILL.md` (and its README if the step list changes), `test/reconcile/skill-prose.test.mjs`, `CLAUDE.md` and the regenerated `AGENTS.md`, and one changeset.

Other slices of this plan: `feature/the-shape-gates-read-the-juror-letter`, `feature/a-shape-disagreement-takes-the-person-arm`, `feature/an-h-plan-is-refused-approval`, `feature/slice-letters-follow-the-plan-shape`, `feature/an-o-plan-names-its-domain-examples` and `feature/the-plan-card-names-the-shape-refusal` are started. They own `approve.ts`, `approval-arm.ts`, `shape-slice-refusal.ts`, `plan-card-facts.ts` and the config key. Do not edit them. `feature/the-shape-lens-applies-the-slicing-rule` owns `skills/plot-approve/SKILL.md`, `skills/challenge-the-plan` and `skills/feature-shapes`; its edit to `test/reconcile/skill-prose.test.mjs` can collide with your new file of the same name: create it if absent, append to it if it exists, and rebase on `main` before opening the PR.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
