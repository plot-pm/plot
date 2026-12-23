# Panel: plot-runs-as-typescript-on-node-26

siblings: 12 read, 0 unread (sprint plot-runs-axsy-unattended is active; the 12 other plans in docs/plans/active/ were named to every juror)

Reconciliation: unanimous `amend` (estate, contradiction, deliverable, cost). No juror held `proceed` or `reject`.

## What the four agree on

- **The measured counts hold.** All four recounted 406 JavaScript files, 89 bundles, 317 hand-written, 75 esbuild `node20` targets, 11 + 2 `setup-node` steps. The plan's facts are sound; its internal consistency and several decisions are not.
- **The plan contradicts itself after the answers.** Q4 is answered "in" and a Specifiers slice exists, yet lines 28, 32, 130, 137, 142 and 216 still call the rewrite out or undecided. Line 94 says "ten slices" and 11 are listed. Line 3 and 26 keep the mod helper as JavaScript while `[question-mod]` proposes converting it. Two error totals (9,408 vs 9,381) and two changed-line figures (3,000 vs 6,000) disagree.
- **The adopter floor of 22.18 meets an existing rule.** Estate and contradiction both found `node-pin.ts` / `worker-start.ts` / `plot-fleetctl.sh` refusing any Node major other than `.nvmrc`'s 26 on an adopter's machine. A floor of 22.18 does not hold for dispatch and the fleet until the pin changes, and the plan marks `node-pin.ts` as "yes".

## Findings held by one or two lenses

- **Slice order does not build (deliverable).** Runtime needs the shipped scripts to be `.ts` and a 22.18 job over their tests, but Convert renames them later. Prepare and Specifiers both own the specifier gate, and Prepare lands first. `ts-pending.txt` cannot reach a tsconfig as a text file. `pnpm typecheck` runs only the board, so Close's check passes without checking converted files.
- **CI goes red before the ratchet helps (contradiction).** The domain and board `tsconfig`s include `test`, `corpus` and `build.mjs`, and `ci.yml` typechecks them, so the renamed corpus recorders (164 errors) and `build.ts` (97) fail those checks with nothing to exclude them.
- **Rollback is refused by the plan's own gate (cost).** Reverting re-adds 315 `.mjs` files that `check-js-allowlist.sh` refuses, and `main` takes merge commits, so the revert needs `-m 1`.
- **A plain `infra/` base runs no CI on slice PRs (cost).** `ci.yml:3-7` triggers on `main` and `sprint/**` only; this bears on `[question-shape]`.
- **Review size and effort are understated (cost, estate).** About 236 TypeScript files import converted helpers by their `.mjs` names; 106 `.mjs` paths sit in `scripts/contract-halves.txt`; about 25 shell heredoc sites hold JavaScript the gate cannot see; the effort total omits the Specifiers slice (about 19–25 days one agent against the stated 15–20).
- **"Running TS source is not attempted" is false today (estate).** At least 6 hand-written `.mjs` files and two shell heredocs already import `.ts` source.
- **The prepared commit `207ae724c` is absent from this clone (cost, deliverable, estate).** The Prepare slice's content and its test results are unchecked.

## What each juror looked at

All four read the plan and sibling plans and ran read-only `git`/`grep`/`ls` counts against the base commit; the cost juror also read `origin/main`. None ran a build, a test suite, Node 22.18 (not installed) or the plan's scratch-copy error measurements.

## Shared blind spot

None of the lenses re-ran the central measurement (9,296 → 4,063 errors, the byte-identical bundle check), and none could read `207ae724c`. The plan's cost and feasibility rest on numbers that were measured in a scratch copy no juror saw. A fifth reading would have to rebuild that copy.

## Decision

The panel is not divided and the moderation names no fatal problem. The caller decides; nothing is approved, rejected or moved.
