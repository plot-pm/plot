# A new mjs file fails its own PR

> Slice agents copy the neighbouring `.mjs` test because the worker prompt never says that new source and test files are TypeScript; the JavaScript allowlist gate refuses an added `.mjs` on a pull request, but both pull requests that added one had their last `gates` run before the gate merged, so the refusal arrived on `main`. The worker prompt (and with it the fixer prompt) states the rule and names the two allowlist exceptions, and a merge-time question decides whether a gate that `main` gained after a head's last run must run on that head.

## Status

- **State:** Released
- **Type:** bug
- **Sprint:** plot-runs-what-is-installed
- **Issue:** #4211
- **Assignee:** jwloka
- **Review:** pr
- **Impl:** own branches
- **Approved:** 2026-12-12, jwloka, plan-PR #4212 merged
- **Started:** 2026-12-12, Jan Wloka, `bug/a-new-mjs-file-fails-its-own-pr`
- **Delivered:** 2026-12-12
- **Released:** 2026-12-15, v3.0.0

## Changelog

- The worker prompt tells an agent that a new source or test file is `.ts`, and names the two places where JavaScript stays: the generated bundles under `skills/plot/scripts/board/` and `.changeset/changelog-functions.js`.
- The fixer reads the same text, because `.claude/agents/fixer.md` names `.plot/worker-prompt.sh` as its prompt.
- The text is the same in `.plot/worker-prompt.md` (the `sdk` runner) and `.plot/worker-prompt.sh` (the `command` runner), and a test holds that.

<!-- Board impact: none on the plan format, the template, the helper scripts, the `docs/plans` layout or the board. The change is prompt text and one contract test. -->

## Motivation

Issue #4211, measured 2026-12-12: `main` went red twice in two hours on `scripts/check-js-allowlist.sh`, the first slice of plan `plot-runs-as-typescript-on-node-26` (#4200). `test/reconcile/marketplace-refusal.test.mjs` and `fleetctl-unit-path.test.mjs` came in with #4196, and `packages/board/test/app-manifest.test.mjs` with #4201. Each red episode held every open PR red through `plot/main` until fleetd's repair merged (#4208, #4209), about an hour each. Each PR was green on its own.

Verified on `origin/main` at `2b997851f` on 2026-12-12. The issue's guess that the gate skips pull requests does not hold, and the cause is a timing gap:

- **The gate runs on a pull request, against the right base.** `.github/workflows/ci.yml:2029-2037` runs `check-js-allowlist.sh pr "origin/$GITHUB_BASE_REF"` on `pull_request` and `push <before>` on `push`, in the same job as `check-shell-lines.sh`. `test/reconcile/js-allowlist-gate.test.ts:83` ("a new .mjs, .js or .cjs is refused and named") holds the refusal, so a fails-first test for the gate already exists.
- **Both pull requests ran their last `gates` before the gate merged.** #4200 merged at 2026-12-12T16:26:03Z. The last `gates` run of #4196 finished at 15:40:05Z and that of #4201 at 16:11:44Z, and each merged afterwards (16:27:39Z and 17:54:35Z). The merge ref those runs checked held no gate. Nothing re-ran `gates` on a head that `main` had passed since.
- **The agents have no instruction.** `.plot/worker-prompt.md` and `.plot/worker-prompt.sh` (the fixer's prompt too) contain no sentence that says new files are TypeScript. The agents copied the neighbouring `.mjs` test.

The gate stays as it is. The remaining cause is the prompt, and the timing gap stays open as `[question-gate-newer-than-run]`.

## Design

### Approach

- **`[decision-prompt-states-the-rule]` The worker prompt says new code is TypeScript.** One sentence in `.plot/worker-prompt.md` and the same sentence in `.plot/worker-prompt.sh`: a new source or test file is `.ts`, run by Node type stripping; the only JavaScript files an agent adds are generated bundles under `skills/plot/scripts/board/` (which a PR never commits, as the prompt already says) and `.changeset/changelog-functions.js`; `scripts/check-js-allowlist.sh` refuses any other added `.js`, `.mjs` or `.cjs` file on the pull request.
- **`[decision-fixer-inherits]` The fixer needs no second text.** `.claude/agents/fixer.md` names `.plot/worker-prompt.sh` as its prompt, so the one sentence reaches the fixer. The slice does not duplicate it in `fixer.md`, which a PreToolUse hook protects from agent edits.
- **`[decision-duplicates-agree]` A test holds the two prompt files together.** Both files declare themselves duplicates ("Change both files together"). A new contract test in `test/reconcile/` written as `.ts` reads both files and fails where one carries the sentence and the other does not, and where either lacks `check-js-allowlist.sh` or one of the two exceptions.
- **`[decision-shipped-template-unchanged]` The shipped templates stay generic.** `skills/plot/templates/worker-prompt.md` and `.sh` are starting points for any adopting project, and a project that has no JavaScript gate has no such rule. Only this repository's own prompt files change.
- **`[decision-gate-unchanged]` `check-js-allowlist.sh` and its `ci.yml` step do not change.** The gate refuses the added file on a pull request. The slice adds no second path.

### Open Questions

- [ ] `[question-gate-newer-than-run]` A pull request merges with a `gates` result that predates a gate `main` gained afterwards, which is how #4196 and #4201 reached `main`. The same gap applies to every future gate. Options: (a) the merge arm and `plot-ask.mjs merge` refuse a head whose last `gates` run began before the newest `scripts/check-*.sh` or `ci.yml` change on its base, and ask for a re-run; (b) the merge arm runs the gate scripts the base gained since the run, against the head, before it merges; (c) accept the gap, since the repair path (`bug/main-repair-*`) already covers it at the cost of about an hour per episode. Recommendation: (c) for this plan, because the prompt removes the cause of both episodes, and a new plan for (a) if a second gate lands the same way. Where the answer is (a) or (b), it is a separate plan in the merge arm's domain rule, not a slice of this one.
- [ ] `[question-prompt-wording]` Does the sentence belong in the prompt, which every agent reads each turn, or in the brief that `plot-implement` writes per slice? The prompt reaches the fixer and the brief does not, and a brief is written once from a plan. Recommendation: the prompt.

## Slices

### The worker prompt names TypeScript

- `bug/a-new-mjs-file-fails-its-own-pr` — `.plot/worker-prompt.md` and `.plot/worker-prompt.sh` carry one sentence that says a new source or test file is `.ts` and names the two allowlist exceptions and the gate, in the same words in both files <!-- builds: the sentence in `.plot/worker-prompt.md` and in `.plot/worker-prompt.sh`, and test/reconcile/worker-prompt-typescript.test.ts --> <!-- tests: tests that fail before the change. test/reconcile/worker-prompt-typescript.test.ts, written as TypeScript: each prompt file names `.ts`, `check-js-allowlist.sh`, `skills/plot/scripts/board/` and `.changeset/changelog-functions.js` (fails before: neither file names any of them); the sentence is identical in both files (fails before: it is absent from both); and `.claude/agents/fixer.md` still names `.plot/worker-prompt.sh` as its prompt, so the fixer reads the sentence. --> → #4213

## Notes

Created on 2026-12-12 from issue #4211. The sprint file is unchanged and `Sprint:` stays empty until a person assigns it.

**Overlap with `plot-runs-as-typescript-on-node-26`** (Max's, Approved, in sprint `plot-runs-what-is-installed`). That plan owns `scripts/check-js-allowlist.sh`; its Prepare slice (#4200) merged, and its Close slice removes the `.mjs` half of the dual globs. This plan changes no gate file. The one shared surface is the two prompt files: the plan's Convert slice renames `plot-local-checks.mjs` to `.ts` where the prompts name it. The merge order is this slice first, on `main`, as it touches one sentence and no script name, and Convert rebases over it; if Convert merges first, this slice rebases and edits the sentence only. Max reads this plan before approval.

The slice stays one branch. The sentence, the two files it lives in and the test that holds them together change together.

**Docs to update:** none beyond the two prompt files; the plan `plot-runs-as-typescript-on-node-26`'s Close slice already rewrites `CLAUDE.md` (Testing) to say `.ts`.

**Proposed MoSCoW tier:** Should. The defect stalls the fleet (about one hour of red `main` per episode, twice in two hours) without losing or wrongly merging work, and the prompt text that removes the cause is small. Jan fixed the tier at Should.
