## Implementation brief — an-absent-spawn-contract-blames-no-spawner

- **Plan (canonical):** docs/plans/2026-12-08-an-absent-spawn-contract-blames-no-spawner.md on main
- **Approved:** 2026-12-08, jwloka, plan-PR #4009 merged
- **Branch:** `bug/an-absent-spawn-contract-blames-no-spawner` (base: `main`)
- **Ends as:** one PR to main
- **Review of the code:** `Review: pr` — a person or the review app reviews the PR

One slice, no ordering to respect.

### What to build

A main-checkout refusal for an unattended run with no `PLOT_SPAWN_CONTRACT` (`ralph-sprint.sh`, a CI job, a hand-run shell that exports `PLOT_UNATTENDED=1`) blames a stale spawner that does not exist. `provenSkew` in `packages/domain/src/rules/main-checkout-write.ts` returns true for `absent`, so `spawnerSkewLines` prints "carried spawn contract none", "older gate-reading code" and "a stale spawner is the likely cause", and `mainCheckoutWriteRefusal` drops the disposable-worktree sentence. Issue #2746.

Change:

- `provenSkew` returns true only for `{ number }` that differs from `SPAWN_CONTRACT`. Narrow `SkewedReading` to `{ number: number }` and remove the `absent` branches in `spawnerSkewLines`.
- For `absent`, `mainCheckoutWriteRefusal` adds one paragraph: the run carries no spawn contract (`PLOT_SPAWN_CONTRACT` is unset), so its spawner is older than spawn contract 1 or it runs outside Plot's spawn code (for example `ralph-sprint.sh`, a CI job, a shell exporting `PLOT_UNATTENDED=1`). No "stop and report" instruction, no spawner number, no direction. The disposable-worktree sentence stays, as for `empty` and `unreadable`. A differing number keeps today's skew paragraph unchanged.
- `backgroundGate` TSDoc in `packages/fleet/src/server/entry/prompt.ts` (about `:156`) says `plot-worker-loop.sh` evaluates the lines. It does not: the one shell caller is `plot-dispatch.sh` (about `:820`), which reads only the `PLOT_SPAWN_CONTRACT` line. Name `plot-dispatch.sh`, and name no evaluating caller.
- TSDoc: `spawnContractReading` and `SpawnContractReading` in `rules/spawn-contract.ts` (`absent` = variable unset, by a spawner older than contract 1 or a caller outside Plot's spawn code), and `provenSkew`, `spawnerSkewLines`, `mainCheckoutWriteRefusal`. State behaviour only; history goes in the commit message.
- `skills/plot/docs/unattended.md`, after the line that lists where to set `PLOT_UNATTENDED` (about `:92`): one sentence that a run started outside Plot's spawn code carries no spawn contract, and a main-checkout refusal says so.

Line numbers come from the plan and may have moved a few lines; search by name.

### Settled decisions — do not re-derive them

- **`ralph-sprint.sh` does not set `PLOT_SPAWN_CONTRACT`.** Setting it adds a setter file, so the bump rule in `spawn-contract.ts` requires `SPAWN_CONTRACT` 6 and a new `SPAWN_CONTRACT_SHAPE`, and every running board and fleetd then reads `stale` until restart. A CI job or hand-run shell still carries no contract, so the refusal must handle `absent` correctly regardless. Do not bump `SPAWN_CONTRACT`.
- **The `SPAWN_CONTRACT_SHAPE` setter-file finding (the LOW in #2746) is out of scope.** It touches `test/reconcile/spawn-contract-gate.test.mjs` and the bump rule.
- **`absent` cannot name its cause.** Both an old spawner and a caller outside Plot leave the variable unset, so the text names both and picks neither.
- **Carried-over rule:** absent is not false. `absent` joins `empty` and `unreadable` as "no information".
- The refusal text must contain none of the stop/restart/kill/bootout command words in any reading (the `FORBIDDEN` test).

### Done when

The plan has no `## Done when` list; its slice's `tests:` comment is the specification. Tests fail before the fix, in `packages/domain/test/main-checkout-write.test.ts`:

- The two tests that expect `none` and the older direction for `absent` (about `:470`, `:479`) are rewritten: `mainCheckoutWriteRefusal(dir, 'absent')` contains `PLOT_SPAWN_CONTRACT`, `outside Plot` and the disposable-worktree sentence, and contains neither `stale spawner` nor `stop and report`. This catches an implementation that only softens the wording but keeps the accusation or drops the sentence.
- `{ number: SPAWN_CONTRACT - 1 }` still names both numbers and the older direction. This catches an over-broad change that removes the skew paragraph for real numbers.
- The command-word test (about `:503`) holds for every reading, `absent` included.
- The `it.each` for "adds no spawner paragraph" may gain `absent` only if it still asserts the new paragraph's own wording does not contain `stop and report`.

Plus: add a changeset (`'plot'` or `'@plot-pm/board'` as the existing ones for this package do; description first, `bumps:` block last, never edit versions by hand) and the repo's gates. Commit, then run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` key run in CI; a failure there comes back as a correction. List no full suite, and do not run `test:e2e`. `scripts/check-shell-lines.sh` refuses shell growth under `skills/`; this slice touches no `.sh` file, so it should not trigger. Functions you write are arrows. Run `./scripts/check-agents-md.sh --write` only if you edit `CLAUDE.md` (not expected).

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while moving); it records `→ #<number>` in the plan. Never run `gh pr create` and never edit the plan by hand. Push the first real commit as soon as it exists.

### Scope guard

This branch owns: `packages/domain/src/rules/main-checkout-write.ts`, `packages/domain/src/rules/spawn-contract.ts` (TSDoc only), `packages/domain/test/main-checkout-write.test.ts`, `packages/fleet/src/server/entry/prompt.ts` (comment only), `skills/plot/docs/unattended.md`, and one changeset. Touch no `.sh`, no generated bundle, and not `SPAWN_CONTRACT`. The sibling plan `jira-issue-list-reads-closed-as-issue-view-does` is approved and touches the Jira adapter, not these files. If you find something the plan did not anticipate, report it rather than improvising outside scope.
