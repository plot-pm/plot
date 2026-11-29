# A remote board names its passkey limit

> A board reached through an origin other than `http://localhost:<port>` shows every passkey control disabled with one reason that names the limit and the two local routes, and the board decides, in a recorded design, whether such an origin may hold a passkey of its own.

## Status

- **State:** Released
- **Type:** bug
- **Sprint:** fleet-runs-safely-alone
- **Issue:** #3750
- **Review:** pr
- **Impl:** own branches
- **Approved:** 2026-11-29, jwloka, plan-PR #3774 merged
- **Started:** 2026-11-29, Jan Wloka, `bug/the-approve-button-names-its-origin`
- **Started:** 2026-11-29, Jan Wloka, `feature/a-tailnet-board-registers-its-own-passkey`
- **Delivered:** 2026-11-29
- **Released:** 2026-11-29, v2.38.0

## Changelog

- On a board reached through a remote origin, "Approve release", "Hold merges, I am approving now", the to-do list and the passkey settings give one reason: the passkey works only on `http://localhost:<port>` of the board's machine, reached there or through `ssh -L <port>:localhost:<port> <machine>`. The board refuses a passkey challenge for a remote origin by name.

<!-- Board impact: the release row, the to-do list and the settings view change their disabled wording; no plan format, template, helper script or docs/plans layout change. -->

## Motivation

On 2026-11-27 the operator approved release PR 3719 twice on zio's board through `https://zio.taile33394.ts.net`, an origin `PLOT_BOARD_ORIGINS` admits (`packages/board/src/server/dispatch.ts:104-122`). Neither approval reached the board and no refusal showed. The third approval, on the operator's local board, merged it at 07:52 UTC as `a55df0f41`. The relying party id is the constant `'localhost'` (`packages/board/src/server/passkey.ts:16`), and verification pins the origin to `http://localhost:${opts.port}` (`passkey.ts:110`).

PR 3768 (merged 2026-11-28, after the issue) closed most of the button gap. `passkeyOriginReason` (`packages/domain/src/rules/release-hold-person.ts:121-125`) disables "Approve release" through `releaseStatusLine` (`packages/domain/src/rules/release-group.ts:223-224`) and "Hold merges" through `releaseHoldButton` (`release-hold-person.ts:208-210`); `ReleaseGroup.tsx:26` passes `location.origin`. Four gaps remain on main:

- The reason reads the port off the origin (`release-hold-person.ts:123`). A tailnet origin has no port, so the reason prints the literal `http://localhost:<port>`, and it names no SSH tunnel.
- `releaseTodoEntries` (`packages/domain/src/rules/release-card.ts:242-257`) reads no origin, so on a remote board the to-do list marks the approval `blocks: true` while its button is disabled.
- The settings view has a third wording, keyed on `location.hostname` (`packages/domain/src/rules/passkey-settings.ts:39-46`), and `originNotice` (`packages/board/src/app/lib/passkey.ts:13-14`) repeats it with no caller outside its test.
- `POST /api/passkey/challenge` issues a challenge with `rpId: 'localhost'` to an admitted remote origin (`passkey.ts:202-203`). The browser then fails `navigator.credentials.get` (`packages/board/src/app/lib/passkey.ts:56`) before any request reaches the board, which is how the 2026-11-27 approvals left no log.

## Design

### Approach

- **One reason, one rule.** `passkeyOriginReason(origin, port)` takes the board's port from the payload rather than from the origin, and names both routes: `http://localhost:<port>` on the board's machine, or `ssh -L <port>:localhost:<port> <machine>`. `releaseStatusLine`, `releaseHoldButton`, `releaseTodoEntries` and `passkeySettings` all read it, and `originNotice` goes.
- **The to-do list agrees with the button.** `releaseTodoEntries` takes the origin; off `localhost` an entry reads `blocks: false` with the origin reason.
- **The server names the refusal.** `POST /api/passkey/challenge`, `/api/passkey/register` and `/api/release-approve` refuse `origin-not-local` with the same reason where the request's `Origin` is not `http://localhost:<port>`, before a challenge is issued or spent. `refusalWording` gives the words.
- **Controls stay visible.** Every control keeps its place, disabled with the reason as its title, never hidden.

### Open Questions

- [x] `[question-tailnet-registration]` May a registration happen over the tailnet at all? **Answer:** yes, behind an enrolment code. `POST /api/passkey/enrol` issues a single-use code valid 120 s (`CHALLENGE_TTL_MS`) for one declared origin, and a registration there without a valid code refuses `enrolment-refused`. **Reason:** WebAuthn binds `navigator.credentials.create` to the page's own origin, so a tailnet credential can only be made on the tailnet page. Measured on zio 2026-11-29 behind `tailscale serve --https=7791`: every tailnet request reaches the board from `remoteAddress` 127.0.0.1, and a client's `Origin` and `Host` pass through unchanged, so curl forges both. `tailscale serve` adds `x-forwarded-for`, `x-forwarded-host`, `x-forwarded-proto` and four `tailscale-*` headers. The enrol route therefore requires `Origin` `http://localhost:<port>`, `Host` `localhost:<port>` and no forwarding header, and `remoteAddress` decides nothing. A proxy that adds no forwarding header, such as a raw TCP forward, defeats this check.
- [x] `[question-second-machine]` What does a second machine's board do? **Answer:** each board holds its own credentials in its own `.plot/state/passkey.json`, one per origin it serves, and nothing syncs them. **Reason:** a credential's RP id is the host that served its page, so a credential from one board's origin fails the origin and RP-id checks on every other board; a board with no credential for an origin answers `passkey-unregistered` there.
- [x] `[question-https-only]` Which origins may carry an RP id? **Answer:** only `https://` origins that `PLOT_BOARD_ORIGINS` declares, whose host is a name, with the RP id equal to that host (`passkeySiteOf`, `rules/passkey-origin.ts`). An IP address, a bracketed IPv6 host or an `http://` origin keeps the `localhost` limit and answers `origin-not-local`. **Reason:** WebAuthn needs a secure context off `localhost` and refuses an IP address as an RP id.
- [x] `[question-store-shape]` The store holds one credential. **Answer:** a map keyed by RP id under `PASSKEY_VERSION` 2 (`{v: 2, credentials: {<rpId>: credential}}`), and a version-1 file reads as the `localhost` entry, never as no store. **Reason:** a person who registered on wave 1 keeps their credential with no re-registration; the verifier takes the expected origin and RP id from the credential's own entry and refuses `origin` on a mismatch.

## Slices

### The limit at the button

- `bug/the-approve-button-names-its-origin` — `passkeyOriginReason` takes the board's port and names the local board and an SSH tunnel; the release row, the hold button, the to-do list and the settings view read it; the passkey routes refuse `origin-not-local` before a challenge <!-- builds: passkeyOriginReason with the board's port, the origin-not-local refusal --> <!-- tests: https://zio.taile33394.ts.net with port 4173 disables Approve release and Hold merges with a reason naming http://localhost:4173 and ssh -L 4173:localhost:4173; http://localhost:4173 keeps today's answers; releaseTodoEntries off localhost reads blocks false with the reason; passkeySettings off localhost gives the same reason; POST /api/passkey/challenge with Origin https://zio.taile33394.ts.net answers origin-not-local and issues no challenge; /api/release-approve with that Origin spends no challenge and merges nothing; one browser test on a non-localhost origin shows the disabled Approve release with its reason as the title --> → #3776

### A passkey per origin

- `feature/a-tailnet-board-registers-its-own-passkey` — decide `[question-tailnet-registration]`, `[question-second-machine]`, `[question-https-only]` and `[question-store-shape]`, record the decision in this plan, and either build the per-origin RP id with the enrolment code or, where the security reading says no, document the local route in `skills/plot-board/README.md` <!-- waits: bug/the-approve-button-names-its-origin --> <!-- builds: the decision on a per-origin passkey --> <!-- tests: where built, a credential registered for https://zio.taile33394.ts.net verifies there and refuses on http://localhost:<port>; a registration on the tailnet origin without a valid enrolment code refuses; an enrolment code is single-use and expires after 120 s; an http:// declared origin keeps the localhost limit; an old-version store reads as the localhost entry; where documented, the README names both local routes --> → #3777

## Notes

Created on 2026-11-29 from issue #3750, for the sprint fleet-runs-safely-alone.
