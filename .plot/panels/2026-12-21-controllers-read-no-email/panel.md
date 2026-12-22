# Panel — controllers-read-no-email

- **Reconciled:** unanimous amend (estate, testability, user), 2026-12-22
- **Evidence:** all three jurors read the plan and the TypeScript sources; none ran a test or a build. The estate juror ran one `grep -l` count over the bundles against its brief and records it.

## Agreed amendments

1. **The gate refuses a bundle the plan keeps.** `adoption.ts:759` puts `'Bash(git config user.email)'` into `AGENT_GIT_RULES`, which reaches `plot-adopt.mjs` through `composeAdoption`. Rewrite that literal, or exempt `plot-adopt.mjs` by name with its reason. All three jurors found this independently.
2. **`mergeIn` has three callers, not one.** Add `ladder.ts:427` (`commitAndPush`, every booking) and `state-sync.ts:120` to Kept behaviour beside `state-cut.ts:87`.
3. **The gate reads built bundles.** A PR carries no bundle, so the gate runs after "Build the board bundles" in CI, and after `pnpm build:board` locally.
4. **The fixture Kept item contradicts step 1.** The fixture answers and `identity-served.test.ts` move to the new port's fixture.
5. **Tests are missing.** Add a `mergeIn` test that reads `%ae`/`%ce` = `plot@localhost` with no global email, and a behaviour test that a controller entry spawns no `git config --get user.email`.

## Raised by one lens

- **testability:** a gate on the text `user.email` passes a naive split string (`'user.' + 'email'`), so the gate alone proves nothing about behaviour; amendment 5's behaviour test is the answer.
- **user:** `Identity` collides with `interface Identity` at `server-info.ts:188`; name the port `GitIdentity`. Name the adapter's construction site outside `board.ts`, which `plot-ask.mjs` imports.
- **estate:** `server-info.ts` reaches `plot-ask.mjs` through `board.ts:93`; the plan must say how the read stays out of that bundle.

## Shared blind spot

`[question-hook-pattern]` is still open, and testability and user name it: if the hook also matches `plot@localhost`, which stays in every `ladder`-bearing bundle, the fix does not end the refusals the person sees. No juror could measure the hook. Resolve the question before the gate's pattern is written.
