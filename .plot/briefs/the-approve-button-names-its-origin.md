## Implementation brief — a-remote-board-names-its-passkey-limit (wave: The limit at the button)

- **Plan (canonical):** docs/plans/2026-11-29-a-remote-board-names-its-passkey-limit.md on main
- **Approved:** 2026-11-29, jwloka, plan-PR #3774 merged
- **Branch:** `bug/the-approve-button-names-its-origin` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** per repo convention (`Review: pr`)

This wave waits on nothing. `feature/a-tailnet-board-registers-its-own-passkey` waits on it and stays out of scope here: the four `[question-*]` items are decisions for that slice, not for this one.

### What to build

On 2026-11-27 the operator approved release PR 3719 twice on zio's board through `https://zio.taile33394.ts.net`. Neither approval reached the board and no refusal showed. The relying party id is the constant `'localhost'` (`packages/board/src/server/passkey.ts:16`) and verification pins `http://localhost:${opts.port}` (`passkey.ts:110`), so `navigator.credentials.get` fails in the browser before any request leaves. PR 3768 already disables the two buttons off `localhost`. Four gaps remain, and this slice closes all four:

1. `passkeyOriginReason` (`packages/domain/src/rules/release-hold-person.ts:121-125`) reads the port off the origin. A tailnet origin has no port, so it prints the literal `http://localhost:<port>` and names no tunnel. Change it to `passkeyOriginReason(origin, port)`, with the port taken from the payload, and make the text name both routes: `http://localhost:<port>` on the board's machine, or `ssh -L <port>:localhost:<port> <machine>`. Check first whether the payload the board page reads already carries the board's port. If not, add it in the domain payload type and the server that builds it, not in a component.
2. `releaseTodoEntries` (`release-card.ts:242-257`) takes no origin, so the to-do list marks the approval `blocks: true` while its button is disabled. Give it the origin and the port. Off `localhost` an entry reads `blocks: false` with the origin reason. The callers are `releaseTodoEntriesOf` in `packages/board/src/app/lib/agent-rows/todo-list.ts` and, through it, `delivery-header.ts`, `section-summary.ts` and `you-header.ts`.
3. The settings view has a third wording, keyed on `location.hostname` (`passkey-settings.ts:39-46`), and `originNotice` (`packages/board/src/app/lib/passkey.ts:13-14`) repeats it with no caller outside its test. Route `passkeySettings` through `passkeyOriginReason` and delete `originNotice` with its test. Callers of `passkeySettings`: `App.tsx:247` and `SettingsView.tsx:17`.
4. `POST /api/passkey/challenge` issues a challenge with `rpId: 'localhost'` to an admitted remote origin (`passkey.ts:202-203`). `/api/passkey/challenge`, `/api/passkey/register` and `/api/release-approve` must refuse `origin-not-local` with the same reason where the request's `Origin` is not `http://localhost:<port>`, before a challenge is issued or spent. Add the name to `refusalWording`. `readBody` (`passkey.ts:125`) already refuses a cross-origin request with a 403, and `isSameOrigin` admits the origins `PLOT_BOARD_ORIGINS` declares (`dispatch.ts:104-122`), so the new refusal sits after that check and before the challenge is issued or consumed. Keep a request with no `Origin` header on today's path unless the plan's tests say otherwise.

Controls stay visible. Every control keeps its place, disabled with the reason as its title, never hidden.

### Settled decisions — do not re-derive them

- **One rule, one wording.** `releaseStatusLine`, `releaseHoldButton`, `releaseTodoEntries` and `passkeySettings` all read `passkeyOriginReason`. A fifth place that words the limit is the defect this slice removes. The rejected alternative is a per-component string: three wordings already drifted (the port literal, the hostname notice, the button reason).
- **The decision lives in the domain.** Per the repo rule, every rendered state is a domain property. The button state, the to-do `blocks` flag and the settings notice are unit-tested on domain functions. The browser test only proves the title shows.
- **The server refusal is not optional.** A disabled button alone left a hole for any client that calls the route: the 2026-11-27 failure was a challenge issued with an RP id the origin cannot use. `origin-not-local` must fire before `issue()` and before `consume()` so no challenge is spent.
- **No per-origin passkey here.** Whether a tailnet origin may hold a credential is the next slice's decision. Do not touch `RP_ID`, the store shape or `PASSKEY_VERSION`.
- **Rules carried over:** absent is not false — an unread port or origin must not read as "local". Branch on the refusal name, never on the emptiness of a body. Write every new function as an arrow.

### Done when

The plan's `## Slices` `tests:` list for this branch is the specification:

- `https://zio.taile33394.ts.net` with port 4173 disables Approve release and Hold merges with a reason naming `http://localhost:4173` and `ssh -L 4173:localhost:4173`. This catches a reason that still prints `<port>`.
- `http://localhost:4173` keeps today's answers. This catches a regression on the working path.
- `releaseTodoEntries` off localhost reads `blocks: false` with the reason. This catches a to-do list that still blocks delivery on a disabled button.
- `passkeySettings` off localhost gives the same reason string, asserted equal to `passkeyOriginReason`'s output, not a copy of the text.
- `POST /api/passkey/challenge` with `Origin: https://zio.taile33394.ts.net` answers `origin-not-local` and issues no challenge. Assert the challenge store is unchanged, not only the status.
- `/api/release-approve` with that Origin spends no challenge and merges nothing. Assert the merge port is never called.
- One browser test on a non-localhost origin shows the disabled Approve release with its reason as the title.

Plus: a changeset, with the description first and the `bumps:` block last (`./scripts/check-changeset-packages.sh`), and no generated bundle in the diff (`scripts/check-no-bundle-diff.sh`). Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Do not run `test:e2e` locally. This slice touches no `.sh` file under `skills/`; if that changes, `scripts/check-shell-lines.sh` requires an equal removal in the same change.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves), never `gh pr create`. Append `→ #<number>` to this branch's line in the plan's `## Slices` section. Push the first real commit as soon as it exists.

### Scope guard

This branch owns `packages/domain/src/rules/{release-hold-person,release-group,release-card,passkey-settings}.ts` and their tests, `packages/board/src/app/lib/passkey.ts`, `packages/board/src/app/lib/agent-rows/todo-list.ts`, `packages/board/src/server/passkey.ts` and its callers in the components named above. The sibling branch `feature/a-tailnet-board-registers-its-own-passkey` holds the per-origin decision and is not started. If you find something the plan did not anticipate, report it rather than improvising outside scope.
