## Implementation brief — the-shape-gates-hold-approval (slice: Juror letter read)

- **Plan (canonical):** `docs/plans/2026-12-08-the-shape-gates-hold-approval.md` on `main`
- **Approved:** 2026-12-08, jwloka, plan-PR #4043 merged
- **Branch:** `feature/the-shape-gates-read-the-juror-letter` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** per repo convention (`Auto-review: true`, the review app writes `plot/review`)

First of seven slices, in heading order: Juror letter read → Disagreement takes the person arm → H plan is refused → Slice letters follow the shape → O needs a person and examples → Card names the shape refusal → Drift after approval → Lens applies the slicing rule. Both `waits:` prerequisites are merged: `feature/a-plan-names-its-shape-field` (#4054) and `feature/a-plan-names-its-shape-lens` (#4064), so `[question-waits-names]` holds for this slice. Every later slice of this plan reads what this slice builds.

### What to build

Three domain rules and one board loader. Nothing in `approve` calls them after this slice, and that is the plan's order, not a gap: the refusals are slices 2 to 4.

- `shapeGatesOf(value)` reads the `Shape gates` config word into `off`, `on`, `disagree`, `all` or `unrecognised` (with the word).
- `shapeReadingAt(planText, panelFiles)` reads the author letter and the juror letter of the newest shape round from one tree.
- `shapeAgreement(reading)` answers `agree`, `disagree`, `juror-only`, `author-only` or `unread`.
- A loader in `packages/board/src/server/entry/approve.ts` reads the plan's panel directory at the commit the entry reads the plan from, and hands the files to `shapeReadingAt`.

The failure it serves: `approvalArm` reads the phase and the review channel only (`packages/domain/src/rules/approval-arm.ts`), so a plan whose blind juror read O, or H, approves exactly like a plan nobody questioned. A juror file committed beside the plan on the `idea/` branch is absent from the main checkout, and for a `Review: pr` Draft the entry reads the plan at the plan PR's head (`readSha`, `entry/approve.ts:1098` at `0e99a788c`). A reader that looks at the working tree or at `origin/<main>` finds no juror file and reads "no juror" for every plan that has one.

What exists on `main` to build on (verified at `0e99a788c`, 2026-12-09): `planShape(text)` in `packages/domain/src/rules/plan-shape.ts` (`shape`: a letter, `NONE` or `UNKNOWN`; `slices[]` with each branch's annotation), `readJuror`, `panelDir` and `PANEL_DIRECTORY` in `packages/domain/src/rules/panel.ts`, `SHAPE_COMMITMENT` and `SHAPE_LENS` exported from `packages/domain/src/rules/shape-tally.ts`, and `Refs.listBlobs(ref, dir)` and `Refs.showFile(ref, path)` on the refs port. The plan is canonical; this brief is orientation.

### Decisions the plan settles — do not re-derive them

- **The shape round's file contract is step 2's, and this slice reads it** (`[decision-shape-round-files]`, `[decision-gate-reads-the-head]`). The juror file is `shape-r<N>-<lens>.md`. The moderation `shape-r<N>-panel.md` is never a juror file. The newest N is the current round. A round whose only file is the moderation has no juror letter, and an older round's letter is never read (`[decision-letter-is-the-newest-round]`). Two juror files in the newest round answer `ambiguous`, naming both files. A juror file whose `Shape:` line is absent or outside V, A, H, I, O answers `unreadable`, naming the file. Files that do not match `shape-r<N>-` (`shape-panel.md`, `shape-lens.md`) are not read.
- **One round selector, shared with the tally.** `jurorColumns` in `shape-tally.ts` already selects the newest round: `ROUND_FILE = /^shape-r(\d+)-.+\.md$/`, the highest N in numeric order, the moderation counted when it picks N. Two readers with their own regex are the duplicate this repo measures disagreeing. Extract the selection into one exported function and call it from both; `shapeTally`'s output must not change, and `shape-tally.test.ts` stays green untouched. The tally reads only the `shape-and-slices` lens file and the gate reads any single non-moderation file in the newest round, so they differ on a round holding `shape-r2-a.md` and `shape-r2-b.md`: the gate answers `ambiguous`, the tally reads no letter. That difference is the plan's (`[decision-gate-reads-the-head]` names two files as ambiguous), and the shared part is the round number and the file split, not the lens filter.
- **The gate accepts what the panel's gate accepts.** Read the letter with `readJuror` and `SHAPE_COMMITMENT`, and accept `read: 'committed'` only. A hand-written regex over `Shape:` accepts a line the gate refused, and the tally and the approval then disagree on the same file.
- **The rule takes values, not ports** (CLAUDE.md, *Every rendered state is a domain property*). `shapeReadingAt` is a pure rule over the plan text and the panel directory's file names and texts, the shape `shapeTally` already has. The tree is the caller's: the loader in the entry reads `ctx.refs.listBlobs(readSha, panelDir(slug))` and `ctx.refs.showFile(readSha, path)` at the same `readSha` it reads the plan with, so the two readings come from one tree. `slug` is the plan file's basename without `.md`, date prefix included (`2026-12-08-the-shape-gates-hold-approval`); `.plot/panels/2026-12-08-the-shape-gates-hold-approval/` exists on `main` and is the check that the name is right.
- **`UNKNOWN` and `NONE` are an absent author letter** (`[decision-unknown-is-absent]`). With a juror letter `shapeAgreement` answers `juror-only`; without one it answers `unread`. A malformed author line never answers `disagree`, and it never hides a juror H or O. `author-only` is a letter with no juror letter.
- **An approval keeps its shape** (`[decision-approval-fixes-the-shape]`). Nothing here reads the shape of an approved plan, and nothing is added for it.
- **`shapeGatesOf` words** (`[decision-shape-gates-opt-in]`): `on` and `true` read `on`; `disagree`; `all`; an absent key, an empty value, `off`, `false` and `null` (an unread config) read `off`; any other word answers `unrecognised` with the word. The plan does not say whether case matters. This brief decides: trim the value and compare case-insensitively, so `On` reads `on`. Write the test for `ON` and `Yes`. `Release hold` compares exactly (`releaseHoldModeOf`), and a mistyped switch refusing visibly is the point of `unrecognised`, so a habit of capital letters should not be what trips it.
- **Do not set `Shape gates` in `CLAUDE.md`.** Slice 4 does, in the same change as the slice-letter refusals. A key set here would turn on gates that do not exist yet, and the slice-4 config test (`plot-config.sh get "Shape gates"` prints `on`, fails before) depends on the key being absent until then.

**Rules carried over unchanged from related work:**

- **Absent is not false, and a failed read is not absent.** `listBlobs` or `showFile` answering `ok: false` is `unaskable`, a result of its own. Reading it as "no juror file" would let a plan pass the H and disagreement gates on a git error. The loader answers the failure as a failure and does not hand `shapeReadingAt` an empty list. What `approve` does with it is slice 2's decision: report the loader's failure shape in the PR description, and do not decide the refusal here.
- **Read `ok`, not emptiness.** An empty panel directory (`ok: true`, no blobs) is juror absent. A missing directory read through `ls-tree` is also an empty list, so the loader needs no special case for it, and the test for it asserts juror absent.
- **A moderation line that quotes `Shape: O` is not a letter.** `shape-r2-panel.md` quotes the juror's words; read the juror file only.

### Done when

The plan's `## Slices` annotation for this slice is the specification. Write the tests first and see them fail. They are all unit tests and need no browser.

`packages/domain/test/shape-gates.test.ts` (new): `on` and `true` read `on`; `disagree` reads `disagree`; `all` reads `all`; absent, empty, `off`, `false` and `null` read `off`; `yes` reads `unrecognised` with the word `yes`; `ON` reads `on`; ` all ` with spaces reads `all`.

`packages/domain/test/shape-reading.test.ts` (new), one case per line, and the second of each pair is the one a naive reader fails:

- `shape-r1-shape-and-slices.md` with `Shape: V`, `shape-r1-panel.md`, `shape-r2-shape-and-slices.md` with `Shape: O` and `shape-r2-panel.md` read juror O, round 2. This catches a reader that stops at the first round.
- `shape-r2-shape-and-slices.md` beside `shape-r2-panel.md` reads one juror letter, not `ambiguous`. This catches a reader that counts the moderation as a second file.
- A newest round holding only `shape-r2-panel.md`, beside a round 1 file with `Shape: V`, reads juror absent. This catches a fallback to round 1.
- `shape-r2-a.md` and `shape-r2-b.md` read `ambiguous` and name both files.
- `shape-r2-shape-and-slices.md` with `Shape: X`, and one with no `Shape:` line, read `unreadable` and name the file.
- An unprefixed `shape-panel.md` and `shape-lens.md` read juror absent; no file reads juror absent.
- Added by this brief: `shape-r9-…` beside `shape-r10-…` reads round 10 (numeric order, not string order, which the tally test already holds for the shared selector); a `shape-r2-panel.md` that quotes `Shape: O` on a line of its own, with no juror file, reads juror absent; the author letter comes from `planShape`, so a plan with `Shape: I` and no panel directory reads author I and juror absent.

`packages/domain/test/shape-agreement.test.ts` (new): V and V answer `agree`; V and O answer `disagree`; `NONE` and H answer `juror-only`; `UNKNOWN` and O answer `juror-only`; V and absent answer `author-only`; `NONE` and absent answer `unread`; `UNKNOWN` and absent answer `unread`; a reading whose juror is `ambiguous` or `unreadable` answers `author-only` or `unread` by the author letter, because slice 2 refuses those two before it reads the agreement.

`packages/domain/test/shape-tally.test.ts` stays green with no edit. It is the check that the shared selector changed nothing the tally prints.

`packages/board/test/unit/approve.test.ts`: a `Review: pr` Draft whose juror file exists only at the plan PR's head reads the juror letter from that head (fails before: no reader). Build it with `refsFixture` so the file is at the head sha and absent at `origin/main` and in the working directory. This catches a loader that reads the checkout or the default branch. Add one case where `listBlobs` answers `ok: false` and the loader answers the failure and not "absent".

Plus: the repo's gates. Commit, then run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints; it selects the tests and typechecks of the changed packages and the `scripts/check-*.sh` gates. The suites in the `CI suites` key run in CI, and a failure there comes back as a correction. Run no full suite locally, and never `pnpm run test:e2e`. The slice changes no `.sh` file, so `scripts/check-shell-lines.sh pr` has nothing to count; if a change adds shell, pay for it in the same change by removing shell elsewhere or by asking the domain through a bundle. The generated bundles under `skills/plot/scripts/board/` must not appear in the PR diff (`scripts/check-no-bundle-diff.sh`); run `pnpm build:board` to test locally and restore the generated paths before you push. Add a changeset for package `plot`, `patch`, with the description first and the `plan:` line in the comment block, modelled on `.changeset/a-plan-names-its-shape-tally.md`; the description says that the rules read the shape gates, the two letters and their agreement, and that `approve` does not call them yet. `./scripts/check-changeset-packages.sh` must pass. `AGENTS.md` regenerates only if `CLAUDE.md` changes, and this slice leaves `CLAUDE.md` alone.

Code rules that no gate holds outside `packages/domain/src/`: every function you write is an arrow, including the loader and the test helpers in `packages/board`. A TSDoc block says what an export does, its parameters, its return and how it fails, and carries no history; the reasoning goes in the commit message. Say `Slice`, never `Wave`, in new code and text (`./scripts/check-prose-says-slice.sh`). Build test fixtures in a directory you create with `mkdtempSync` and remove it by the exact name it returned.

### Bookkeeping

- Push the first real commit as soon as it exists.
- Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work still moves). It takes the title from the slice heading and records `→ #<number>` in the plan. Never run `gh pr create`, and never edit the plan by hand.

### Scope guard

This branch owns:

- new: `packages/domain/src/rules/shape-gates.ts`, `packages/domain/src/rules/shape-reading.ts` (the reading and the agreement), their three test files, and the changeset;
- edit: `packages/domain/src/rules/shape-tally.ts`, only to call the shared round selector; `packages/board/src/server/entry/approve.ts`, only to add the loader; `packages/board/test/unit/approve.test.ts`.

This branch does not touch: `approval-arm.ts`, `workflows/approve.ts`, `transitions/plan.ts`, `packages/board/src/server/approve.ts`, `plan-card-facts.ts`, `ReasonSchema`, `CLAUDE.md`, any skill file or `.plot/templates/plan.md`. Those belong to slices 2 to 7 of this plan. No refusal, no arm change and no card state is built here.

Other branches in flight, verified 2026-12-09 against the open pull requests: none touches `approval-arm`, `workflows/approve`, `entry/approve`, `rules/panel`, `shape-tally` or `plan-shape`. The only open PR is the release PR #4019. The slices below this one in the plan wait on this one by heading order, and slice 2 reads `shapeGatesOf` and `shapeReadingAt` as built here, so a changed name or return shape is slice 2's problem; keep the names the plan gives.

Two small drifts since approval, neither blocking: the entry's `readSha` line moved from `entry/approve.ts:1091` to `:1098`, and the plan says `waves[].branches[].shape` where the parser exposes `planShape(text).slices[].shape`. Slice 4 reads the second, and it is not read here.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
