# Juror: Cost

Position: amend

Lens: what the plan spends (attention, CI minutes, review load, blast radius on the live fleet and on adopters), and whether it states that cost honestly. Checked read-only against `cc3765745` (the plan's base) and `origin/main` at `3af459800` (2026-12-07 19:21).

## Claims the repository contradicts

- **Rollback by "one `git revert`" is refused by the plan's own gate.** The plan says at line 220 "The one pull request reverts as one `git revert`". The prep PR (line 183) lands `scripts/check-js-allowlist.sh` on `main` first, and that gate "refuses a *new* tracked `.js`, `.mjs` or `.cjs` against the merge base" (line 116). A revert re-adds 315 `.mjs` files, so the revert PR fails the gate that is already on `main`. Also, `main` merges PRs as merge commits (38 of the last 200 first-parent commits on `cc3765745` have 2 parents, and none is a squash subject), so the revert is `git revert -m 1`. At 308 commits in the 2 days after `cc3765745`, the fleet edits the new `.ts` files within hours of the merge, so the revert does not apply cleanly after the first day. The plan names no rollback path that passes its own gate, and no rollback for the prep PR, the specifier PR or an adopter floor that a release already shipped.
- **The review size leaves out about 236 TypeScript files the rename has to edit.** Line 107 says "About 315 renamed files". `git grep` over `*.ts`/`*.tsx` finds 236 files that import a converted helper by its `.mjs` name, for example `import { rmTree } from '../helpers.mjs'` (77 times in `packages/board/test/unit` and `packages/fleet/test/unit`), `'../rm-tree.mjs'` (97), and `build.mjs` (32). The convert slice (line 197) lists `package.json`, `ci.yml`, `release.yml`, `owned-run.sh`, `check-*.sh`, `state-inventory.json` and docs as the reference sweep. It does not name these importers. Those 236 files then also import strict-typed helpers, so new type errors in the vitest suites are possible. The plan does not count them.
- **The plan gives two numbers for the changed lines.** Line 96 says "roughly 3,000 changed lines" for the typing layer. Line 107 says "an estimated 6,000 change". The reviewer's load depends on which number is correct.
- **The effort arithmetic does not add up to the stated total, and the stated basis does not give the stated days.** Slice by slice, line 218 gives 1 + 1 + 1.5 + 1.5 + 2 + (6–10) + 1 = 14–18 days. The specifier slice (1–1.5 days, line 136) was added after that sum and is not in it. Merges cost "0.25 day … so a 10-day branch pays about 2.5", but the plan's one-agent estimate is 15–20 days, so the merges cost 3.75–5 days. The corrected one-agent total is about 19–25 days, not 15–20. Separately, the stated basis of "243 files at 6 to 10 minutes a file" gives 24–40 agent-hours, about 3–5 days for all typing. The plan instead allows 9.5–13.5 days for typing. Either the per-file rate is wrong or the days are padded. The plan does not say which.
- **"A 10-day branch" is not an estimate the plan makes.** The only figure near 10 days is the fleet case, "7 to 9 days elapsed". That case depends on `[question-fleet]`, which is still open. Without a fleet, the branch lives 15–25 working days and runs into the holiday weeks that line 218 "does not allow for".
- **The prep commit is not in this clone.** Line 183 names "commit `207ae724c`" on a local branch `infra/typed-js-config`. `git cat-file -t 207ae724c` answers "Not a valid object name", and no branch of that name exists (`git branch -a`). The worktree shares the object store with the main checkout, so the commit is on another machine or is gone. The "1 day" for Prepare depends on that content still existing.

## Claims that hold

- 406 tracked `.mjs`/`.js` files; 89 bundles in `skills/plot/scripts/board/`; 316 hand-written `.mjs` plus `.changeset/changelog-functions.js` = 317. `.gitattributes` has 90 lines that contain `-merge`, and one of them is the comment at line 8, so 89 holds.
- 929 commits in the 7 days to `cc3765745` (the plan says 933; the difference is the time-zone cut). 49 hand-written `.mjs` files were added in the 30 days before it. Since then: 10 convertible files modified (+451 lines) and 0 added in 2 days. This matches the plan's rate of "about 6 touched a day".
- 75 esbuild `target: 'node20'` sites; `plot-dispatch.sh:2086` says "node 20 or newer"; 11 `setup-node` steps in `ci.yml` and 2 in `release.yml` at 26; the stale "Node 24" comments are at `release.yml:78`, `check-changeset-packages.sh:34` and `plot-dispatch.sh:2036`.

## Gaps a slice cannot be built around

- **With a plain `infra/…` integration branch, slice PRs get no CI.** `.github/workflows/ci.yml:3-7` runs on `pull_request` into `[main, 'sprint/**']` and on `push` to `main` only. So the "plain branch" alternative under `[question-shape]` (line 102) means every slice PR into the base runs zero CI jobs. The first CI run of the whole conversion, e2e included, is then the one final PR, and every failure surfaces at once in a 550-file review. The cost of `[question-shape]` depends on this, and the plan does not name it.
- **Nothing measures or budgets the cost to in-flight fleet branches.** When the one PR merges, every open fleet branch that edited one of the 315 files rebases onto a `.ts` file. Git follows the rename, but the branch's hunk is untyped, so that PR's CI typecheck goes red and the branch needs typing work its brief never named. The specifier PR (2,045 files, line 137) conflicts with every open branch that edits an import line. "At a quiet moment" is the only control the plan names. The plan counts drift for the integration branch (line 105). It does not count the cost to the fleet's open branches, and it does not say how many there are.
- **The CI minutes for the Node 22.18 floor job are not given.** Q8 adds a job that runs "the shipped scripts' tests and a smoke of every bundle". The plan gives no `timeout-minutes` and no runtime estimate. CI already has 20+ bounded jobs (`ci.yml` `timeout-minutes` 2–37).
- **Nobody is named to review the slice PRs.** Line 103 says "Slice pull requests into the base need only the checks the base can run". The plan does not say whether the review app (`Auto-review: true`) or a person reviews each slice. If only the final PR gets review, a single reviewer reads 3,000–6,000 judgment lines in one sitting, and the plan says `{}`/`unknown` weakening is caught "by review, not a gate" (line 220). That puts the plan's one unguarded risk on the most overloaded review.
- **The adopter break is put off to "likely major", and no one owns that decision.** Line 120 says a `major` changeset is "a guess; the release process decides". The plan does not say when adopters hear of the floor raise, and it does not say whether 2.42.x stays on Node 20 for them. With "renames later" (after 2.42.0), the floor raise ships in the next release after it. The Runtime slice's changeset has to carry that level, and the plan leaves it open.

## Could not verify

- The 9,296 → 4,063 error counts and the 6,266-specifier prototype. They were measured in a scratch copy that is not in the repo. `docs/inventories/2026-12-05-js-to-ts.md` (416 lines) exists, but I did not re-run it.
- Whether `sprint/<slug>` base handling (`refreshBases`, `base-branch-red`) accepts a non-sprint base. The plan marks this as a guess, and I did not test it.
- The number of fleet branches open now that touch convertible files. That needs the host, and I made no host call.
- That Node 22.18 runs `.ts` without a flag. No 22.18 is installed here, and the plan says the same.

## Named changes for `amend`

1. State a rollback that passes `check-js-allowlist.sh`: an exemption for a revert, or a forward-fix-only policy said in plain words. Also cover the prep PR, the specifier PR and a released floor raise.
2. Add the about 236 TypeScript importers of converted helpers to the convert slice's reference sweep and to the review-size count. Settle 3,000 against 6,000 changed lines.
3. Recompute the effort to include the specifier slice and merges sized to the branch's real life. State the one-agent figure (about 19–25 days) against the holiday window, or make `[question-fleet]` a precondition for the 7–9-day figure.
4. Answer `[question-shape]` with the CI consequence stated: a plain `infra/` base runs no CI on slice PRs (`ci.yml:3-7`), unless `ci.yml` gains that base.
5. Budget the cost to in-flight fleet branches at the merge of the one PR and of the specifier PR. As one example: drain or freeze dispatch for N hours, and count the open branches that touch the 315 files.
6. Give the Node 22.18 job a `timeout-minutes` and an expected runtime.
7. Re-locate commit `207ae724c` or re-estimate Prepare, because the commit is not in this clone.
