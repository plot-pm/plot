# Juror: factory-fit

Position: amend

The branch comes current cheaply: one textual conflict, in a test counter file, and seven semantic offences that the branch's own source gate already catches. The amendments are small and concrete. The plan does not yet tell a rebaser about either, and it declares no order against #3939, which builds on the same addresses.

## Merge state against origin/main

`git merge-tree --write-tree --name-only origin/main HEAD` (HEAD `73b521471`, merge base `5cbec3543`, origin/main 1020 commits ahead) reports **1 conflicting file**:

- `packages/board/test/integration/stubbed-tests-start-no-board.test.ts`: a counter file, not a generated bundle, and not real source. Both sides raised `EXPECTED_FILES` and `EXPECTED_TESTS` from the same base value. Main is now at 108 files and 790 tests and still at `EXPECTED_EXCEPTIONS = 5`. The resolution is mechanical: keep main's comment lines, then append the branch's lines re-based. That gives 108 → 109 files, 790 → 796 tests (the six `it(` of `the-board-serves-under-a-path.browser.test.ts`), and exceptions 5 → 6.

The branch carries no generated bundle, so no `board-server.mjs` conflict arises. Thirteen other files auto-merge (`App.tsx`, `Card.tsx`, `DeliveryRows.tsx`, `FleetControls.tsx`, `TupleRow.tsx`, `menus.tsx`, `rows.tsx`, `release-finish.ts`, `server/board.ts`, `server/index.ts` and others).

**Semantic conflicts that git does not report.** I extracted the merged tree `de99ddd73` and ran the gate's own patterns over `packages/board/src/app`. Four components are new on main since the merge base, and they pass root-relative `/api/` literals to an injected `fetcher` without `boardUrl`. That gives 7 sites:

- `components/TicketPlanRetryControl.tsx:38`: `/api/ticket-plan-retry`
- `components/RouteDecideControl.tsx:41`: `/api/route-decide`
- `components/PrHoldControl.tsx:48,49`: `/api/pr-hold-lift`, `/api/pr-hold`
- `components/AmendControls.tsx:105,110,111`: `/api/amend`, `/api/edit-hold-lift`, `/api/edit-hold`

Under `/plot/` these writes would go to `/api/…` at the origin's root. `the-page-addresses-the-board-through-its-base.test.ts` (*"hands every /api/ literal to boardUrl"*) fails on each of them, so the gate does its job after the rebase. The fix is to wrap each literal in `boardUrl(…)`. The fetcher-injecting unit tests of those components still see `/api/…`, because `boardUrl` at `/` returns its input. No new `href={…}` or `location.assign` outside `boardUrl` shows up in the merged tree. The `localStorage` keys (including `MINE_STRICT_KEY`), the `BroadcastChannel` and the passkey handle all go through `boardScoped` / `passkeyUserHandleAt` after the merge. The server holds no new root-absolute link.

## (a) The defect, against origin/main

The plan states the defect truly. Every claim about the client, the server pages, the per-origin stream, storage and passkey handle, and `tailscale serve` holds on main. The counts are dated at `5cbec3543`. My reproduction gives 45 lines at that sha, matching the plan, but in 36 files, not 29. The plan's file count is either a different counting rule or a miscount. Main now has 52 lines in 40 files: the 7 above. The defect grows with every new control, and that growth is the argument for the gate.

## (b) The Approach

It is sound for this lens. The approach needs no server setting. It avoids a second implementation by keeping routes as data and converting at the request or href. It closes the `//evil.example/` base and gates the rule mechanically. One gap in the gate is relevant to factory fit: it greps only literal `/api/` strings and `href=` / `location.assign` shapes. A future control that builds a path in a variable (`send(path)` where `path` comes from a prop or a map) passes the gate without `boardUrl`. Today the four new components still pass the literal at the call site, so the gate sees them. That is a known limit of a source gate, and the browser test behind the stripping proxy is the backstop. The plan should say so, so that a reviewer does not read the source gate as complete.

## (c) Slices and tests

One slice for 62 files is the right size. About 46 files are mechanical `boardUrl(…)` wraps that only make sense together: a half-wrapped page under a path is broken. The gate also has to land with all wraps at once, or it fails. Splitting would produce a slice that cannot pass its own gate. The tests fail first in the right places: the source gate fails on any unwrapped literal (proven again by the 7 merged-tree offences), and the browser test fails on any request or link that leaves the prefix. The unit tests cover `boardBaseOf`, the passkey handle and the document root.

## (d) Remaining work, open questions, collisions

**Clarity for the rebaser.** An unattended fleet agent can finish this from the gate's failure messages alone ("pass the literal to boardUrl from src/app/lib/board-path.ts"). The plan text itself does not mention the counter file or the post-merge sweep, so a rebaser reading only the plan would not expect either.

**Open questions.** `[question-two-boards-one-passkey-name]` does not block. It concerns only a second board on one host, which the switcher plan owns.

**Collisions.** `gh pr list --search "Plan:" --state open` lists 12 PRs. Among all 17 open PRs, only #3943 touches `packages/board/src/app` or passkey code. #3939 (`idea/the-board-installs-as-an-app`, eins78, draft) changes only its plan files, so there is no code collision today. There is a design dependency: #3939's manifest `scope: ./`, its service worker registration and its cached `GET /api/board` are only right under a path if this plan's `boardUrl` and canonical trailing slash exist first. This plan's "For #3939" bullet states the rule, but neither plan declares the order (no `waits:`). Both also edit `skills/plot-board/SKILL.md`: this plan edits § Remote access, and #3939's docs slice adds install steps. Expect a small prose conflict there.

## Amendments

1. Rebase onto origin/main. Resolve `stubbed-tests-start-no-board.test.ts` as 108 → 109 files, 790 → 796 tests and exceptions 5 → 6, and keep main's comment lines above the branch's.
2. Wrap the 7 new `/api/` literals in `boardUrl(…)`: `TicketPlanRetryControl.tsx:38`, `RouteDecideControl.tsx:41`, `PrHoldControl.tsx:48-49`, `AmendControls.tsx:105,110,111`. Re-run the source gate and the browser test.
3. Add a Notes line in the plan that names the rebase work (counter file, and a gate sweep for controls added on main since `5cbec3543`). This lets a rebaser who reads only the plan know what to expect.
4. Correct "45 code lines in 29 files" (36 files at `5cbec3543` by the gate's own pattern), or name the counting rule.
5. State in the Approach that the source gate sees only literal call-site addresses, and that an address passed through a variable relies on the browser test.
6. Declare the order against #3939. In #3939's plan, add a `waits:` or a Notes line that names this plan as its prerequisite for path scope. In this plan, name the shared `skills/plot-board/SKILL.md` edit.

## What I read and ran

Read: the plan on the branch, the branch's changeset, the gate test `the-page-addresses-the-board-through-its-base.test.ts`, the conflicting counter file (both sides' diffs from the merge base), `passkey-client.ts`, `collapse.ts`, `mine-filter.ts` and `event-listener.ts` in the merged tree, and #3939's plan (via `gh pr view` and `git show`).

Ran (in the worktree, read-only):

- `git fetch -q origin`; `git merge-base origin/main HEAD`; `git rev-list --count HEAD..origin/main`; `git diff --stat 5cbec3543 HEAD`
- `git merge-tree --write-tree --name-only origin/main HEAD`: tree `de99ddd73`, 1 conflict
- `git diff 5cbec3543 HEAD|origin/main -- packages/board/test/integration/stubbed-tests-start-no-board.test.ts`
- `git archive de99ddd73 packages/board/src/app packages/board/src/server … | tar -x` into a `mktemp -d` dir under `$TMPDIR`, then `grep` with the gate's patterns (`/api/` literals, `href={`, `href="${`, `location.assign(`, `localStorage`, `BroadcastChannel`, root-absolute server links), then `trash` of that directory by its exact name
- `git cat-file -e 5cbec3543:<path>` for the four components (all new on main)
- `git grep` counts of `/api/` lines and files at `5cbec3543` and origin/main
- `gh pr list --search "Plan:" --state open`; `gh pr list --state open --json files` filtered to `packages/board/src/app|passkey`; `gh pr view 3939 --json …`
