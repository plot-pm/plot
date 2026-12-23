## Implementation brief — a-person-amends-a-slice-in-review (slice: Amendment heading)

- **Plan (canonical):** docs/plans/2026-12-07-a-person-amends-a-slice-in-review.md on main
- **Approved:** 2026-12-07, jwloka, plan-PR #3979 merged
- **Branch:** `bug/an-amendment-names-its-own-heading` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** per repo convention (`Auto-review: true`, `plot/review` status on the PR head)

This is the third slice in heading order. It waits on `bug/an-edit-hold-stops-a-second-writer` (#3982) and `bug/a-desk-edited-after-its-ending-is-left` (#3990), and `bug/amend-hands-a-slice-in-review-an-instruction` waits on it: the amend controller writes the `<!-- plot:amendment -->` first line this slice reads, so keep that marker string exact.

### What to build

A person's instruction for a slice in review must reach the agent under its own heading, so the agent reads it as an instruction for the open PR and not as the answer to a `PLOT-BLOCKED.md` question. Today the carrier has one heading. `continuationHeading` (`packages/fleet/src/server/entry/worker-loop.ts:886`) returns `## Continuation answer <key>` for every `.plot-worker.continue.md`, and both worker prompts word the entry as "the answer of a person to your PLOT-BLOCKED.md question … delete PLOT-BLOCKED.md once it is answered". An amendment has no question and no marker to delete. This slice adds the second heading and the prompt sentence for it. It adds no controller, no hold and no route (other slices).

Build, in order:

1. **The reading.** A first line of exactly `<!-- plot:amendment -->` in the continuation text marks an amendment. Add one pure helper beside `continuationHeading` that answers whether a text is an amendment and returns its heading `## Amendment <key>`. `<key>` is the first 12 hex digits of the SHA-256 of the **whole file text, marker line included**, the same derivation `continuationHeading` uses. The amend slice compares by that hash to delete only text it wrote, so do not hash a stripped body.
2. **The append.** The command runner's append (`worker-loop.ts:1955-1959`) appends under the amendment heading for a marked text and under the continuation heading otherwise. The entry body omits the marker line. `correctionHasContinuation` already skips a heading found in the file, so a second pass with the same text appends nothing and a different amendment text has a different heading and appends.
3. **The env.** `promptEnvOf` (`packages/domain/src/rules/prompt-env.ts`) takes an `amendmentHeading` reading and sets `PLOT_AMENDMENT_HEADING`. A run carrying an amendment sets `PLOT_AMENDMENT_HEADING` to its heading and `PLOT_CONTINUATION_HEADING` to `''`. A continuation sets the reverse. Neither is set to a non-empty value on a run that carries neither. Thread both from `worker-loop.ts:1870`.
4. **The prompts.** `skills/plot/templates/worker-prompt.sh` and `.plot/worker-prompt.sh` gain one sentence beside the existing `${PLOT_CONTINUATION_HEADING:+ …}` clause: `${PLOT_AMENDMENT_HEADING:+ The entry under the heading "$PLOT_AMENDMENT_HEADING" is a person's instruction for the open pull request, and it supersedes every earlier entry: act on it and push to this branch.}`. Keep the quoting style of the neighbouring clause.

### The decisions the plan settles — do not re-derive them

**The amendment rides the continuation carrier.** The alternative, a new file and a new consume path, loses what the carrier already guarantees: the text sits on the desk, so a fleetd or board restart does not lose it; a retry after `unstarted` reads it again (`consumeContinuation` keeps the file for that exit, `:866`); the heading check stops a second append (#1382, #1383); and `consumeContinuation` removes the file once a run has started, so the instruction reaches exactly one started run. Do not add a second file, a second consume or a second de-duplication.

**The heading is the whole difference.** `PLOT-CORRECTION.md` only grows within a slice, so a heading without a content key matches every later entry after the first. That is why the key is a hash and why the amendment heading carries its own.

**The shell prompts gain a sentence and nothing else.** The sentence appears only where `PLOT_AMENDMENT_HEADING` is non-empty, the same `${VAR:+…}` shape the continuation clause uses, so a run with neither heading reads the prompt byte-for-byte as before.

**Rules carried over unchanged:** a continuation file that exists and does not read is *unreadable* and reaches no run (`:1107`), and absent is not false; read the exit code, not the emptiness. Arrow functions for every function you write, TSDoc that states behaviour and not history, and `Slice`, never `Wave`, in new code.

**Outside the plan:** the SDK runner sends `resume.text` as the prompt directly (`worker-loop.ts:1903`), so a marked text reaches it with the marker line as an HTML comment. Leave that path unchanged. If you find the marker misleads the SDK run, report it in the PR and do not widen the slice.

### Done when

The plan's `<!-- tests: ... -->` block under *Amendment heading* is the specification. Write these so each fails before the change:

- `packages/domain/test/prompt-env.test.ts`: an amendment sets `PLOT_AMENDMENT_HEADING` and leaves `PLOT_CONTINUATION_HEADING` empty (fails before: the key does not exist). Add the reverse case for a continuation, which catches an implementation that sets both.
- `packages/fleet/test/unit/worker-loop-run.test.ts`: a continuation file whose first line is the amendment marker is appended to `PLOT-CORRECTION.md` under `## Amendment <key>` once; a second pass with the same text appends nothing; and the file is removed after the run starts. Assert the heading text itself and that the entry body carries the instruction and not the marker line. The second-pass case catches a heading that does not match the one the de-duplication reads. Place the cases beside the existing continuation ones (`:2336` onward) and reuse their rig.
- `test/reconcile/workerprompt.test.mjs`: both prompts carry the amendment sentence only where `PLOT_AMENDMENT_HEADING` is set. The existing helper sets and deletes `PLOT_CONTINUATION_HEADING` at `:93-94`; extend it for the new variable. Assert the absence case too: a run with neither heading carries neither sentence.

Plus the repo gates: this slice changes a bundled entry point (`plot-worker-loop.mjs`), so run `pnpm build:board` to test locally and restore the generated paths before you push (`scripts/check-no-bundle-diff.sh` refuses a committed bundle). Add a `.changeset/*.md` for `plot` with the description first and any `<!-- bumps: -->` block last. Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints; the suites in `CI suites` run in CI, and a failure there comes back as a correction. Do not run `test:e2e` locally.

`scripts/check-shell-lines.sh` refuses a pull request whose shell under `skills/` is longer than at its merge base. This slice edits `skills/plot/templates/worker-prompt.sh`, so it must add no command: put the new sentence inside the existing `-p "…"` string, on the same line as the continuation clause, so the shell gains zero commands. The gate counts commands, not lines, and has no override. Joining statements with `;` or `&&` is not a payment.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves), which records `→ #<number>` in the plan. Never run `gh pr create` and never edit the plan by hand. Push the first real commit as soon as it exists. Before a hand fix of any PR, read `inFlight` in `.plot/state/fixer-attempts/<pr>.json`.

### Scope guard

This branch owns: `continuationHeading`'s sibling helper and the append in `packages/fleet/src/server/entry/worker-loop.ts`, the `amendmentHeading` reading in `packages/domain/src/rules/prompt-env.ts`, the amendment sentence in `skills/plot/templates/worker-prompt.sh` and `.plot/worker-prompt.sh`, and their three test files.

Not this branch: the edit-hold store and readers (`bug/an-edit-hold-stops-a-second-writer`, #3982); `endingAction` and `editedAfterEnding` (`bug/a-desk-edited-after-its-ending-is-left`, #3990); `amendTarget`, `amendInstruction`, `amendSlice`, the code that writes the marker line, and `plot-amend-command.mjs` (`bug/amend-hands-a-slice-in-review-an-instruction`); every HTTP route, board control and controller-gate entry (`bug/the-board-amends-a-slice-in-review`). `continueOnDesk` and `continueTarget` stay unchanged. The CLAUDE.md paragraphs belong to the last slice, so leave CLAUDE.md and `AGENTS.md` alone here.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
