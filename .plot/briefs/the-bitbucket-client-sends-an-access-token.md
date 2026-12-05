## Implementation brief — the-bitbucket-client-sends-an-access-token (slice: Client)

- **Plan (canonical):** `docs/plans/2026-11-23-the-bitbucket-client-sends-an-access-token.md` on `main`
- **Approved:** 2026-11-24, jwloka, plan-PR #3699 merged
- **Branch:** `bug/the-bitbucket-client-sends-an-access-token` (base: `main`)
- **Ends as:** one PR to `main`, opened with `skills/plot/scripts/plot-open-pr.sh`
- **Review of the code:** per repo convention — the PR is reviewed as code; CI is the authority for e2e

This slice waits on `feature/bb-sends-an-access-token` (quatico-solutions/agent-skills#141). Measured 2026-12-05: #141 is MERGED (mergedAt 2026-12-05T09:19:31Z). Its `quatico-bb` release is not installed on this machine: `bb --version` prints 1.15.3 and `grep -c BB_ACCESS_TOKEN /opt/homebrew/bin/bb` prints 0. Nothing blocks the code. Only the shell path (`plot-host.sh` through `bb`) sends a token after `brew upgrade quatico-bb`.

### What to build

Issue #3689: `bitbucketApi` can send only `Authorization: Basic <BB_EMAIL:BB_TOKEN>`. `callOf` builds it (`packages/domain/src/adapters/host/bitbucket-api.ts`, near line 283) from `BITBUCKET_CREDENTIAL_VARS = ['BB_EMAIL', 'BB_TOKEN']`. An access token has no email, so the ledger has no key for one (`ledger.guard(credential.email, …)` and `pauseAfter429(credential.email, …)` in `guarded`). Automation therefore spends the owner's user-account limit (1,000 requests an hour), and the owner's bitbucket.org session fails while it is spent.

Build, in this order:

1. `readCredential` resolves `BB_ACCESS_TOKEN` first: from the environment, else from the worktree's `.env`, else from the main checkout's `.env` (same `envFileCandidates`/`pickEnvFile` path as the pair). A non-empty value wins over an email pair that also resolves, as in `bb`. `Credential` gains a kind (`access-token` | `email-pair`) so `callOf` and `guarded` branch on it.
2. `callOf` sends `Authorization: Bearer <token>` and no `Basic` for a token credential.
3. `bbKeyInput` in `packages/domain/src/rules/bb-ledger.ts` is email-only today. Add a token arm: the key is the first 12 hex characters of the SHA-256 of `access-token:` followed by the token, with no case folding. The email arm stays unchanged. `bbAccountKey` in `bb-ledger-file.ts` is the one place that hashes; give it the token path. `guarded` passes the token's key to `ledger.guard` and `pauseAfter429`. The ledger takes a key string, never the token, so no secret reaches a file name or a log line.
4. A `401` on a token credential names `BB_ACCESS_TOKEN` and the source, and does not retry as an email pair. `CREDENTIAL_FIX` and `BITBUCKET_NO_CREDENTIAL` (`:38`, consumed by `host-reads.ts:248`) name both credential kinds.
5. `skills/plot/scripts/plot-config.sh` (`Host rate limit` comment, lines 245–251) drops *"No client sends an access token today, so a value above 800 has no effect"* and says that a value above 800 takes effect where the client sends an access token. Describe current behaviour only.

### Settled decisions — do not re-derive them

- **The variable is `BB_ACCESS_TOKEN`.** Reusing `BB_TOKEN` with `BB_EMAIL` unset is ambiguous, because `bb_email` falls back to the keychain (`cli/bb:59`). `bb` shipped this name in #141, and the two clients share one ledger file only when they read the same variable and derive the same key.
- **The token wins over an email pair.** A person sets it on purpose for automation. #141 does the same, and a `401` never falls back.
- **The key must equal `bb`'s byte for byte.** The prefix `access-token:` keeps a token key from equalling an email key, and the 12-hex truncation keeps the secret out of the file name. A corpus test holds the Plot rule to `bb_ledger_key`, as `bb-ledger.corpus.test.ts` holds the email rule to `bb_account_key`. A mutation that keys a token by the email arm failed 6 of #141's tests; do the same mutation here and confirm the corpus test fails.
- **The predicted limit stays 800.** No reply carrying `X-RateLimit-Limit` has been measured for an access token (#141, *Not measured*). `Host rate limit` raises the ceiling, and `BB_HOURLY_LIMIT` does so for a token key too; do not raise the default, and do not claim a measured scaled cap in a comment.
- **Plot's own `budget.tsv` account stays the workspace** (`rules/bitbucket-budget-account.ts`). This plan changes only the `bb` ledger key. Do not touch that rule.
- **The shell needs no change.** `plot-host.sh` reaches Bitbucket through `bb`.

Rules carried over from related work (`2026-11-20-bitbucket-shares-one-budget-with-bb.md`): the fixtures are recordings of the real `bb`, not hand-written expectations. **Absent is not false:** an unset or empty `BB_ACCESS_TOKEN` means "use the pair", never "no credential". **Read the exit code, not the emptiness.** On a corpus disagreement the branch stops; adjust neither side to make it pass.

### Done when

The plan's `Tests:` list is the specification: a token in the environment and in each `.env` (worktree, main checkout) sends `Bearer` and no `Basic`; the token wins over an email pair; a `401` names the variable; the ledger file name matches `bb`'s key in a corpus test against `cli/bb`.

Assertions a naive implementation would pass without:

- **Header assertion checks absence of `Basic`**, not only presence of `Bearer`, because an implementation that sends both would pass a presence check.
- **Precedence test sets both credentials** in the same source and in different sources (token in the main `.env`, pair in the environment). It catches a `readCredential` that returns early on the environment pair before it looks for a token.
- **The ledger test asserts the file name** (12 hex characters of `sha256("access-token:" + token)`) and that no file under the state directory contains the token. It catches a key built from the email arm, and a secret in a path.
- **The corpus test uses a recording.** Extend `packages/domain/corpus/record-bb-ledger.mjs` with a token-key recording (`BB=<path to a bb that holds #141>`; check out agent-skills at the #141 merge commit, since the installed 1.15.3 lacks it) and read it in `bb-ledger.corpus.test.ts`. Bump the `VERSION` the recorder checks to the `bb` version that carries the change. The corpus test needs no `bb` installed.

Plus: `packages/domain/src/**` is typechecked by `pnpm --filter @plot-pm/domain exec tsc --noEmit -p .`. Add a changeset for package `plot` (patch, description first, `bumps:` block last, `plan:` line inside the block; `./scripts/check-changeset-packages.sh`). The changelog lines are in the plan's `## Changelog`. No board bundle in the diff (`scripts/check-no-bundle-diff.sh`). New functions in the domain package are arrows. Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints; the suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. List no full suite, and do not run `test:e2e` locally.

`scripts/check-shell-lines.sh` refuses a pull request whose shell under `skills/` is longer than at its merge base. The `plot-config.sh` change is a comment edit and adds no command; if the slice touches any other `.sh` file, pay for growth in the same change. The gate counts commands, not lines, stores no number and has no override.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves). It records `→ #<number>` in the plan; never edit the plan by hand and never run `gh pr create`. Push the first real commit as soon as it exists. Check `.plot/state/fixer-attempts/<pr>.json` for `inFlight` before any hand fix of the PR.

### Scope guard

This branch owns:

- `packages/domain/src/adapters/host/bitbucket-api.ts`
- `packages/domain/src/adapters/host/bb-ledger-file.ts`
- `packages/domain/src/rules/bb-ledger.ts`
- `packages/domain/src/adapters/host/host-reads.ts` (only the no-credential wording, if needed)
- their tests under `packages/domain/test/` and `packages/domain/corpus/` (recorder, fixtures, `bb-ledger.corpus.test.ts`)
- the `Host rate limit` comment in `skills/plot/scripts/plot-config.sh`
- one changeset

Out of scope: `cli/bb` (agent-skills, already merged), `rules/bitbucket-budget-account.ts`, the `Host` port, `host-shell.ts`, and any board bundle. This is the only open slice of the plan, and no other slice of it runs. If you find something the plan did not anticipate, report it rather than improvising outside scope.
