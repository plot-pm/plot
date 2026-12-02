## Implementation brief — the-delivery-tab-names-the-branch-an-agent-works-on (slice: Placement)

- **Plan (canonical):** docs/plans/2026-12-02-the-delivery-tab-names-the-branch-an-agent-works-on.md on main
- **Approved:** 2026-12-02, jwloka, plan-PR #3841 merged
- **Branch:** `bug/a-running-slice-worker-is-being-built` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** per repo convention (plan `Review: pr`)

This slice sits under `### Placement`, above `### Names` (`bug/the-delivery-tab-keeps-a-branch-names-end`). `Names` becomes eligible only after this slice merges. Open PR #3833 (`bug/a-stopped-desk-is-not-a-free-agent`) belongs to no plan and carries no `waits:`; it edits `delivery-placement.ts` and its test file too, so rebase on `origin/main` after it merges.

### What to build

Observed 2026-12-02 (#3840): a slice row for `Konfiguration` showed the note `worker running (pid 84283)` and an empty branch chip, yet the item sat under Queued with `no agent assigned`. The note comes from the row's own worker reading (`packages/board/src/server/fleet.ts:5539`). The placement counts agents by `agent.actsOn === item.id` (`packages/domain/src/rules/delivery-placement.ts:475-477`). `actsOn` comes from `itemOfBranch`, which skips every row with `branch === ''` (`packages/board/src/app/lib/agent-rows/delivery-readings.ts:417-418`), so the running agent falls through to `branchItemId(agent.branch)`, an id no item holds (`:432`). With no agent joined, a `building` item reads `live = 0`, `workGroup` answers `queued` (`delivery-placement.ts:386`) and `waitPills` prints `no agent assigned` (`packages/domain/src/rules/delivery-work-columns.ts:89`).

Three changes, in this order:

1. **Find why the row carried no branch, then make it carry the slice branch.** This is the plan's open question `[question-empty-branch]`. Reproduce from the reporting checkout's `/api/fleet` snapshot before writing the fix. The likeliest cause is a slice line the row builder reads no branch from (a cross-repository prefix, or a plan read from a planning clone, `feature/a-fleet-reads-plans-from-a-planning-clone`). The test fixture must be that exact slice line. Only three sites in `fleet.ts` build `branch: ''` (`:5893`, `:5934`, `:5960`); read them first, but do not assume one of them is the cause.
2. **Join through the desk when the row has a worker but no branch.** Where a row has a worker reading and `branch === ''`, the item joins the agent whose desk the row's worker reading names. Put the join in the domain as a property tested directly, not in `.tsx`.
3. **Unread is not none.** `waitPills` answers `agent unread` where the registry or the join was not read, and `no agent assigned` only where both were read and hold no agent. Today `agents.length === 0` conflates the two.

The plan is canonical; this is orientation.

### Decisions the plan settles — do not re-derive them

**Elide-in-the-middle is not this slice.** `elideMiddle`, the Fleet grid and the Work items chip width belong to `Names`. Touch none of them.

**This slice does not touch `agentGroup`.** #3833 changes where a stopped agent with no item goes (Fleet › Free versus Not placed). This slice changes how an item finds its running agent and which Work items group it takes. A diff that edits `agentGroup` collides with #3833.

**The fix is the row's branch first, the desk join second, not the desk join alone.** The join through the desk is the backstop so a missing branch never hides a running agent again; the plan wants the cause of the empty branch fixed too, because the branch chip was empty in the UI as well.

**Absent is not false.** An unread registry or an unread join says `agent unread`; it never says `no agent assigned`. Read the exit code and the read flag, not the emptiness of the list. Measured 2026-08-27 on this estate: an empty result read as *no PRs* refused four fully-merged plans.

**Every rendered state is a domain property** (CLAUDE.md, The Layering Rule). The join, the group and the pill wording are decided in `packages/domain`; a browser test only proves the pill shows it.

### Done when

The plan's `## Slices` entry for this branch is the specification. Its tests must fail before the fix:

- The reported slice line with a running worker and one local commit places the item under Being built, with its agent named and its branch set. This catches a fix that sets the branch for a synthetic fixture only: the fixture must be the real line from step 1.
- A row with no branch and a running worker still joins the agent. This catches a fix that repairs only the row builder and leaves the join fragile.
- An unread registry gives `agent unread`. A read registry with no agent gives `no agent assigned`. Both halves are needed: asserting only the first passes with `agent unread` printed everywhere.

Plus: new functions are arrows (CLAUDE.md, The Domain Package). Add a changeset with the description first and the `bumps:` block last. Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints; the suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. List no full suite. `scripts/check-shell-lines.sh` refuses a pull request whose shell under `skills/` is longer than at its merge base; this slice should touch no `.sh` file. If it does, remove shell elsewhere or write the rule in the domain and ask it through a bundle. The gate counts commands, not lines, and has no override.

### Bookkeeping

Open the PR with `../plot/scripts/plot-open-pr.sh` (use `--draft` while the work moves), never `gh pr create`. Append `→ #<number>` to this branch's line in the plan's `## Slices` section when the PR exists. Push the first real commit as soon as it exists.

### Scope guard

This branch owns `packages/domain/src/rules/delivery-placement.ts`, `packages/domain/src/rules/delivery-work-columns.ts`, `packages/board/src/app/lib/agent-rows/delivery-readings.ts`, the row builder in `packages/board/src/server/fleet.ts` where step 1 leads, and their tests. In flight beside it: #3833 (`agentGroup`, same placement file and test file) and the later `Names` slice (`FleetAgentRow.tsx`, `delivery.css`, a new `elideMiddle`). Do not edit those areas.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
