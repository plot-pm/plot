# An absent spawn contract blames no spawner

> A main-checkout refusal for a run that carries no `PLOT_SPAWN_CONTRACT` names the missing contract and its two possible causes, and no longer says that a stale spawner is the likely cause.

## Status

- **State:** Released
- **Type:** bug
- **Sprint:** the-fleet-stops-only-where-it-must
- **Issue:** #2746
- **Review:** pr
- **Impl:** own branches
- **Approved:** 2026-12-08, jwloka, plan-PR #4009 merged
- **Started:** 2026-12-08, Jan Wloka, `bug/an-absent-spawn-contract-blames-no-spawner`
- **Delivered:** 2026-12-10
- **Released:** 2026-12-11, v2.46.0

## Changelog

- A main-checkout refusal for an unattended run with no spawn contract, such as a `ralph-plot-sprint` run or a CI job, now says that the run carries no contract and that it may run outside Plot's spawn code, instead of blaming a stale board or fleetd.

<!-- Board impact: none. No plan-format, template, helper-script or docs/plans change, and no board view reads the refusal text. The change is in `@plot-pm/domain` (`rules/main-checkout-write.ts`, TSDoc in `rules/spawn-contract.ts`), one comment in `@plot-pm/fleet` (`server/entry/prompt.ts`), and `skills/plot/docs/unattended.md`. -->

## Motivation

Verified on `origin/main` at `ab2bf0ba6` on 2026-12-08.

- **`absent` counts as proof of a skew.** `provenSkew` returns true for the reading `absent` (`packages/domain/src/rules/main-checkout-write.ts:611-612`). `spawnerSkewLines` then prints "carried spawn contract none, against this gate's 5", "loaded older gate-reading code than this gate" and "a stale spawner is the likely cause, not a mistake in this command" (`:623-632`), and `mainCheckoutWriteRefusal` drops the disposable-worktree sentence (`:651-665`).
- **Callers outside Plot's spawn code carry no contract.** `skills/ralph-plot-sprint/ralph-sprint.sh:99` exports `PLOT_UNATTENDED=1` and starts plain `claude`, with no `PLOT_SPAWN_CONTRACT`. `skills/plot/docs/unattended.md:92` tells operators to set `PLOT_UNATTENDED` "in the `Worker command`, in `ralph-plot-sprint`'s loop, or in a CI job". Every main-checkout refusal such a run hits blames a stale spawner that does not exist.
- **`absent` cannot tell the two causes apart.** `spawnContractReading` reads an unset variable as `absent` (`packages/domain/src/rules/spawn-contract.ts`), and its TSDoc says `absent` "means the spawner predates the contract entirely". A spawner older than contract 1 and a caller outside Plot both leave the variable unset. Plot's own spawners set it since contract 1: the four env sites and `plot-dispatch.sh:820`.
- **A stale comment names the wrong caller.** `backgroundGate`'s TSDoc (`packages/fleet/src/server/entry/prompt.ts:156-163`) says `plot-worker-loop.sh` evaluates the `--background-gate` lines. No `plot-worker-loop.sh` call of that flag exists. The one shell caller is `plot-dispatch.sh:820`, which reads only the `PLOT_SPAWN_CONTRACT` line through `sed` and evaluates none of the others. `skills/plot/scripts/README.md:156` already names `plot-dispatch.sh` correctly.

## Design

### Approach

- **`absent` is not proof.** `provenSkew` returns true only for a number that differs from `SPAWN_CONTRACT`. `absent` joins `empty` and `unreadable` as "no information": the refusal names no spawner number, no direction and no stale spawner. The `SkewedReading` type narrows to `{ number: number }`.
- **The refusal names the missing contract.** For `absent`, `mainCheckoutWriteRefusal` adds one paragraph: the run carries no spawn contract (`PLOT_SPAWN_CONTRACT` is unset), so either its spawner is older than spawn contract 1, or it runs outside Plot's spawn code, for example `ralph-sprint.sh`, a CI job or a shell that exports `PLOT_UNATTENDED=1`. The paragraph gives no instruction to stop and report, and the disposable-worktree sentence stays, as it does for `empty` and `unreadable`. A differing number keeps today's skew paragraph unchanged.
- **`ralph-sprint.sh` does not set the contract.** Setting `PLOT_SPAWN_CONTRACT` there adds a setter file, so the bump rule in `spawn-contract.ts` requires `SPAWN_CONTRACT` 6 and a new `SPAWN_CONTRACT_SHAPE` in the same change, and every running board and fleetd then reads `stale` until it restarts. The refusal text above gives a ralph run the correct cause without that cost. `[question-ralph-carries-contract]` records the alternative.
- **The comment names the real caller.** `backgroundGate`'s TSDoc says that `plot-dispatch.sh` reads the `PLOT_SPAWN_CONTRACT` line from this output, and names no evaluating shell caller.
- **The `SPAWN_CONTRACT_SHAPE` finding stays out of scope.** The LOW about setter files in the shape (issue #2746) changes `test/reconcile/spawn-contract-gate.test.mjs` and the bump rule, and is not a one-line change.
- **Docs.** The TSDoc of `spawnContractReading` and `SpawnContractReading` in `spawn-contract.ts` (`absent`: the variable is unset, by a spawner older than contract 1 or a caller outside Plot's spawn code), and of `provenSkew`, `spawnerSkewLines` and `mainCheckoutWriteRefusal`. `skills/plot/docs/unattended.md`, after `:92`: a run started outside Plot's spawn code carries no spawn contract, and a main-checkout refusal says so.

### Open Questions

- [x] `[question-ralph-carries-contract]` Should `ralph-sprint.sh` read the number through `plot-prompt.mjs --background-gate`, as `plot-dispatch.sh:820` does? Not in this plan: it requires a contract bump, and a CI job or a hand-run shell still carries no contract, so the refusal must handle `absent` correctly in any case.

## Slices

### Absent names the gap

- `bug/an-absent-spawn-contract-blames-no-spawner` — `provenSkew` no longer counts `absent` as a skew; `mainCheckoutWriteRefusal` names the missing contract and its two causes for `absent` and keeps the disposable-worktree sentence; the `backgroundGate` comment names `plot-dispatch.sh`; TSDoc in `spawn-contract.ts` and `main-checkout-write.ts`, and `skills/plot/docs/unattended.md` updated <!-- tests: fail before the fix. packages/domain/test/main-checkout-write.test.ts: the two tests at `:470` and `:479` that expect `none` and the older-gate direction for `absent` are rewritten to expect that `mainCheckoutWriteRefusal(dir, 'absent')` contains `PLOT_SPAWN_CONTRACT`, `outside Plot` and the disposable-worktree sentence, and contains neither `stale spawner` nor `stop and report`; `{ number: SPAWN_CONTRACT - 1 }` still names both numbers and the older direction; the command-word test at `:503` holds for every reading. --> → #4097

## Notes

Created on 2026-12-08 from issue #2746, the MEDIUM finding on PR #2729 and its first "Outside this change" item. The issue cites `prompt.ts:156`; the comment now sits at `:156-163`, and the dispatch caller the issue's LOW names at `plot-dispatch.sh:827` now sits at `:820`.
