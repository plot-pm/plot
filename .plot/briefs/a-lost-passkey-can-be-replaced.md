## Implementation brief — the-board-refuses-what-it-cannot-prove (slice: Replace a lost passkey)

- **Plan (canonical):** docs/plans/2026-12-20-the-board-refuses-what-it-cannot-prove.md on main
- **Approved:** 2026-12-20, jwloka, plan-PR #4343 merged
- **Branch:** `bug/a-lost-passkey-can-be-replaced` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** PR review (plan's `Review: pr`)

This slice is first in heading order, so nothing waits on another slice. `bug/the-session-routes-refuse-stale-settings` follows it after this one merges; it holds the session routes (`idea`, `story`, `interrogate`, `implement`) and none of the passkey files.

### What to build

On 2026-12-19 `.plot/state/passkey.json` held a credential for `zio.taile33394.ts.net` that no browser held any more (#4305). Settings on that origin offered only **Replace**. Replace needs an assertion from the old credential (`assertWith(challenge({ action: 'passkey-replace' }))` in `packages/board/src/app/lib/passkey-client.ts`, `registerPasskey`), so it opened the browser's "no passkeys saved" dialog and could not complete. The only way out was a hand edit of the credential store. Your fix is right when that hand edit is never needed.

Two changes:

1. **Replace on a declared origin accepts the enrolment code.** `handlePasskeyRegister` (`packages/board/src/server/passkey.ts`) already consumes an `enrolment` code for every non-`localhost` site before it stores anything (the `site.rpId !== RP_ID` block). It then calls `store.register`; where a credential exists that answers `exists`, and the route demands an assertion (`optionalProof`) and answers 409 `passkey-exists` without one. A code that was already spent and verified is the proof the plan accepts. Where `site.rpId !== RP_ID` and `register` answers `exists`, call `store.replace` after the code consumed, with no assertion required. Where an assertion is present, keep verifying it as today. On `http://localhost:<port>` nothing changes: no code exists there, and Replace still needs the assertion. The client (`registerPasskey`) must not call `assertWith` for a declared origin where the person holds a code: today `held.registered` forces an assertion and that is the step that fails. Decide that in the domain, not in the component: `passkeySettings` (`packages/domain/src/rules/passkey-settings.ts`) already owns `code`, `action` and `enrol`; add the property that says "Replace on this origin takes the code, not an assertion" and let `SettingsView.tsx` and `registerPasskey` read it. The repo rule applies: a view state that cannot be asserted without a browser is a domain property that has not been extracted yet.

2. **Remove on localhost, one per declared origin.** The port (`packages/domain/src/ports/passkey.ts`, `Passkey`) has `read`, `register`, `replace` and `verify` and no `remove`. Add `remove(rpId)` to the port and implement it in `packages/domain/src/adapters/passkey/passkey-file.ts`, keeping every other relying party id, as `replace` does. Add a route, `POST /api/passkey/remove` with `{ origin }`, allow-listed in the route table of `packages/board/src/server/index.ts` beside `/api/passkey/enrol` and in `packages/board/test/write-gate.test.ts` (that table asserts every passkey route answers only the board's own machine). The route answers only where `enrolmentFromLocal(req.headers, port)` holds, the same proof `/api/passkey/enrol` takes: `Origin` and `Host` are `localhost:<port>` and no forwarding header exists. It removes only the credential of the named declared origin (`passkeySiteOf`, refusing `localhost` itself and an origin that is not declared, as `handlePasskeyEnrol` does). `GET /api/passkey` today reports the credential of the asked origin only; the localhost settings need to know which declared origins hold one, so extend its answer with the origins that have a credential and let `passkeySettings` derive one Remove control per such origin, enabled on `http://localhost:<port>` and disabled with the reason on every other origin, the way `enrol` is.

### Decisions the plan settles — do not re-derive them

- **The enrolment code is the proof, not a new secret.** It is issued only to `http://localhost:<port>` on the board's machine with no proxy between (`enrolmentFromLocal`), is single-use, and lives 120 s. A person who can issue one is a person at the machine, who could edit `.plot/state/passkey.json` by hand today. The fix grants nothing a hand edit does not already grant, which is why an assertion from a credential the browser lost is the wrong proof.
- **Replace without a valid code still refuses.** `consume(code, enrolmentBinding(origin))` runs before any store call and answers 403 `enrolment-refused`; keep that order. A code bound to origin A does not replace origin B's credential: the binding string is `passkey-enrol:<origin>`.
- **Remove deletes the named origin's credential and no other.** The localhost credential and the other declared origins' credentials stay. A test names two stored credentials and removes one.
- **No second route for Replace.** The existing register route takes the code; do not add a `/replace` route.
- **Carried rules:** absent is not false (a store that does not read answers 500, never "no credential"); read the exit code and the status, not whether the body is empty; a disabled control carries the missing criterion as its reason and never disappears (the board shows no hidden UI).

### Done when

The plan's `## Slices` entry for this branch is the specification: with a credential stored for a declared origin and no browser holding it, a person issues an enrolment code on localhost and replaces the credential from that origin, with no file edit.

Assertions that exist because a naive implementation would pass without them:

- **Replace by code on a stored credential.** The test stores a credential for a declared origin, issues a code, and registers from that origin with the code and no assertion. A naive change that skips the 409 only for a missing assertion, with no code check, passes a test with a valid code and fails nothing. So the next assertion matters:
- **Replace without a valid code refuses** (no code, a wrong code, a spent code, a code bound to another origin): each answers 403 `enrolment-refused` and the stored credential is unchanged. Fails first on a version that drops the assertion requirement without gating on the code.
- **Replace on `http://localhost:<port>` still needs the assertion** and answers 409 `passkey-exists` without one.
- **Remove deletes only the named origin's credential**, leaves the `localhost` entry and the other origins' entries, refuses a request from a declared origin (`enrolmentFromLocal` false) and refuses a non-declared origin and `localhost`.
- **The settings property** (domain unit test): on localhost Remove is enabled per origin that holds a credential; on a declared origin it is disabled with the reason; with no credential for an origin, no Remove for it. One browser test proves the button shows and removes; keep the decision in the domain.

Plus the repo gates. Add a changeset for `@plot-pm/board` (description first, `bumps:` block last, as `CLAUDE.md` Versioning shows) and `./scripts/check-changeset-packages.sh`. Run the local checks command before each push and run what it prints: `node skills/plot/scripts/board/plot-local-checks.mjs`. The suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Do not run `pnpm run test:e2e` locally. Add a new `Passkey` port method only with its adapter in the same change and its existing tests updated. The slice touches no `.sh` file; `scripts/check-shell-lines.sh` does not apply unless that changes.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves). It records `→ #<number>` in the plan; never edit the plan by hand and never run `gh pr create`. Push the first real commit as soon as it exists. Create `bug/a-lost-passkey-can-be-replaced` from `origin/main` yourself and push it; this brief claimed nothing.

### Scope guard

This branch owns `packages/board/src/server/passkey.ts`, the passkey routes in `packages/board/src/server/index.ts`, `packages/domain/src/ports/passkey.ts`, `packages/domain/src/adapters/passkey/`, `packages/domain/src/rules/passkey-settings.ts`, `packages/board/src/app/components/SettingsView.tsx`, `packages/board/src/app/lib/passkey-client.ts` and their tests. The other slice of this plan, `bug/the-session-routes-refuse-stale-settings`, owns the four session route handlers and the agent-session property; its route-table lines in `index.ts` are the nearest collision, so keep your `index.ts` edit to the passkey block. If you find something the plan did not anticipate, report it rather than improvising outside scope. One such finding is already known and out of scope: `handlePasskeyRegister` spends the enrolment code before it validates `credentialId` and `publicKey`, so a malformed body wastes a code.
