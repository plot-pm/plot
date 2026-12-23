## Implementation brief — a-lost-localhost-passkey-can-be-replaced (slice: Remove the localhost passkey)

- **Plan (canonical):** `docs/plans/2026-12-21-a-lost-localhost-passkey-can-be-replaced.md` on main
- **Approved:** 2026-12-22, Jan Wloka, plan-PR #4390 merged
- **Branch:** `bug/a-lost-localhost-passkey-can-be-replaced` (base: `main`)
- **Ends as:** one PR to main
- **Review of the code:** the `plot/review` status and a person; the worker never merges

One slice, no waits. It shares files with two other W52 branches in flight (see Scope guard); rebase on main before you push if either has merged.

### What to build

**The failure.** On `http://localhost:<port>`, Replace first asks the registered credential for an assertion (`registerPasskey`, `packages/board/src/app/lib/passkey-client.ts:89`; `optionalProof(..., { action: 'passkey-replace' })`, `packages/board/src/server/passkey.ts:369`). Where no browser on the machine holds that credential, macOS shows "You don't have any passwords or passkeys saved for this website" and the replacement cannot complete. Release approval refuses for the same reason. On 2026-12-19 and 2026-12-21 the only way out was to move `.plot/state/passkey.json` to the Trash by hand. `POST /api/passkey/remove` does not help: it refuses `localhost` as `remove-origin` (`passkey.ts:410-413`).

**The fix**, in four parts. The plan is canonical; this is the same work in implementer's terms:

1. **A new `plot-ask.mjs` verb, `passkey-remove`.** Add a branch to `run` in `packages/board/src/server/entry/main.ts` beside `release-finish` and `pr-hold` (`main.ts:404-440`). The order is fixed:
   1. Check `PLOT_UNATTENDED === '1'` first, and refuse `unattended` before `contextFrom` or any store read.
   2. Refuse any extra argument as a usage error (exit 2).
   3. Resolve `opts` through `contextFrom(here)`.
   4. Call `passkeyFile(opts.repoRoot).remove(LOCAL_RP_ID)`. `LOCAL_RP_ID` is in `packages/domain/src/entities/passkey.ts:10`, and `RP_ID` re-exports it in `passkey.ts:22`. The adapter is in `packages/domain/src/adapters/passkey/passkey-file.ts:98-109`.
   5. Map the `PortResult<PasskeyRemoved>`: `removed` exits 0, `absent` exits 0, and `failed` is `unaskable`.

   Print one JSON line on stdout, as `pr-hold` does. Put diagnostics on stderr. Add the verb to the header comment (`main.ts:35-48`), to the usage string (`main.ts:516`) and to the `plot-ask.mjs` row in `skills/plot/scripts/README.md:70`.
2. **A Settings hint, decided in the domain.** `passkeySettings` (`packages/domain/src/rules/passkey-settings.ts`) has no field that can carry it today. `PasskeySettings` holds `line`, `action`, `credential`, `marker`, `notice`, `code`, `enrol`, `replaceProof` and `remove`. Add one field, for example `lostKey: string | null`. Set it to a sentence that names `node skills/plot/scripts/board/plot-ask.mjs passkey-remove` only where `action === 'Replace'` and `replaceProof === 'assertion'`, which is the localhost case. Set it to `null` everywhere else: pending, away, unregistered and a declared origin. `SettingsView.tsx` renders the field under the Replace control with a `data-testid`. The component decides nothing.
3. **`skills/plot-board/SKILL.md` § Release approval (line 214)** states the command, what it removes (the `localhost` credential only), and that the next Register on localhost then needs no proof.
4. **A changeset** (see Done when).

### Settled decisions — do not re-derive them

**A terminal command, not an HTTP route (`[decision-terminal-command]`).** The obvious alternative is to let `POST /api/passkey/remove` accept `localhost`, perhaps behind `enrolmentFromLocal`. That fails because every process on the machine reaches the board's write routes. A loopback-only origin check is therefore no proof that a person is present, and the passkey is the one check that is. A route that deletes the localhost credential with no assertion would let any local process reset the person's proof. The command grants nothing new, because a process that can run it can already write `.plot/state/passkey.json`. jwloka also rejected two other options: a code printed to the board log, and documentation only (plan Notes, 2026-12-21).

**`POST /api/passkey/remove` keeps refusing `localhost`.** Do not widen `handlePasskeyRemove`. Its `remove-origin` refusal for `site.rpId === RP_ID` (`passkey.ts:411`) is a kept behaviour. A test that hits the route with `origin: http://localhost:<port>` still answers 400 `remove-origin`.

**The command removes `localhost` and nothing else.** It takes no origin argument. Declared origins keep their board route (#4346). Do not add `--origin`: that would duplicate a route that already exists and widen what a shell call can delete.

**Reuse `Passkey.remove(rpId)` and add no store operation.** The port already answers `removed` / `absent` / `failed` and keeps every other relying party's entry (`ports/passkey.ts:66-73`). It also reads a first-format file as its `localhost` entry and rewrites it in the current format. Do not read the file and filter it yourself.

**Refuse `unattended` before anything is read.** This follows `release-finish` (`main.ts:404-411`), which refuses before `contextFrom`. Do not route the refusal through a workflow that reads first. Under `PLOT_UNATTENDED=1` the store must stay byte-identical, including a store that does not parse.

**Absent is not failed, and absent exits 0.** `remove` answers `absent` where no file exists or no `localhost` key is stored. It answers `failed` where the file exists and does not parse (`passkey-file.ts:104`, which leaves the file as it is) or where the write breaks. Map `failed` to `unaskable` with a non-zero exit, never to `absent`. A corrupt store that reads as "nothing to remove" would tell the person the way is clear while Replace still fails. A caller reads the exit code and the JSON word, not the emptiness of stdout.

**Exit codes and the output shape.** The plan fixes only `absent` → 0. Follow the `pr-hold` convention (`main.ts:62-66`): 0 for `removed` and `absent`, 1 for a refusal (`unattended`, `unaskable`), 2 for a usage error. Print one JSON line, for example `{"ok":true,"rpId":"localhost","outcome":"removed"}`. State the chosen codes in the README row.

**No receipt.** The command writes no `State:` line and no action receipt. It is not a controller-gated action, so do not add it to `ControllerAction` or `API_ROUTES` in `rules/controller-gate.ts`.

**The `person` run-log line: write none, and report the gap.** The plan says the command "writes a `person` run-log line `passkey-remove: localhost` on success, as the other person acts do". That does not match the code. On 2026-12-18 commit `36bc96618` ("cut the board's readings of the autonomous rules") removed every `appendPersonLine` call from `entry/main.ts`. `entry/person-line.ts:14` now says "No implementation of it is part of this repository", and nothing under `packages/*/src` calls `appendPersonLine`. In this repository, `merge`, `pr-hold` and `pr-hold-lift` write no person line. "As the other person acts do" therefore means no line here. Do not build a sink. Do not add `passkey-remove` to `PersonActSchema` in `rules/person-outcome.ts` unless a caller in this repository writes it. Name the gap in the PR body. The plan's Kept behaviour bullet says "the six person acts", but the enum holds twelve. Report that too.

**The security invariant: only a person approves a release, with a user-verified passkey on the passkey's own origin.** The following refusals keep that true after this change:

- `plot-ask.mjs passkey-remove` refuses `unattended` under `PLOT_UNATTENDED=1` before it reads anything, so no dispatched worker or unattended agent removes the credential.
- `POST /api/passkey/remove` refuses `localhost` (`remove-origin`), and no other HTTP route deletes the localhost credential. A process that reaches the board over HTTP cannot remove it.
- `POST /api/passkey/register` on localhost with a stored credential answers 409 `passkey-exists` without an assertion from that credential (`passkey.ts:370-374`). This does not change.
- `POST /api/release-approve` still needs a verified, user-verified assertion bound to `(pr, sha)`, and refuses `person-unproven`, `passkey-unregistered`, `passkey-refused` and `challenge-expired`. `plot-ask.mjs release-approve` carries no assertion and always refuses `person-unproven`.
- **The deny entry is this branch's (plan amended 2026-12-22).** Add `'*plot-ask.mjs passkey-remove'` to `AGENT_SCRIPT_DENY_CALLS` (`packages/domain/src/rules/adoption.ts:864-871`), beside `pr-hold` and `release-approve`, and test that an adoption's settings file denies the call with and without arguments. The `PLOT_UNATTENDED=1` refusal alone does not stop an attended agent session under a broad allow rule. `bug/the-deny-rules-match-a-script-call` rewrites the form of that list: where it has merged when you rebase, add the entry in its new form; where it has not, add it in today's form and leave the merge to whichever branch lands second.
- **The registration window is answered in the output (plan amended 2026-12-22).** After a removal, the first `POST /api/passkey/register` from localhost wins with no proof (`passkey.ts:336-367`), as on a fresh install. The `removed` JSON line carries a `next` field that names the Settings page and says to register a new passkey at once, and `skills/plot-board/SKILL.md` says the same. Do not change registration on this branch.
- **Every answer names the store path it read (plan amended 2026-12-22).** The command resolves the store from `PLOT_REPO_ROOT ?? cwd`, so a run from another checkout than the board's answers `absent` while the board's credential stays. Put the path in every JSON line. Do not add a lookup of the board's root.

### Done when

The plan has no `Done when` section. Its specification is the slice's `tests:` annotation, and those four assertions are the specification. Write each test first and watch it fail.

- **With a stored `localhost` credential and a declared-origin credential (for example `zio.example.net`), the command removes only the `localhost` one.** A naive implementation that writes `{ v, credentials: {} }`, or trashes the file, passes "the localhost key is gone". This assertion catches it: the declared-origin entry must survive byte-for-byte. Drive `run(['passkey-remove'], here, write)` from `entry/main.ts` with `PLOT_REPO_ROOT` set to a `mkdtempSync` directory, as `packages/board/test/unit/ask-release-finish.test.ts` does. Remove that directory by the exact name `mkdtempSync` returned.
- **Under `PLOT_UNATTENDED=1` it refuses and the store is unchanged.** This catches a refusal placed after the read or after `remove`. Compare the file bytes and the mtime before and after. Also run the case against a store that does not parse, so that the test proves no read happened.
- **With no `localhost` credential it answers `absent` and exits 0.** Cover both no file and a file that holds only a declared origin. Add the case a naive mapping gets wrong: a file that does not parse answers `unaskable` with a non-zero exit and stays unchanged. This catches `failed` folded into `absent`.
- **`passkeySettings` on localhost names the command.** Assert the new field in `packages/domain/test/passkey-settings.test.ts`. On `http://localhost:<port>` with `registered: true`, it contains `plot-ask.mjs passkey-remove`. It is `null` on a declared origin with `registered: true`, on `registered: false`, while pending (`held === null`), and on an away origin. This catches a hint that shows on the declared origin, where the command cannot help, because there Replace takes an enrolment code. Add one board-side assertion that `SettingsView` renders the field's text under the `data-testid`. The CLAUDE.md layering rule says a rendered state is a domain property, and one test still has to prove it shows.
- **Kept behaviour:** the existing `POST /api/passkey/remove` tests still refuse `localhost` as `remove-origin`. Do not edit them to pass.

Plus: no generated bundle in the PR diff (`scripts/check-no-bundle-diff.sh`). Run `pnpm build:board` only to try the bundle locally, then restore the generated paths. Add a changeset per CLAUDE.md Versioning, because shipped code changes. Use `'plot': patch`, put the description first, and end with the `<!-- plan: docs/plans/2026-12-21-a-lost-localhost-passkey-can-be-replaced.md\nbumps:\n  skills:\n    plot-board: patch\n-->` block last. Tests: run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. CI runs the CI suites. Do not run a full suite locally. `scripts/check-shell-lines.sh` refuses shell growth under `skills/`. This slice needs no shell, and any growth must be paid for in the same change.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh`, never with `gh pr create`. Never edit the plan by hand. Push the first real commit as soon as it exists. Name these items in the PR body: the stale README line 70 about a person line handed to a sink, which this branch may correct.

### Scope guard

**This branch owns:**

- `packages/board/src/server/entry/main.ts` (the `passkey-remove` branch, header comment and usage string only)
- `packages/domain/src/rules/passkey-settings.ts` and `packages/domain/test/passkey-settings.test.ts`
- `packages/board/src/app/components/SettingsView.tsx`
- one new test under `packages/board/test/unit/`
- `skills/plot-board/SKILL.md` § Release approval
- the `board/plot-ask.mjs` row in `skills/plot/scripts/README.md`
- one `.changeset/*.md`

**Files shared with other W52 branches:**

- **`packages/board/src/server/entry/main.ts`** — `bug/controllers-read-no-email` names `entry/main.ts:5` and the `board.ts` import chain into `plot-ask.mjs`. It moves `userEmail` to a `GitIdentity` port and may touch the imports at the top of `main.ts`. Keep your edit inside `run` and the comment, and add no import that pulls `trees-git` or `board.ts` further in. `passkeyFile` comes from `@plot-pm/domain/adapters`.
- **`packages/domain/src/rules/adoption.ts`** — this branch adds one entry to `AGENT_SCRIPT_DENY_CALLS` and nothing else there. `bug/the-deny-rules-match-a-script-call` rewrites that list and `bug/controllers-read-no-email` rewrites the `AGENT_GIT_RULES` literal; rebase before you push.
- **`CLAUDE.md` / `AGENTS.md`** — `CLAUDE.md:286` and the paragraph after it say `plot-ask.mjs` "runs five actions: `merge`, `release-approve`, `release-finish`, `pr-hold` and `pr-hold-lift`". Update the count and the list to include `passkey-remove` (plan amended 2026-12-22), then run `./scripts/check-agents-md.sh --write`. `bug/local-checks-read-the-definition-of-done` also edits `CLAUDE.md`; rebase before you push.
- **`skills/plot/scripts/README.md`** — `bug/local-checks-read-the-definition-of-done` also edits it, in a different row. Rebase before you push.

`bug/a-merged-release-reads-released` (release rules), `bug/a-blind-scan-names-its-error` (plan-walk) and `bug/approve-decides-on-the-booked-plan` (`transitions/plan.ts`, `entry/approve.ts`) share no file with this slice.

**Report, do not improvise:**

- The plan's Changelog line and README line 70 describe a person line handed to a sink. In this repository no such hand-off exists.
