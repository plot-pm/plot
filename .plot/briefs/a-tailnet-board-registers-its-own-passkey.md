## Implementation brief — a-remote-board-names-its-passkey-limit (wave 2: A passkey per origin)

- **Plan (canonical):** docs/plans/2026-11-29-a-remote-board-names-its-passkey-limit.md on main
- **Approved:** 2026-11-29, jwloka, plan-PR #3774 merged
- **Branch:** `feature/a-tailnet-board-registers-its-own-passkey` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** PR review (plan's `Review: pr`)

This branch waited on `bug/the-approve-button-names-its-origin`. That branch merged as #3776 on 2026-11-29 12:41 UTC. Read its result on `main` before you start: `passkeyOriginReason(origin, port)` (`packages/domain/src/rules/release-hold-person.ts:121`) and `refusedOffLocal` (`packages/board/src/server/passkey.ts:~147`) exist now. Nothing waits on this branch.

### What to build

On 2026-11-27 the operator approved release PR 3719 twice on zio's board through `https://zio.taile33394.ts.net`. Neither approval reached the board. The relying party id is the constant `RP_ID = 'localhost'` (`packages/board/src/server/passkey.ts:17`) and `verifyBound` pins the origin to `http://localhost:${opts.port}`. A browser refuses `navigator.credentials.get` for `localhost` on another origin before any request leaves the page, so the board logged nothing. Wave 1 made the board say so. This wave decides whether a tailnet origin may hold a passkey of its own, and builds it or documents why not.

The branch has two outputs, in this order:

1. **The decision.** Answer the four open questions in the plan's `### Open Questions`, and record each answer in the plan (replace the `[ ]` item with the answer and its reason). The plan's recommendations are the default: each is argued, and the plan was approved with them.
2. **Either the build or the README.** Where the decision is yes, build the per-origin RP id with the enrolment code. Where the security reading says no, write nothing but the plan record and a section in `skills/plot-board/README.md` that names both local routes (`http://localhost:<port>` on the board's machine, and `ssh -L <port>:localhost:<port> <machine>`). The README has no passkey text today (`grep -in passkey skills/plot-board/README.md` returns nothing).

### Decisions the plan settles — do not re-derive them

**A credential for the tailnet origin cannot be made on `localhost`.** WebAuthn binds `navigator.credentials.create` to the page's own origin. So "register only from `localhost`" cannot hold. The recommended answer is an **enrolment code**: single use, valid 120 s, issued only by a `localhost` route or by `plot-ask.mjs`. The act of enrolment stays on the board's machine, and a device on the tailnet cannot register first. Reuse `CHALLENGE_TTL_MS` and the single-use shape of `passkey-challenges.ts`; do not write a second expiry mechanism.

**One store per board, one credential per origin.** Each board keeps its credentials in its own `.plot/state/`. A credential registered on one board never verifies on another. A board with no credential for an origin shows `APPROVE_REGISTER_FIRST` there. Do not build credential sync between machines.

**Only `https://` origins that `PLOT_BOARD_ORIGINS` declares may carry an RP id**, and the RP id equals the origin's host. An IP address or an `http://` origin keeps the `localhost` limit and its wave-1 refusal. WebAuthn requires a secure context outside `localhost`, so `http://` cannot work and a rule that pretends otherwise only moves the failure to the browser.

**The store becomes a map keyed by RP id, under a new `PASSKEY_VERSION`.** Today `PasskeyRecordSchema` (`packages/domain/src/entities/passkey.ts:16`) is one `.strict()` record with `v: z.literal(PASSKEY_VERSION)`. An old-version file reads as the `localhost` entry; it is never discarded, because a person already registered with it. `decodePasskeyRecord` returns `null` for another version today, and **`null` means "unregistered"**. A migration that returns `null` for a v1 file silently unregisters the operator. Test it: a v1 file on disk, the new reader, expect the `localhost` credential.

### Rules carried over — do not break them

- **The origin check must name the origin.** `refusedOffLocal` passes a request with no `Origin` header, which is right for `curl` and tests. The enrolment-code issuing route must NOT inherit that. Require the request's `Origin` to be `http://localhost:<port>` exactly, or refuse. Do not decide "local" from `req.socket.remoteAddress`: a reverse proxy such as `tailscale serve` reaches the board from `127.0.0.1`, so every tailnet request would read as local. The plan author has not verified how zio's proxy sets `Host` and `Origin`; measure it on a running board before you rely on either, and write the measurement in the commit message.
- **The verifier pins the origin per request, not once.** `verifyBound` passes `origin: http://localhost:${port}` and `rpId: RP_ID` today. With several origins, take both from the credential's own entry, and refuse where the request's `Origin` and the credential's RP id disagree. A credential for `https://zio…` must refuse on `http://localhost:<port>`, and the reverse. That is the plan's test, and a naive map lookup passes it only by accident.
- **Absent is not false.** A board with no credential for an origin answers `passkey-unregistered`, never `passkey-refused`.
- **The controller gate is unchanged.** `release-approve` over `plot-ask.mjs` still refuses `person-unproven` for every caller. The enrolment code does not make a command-line approval possible; it only lets a registration happen.
- **Declared duplication, none here.** If you add a rule to the domain, a controller calls the domain and the adapter owns the file (`passkey-file.ts`). No `spawn` in a controller.

### Done when

The plan's `### A passkey per origin` `<!-- tests: -->` list is the specification. Where built:

- A credential registered for `https://zio.taile33394.ts.net` verifies there and refuses on `http://localhost:<port>`. It catches a verifier that still pins `localhost`.
- A registration on the tailnet origin with no valid enrolment code refuses. It catches a code check that runs after the store write.
- An enrolment code is single use and expires after 120 s. Test with the injected clock (`deps.now`), not with a sleep.
- An `http://` declared origin keeps the `localhost` limit. It catches a rule that reads "declared" as "allowed".
- An old-version store reads as the `localhost` entry.

Where documented instead: the README names both local routes, and the plan records which question's answer made building unsafe.

Either way, the plan's four open questions each end with a recorded answer. A plan that still lists `[ ]` items at merge has not decided anything.

Plus the repo gates. Add a changeset (`'plot': patch` or `'@plot-pm/board'`, description first and the `bumps:` block last, and a `plan:` line in that block). Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in `CI suites` run in CI, and a failure there comes back as a correction. Run no full suite and no `test:e2e`. Where the slice touches a `.sh` file, `scripts/check-shell-lines.sh` refuses growth: remove shell elsewhere in the same change, or write the rule in the domain and ask it through a bundle. Do not commit a board bundle (`scripts/check-no-bundle-diff.sh`).

New functions are arrows. Each TSDoc block states what the export does, and the reasoning goes in the commit message.

### Bookkeeping

Open the PR with `../plot/scripts/plot-open-pr.sh` (add `--draft` while the work moves), never `gh pr create`. Append `→ #<number>` to this branch's line in the plan's `## Slices` section. Push the first real commit as soon as it exists. This branch changes no `State:` line, so the state gate does not apply; edit only the `## Open Questions` items and the `## Slices` line.

### Scope guard

This branch owns: `packages/board/src/server/passkey.ts`, `passkey-challenges.ts`, `packages/board/src/app/lib/passkey*.ts`, `packages/domain/src/entities/passkey.ts`, `ports/passkey.ts`, `adapters/passkey/`, `rules/passkey-verdict.ts`, `rules/passkey-settings.ts`, their tests, `skills/plot-board/README.md`, and this plan's file.

`bug/the-approve-button-names-its-origin` (#3776) is merged, so no sibling branch holds these files from this plan. Before you edit a file outside the list, check `git log origin/main -5 -- <file>` and the open PRs for it. If you find something the plan did not anticipate, report it rather than improvising outside scope. If the security reading says no and the answer differs from a plan recommendation, say so in the PR description and stop at the README: a person decides whether to rebuild.
