## Implementation brief — a-recovered-default-branch-warns-again

- **Plan (canonical):** `docs/plans/2026-12-07-a-recovered-default-branch-warns-again.md` on `main`
- **Approved:** 2026-12-07, jwloka, plan-PR #3969 merged
- **Branch:** `bug/a-recovered-default-branch-warns-again` (base: `main`)
- **Ends as:** one PR to `main`, opened with `skills/plot/scripts/plot-open-pr.sh`
- **Review of the code:** per repo convention — the PR is reviewed as code; CI is the authority for e2e

One slice, no slice above or below it, no `waits:` line.

### What to build

fleetd drops a default-branch warning that equals the last line it printed, and nothing ever clears that memo. Measured on `origin/main` at `4058e7148` (2026-12-07): `lastDefaultBranchWarning` (`packages/fleet/src/server/entry/registryd-main.ts:3734`) changes only inside `warnDefaultBranchOnce`, and a refresh that reads the branch cleanly calls no `warn` (`default-branch-refresh.ts:399-457`). So a Bitbucket run that fails, recovers and fails again logs the second failure never, for as long as fleetd runs. The same memo also serves the default branch (`refreshOnChange`, `:3745`) and every base (`refreshWithBases`, `:3770`, which suffixes each base line with `[base <name>]`, `default-branch-refresh.ts:592`), so a default line and a base line in one pass replace each other and both print on every tick.

Build `warnOncePerPass(warn)` in a new file `packages/fleet/src/shared/warn-once.ts`:

- It is an arrow function with a TSDoc block that states what it does, its parameter, its return and nothing of the history (domain-style rule: factual API documentation).
- It returns `{ warn, endPass }`. `warn(line)` prints a line the **previous** pass did not hold and records it in the **current** pass. `endPass()` makes the current pass the previous one and starts an empty current one.
- A pass with no failure clears every line. Several different lines in one pass each print once.

Wire it in `registryd-main.ts`:

- Replace `lastDefaultBranchWarning` and `warnDefaultBranchOnce` with one `warnOncePerPass(warn)` built once. Pass its `warn` to `refreshOnChange` and to `refreshWithBases` as today.
- Wrap `readDefaultBranch` so `endPass()` runs after **each** call, whatever it returned or threw (`try`/`finally`). Wrap the composed one and `seams.readDefaultBranch` alike; do not call `endPass()` where `refreshDefault === null`, because no pass reads there.
- Replace the comment at `:3729-3733`. Update the mention of `warnDefaultBranchOnce` in the TSDoc at `packages/fleet/src/shared/fleet-clock.ts:282`, which names a function that no longer exists.

### Decisions the plan settles — do not re-derive them

- **Clearing on a pass, not on a clean read.** Do not add a "recovered" signal to `refreshDefaultBranch` or a return value to `warn`. The pass boundary is the one place the caller already knows a read finished, and `refreshWithBases` swallows its own throws, so a recovery signal from inside would have to cross three layers. The memo needs only to know that a pass ended.
- **A skipped pass also clears the lines.** `refreshOnChange` answers `'skipped'` from the stored reading and warns nothing (`:536-546`), so the memo clears and a failure still standing prints again at the next real read, at most once per half `Checks wait` (`reaskDue`). The plan accepts that repeat; do not suppress it by holding lines across a skipped pass. That would reintroduce the defect.
- **Per pass, not per line key.** Keying the memo on the line alone is what made the default line and the `[base <name>]` line evict each other. A set per pass holds both.
- **Rules carried over:** `warn` stays the injected `(line: string) => void`. The domain package is untouched; this is `packages/fleet` only. No new process spawn (the CI ratchet counts them).

### Done when

The plan's `## Done when` list is the specification (the slice's `tests:` annotation names the tests). Add them in the files it names and make each fail before the fix:

- `packages/fleet/test/unit/warn-once.test.ts` (new): fail, recover, fail prints the line twice — a memo that never clears prints it once, which is today's defect. The same line in two passes in a row prints once. A default line and a base line in each of three passes print two lines in total — a single-line memo prints six.
- `packages/fleet/test/unit/default-branch-refresh.test.ts`: a world whose tip read fails, then answers, then fails, driven through `refreshOnChange` and `warnOncePerPass` with `endPass()` after each call, warns twice. Use the file's existing world fixtures; write any new helper as an arrow function.

Add a test, or extend `registryd-wiring.test.ts`, only if you need it to prove `endPass()` runs when `readDefaultBranch` throws; the unit tests above do not cover the wrapper.

Plus: a changeset for `plot` (`patch`, description first, the `bumps:` block last, with a `plan:` line pointing at the plan file — a description of at least 20 characters). The change is log wording only; no skill bump is needed. Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Run no full suite and not `test:e2e`. The slice touches no `.sh` file, so `scripts/check-shell-lines.sh` has nothing to count.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh`, which records `→ #<number>` in the plan. Never edit the plan by hand and never run `gh pr create`. Push the first real commit as soon as it exists. The slice belongs to sprint `plot-proves-axsy-unattended`; the sprint file needs no change.

### Scope guard

This branch owns `packages/fleet/src/shared/warn-once.ts`, `packages/fleet/src/server/entry/registryd-main.ts` (the memo block near `:3729-3770` and the `readDefaultBranch` wrapper only), the comment at `packages/fleet/src/shared/fleet-clock.ts:282`, the two test files above and one changeset. `default-branch-refresh.ts` needs no edit: its `warn` parameter already takes the injected function. The other open slices of this sprint were not checked for overlap with `registryd-main.ts`; `registryd-main.ts` is a 4000-line file, so keep the diff to the lines named here and rebase rather than reformat on a conflict.

If you find something the plan did not anticipate, report it rather than improvising outside scope. The two other LOW findings on #2677 (the `Fleet label` header, the plist comment) stay on the issue.
