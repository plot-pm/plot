## Implementation brief — a-new-mjs-file-fails-its-own-pr

- **Plan (canonical):** `docs/plans/2026-12-12-a-new-mjs-file-fails-its-own-pr.md` on `main`
- **Approved:** 2026-12-12, jwloka, plan-PR #4212 merged
- **Branch:** `bug/a-new-mjs-file-fails-its-own-pr` (base: `main`)
- **Ends as:** one PR to `main`, opened with `skills/plot/scripts/plot-open-pr.sh`
- **Review of the code:** per repo convention — the PR is reviewed as code; CI is the authority for e2e

One slice, one branch. The plan `plot-runs-as-typescript-on-node-26` (Max's) has a Convert slice that renames `plot-local-checks.mjs` to `.ts` where the two prompt files name it. This slice merges first and edits one sentence, not a script name. If Convert has already merged when you start, rebase and edit the sentence only.

### What to build

Issue #4211, measured 2026-12-12: `main` went red twice in two hours on `scripts/check-js-allowlist.sh`, because slice agents added `test/reconcile/marketplace-refusal.test.mjs`, `fleetctl-unit-path.test.mjs` and `packages/board/test/app-manifest.test.mjs`, copying the neighbouring `.mjs` test. Neither worker prompt says that new files are TypeScript. This slice adds that one sentence to both prompt files and a contract test that holds the two files together. The plan is canonical; this is orientation.

1. **`.plot/worker-prompt.md`** (the `sdk` runner, one long line of prose after the front matter) and **`.plot/worker-prompt.sh`** (the `command` runner, line 201, a double-quoted string). Put the same sentence in both, right after the clause that ends "…a commit staging one is refused at commit time; run pnpm build:board only to test, then restore the generated paths the gate's refusal names,". The sentence says: a new source or test file is `.ts`, run by Node type stripping; the only JavaScript files an agent adds are generated bundles under `skills/plot/scripts/board/` (which a PR never commits) and `.changeset/changelog-functions.js`; `scripts/check-js-allowlist.sh` refuses any other added `.js`, `.mjs` or `.cjs` file on the pull request. Write it in STE style: active voice, imperative for the instruction, one instruction per sentence.
2. **`test/reconcile/worker-prompt-typescript.test.ts`**, written as TypeScript (a new `.mjs` here fails its own PR, which is the defect). Model the harness on `test/reconcile/js-allowlist-gate.test.ts`. Arrow functions for every helper you write.

### Settled decisions — do not re-derive

- **The rule goes in the prompt, not the brief.** The fixer's prompt is `.plot/worker-prompt.sh` (`.claude/agents/fixer.md:3`), and a brief is written once per slice and never reaches the fixer. Putting the sentence in the prompt covers slice agents and the fixer with one text.
- **Do not edit `.claude/agents/fixer.md`.** A PreToolUse hook protects it from agent edits, and the fixer inherits the sentence through the file it names.
- **Do not edit `skills/plot/templates/worker-prompt.md` or `.sh`.** They are starting points for any adopting project, and a project with no JavaScript gate has no such rule (Project-Agnostic Design).
- **Do not touch `scripts/check-js-allowlist.sh` or its `ci.yml` step.** The gate already refuses the added file on a PR (`js-allowlist-gate.test.ts:83`). Re-read it only to copy the exception names. The timing gap that let two PRs through (their last `gates` run predates the gate's merge) stays open as `[question-gate-newer-than-run]`, recommendation (c) accept; do not build a merge-arm check here.
- **The sentence is byte-identical in both files, after one normalisation.** In the `.sh` string every backtick is written `\``, because the string is double-quoted. Avoid `$`, `"` and `\` in the sentence so that backtick-unescaping is the only difference. The test strips the backslash before a backtick in the `.sh` text and then compares. Do not weaken the comparison to a substring of one file.

### Done when

The plan's slice `tests:` line is the specification. `test/reconcile/worker-prompt-typescript.test.ts` asserts, and each assertion must fail on `main` before your change:

- Each prompt file names `.ts`, `check-js-allowlist.sh`, `skills/plot/scripts/board/` and `.changeset/changelog-functions.js`. A naive edit that mentions the gate and forgets an exception passes a weaker test; this catches it. Note `skills/plot/scripts/board/` already appears in both files today, so assert it inside the new sentence, not in the file as a whole.
- The sentence is identical in both files. This catches a change to one file only, the exact drift the "Change both files together" comment warns about. Locate the sentence by an anchor you choose (for example the text from "a new source or test file" to the end of the sentence), and fail with a message that names the missing file.
- `.claude/agents/fixer.md` still names `.plot/worker-prompt.sh` as its `prompt:`. This catches a later rename that leaves the fixer without the sentence.

Plus: run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints; the suites in `CI suites` run in CI, and a failure there returns as a correction. Run the new test directly with `node --test test/reconcile/worker-prompt-typescript.test.ts`, and run `bash -n .plot/worker-prompt.sh` after the edit, since the string holds the new sentence. `.plot/worker-prompt.sh` is outside `skills/`, so `scripts/check-shell-lines.sh` does not count it; the slice adds no shell under `skills/`. Add no changeset bump for a shipped skill, because no shipped skill file changes; if a gate refuses the PR for a missing changeset, add one for `'plot': patch` with no `bumps:` skills.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh`, which records `→ #<number>` in the plan. Never edit the plan by hand. Push the first real commit as soon as it exists, and push again after any rebase.

### Scope guard

This branch owns `.plot/worker-prompt.md`, `.plot/worker-prompt.sh` and `test/reconcile/worker-prompt-typescript.test.ts`, and nothing else. Other work that touches the same two prompt files: the Convert slice of `plot-runs-as-typescript-on-node-26` (script-name rename only). Anything else you find that the plan did not anticipate, report it rather than improvising outside scope.
