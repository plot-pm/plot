## Implementation brief — one-person-one-agent-path (slice: Node floor in the stack rule)

- **Plan (canonical):** `docs/plans/2026-12-19-one-person-one-agent-path.md` on `main`
- **Approved:** 2026-12-19, jwloka, plan-PR #4306 merged
- **Branch:** `bug/the-stack-rule-names-the-node-floor` (base: `main`)
- **Ends as:** one PR to `main`, opened with `skills/plot/scripts/plot-open-pr.sh`
- **Review of the code:** per repo convention — the PR is reviewed as code; CI is the authority for e2e

This slice is first in heading order and waits on nothing. The slices after it (`bug/the-board-shows-an-unpushed-plan` and the rest) do not touch `stack.ts`, so none waits on this one.

### What to build

`proposeNode` (`packages/domain/src/rules/stack.ts:398`) reads only the Node **major** and compares it with the major `.nvmrc` pins (`nodeFloor`). A project that pins 20, run on Node 20 or 21, reads `supported: true`, although the shipped `.ts` scripts and bundles need Node 22.18 (`plot_node_floor` in `skills/plot/scripts/plot-tmp.sh:210` refuses anything older). The path's first step, `/plot-board-setup`, therefore waves through a Node that the next command refuses. Fix the rule so the 22.18 floor holds whatever the project pins.

The mechanism, in the plan's terms:

1. `nodeMajor` reads the major only. Add a reader for the full version (major, minor, patch) next to it, with the same strictness: a string that is not `v?N(.N)*` answers `null`, never a guess. A missing minor or patch reads as 0.
2. `StackReadings` gains the floor as a **reading**, a string such as `22.18.0`, and `proposeNode` compares the installed version with it numerically, field by field. A string compare or a float compare reads 22.5 as above 22.18.
3. Below the floor, `supported` is `false` whatever the project's pin. At or above it, the existing pin comparison still applies: Node 22.18 against a pin of 20 reads supported, and Node 22.18 against a pin of 26 reads unsupported, as today.
4. `NodeProposal` names the floor it judged against so the skill can print it: the unsupported answer for a pin of 20 on Node 20 must carry `22.18`, because the person needs to see which number to install. The existing `floor` field is the project's pin and stays; add a second field for the shipped floor. Keep the existing fields and their meaning: `corpus/` and the board's `propose-stack` entry read them.
5. The value comes from the shell, not the rule. `plot-tmp.sh` holds 22.18 as a literal inside `plot_node_floor`. Lift it into one variable that `plot_node_floor` reads, have `plot-board-probe.sh` report it (it already sources `plot-tmp.sh` and calls `plot_node_floor` at lines 107-111), and carry it through `packages/board/src/server/entry/probe-readings.ts` (`readingsFrom`) into `StackReadings`. Where the probe reports no floor, the reading is absent and `proposeNode` answers as it does today: the rule carries no literal 22.18, and absent is not zero.
6. `skills/plot-board-setup/SKILL.md` (lines 94-124 and the table row at 674) describes the check as the floor comparison it is: two floors, the shipped one and the pin, and the report names the failing one. The repair for the shipped floor is installing Node 22.18 or newer; for the pin it stays `nvm use`. `skills/plot/scripts/board/plot-propose-stack.mjs` is a generated bundle: `main` builds it, so commit no bundle diff (`scripts/check-no-bundle-diff.sh`).

### Decisions the plan settles — do not re-derive them

**The floor is passed in, never written in the rule.** `proposeNode`'s own TSDoc says the floor is the repository's pin and "never a number written here". That sentence was written when three scripts disagreed about 20. The new floor follows the same discipline: one owner (`plot-tmp.sh`), reported by the probe, judged by the rule. A literal `22.18` in `stack.ts` would be a second answer to a question that has one.

**The major alone is not enough.** The plan's test list includes Node 22.5, which has major 22 and sits below the floor. A rule that only raised the major bar to 22 passes the pin-20 case and fails this one.

**An unreadable version stays `null`, not `false`.** `supported: null` is the "cannot verify" answer (`NodeProposal.supported`, `stack.ts:174-185`). `nodeVersion: ''` and an unparseable string keep answering `null`; a green light nobody can act on is the worst way to be wrong, and a red light nobody can explain is the second worst.

**Carried over unchanged:** absent is not false (a probe that reports no floor leaves the old answer); read the exit code, not the emptiness (the bundle answers through its exit code, and `plot-board-setup` branches on `node.supported`); a collector reports and the rule decides (the probe gains one reading and no judgement).

### Done when

The plan has no `## Done when` section; the slice's `tests:` marker is the specification: the four cases below, written as failing tests first.

- A pin of 20 with Node 20 reads unsupported and names 22.18.
- Node 22.5 reads unsupported.
- Node 22.18 against a pin of 20 reads supported.
- Node 26 against a pin of 26 reads supported.

Lifted assertions, each there because a naive implementation passes without it:

- **Node 22.5 with a pin of 20 reads unsupported.** Catches a major-only fix (`major >= 22`).
- **Node 22.18.0 and 22.18 both read supported; 22.17.9 reads unsupported.** Catches a compare that treats a missing patch as an error or a string compare that puts `22.9` above `22.18`.
- **Node 22.18 with a pin of 26 reads unsupported.** Catches a fix that lets the floor override the pin instead of adding to it.
- **No floor reading, pin of 20, Node 20 reads as before.** Catches a literal in the rule: with no reading the rule has nothing to compare, and a hardcoded 22.18 would answer anyway.
- **A shell contract test: `plot-board-probe.sh` reports the floor `plot_node_floor` enforces.** `PLOT_NODE_VERSION` injects a version (see `test/reconcile/node-floor.test.ts`); change the variable's value in one place and the probe's report follows. Catches the two copies drifting.
- **The existing `proposeNode` tests at `packages/domain/test/stack.test.ts:73-106` stay green unchanged**, except that a case which now falls below the shipped floor takes a floor reading of its own. Say in the PR which tests changed and why.

Plus: a changeset is **not** part of this slice; the plan's one changeset (`'plot': minor`) lands with the slice `docs/the-readme-leads-with-the-path`. The gates: `node skills/plot/scripts/board/plot-local-checks.mjs` before each push, and run what it prints; the suites in the `CI suites` config key run in CI and a failure there comes back as a correction. Run no full suite and no `test:e2e`.

Name the shell gate: `scripts/check-shell-lines.sh` refuses a pull request whose shell under `skills/` is longer than at its merge base. This slice touches `plot-tmp.sh` and `plot-board-probe.sh`, so growth is paid for in the same change: remove shell elsewhere, or write the rule in the domain and ask it through a bundle. The gate counts commands, not lines: joining statements with `;` or `&&`, or folding `fi` or `done` onto the line before, is not a payment. The gate stores no number and has no override. The rule belongs in the domain; keep the shell to one variable and one report field.

New functions are arrows (`export const f = (…) => …`); the TSDoc states what the export does and how it fails, and keeps the reasoning for the commit message. Every `skills/plot/scripts/README.md` row that describes `plot-board-probe.sh` or `plot-tmp.sh` needs its text updated where the report gains a field (`scripts/check-helper-table.sh`).

### Bookkeeping

Create `bug/the-stack-rule-names-the-node-floor` from `origin/main` and push the first real commit as soon as it exists. Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves), which records `→ #<number>` in the plan. Never edit the plan by hand and never run `gh pr create`.

### Scope guard

This branch owns `packages/domain/src/rules/stack.ts` and its test, `packages/board/src/server/entry/probe-readings.ts`, `skills/plot/scripts/plot-tmp.sh`, `skills/plot/scripts/plot-board-probe.sh`, `skills/plot-board-setup/SKILL.md`, the `skills/plot/scripts/README.md` rows for the two scripts, and the tests `test/reconcile/node-floor.test.ts` and `test/reconcile/boardprobe.test.ts`.

In flight at dispatch, verified on `origin` on 2026-12-19: `docs/the-30-minute-path-is-measured` (the measurement record, `docs/internal/` only) and `bug/the-board-shows-a-planned-sprint` (PR #4314, a different plan). Neither touches these files. The README slice (`docs/the-readme-leads-with-the-path`) later names the 22.18 floor in prose; it does not edit `stack.ts`.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
