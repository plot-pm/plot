## Implementation brief — the-board-reads-an-operator-stop

- **Plan (canonical):** [docs/plans/2026-11-30-the-board-reads-an-operator-stop.md](../../docs/plans/2026-11-30-the-board-reads-an-operator-stop.md) on `main`
- **Approved:** 2026-12-01, jwloka, plan-PR #3795 merged
- **Branch:** `bug/the-board-reads-an-operator-stop` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** per repo convention (plot-review gate on `main`)

One slice, no waves. Nothing waits on this branch and it waits on nothing.

### What to build

On 2026-11-23 at 18:44 `plot-dispatch --stop` sent SIGTERM to the worker of `bug/fleetctl-restart-reads-the-bundle-and-main-checkouts` (desk `desk-e8deb5aa`). The desk's `.plot-worker.ending.json` read `{"reason":"stopped","actor":"operator","detail":"plot-dispatch --stop"}`. The board showed `worker crashed — exited 143` (issue #3725). Exit 143 is SIGTERM, so the board reported a deliberate stop as a fault.

The note comes from the `worker === 'failed'` arm of the row-placement function in `packages/board/src/server/fleet.ts` (about line 5562): `worker crashed — exited <code>` built from the process reading alone. Nothing in that arm reads the ending record. `withEndedDesks` (`packages/board/src/server/ended-desks.ts`) already reads `.plot-worker.ending.json` per broken desk, through `readEnding` (`packages/domain/src/entities/ending.ts`), and attaches `endedDeskPlacement`'s answer to the registry entry as `ended`. The Fleet row prints it through `fleetRowFacts` (`packages/board/src/app/lib/agent-rows/working-agents.ts:210`), which prefers `agent.ended.note` over the branch row's note.

Build: a domain function that words a `stopped` ending as a stop by its actor, a join of that wording to the `failed` arm and the Fleet row, and tests. Where no ending record names a stop, the crash note stays byte-identical. The plan is canonical; this is orientation.

### Settled — do not re-derive

**The wording lives in the domain, as an arrow function.** Put it beside `endedDeskPlacement` in `packages/domain/src/rules/ended-desk.ts` (or a sibling rule in `packages/domain/src/rules/`) and export it through the package index. Name it for what it answers, not `stoppedNote`: the plan's `builds: stoppedNote` marker names a symbol that does not exist yet, and you choose the real name. A unit test asserts every wording case without rendering (CLAUDE.md, *Every rendered state is a domain property*). The component and `fleet.ts` print the string and decide nothing.

**Do not change `endedDeskPlacement`'s contract.** Its `note` is `''` where a desk owes a person and has no ending to word, and `fleetRowFacts` reads `''` as "fall through to the row's note". A `stopped` ending must not flow through that `''` path, and must not move a desk to `quiet`. Add a separate rule and leave the section decision untouched.

**Do not decide the section question.** The plan leaves open whether an operator stop belongs in `waiting-on-you` or `quiet` (`question-quiet-or-waiting`), because `plot-fleetctl.sh --start` restarts exactly the branches `--stop` recorded (`plot-fleetctl.sh:1234`, `:1361`) while a `plot-dispatch --stop` desk waits for a person, and the ending cannot tell the two apart. Keep the current section for a `failed` desk, change the words only, and name this in the PR body for the reviewer.

**Word from `reason` and `actor`, and keep the exit code out of the stop note.** `detail` is the script name `plot-dispatch --stop`, so `stopped by operator (plot-dispatch --stop)` reads as a person's act on a desk the fleet stopped (`question-detail-names-script`). The plan text proposes the `detail` form; the brief's default is `stopped by <actor>` with no `detail`, and a test pins the choice. If you keep `detail`, say why in the PR.

**Other actors.** Any `stopped` ending words as `stopped by <actor>`; the record's `actor` is a required field of the schema, so the wording needs no second rule for non-operator actors.

**The crash note must survive three cases, each with a test.** (1) A `failed` worker with no ending record: the ending is written after `kill -TERM` and ends in `|| true` (`plot-dispatch.sh:1595`, `:1609`), so a board read can see `failed` with no ending, and that read keeps `worker crashed — exited 143`. (2) An unparseable ending (`readEnding` answers a non-`ended` reading). (3) An ending whose reason is not `stopped`. **Absent is not false:** a missing or unreadable record says nothing and never reads as a stop.

**No third read of the ending per tick.** The board already reads it twice per tick per broken desk (`fleet.ts:8772` through `anyFreeWaitEnded`, and `ended-desks.ts:38`). Join the record `withEndedDesks` already parsed to the row; add no new `readFileSync`.

**Reach of the crash note, state it in the PR.** With an open PR a SIGTERM exit reads as the task state, and with no exit file as `ended` (`plot-worker-state.sh:1352-1363`). The crash note shows only for a desk with no PR and a non-zero exit, so the fix reaches those desks and no others.

**`plot-fleetctl.sh --stop` for a free agent with no branch** sends a bare `kill` (`plot-fleetctl.sh:552`) and writes no ending, so it keeps the crash note. That is out of scope; name it in the PR as a known remainder. Do not edit the scripts.

**Restart offer.** `restartOffered` already answers true for `failed` (`packages/domain/src/rules/restart-offer.ts:14`) and `restart` needs no change. Do not edit either. Add one test that the offer survives for a `failed` desk with a `stopped` ending, so the claim in the plan's Changelog is asserted rather than assumed.

**Two surfaces, and the join is the work.** The branch row's `failed` arm (`fleet.ts`, near 5562) reads no ending today. The Fleet row already prefers `agent.ended.note`. Cover both: the `failed` arm gets the stop wording where the joined desk's ending reads `stopped`, and the Fleet row's `agent.ended.note` path must not print `''` for it. Trace from a desk with a `stopped` ending to the printed row on each surface before writing the test; a fix at the wrong layer passes its unit test and never moves the row.

### Done when

The plan's slice line is the specification: a `stopped` ending words as a stop by its actor, the restart action stays shown, and a `failed` worker with no stop record keeps the crash note. Assertions a naive implementation would pass without:

- **Stopped ending, `failed` worker, exit 143:** the row reads the stop wording, contains no `crashed`. Catches wording added only on the Fleet row.
- **No ending record, `failed` worker, exit 143:** the row still reads `worker crashed — exited 143`. Catches reading a missing file as a stop.
- **Unparseable ending and non-`stopped` ending (`blocked`, `quiet`):** the crash note stays. Catches `read !== 'absent'` used as the test.
- **`endedDeskPlacement` output unchanged** for every case its existing tests in `packages/domain/test/ended-desk.test.ts` cover. Catches a rewrite of the free-wait rule.
- **Restart offered** for a `failed` desk with a `stopped` ending.
- Tests go in `packages/domain/test/ended-desk.test.ts` (wording cases) and `packages/board/test/unit/ended-desks.test.ts` and `packages/board/test/unit/working-agents.test.ts` (the join and the Fleet row). One browser test is optional: the wording is a domain property.

Plus: arrow functions for every function you write; TSDoc that states behaviour only; no `Wave` vocabulary for what is a `Slice`; a changeset whose description comes first and whose `bumps:` block comes last (package `@plot-pm/board` or `plot`, `./scripts/check-changeset-packages.sh` checks it). Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` key run in CI; run no full suite and no `test:e2e` locally. This slice touches no `.sh` file; if that changes, `scripts/check-shell-lines.sh` refuses a longer shell total, so pay for any growth in the same change.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (add `--draft` while the work moves); never `gh pr create`. When the PR exists, append `→ #<number>` to the slice line in the plan's `## Slices`. Push the first real commit as soon as it exists. Resolve the plan's `## Open Points` that this slice answers (`question-restart-claim`, `question-two-surfaces`, `question-builds-marker`, `question-ending-write-order`, `question-ending-read-cost`, `question-slice-tests`, `question-crash-note-reach`, `question-detail-names-script`) by checking each box in the same PR; leave `question-fleet-stop-restarts` and the open Design questions for a person.

### Scope guard

This branch owns `packages/domain/src/rules/ended-desk.ts` (or one new sibling rule), its export in the domain index, the `failed` arm and ending join in `packages/board/src/server/fleet.ts`, `packages/board/src/server/ended-desks.ts`, `packages/board/src/app/lib/agent-rows/working-agents.ts`, the tests above, and one changeset. It does not touch `plot-dispatch.sh`, `plot-fleetctl.sh`, `plot-worker-state.sh`, `entities/ending.ts`, `restart-offer.ts`, or the generated board bundle (`scripts/check-no-bundle-diff.sh` refuses a bundle in the diff). Other branches in flight on `fleet.ts` were not enumerated at dispatch; rebase on `origin/main` before the PR and expect no conflict outside the `failed` arm.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
