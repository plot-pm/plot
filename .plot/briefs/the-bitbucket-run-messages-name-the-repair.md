## Implementation brief — a-bitbucket-run-reads-what-the-repository-has (slice: Messages)

- **Plan (canonical):** docs/plans/2026-12-03-a-bitbucket-run-reads-what-the-repository-has.md on main
- **Approved:** 2026-12-03, jwloka, plan-PR #3858 merged
- **Branch:** `bug/the-bitbucket-run-messages-name-the-repair` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** per repo convention (`Review: pr`, Auto-review on)

This is the last slice of the plan. It waits on the four slices above it (`Changesets`, `Guide`, `Stop`, `Merged`) only by heading order. No slice depends on another in code.

### What to build

Five messages named the wrong repair in the first Bitbucket run (2026-12-03, Plot 2.40.0). Each is wrong in text only; the behaviour behind it is correct. Fix the text, and make the reader log one more line.

1. **`jen` version.** `skills/plot/scripts/plot-host.sh:2066` and `:2068` say "jen 0.4.0 or later with `api`". The `api` subcommand ships in `jen` 0.5.0. A run with 0.4.0 installed passed the message's own test and still read the checks as `unknown`. Name 0.5.0 in both lines. The comment at `:1957` names `jen api <path>` as "jen 0.4.0"; correct it as well.
2. **No-brief line.** `packages/fleet/src/shared/auto-dispatch.ts:484` prints `no brief on origin/main` whatever the default branch is. `briefMissing` reads `home?.refs ?? ['origin/main']` (`:92`), so the refs are already in hand: name `origin/<default>` from the same value the check read, not a second literal. A repository whose default branch is `develop` must read `origin/develop`.
3. **Default-branch skip line.** `packages/fleet/src/shared/default-branch-refresh.ts:415` warns `CI did not answer for '<branch>' at <sha>`. Add what the reader looked for: the job `Default branch job` names, or the default job derived from the repository when the key is absent. `build-jenkins.ts:143` and `ci-overlay.ts:61` read the key; do not add a third reader — pass the name the world already resolved, or say the key is unset. The `failedOf(...)` record on `:416` carries the same text; keep the two equal.
4. **Parallel-agents cap.** `packages/board/src/app/components/FleetControls.tsx` renders `parallel agents 3` and the board shows `1 free` beside it, so a reader takes 3 as a count of running agents. The label must read as a cap beside the free count. Decide the wording in a domain property rather than in the `.tsx` (see *Every rendered state is a domain property*), and keep `aria-label` and `aria-valuetext` consistent with it (`aria-valuetext` already says `N agents cap`).
5. **Reader log.** `packages/fleet/src/server/entry/pr-reader.ts:225` writes `host reads: …` once, at start. `pr-reader.log` kept its 14:42 line after the reader's mode changed (in-process to shell, or the reverse). Write `hostTransportLine(choice)` again, through the same `warn`, each time the choice differs from the last one written. An unchanged choice writes nothing: a line per beat would bury the log. Look at how `fleet-clock.ts` reaches the reader and where the transport is re-chosen before you pick the seam.

### Settled decisions

**Message text is the whole fix for 1 to 3.** The plan checked each against `origin/main` at `cf3168739` and found the behaviour correct: the jen read answers `unknown` on 0.4.0 by design, the brief check reads the right ref, and the skip reads the right job. Do not change what any of them decides.

**Do not duplicate a rule to fix a text.** `plot-host.sh` is shell and `scripts/check-shell-lines.sh` ratchets its line count against the merge base. Items 1 is a wording change in place and adds no command. If you need a new line there, remove one elsewhere in the same change. The gate counts commands: joining statements with `;` or `&&` or folding `fi` or `done` is not a payment, and it stores no number and has no override.

**The reader's log line is the only behaviour change.** `host reads:` is a log line a person reads to learn which transport the reader uses. It is not state, and no decision reads it. Do not write a file for it, and do not make the `ask-spawner` line (`ask-spawner.test.ts` pins it) depend on it.

**Absent is not false.** Where the default branch cannot be read, the no-brief line keeps `origin/main` as its fallback only if `briefMissing` itself does; do not invent `origin/<unknown>`.

**Rejected:** a `--default-branch` flag on `plot-host.sh` to carry the name. The fleet module already holds it, and a flag would add shell lines the gate refuses.

### Done when

The plan's slice line is the specification. Its tests, each of which must fail before the fix:

- A contract test of `plot-host.sh pr-state --with-checks` against a stub `jen` without `api` prints `0.5.0`. It catches a fix that edits one of the two lines at `:2066` and `:2068` only.
- The no-brief line names `origin/develop` for a repository whose default branch is `develop`. It catches a fix that leaves the literal in place and passes for `main` only.
- The skip line names `Default branch job`. Assert both the key set and the key unset.
- A board test reads the cap label from the domain property.
- The reader logs a second `host reads:` line after its transport changes, and logs none when it does not. The second half catches a log written on every beat.

Plus:

- Add a changeset for package `plot` (and `@plot-pm/board` for the label), description first and the `bumps:` block last; `./scripts/check-changeset-packages.sh` refuses the other order. Name `plan: docs/plans/2026-12-03-a-bitbucket-run-reads-what-the-repository-has.md` in the block.
- Commit no generated bundle under `skills/plot/scripts/board/`: `scripts/check-no-bundle-diff.sh` refuses it, and `main` builds its own.
- Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` key run in CI, and a failure there comes back as a correction. Do not run `test:e2e` locally.
- Functions you write are arrows. In `packages/domain/**` a TSDoc block states what an export does, not the history of the decision.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves). It records `→ #<number>` in the plan; never edit the plan by hand and never run `gh pr create`. Push the first real commit as soon as it exists.

### Scope guard

This branch owns: the two echo lines and one comment in `skills/plot/scripts/plot-host.sh`; `packages/fleet/src/shared/auto-dispatch.ts`, `packages/fleet/src/shared/default-branch-refresh.ts`, `packages/fleet/src/server/entry/pr-reader.ts`; the cap label in `packages/board/src/app/components/FleetControls.tsx` with its domain property; the tests above; one changeset.

Sibling slices of this plan, in flight or done: `Changesets` (`agent-finding.ts`, `gates.ts`, `acting.ts`), `Guide` (`docs/adoption-guide.md`, `/plot-init`), `Stop` (`plot-fleetctl.sh`) and `Merged` (the restart controller, `--status`). `Stop` is the only one that touches shell; `plot-host.sh` is not in its scope. If you find a message elsewhere that names a wrong repair, report it rather than fixing it here.
