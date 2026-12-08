## Implementation brief — a-heading-slice-records-its-pr (slice: Heading annotation)

- **Plan (canonical):** `docs/plans/2026-12-08-a-heading-slice-records-its-pr.md` on `main`
- **Approved:** 2026-12-08, jwloka, plan-PR #4010 merged
- **Branch:** `bug/a-heading-slice-records-its-pr` (base: `main`)
- **Ends as:** one PR to `main`, opened with `skills/plot/scripts/plot-open-pr.sh`
- **Issue:** #2624
- **Review of the code:** PR review per the plan (`Review: pr`)

This slice is first in heading order and waits on nothing. The second slice, `bug/plot-open-pr-names-a-failed-plan-lookup`, waits on this one and shares no file with it.

### What to build

`plot-record-pr.sh` cannot record the PR of a slice whose branch sits in its heading. `annotateSlicePr` (`packages/domain/src/rules/slice-pr-annotation.ts`) matches only the bullet shape `- \`<branch>\` …`. For `### Name (Branch: <branch>)` it answers `branch-unaddressed`, and `record-pr.ts` turns that into "does not carry a bulleted line". `docs/plans/2026-10-20-plot-pr-merged-sh-asks-gh.md` is such a plan. The worker prompts forbid a hand edit of the plan, so the agent has no allowed way to record the PR.

The reverse case is a second defect: a heading that already carries `PR: #N`, with a bullet below it, passes the `PR_ANNOTATION` test. The test reads only the bullet line, so the rule appends a second `→ #M`.

Change `annotateSlicePr` as follows:

- Look first for one line inside a slice section (`sectionLines`) whose `HEADING_CLAIM` group (`cross-repo-reference.ts`) equals the branch. Insert `, PR: #<n>` before the closing `)` of the `(Branch: …)` group. Refuse `already-annotated` where that group already holds `PR:`.
- Where no heading names the branch, run the bullet path as today. In the bullet path, refuse `already-annotated` where the bullet's slice heading already carries `PR: #N`.
- A branch named by a heading and by a bullet refuses `branch-claimed-twice`, with both line numbers.
- A heading takes the short form only. `plot-plan-meta.sh` reads `PR: #N` in a heading and no `owner/repo#N`, so a non-empty `repo` on a heading slice refuses with the new reason `heading-takes-no-repo` and writes nothing. Add the reason to `SlicePrAnnotationRefusal`, and to the message mapping in `record-pr.ts` (`annotate`), which today falls through to "does not carry a bulleted line" for any reason it does not name.
- Update the module doc of `slice-pr-annotation.ts`. It must name both shapes and state that the match is limited to the slice section.

The plan is canonical; this brief is orientation.

### Decisions the plan settles — do not re-derive them

**Write into the heading, not a bullet under it.** The parser already reads `### Name (Branch: <branch>, PR: #N)` (`plot-plan-meta.sh`, the heading-slice arms near `:50-56` and `:1458-1461`; line numbers were verified at `ab2bf0ba6` and have moved since, so grep for `PR:`). Adding a bullet would create a second shape for one slice.

**Do not add a heading arm to the shell.** `annotateSlicePr` is the one writer. `plot-record-pr.sh` asks the domain through its bundle.

**Matching is by `HEADING_CLAIM`, not by a new regex.** `branchClaims` and the annotator walk the sections through `sectionLines`. A second heading pattern is the drift that `packages/domain/corpus/slice-pr-annotation.corpus.test.ts` exists to catch.

**The corpus test is the trap.** It runs `annotateSlicePr` over every plan under `docs/plans/` for every branch `branchClaims` reports. Today it skips `branch-unaddressed`, with the comment "a heading claim has none". After this change a heading claim is addressed, so the skip hides nothing and the test starts asserting the heading edit for every heading plan in the estate: one changed line, and `branchClaims` re-read shows the new PR. Run it before you push. On a disagreement the branch stops. Do not adjust either side to make it pass (`docs/shell-and-domain.md`). Update the stale comment in that test.

**Rules carried over from earlier work:**

- Absent is not false. `repo === ''` means the short form, not an error.
- Read the refusal reason, never the emptiness of the output.
- Matching the first line that contains the branch picked the `Started:` line on this very plan once. Match the heading and bullet shapes only.

### Done when

The plan's `## Done when` and the slice's test comment are the specification. Four assertions exist because a naive implementation passes without them:

- **`### Stub (Branch: bug/x)` with a prose line below annotates to `### Stub (Branch: bug/x, PR: #12)`.** Before the fix it refuses `branch-unaddressed`.
- **`### Stub (Branch: bug/x, PR: #9)` refuses `already-annotated`.** A naive `, PR:` insert doubles it.
- **A heading with `PR: #9` and a bullet `- \`bug/x\` — …` below refuses `already-annotated`.** Before the fix it appends `→ #12`. This catches an implementation that checks the heading only on the heading path.
- **A heading slice with repo `o/r` refuses `heading-takes-no-repo` and returns no content.** This catches a write of `PR: o/r#12`, which the parser does not read.

Also test: a heading and a bullet naming one branch refuse `branch-claimed-twice` with both line numbers; a heading inside a code fence is not matched; a `(Branch:` heading outside a slice section is not matched.

`test/reconcile/record-pr.test.mjs`: `plot-record-pr.sh` on a plan whose slice names its branch in the heading exits 0, and the heading carries `PR: #N`. Add the case beside the existing bullet cases.

Gates:

- Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Do not run `test:e2e` locally.
- Add a changeset: `'plot': patch`, the description first, and `plan: docs/plans/2026-12-08-a-heading-slice-records-its-pr.md` in the trailing comment with `bumps:` last.
- `domain` is arrow-function code: any function you write is an arrow. A TSDoc block states what the export does and how it fails, and keeps no history.
- `scripts/check-shell-lines.sh` refuses a pull request whose shell under `skills/` is longer than at its merge base. This slice should touch no `.sh` file. If it does, pay for the growth in the same change; the gate counts commands, not lines.
- The board bundles are generated. Commit no `board-server.mjs` or other bundle diff (`scripts/check-no-bundle-diff.sh`). Run `pnpm build:board` only to test locally, then restore the generated paths.

### Bookkeeping

- Push the first real commit as soon as it exists.
- Open the PR with `skills/plot/scripts/plot-open-pr.sh`, never `gh pr create`. The opener records `→ #<number>` in the plan. Never edit the plan by hand.
- Docs to update in this slice: the module doc of `slice-pr-annotation.ts` and the stale comment in the corpus test. The `plot-open-pr.sh` comment, the `plan-for-branch.ts` module doc and the `scripts/README.md` exit codes belong to the second slice.

### Scope guard

This branch owns `packages/domain/src/rules/slice-pr-annotation.ts`, `packages/domain/test/slice-pr-annotation.test.ts`, `packages/domain/corpus/slice-pr-annotation.corpus.test.ts`, the refusal mapping in `packages/board/src/server/entry/record-pr.ts` (with `packages/board/test/unit/record-pr.test.ts`), `test/reconcile/record-pr.test.mjs` and one changeset.

The second slice, `bug/plot-open-pr-names-a-failed-plan-lookup`, owns `plot-open-pr.sh`, `plan-lookup.ts`, `plan-for-branch.ts` and `plot-plan-for-branch.mjs`. It is not started and no remote branch for it existed at dispatch (checked 2026-12-08 against `origin`).

Not planned here, and not to be improvised: the absolute `Plan directory` finding in `record-pr.ts`, the reproduction-test LOW, and the section-limit LOW from #2624.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
