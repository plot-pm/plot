## Implementation brief — delivery-and-the-bundle-leave-no-residue (slice: Bundled dependencies without advisories)

- **Plan (canonical):** `docs/plans/2026-12-20-delivery-and-the-bundle-leave-no-residue.md` on main
- **Approved:** 2026-12-20, jwloka, plan-PR #4344 merged
- **Branch:** `infra/bundled-dependencies-without-advisories` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** the plan's `Review: pr` — a reviewer reads the diff
- **Order:** this is the second slice of the plan. The first slice, `bug/delivery-moves-the-dated-active-link` (#4347), shares no file with it.

### What to build

`@plot-pm/board@0.36.0` ships `dist/board-server.mjs` with three bundled copies covered by 9 published advisories (8 high), and `npm audit` in an adopting project cannot see them because the published `package.json` has no dependencies (#4267). The copies are:

- zod 4.4.3 — the workspace's own copy (`pnpm-lock.yaml` line 2069; `packages/board` and `packages/domain` both declare `^4.4.0`). Advisory CVE-2023-54404, fixed in 4.6.6.
- zod 4.5.4 (reported) / 4.6.2 (measured below) — inlined in `sdk.mjs` of `@anthropic-ai/claude-agent-sdk`, which `packages/domain/package.json:40` pins at `0.3.288`.
- fast-uri 3.1.2 — also inlined in `sdk.mjs`, separate from the fast-uri 3.1.8 the lockfile lists. Eight advisories, fixed by 3.1.8.

Build: raise the workspace zod to 4.6.6 or later in both `package.json` files, refresh `pnpm-lock.yaml`, and update the SDK pin to a release whose `sdk.mjs` carries fast-uri 3.1.8 or later and zod 4.6.6 or later. Main rebuilds the bundles after the merge; this branch commits none.

### Decisions the plan settles — do not re-derive them

**Bumping the SDK is not known to clear the inlined copies.** Measured 2026-12-20 on `@anthropic-ai/claude-agent-sdk@0.3.353`, the current `latest`: `sdk.mjs` still holds `URL.domainToASCII(` once (fast-uri 3.1.2's host conversion), holds neither `must not contain a literal backslash` nor `URI host is malformed`, and holds one `{major:4,minor:6,patch:2}` zod constant. So 0.3.353 clears none of the fast-uri advisories and not the zod one. The issue reported the same for 0.3.348.

**The inlined copies cannot be replaced from this repo.** `packages/board/build.ts:241` marks only `@anthropic-ai/claude-agent-sdk-*` (the platform binaries) external, so the SDK's own code is bundled, and `sdk.mjs` is pre-built: its fast-uri and zod are compiled in, so a pnpm override or a lockfile edit cannot reach them. Do not add an override and call it fixed.

**Check before building.** Run the issue's static reproduction against the newest SDK release (`npm pack`, extract, `grep -oF` the three fast-uri markers and the zod version constants in `sdk.mjs`) and record the numbers in the PR body. Three outcomes:

- A release carries fast-uri ≥ 3.1.8 and zod ≥ 4.6.6: pin it, bump the workspace zod, and the slice is complete.
- No release does: bump the workspace zod, pin nothing new, and state in the PR body which copies remain and in which SDK version, with the grep counts. Report it to the plan's owner; do not claim the slice's test passes. The remaining SDK work needs an upstream release or a decision to stop bundling `sdk.mjs`, and that decision is not this slice's to make.
- The SDK pin moves and the board stops working: report it, do not widen scope.

**Rules carried over unchanged.** Absent is not false: a grep count of 0 for a fixed-version marker is a reading of the bundle, so name the file it read. Read exit codes, not emptiness. A generated bundle never goes in the PR (`scripts/check-no-bundle-diff.sh`).

### Done when

The plan's test line is the specification: the audit step reports no advisory for the bundled copies. A naive bump of the workspace zod alone passes `pnpm install` and every unit test while leaving the `sdk.mjs` copies in the bundle, so the assertion that matters is a reading of the built bundle, not of `pnpm-lock.yaml`:

- After `pnpm build:board`, `grep -oE '\{major:4,minor:[0-9]+,patch:[0-9]+\}' skills/plot/scripts/board/board-server.mjs | sort | uniq -c` lists no version below 4.6.6. This catches the SDK's inlined zod, which the lockfile does not show.
- `grep -oF 'URL.domainToASCII(' skills/plot/scripts/board/board-server.mjs | wc -l` prints 0. This catches the fast-uri copy the lockfile's 3.1.8 hides.

Restore the generated bundle paths before the push (`CLAUDE.md`, *On a conflict in `board-server.mjs`*). Add a changeset for package `@plot-pm/board` with the description first and the `bumps:` block last; run `./scripts/check-changeset-packages.sh`.

Plus: run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Do not run `pnpm run test:e2e` locally. The slice touches no `.sh` file, so `scripts/check-shell-lines.sh` has nothing to count.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves). It records `→ #<number>` in the plan. Never run `gh pr create` and never edit the plan by hand. Push the first real commit as soon as it exists.

### Scope guard

This branch owns `package.json`, `packages/board/package.json`, `packages/domain/package.json`, `pnpm-lock.yaml` and one changeset. It does not touch `skills/plot/scripts/board/` (generated), `packages/board/build.ts`, or any plan file. The other branch in flight for this plan, `bug/delivery-moves-the-dated-active-link` (#4347), holds the delivery link rule and no dependency file.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
