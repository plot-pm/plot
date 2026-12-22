# A lost localhost passkey can be replaced

> A person removes the localhost passkey with a board-free command, so a lost key no longer needs a hand edit of the credential store (#4389).

## Status

- **State:** Approved
- **Type:** bug
- **Sprint:** path-to-release
- **Issue:** #4389
- **Review:** pr
- **Impl:** own branches
- **Shape:** I — one command beside an existing store operation; nobody special
- **Approved:** 2026-12-22, Jan Wloka, plan-PR #4390 merged

## Changelog

- `plot-ask.mjs passkey-remove` removes the localhost passkey, so a person replaces a lost one with no hand edit of `.plot/state/passkey.json`. The localhost Settings page names the command.

<!-- Board impact: the Settings view gains one line of wording; no plan format, template or docs/plans layout change. -->

## Motivation

Replace on `http://localhost:<port>` first asks the registered credential for an assertion. Where no browser on the machine holds that credential, macOS shows "You don't have any passwords or passkeys saved for this website", and the replacement cannot complete. Release approval refuses for the same reason. Measured 2026-12-19 and 2026-12-21: each time the one way out was to move `.plot/state/passkey.json` to the Trash by hand.

#4346 fixed the same case for a declared origin: an enrolment code from localhost replaces its credential, and localhost removes it (`POST /api/passkey/remove`). That route refuses `localhost` itself as `remove-origin` (`packages/board/src/server/passkey.ts`, `handlePasskeyRemove`).

## Design

### Approach

`[decision-terminal-command]` — decided by jwloka, 2026-12-21: the localhost credential is removed by a board-free command, never by an HTTP route. Every process on the machine reaches the board's write routes, and the passkey is the one check that a person is present. A process that can run the command can already write `.plot/state/passkey.json`, so the command grants nothing that file access does not grant.

- `node skills/plot/scripts/board/plot-ask.mjs passkey-remove` removes the stored credential for the relying party `localhost` through the credential store's existing `remove(rpId)`. It refuses `unattended` under `PLOT_UNATTENDED=1` before it reads anything, answers `absent` with exit 0 where no localhost credential is stored, and `unaskable` where the store does not read or write. It leaves no receipt and writes a `person` run-log line `passkey-remove: localhost` on success, as the other person acts do.
- Declared origins keep their route: the command removes only `localhost`. `POST /api/passkey/remove` keeps refusing `localhost`.
- The localhost Settings view names the command under Replace, from the domain's `passkeySettings`, so a person who meets the macOS sheet finds the way out on the page.
- `skills/plot-board/SKILL.md` § Release approval states the command.

### Kept behaviour

- Replace on localhost with the held credential: assertion first, then registration — `registerPasskey`, `packages/board/src/app/lib/passkey-client.ts`; `optionalProof` with `passkey-replace`, `packages/board/src/server/passkey.ts`
- Declared-origin replacement by enrolment code and removal from localhost — `handlePasskeyRegister`, `handlePasskeyRemove`, `packages/board/src/server/passkey.ts` (#4346)
- `POST /api/passkey/remove` refuses `localhost` as `remove-origin`
- Release approval needs a verified assertion and refuses `person-unproven` — `POST /api/release-approve`
- The Settings wording and controls come from `passkeySettings`, `packages/domain/src/rules/passkey-settings.ts`
- The `person` run-log lines of the six person acts — `encodePersonOutcome`, `packages/domain/src/rules/person-outcome.ts`

### Open Questions

- [x] `[question-proof-route]` How does a person prove presence without the old key? — `[decision-terminal-command]`.

## Slices

### Remove the localhost passkey

- `bug/a-lost-localhost-passkey-can-be-replaced` — `plot-ask.mjs passkey-remove` removes the localhost credential and refuses `unattended`; the localhost Settings view names the command; the plot-board skill states it (#4389) <!-- builds: plot-ask passkey-remove command --> <!-- tests: fails first. With a stored localhost credential and a declared-origin credential, the command removes only the localhost one; under PLOT_UNATTENDED=1 it refuses and the store is unchanged; with no localhost credential it answers absent and exits 0; passkeySettings on localhost names the command -->

## Notes

- 2026-12-21: drafted from #4389 after jwloka chose the terminal-command route over a code printed to the board log and over documentation only.
