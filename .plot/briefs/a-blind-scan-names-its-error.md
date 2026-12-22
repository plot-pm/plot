## Implementation brief — a-blind-scan-names-its-error (slice: Carry the words)

- **Plan (canonical):** `docs/plans/2026-12-21-a-blind-scan-names-its-error.md` on main
- **Approved:** 2026-12-22, Jan Wloka, plan-PR #4394 merged
- **Branch:** `bug/a-blind-scan-names-its-error` (base: `main`)
- **Ends as:** one PR to main
- **Review of the code:** the `plot/review` status and a person; the worker never merges

The plan has one slice. It waits on nothing in this repository; the merge waits on the slice line linking the board change in the extension outside this repository (see Bookkeeping).

### What to build

On 2026-12-21 the board on jyn showed "Fleet scan blind: the git host could not be reached, so no PR could be read." On the same machine `gh auth status` reported a valid login with the `repo` scope, and `gh api repos/plot-pm/plot/pulls/4316 -q .state` answered `closed`. The note named no command, exit code or error. The plan walk already holds the host connector's words in `refusalSaid` (`packages/domain/src/workflows/plan-walk-branches.ts:374`, set at :410 for a handed-in `unread` listing and at :437 for the walk's own `prList` refusal), and drops them: the stage result at :728 passes only `hostCause`, and only for `throttled`.

Carry those words, masked and cut, as one optional field `hostSaid` along four stops:

1. `BranchStageReadings.hostSaid?: string` (`plan-walk-branches.ts:224-248`), set in the `answered({...})` at :723-734 where `hostReach` is `failed` or `unasked`.
2. `walkValueOf` (`packages/domain/src/workflows/board-view.ts:108`) copies it with the same conditional spread `hostCause` uses.
3. `WalkValueSchema.branches` (`packages/domain/src/entities/view-readings.ts:115`) declares `hostSaid: z.string().optional().catch(undefined)`.
4. `PlanWalkHeader` (`packages/domain/src/workflows/plan-walk-assembly.ts:480-499`) gains `hostSaid?: string`, and `reportNotes` (`packages/domain/src/workflows/plan-walk-report.ts:148`) appends it as one line after the `failed` note, and on its own for `unasked`.

Add `maskSecrets` as a new domain rule and run the words through it before the cut. The plan's Approach steps 1–6 are the specification; read them before writing code.

### Settled decisions — do not re-derive them

**The field carries what the host connector said, not "the failed command".** The panel rejected the original headline because the words do not always name a command: the shell route gives bare stderr (`adapters/host/host-shell.ts:364`, `:420`), the GitHub connector gives `HTTP <status>: <message> (<label>)` (`github-api.ts:293`). Do not add a command or exit code to the adapters' `said` in this slice; that is a different change.

**All four stops, or the field never arrives.** A naive slice adds the field to `BranchStageReadings`, passes a `readBranchReadings` test, and stops. `walkValueOf` copies `branches` key by key (`board-view.ts:104-112`), and the default `z.object` strips an unknown key with no error, so the board's reading loses the field silently. The required round-trip test is what catches this.

**`.catch(undefined)` on the schema field, as `hostCause` has.** An older cached walk value has no field, and a malformed one must not fail the whole walk parse. The cached walk value and `walkValueOf` keep every field they carry today.

**Set only for `failed` and `unasked`.** `ok`, `partial`, `throttled` and `secondary` carry no `hostSaid`. Throttled and secondary already have their own notes and, for throttled, `hostCause`; widening `hostSaid` to them was not asked for. `unasked` is included because an auth refusal maps to `unasked` (`reachOfRefusal`, `plan-walk-branches.ts:263`, and `UNASKED_PATTERNS` at :59 matches `/token/i`, `/auth/i`, `/login/i`), and an auth failure in the board's process environment is the likeliest jyn cause.

**Absent is not `''`.** `hostSaid` is absent where `refusalSaid` is empty: the `offline || backend === 'none'` arm at :380-384 never sets it; an `unread` input with no `said` sets `''` (:410; the test at `plan-walk-branches.test.ts:856` reads that as `failed`); a null `lastRefusal()` sets `''` (:437). Decide presence from the masked, cut text: if it is empty after trimming, omit the key. Never write `hostSaid: ''` and never `hostSaid: undefined` as an explicit key — use the conditional spread.

**The text is: first line of `refusalSaid`, masked, then cut to 200 characters.** Mask before the cut. The rejected order (cut, then mask) leaves `https://user:secr` with no `@`, which no URL-credential pattern matches, so the secret leaks. A credential is a single-line thing, so masking the first line and then cutting is enough.

**`maskSecrets` is new; nothing exists to reuse.** The plan's open question settled this on `fd2ede20f`: the only `mask` in the domain is `maskCode` in `rules/plan-shape.ts`, which masks code spans. The name `hostSaid` already exists in `packages/board/src/server/entry/approve.ts:420`, `needs-design.ts:172` and as a script-port method in `packages/board/src/server/idea.ts:213`; those are unrelated helpers, not something to reuse or rename. Write `maskSecrets` as an `export const` arrow in a new file under `packages/domain/src/rules/` (the plan says "beside the summary rule", which names no file; `rules/pr-status.ts`, home of `bbThrottleCause`, is the nearest summary rule, and a new `rules/mask-secrets.ts` keeps it out of an unrelated file). TSDoc states what it masks and returns, nothing more.

**The mask's forms are exactly the plan's list, replaced with `***`:**
- GitHub tokens: `ghp_`, `gho_`, `ghu_`, `ghs_`, `ghr_`, `github_pat_`, each followed by token characters.
- Atlassian API tokens: `ATATT` followed by token characters. Added by the panel because Bitbucket is an in-process backend (`adapters/host/host-reads.ts:22`) and its refusals echo HTTP messages (`bitbucket-api.ts:243`).
- URL credentials: `https://<user>:<secret>@`, including `x-token-auth:<secret>@` (Bitbucket's form).
- The value after `Authorization:`, after `Bearer `, and after `token ` only in `Authorization: token <value>`.

**`token ` is matched only inside `Authorization: token <value>`.** The rejected alternative, a bare `token\s+\S+`, eats words from the two texts the GitHub connector itself writes for an auth refusal — `github-api.ts:271` (`GitHub refused the token from ${source} (HTTP 401: …)`, where `source` can be `gh auth token`) and `github-api.ts:308` (`… gh auth token --hostname <host> answered none; run gh auth login --hostname <host>`). Those are the very texts an `unasked` reach carries, so over-masking destroys the diagnosis this slice exists for.

**`Authorization:` masks the credential, not the scheme word.** A naive `/Authorization:\s*\S+/` replaces `token` or `Bearer` and leaves the secret that follows. `Authorization: token abc123` and `Authorization: Bearer abc123` must both lose `abc123`.

**The terminal report: existing note text is unchanged; the words are appended.** `HOST_NOTES` (`plan-walk-report.ts:118-139`) keeps every string. The `hostSaid` line follows the `failed` note the way `fetchError` follows the fetch note (`:150-155`, eight-space indent). `HOST_NOTES` has no `unasked` entry and the test at `plan-walk-report.test.ts:136` asserts `note('unasked')` is `''`; that must stay true where `hostSaid` is absent. Where `unasked` carries `hostSaid`, the line prints with no note before it — the plan says "after the `unasked` note", but no such note exists, and writing one is outside the plan (see drift). The `summary:` line (`reportFooter`, `:184-195`) gains no key.

**Kept behaviour that a fix here must not touch:** the reach words and `reachOfRefusal`; `hostCause` and its `throttled`-only condition at :728; a branch reading `unknown` rather than `open` under `throttled`, `secondary` or `failed` (`rules/branch-state.ts:327-333`), and `merged` by ancestry under `unasked` (`:378`); the `summary:` keys; every field `walkValueOf` carries today.

### Done when

The plan has no `## Done when` section; its Approach step 6 lists the tests, each of which must fail before the change. Those tests are the specification. The assertions a naive implementation would pass without:

- **`readBranchReadings` with a `failed`, an `unasked` and a `throttled` refusal carrying words → present, present, absent.** Catches setting the field for every non-`ok` reach. Use both inputs: a host whose `prList` fails with a `lastRefusal()` (the :437 path), and `prs: { kind: 'unread', said, reach }` (the :410 path). The `hostCause` test at `plan-walk-branches.test.ts:860-871` is the model.
- **The same with empty words → absent** (`'hostSaid' in value` is false, not merely `=== undefined`). Cover `unread` with no `said`, a null `lastRefusal()`, and `offline: true`. Catches `hostSaid: ''` and explicit `undefined` keys.
- **A `walkValueOf` round trip that keeps `hostSaid`, then `WalkValueSchema.parse`.** Catches the dropped copy in `board-view.ts` and the stripped schema key. `board-view.test.ts:273` is the model. Add a parse of a value with no `hostSaid` that succeeds.
- **`reportNotes` appends the line after the unchanged `failed` note**, prints it for `unasked` only when present, and `note('unasked')` stays `''` without it.
- **`maskSecrets`: one example per form**, including `x-token-auth:<secret>@`, an `ATATT…` token, `Authorization: token <v>` and `Authorization: Bearer <v>` (the secret gone, not the scheme word).
- **A URL credential that crosses character 200** in a `refusalSaid` leaves no part of the secret in `hostSaid`. Catches cut-then-mask.
- **The texts at `github-api.ts:271` and `:308` keep their words** through `maskSecrets` (no `***` in either). Catches a bare `token\s+\S+`.
- **Only the first line**: a multi-line `refusalSaid` yields its first line only.

Plus: no generated bundle in the PR diff (`scripts/check-no-bundle-diff.sh`); a changeset per CLAUDE.md Versioning, since shipped domain code changes (`'plot': patch`, description first, `bumps:` block last, optionally `plan: docs/plans/2026-12-21-a-blind-scan-names-its-error.md` inside the block). Tests: run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints; CI suites run in CI. List no full suite. `scripts/check-shell-lines.sh` refuses shell growth under `skills/`; this slice should add no shell, and any growth is paid in the same change. The domain's rules apply: arrow functions, factual TSDoc, reasoning in the commit message rather than in comments.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (never `gh pr create`). Never edit the plan by hand. Push the first real commit as soon as it exists.

The board's note that renders `host=failed` lives in the extension outside this repository. Its change has its own issue in that extension's tracker: it reads `branches.hostSaid`, fills `PlanWalkHeader.hostSaid` for the fleet scan's terminal report, and passes `prs.said` on `unread`, without which the field stays absent for that reach. The worker does not make that change and does not edit the plan. The person links that issue in the slice line before the slice merges; name this in the PR body as an open item for the person. Everywhere else in public text — PR title, PR body prose, commit messages, changeset, comments — write "the extension outside this repository" and never name that repository.

### Scope guard

This branch owns: `packages/domain/src/workflows/plan-walk-branches.ts`, `packages/domain/src/workflows/board-view.ts`, `packages/domain/src/entities/view-readings.ts`, `packages/domain/src/workflows/plan-walk-assembly.ts` (the `PlanWalkHeader` interface only), `packages/domain/src/workflows/plan-walk-report.ts`, a new `packages/domain/src/rules/mask-secrets.ts`, their tests under `packages/domain/test/` (`plan-walk-branches.test.ts`, `board-view.test.ts`, `plan-walk-report.test.ts`, a new `mask-secrets.test.ts`), and one changeset. No adapter changes (`host-shell.ts`, `github-api.ts`, `bitbucket-api.ts` are read, not edited), and nothing under `packages/board/`.

Other W52 branches in flight: `bug/controllers-read-no-email`, `bug/a-merged-release-reads-released`, `bug/local-checks-read-the-definition-of-done`, `bug/a-lost-localhost-passkey-can-be-replaced`, `bug/approve-decides-on-the-booked-plan`, `bug/the-deny-rules-match-a-script-call`. Read against their plans on main (`approve-decides-on-the-booked-plan` is a slice of `2026-12-21-every-booking-decides-on-the-booked-plan.md`), none names a file this slice touches: they work in `rules/adoption.ts`, `rules/mine-mode.ts`, `rules/ownership.ts`, `rules/release-*.ts`, `rules/local-checks.ts`, `rules/passkey-settings.ts`, `rules/person-outcome.ts`, `transitions/plan.ts`, `rules/approval-arm.ts` and board server entries. Expect no conflict beyond the shared changeset directory.

Report anything the plan did not anticipate rather than improvising — in particular a wish to add an `unasked` note text, to widen the mask beyond the listed forms, or to change an adapter's `said`.

### Plan/code drift found while writing this brief (main at `fe7639126`)

- Every file:line the plan names holds: `plan-walk-branches.ts:374`, `:384`, `:410`, `:437`, `:728`; `board-view.ts:108`; `view-readings.ts:115`; `github-api.ts:271`, `:308`.
- Kept behaviour says `hostCause` exists "for a throttled, secondary or failed host". The code sets it for `throttled` only (`:728`). Keep the code as it is; do not extend `hostCause`.
- Kept behaviour says a branch reads `unknown` "while the host is not read". That holds for `throttled`, `secondary` and `failed`; under `unasked` a branch behind main reads `merged` (`rules/branch-state.ts:378`). The panel's amendment for this landed on the `hostCause` item instead. Nothing in this slice changes either behaviour.
- Approach step 4 says "print the same line after the `unasked` note"; `HOST_NOTES` has no `unasked` note, so the line prints alone.
- "Beside the summary rule" names no file; the brief places `maskSecrets` in a new `rules/mask-secrets.ts`.
- The plan has no `## Done when` section; Approach step 6 serves as it.
- No caller in this repository builds `PlanWalkHeader` or calls `reportNotes` outside tests, so the terminal line shows only once the extension outside this repository fills the header field.
