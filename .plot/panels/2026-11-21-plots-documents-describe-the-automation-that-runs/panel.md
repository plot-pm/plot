# Panel: plots-documents-describe-the-automation-that-runs

Round 1, 2026-11-23. Subject: plan PR #3631 at `112b5fc3c` (author eins78). Lenses: estate, testability, user. Commitment: `Position: proceed|amend|reject`. The gate committed all three files.

**Reconciliation:** unanimous `amend` (estate, testability, user). No juror rejects.

## What each juror looked at

- **Estate** read the station table and the quoted stale lines against `origin/main` at `e15c9d319`, and searched for renamed rules and moved citations.
- **Testability** checked the acceptance lines and the proposed contract test against the code that reads config keys.
- **User** read the page outline as a second operator asking what runs by itself, what it costs and where a person steps back in.

All three read the plan and current main. None ran anything.

## Where the three agree

1. **The plan's stale-line inventory holds.** Most quoted lines are still true on main; moved items are `Checks wait` (`worker-loop.ts:2817`, `auto-merge.ts:386`), the test count (212 files) and the version (2.36.0), and every CHANGELOG line moved with the 2.36.0 release, so the page cites PR numbers.
2. **The overlap with #3633 needs one owner.** Both plans rewrite the quickstart install section and add a README "Configuration" link. This page owns the two-tier definition, the guide links it, and this page lands first.
3. **An acceptance grep already passes.** "not yet read by the board" breaks across `plot-config.sh:241-242`, so the grep finds nothing today. It proves nothing.
4. **The page must name `plot/main`** at station 8 once `github-refuses-a-merge-into-a-red-main` lands, and the spend keys.

## Where they differ

- **Estate alone** finds a factual change since 2026-11-21: the review and the fixer now cover every open PR into main or a `sprint/*` branch (`fleetScopeRow`, #3646), not only the active sprint. Only station 8 (merge) and station 12 (release tick) still read the sprint scope, and `fixer-scope.ts` is now `fleet-scope.ts`. Station 6 and the "Scope" lever are wrong as written.
- **Estate alone** asks to decide `[question-readme-merging-section]` before approval: the README's merging section should need the same maintainer go as the manifesto.
- **Testability alone** asks the contract test to check both directions: enumerate every key that `readConfig`, `readConfigAsync`, `configKey` and `plot-config.sh get` read, and fail on one missing from the page or the header unless a named exclusion covers it. The 29-key drift went in that direction, and the plan's test checks only the other.
- **User alone** asks for two additions: a cost column (which stations start an agent run, and which keys cap it: `Worker bound`, `Correction budget`, `Agent max spend`, `Slice max spend`, `Agent runner`) and a section "Where the fleet hands back to you" (escalations, HIGH follow-ups, spent fixer budgets, exhausted repairs, `PLOT-BLOCKED`, release approvals, and what happens with no `Notify command`).

## A shared blind spot

As in the guide's panel, all three ask for `Slice max tokens` from draft PR #3698. The brief named it, and the key does not exist on main. The page names the spend keys that exist (`Agent max spend`, `Slice max spend`, `Slice max runs`) and adds `Slice max tokens` only if #3698 merges first. The cost column the user juror asks for is the substantive part of that demand, and it needs no new key.

## Changes for the author, in order

1. Correct station 6 and the "Scope" lever for `fleetScopeRow` (#3646) and the rename to `fleet-scope.ts`; cite PR numbers instead of CHANGELOG lines.
2. Make the contract test check both directions, and name the source of each default it compares.
3. Replace the acceptance lines that pass already or need a person to judge with fixed phrases a test greps for.
4. Settle the order and ownership with #3633 (the tier definitions and the quickstart install section).
5. Add the cost column and the "hands back to you" section.
6. Decide `[question-readme-merging-section]`; name `plot/main` at station 8 when it exists.
