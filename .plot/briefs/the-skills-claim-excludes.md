## Implementation brief — adopt-formal-models (slice: The skill's claim excludes)

- **Plan (canonical):** `docs/plans/2026-12-19-adopt-formal-models.md` on `main`
- **Approved:** 2026-12-19, jwloka, plan-PR #4304 merged
- **Branch:** `bug/the-skills-claim-excludes` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** the `plot/review` gate (`Review: pr`)

This slice is the last in `## Slices`. The three slices above it are open PRs (#4324, #4326, #4331) or merged; run `plot-host.sh pr-merged <branch>` for each before you claim. Its `waits:` prerequisite, `docs/the-30-minute-path-is-measured`, has merged (`plot-host.sh pr-merged` answers `merged` on 2026-12-21). The slice shares no file with the booking slices above it.

### What to build

The claim in `skills/plot-implement/SKILL.md` (lines 152-162) is `git checkout -b "$BRANCH" "origin/$DEFAULT_BRANCH"` followed by `git push -u origin "$BRANCH"`, and the next paragraph says "pushing a ref that already exists is rejected, so two sessions racing for the same branch cannot both win". That sentence is false for this push. The branch points at a commit the remote already holds, so a second push of the same commit succeeds ("Everything up-to-date"), and a push from a newer default-branch tip is a fast-forward and succeeds too. Measured by `bash docs/domain/model/claim-push.sh`: lines 2 and 3 accept where the skill says they reject. Finding 3 of `docs/domain/model/README.md`.

Two changes:

1. **The skill's code block claims with an empty commit and a nonce.** The block builds `git commit-tree "origin/$DEFAULT_BRANCH^{tree}" -p "origin/$DEFAULT_BRANCH" -m "plot: claim $BRANCH" -m "claim-id: <nonce>"` and pushes that commit to `refs/heads/$BRANCH`, then checks out the branch. This is what `Refs.claimBranch` builds. The sentence about rejection stays and is now true; rewrite it to say which push is rejected and why (a second claim has a different commit that does not descend from the first). Where the push is rejected, the session reads the next eligible slice, as the paragraph already says.
2. **`Refs.claimBranch` answers `lost` for a branch that exists, with or without a commit of its own** (`packages/domain/src/adapters/refs/refs-remote-git.ts:65`). Today a claim commit over a bare ref is a fast-forward, so it answers `won` (`claim-push.sh` line 4; finding 5). The claim must be an exclusive create: the push must fail when the ref exists, whatever the ref points at. Prefer a push whose server-side old value is "absent" (for example `--force-with-lease=<ref>:` with an empty expected value) over a look at `ls-remote` before the push: a look is a second step, and a bare ref pushed between the look and the push still gets the claim over it. Verify the choice on real git with `claim-push.sh`-style cases (see Done when) before you rely on it.

The plan is canonical: read `## Slices › The skill's claim excludes` and `[decision-claim-commit]`. This brief is orientation.

### Settled decisions — do not re-derive

- **The skill claims with a commit, not with a bare ref.** The model run `claim-today-bare-ref` violates `OneOwner` in 13 states; `claim-today-bare-ref-same-commit` in 11. `claim-target` (`Refs.claimBranch` plus a look before the push) holds with no violation over 1 077 states, three starters. Do not keep the bare push and add a look: `claim-holds-without-the-look` shows the claim commit needs no look for safety, and the look cannot make the bare push exclusive.
- **The nonce stays.** Without it two claims built from one base in one second are the same commit, and pushing a commit the remote already holds succeeds (`claim-rule-nonce`, 73 states). Keep `claim-id: <uuid>` in the second `-m`.
- **The skill and `Refs.claimBranch` build the same commit.** Two builders that differ are the "mixed" case of `claim-mixed-claim-over-bare-ref`. Name the shared shape (subject `plot: claim <branch>`, trailer `claim-id:`) in both places.
- **Do not claim under `--brief-only`.** The flag skips step 3. A pushed branch reads as a claim ("every remote branch reads as a claim"), and the `brief-push` gate refuses that push. Do not touch that rule.
- **The 3.1.0 measurement is the baseline.** `docs/internal/path-measurements/2026-12-21.md` walks the path as 3.1.0 ships it, with the bare claim. The path test, `infra/the-30-minute-path-is-tested`, covers the new claim and its second claim on the same branch. That test is another slice. This slice does not write it.
- **Absent is not false; read the exit code, not the emptiness.** A failed `ls-remote` after a refused push is `failed`, not `lost` (`refs-remote-git.ts:85-86`). Keep that: a failure to observe is not a lost claim.
- **No second caller of `Refs.claimBranch` is required here.** The plan's description says the skill's block "is what `Refs.claimBranch` builds", not that the skill calls the bundle. Wiring a controller to it is a different change; report it if you find the skill cannot do without one.

### Done when

The plan's slice line is the specification: the skill claims with an empty commit and a nonce, its sentence about rejection is true, and `Refs.claimBranch` answers `lost` for a branch that exists. Tests that fail first, and what each catches:

- `packages/domain/test/refs-remote-tip.test.ts`, `refsRemoteGit.claimBranch`: a branch that exists on the remote with no commit of its own (a bare ref at the default branch's tip) answers `lost`. This catches the fast-forward: the current code answers `won`.
- The same file: a branch that exists as a bare ref at an older default-branch commit answers `lost`. This catches a fix that only checks whether the tip equals the base.
- The same file: the first claim still answers `won` with one empty commit whose parent is the base and whose tree is the base's tree, and a second claim still answers `lost` (the existing case). This catches an over-correction that refuses every claim.
- A test of the skill's code block: the block in `skills/plot-implement/SKILL.md` contains `commit-tree`, a `claim-id:` line and no `git push -u origin "$BRANCH"` of a bare ref. `test/reconcile/skill-prose.test.ts` names the skill; read it and add the case there if it fits. This catches the prose reverting to the bare push.
- `docs/domain/model/claim-push.sh`: line 4 (a claim over a bare ref) now expects `rejected`, and the `claim-mixed-claim-over-bare-ref` row changes the way `[decision-model-follows-the-code]` says: the `…-today-…` row of the fixed finding is removed or turned into a `…-rule-…` row, `cites.tsv` gets the new lines, and `bash docs/domain/model/cite.sh` passes. The jar is not in git (`tools/PIN.md`); `cite.sh` and `claim-push.sh` need none. Do not run TLC unless the jar is present.
- Update the two prose copies of the false sentence: `docs/board-domain-model.md:149`-`:153` (it shows the bare push as the claim) and the README rows 3 and 5 of `docs/domain/model/README.md` (mark them fixed, with the PR).

Plus: a changeset. The skill changes, so name `plot-implement` in a `bumps:` block, and the domain adapter changes `@plot-pm/board`'s bundle input, so check which package names apply with `./scripts/check-changeset-packages.sh`. The description comes first and the `bumps:` block last, and the plan's changelog line is the description to adopt: "The implement skill claims a slice branch with a commit of its own, so a second session's claim is rejected." Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in `CI suites` run in CI, and a failure there comes back as a correction. Do not run `test:e2e`. Generated bundles stay out of the diff (`scripts/check-no-bundle-diff.sh`). A function you write is an arrow, and a new TSDoc block states what the export does and how it fails, with no history. Add the model's reasoning to the commit message, not to a code comment.

The slice touches no `.sh` file except `docs/domain/model/claim-push.sh`, which lies outside `skills/`. `scripts/check-shell-lines.sh` counts shell under `skills/` only; if you change the skill's bash block, the gate counts commands there, and growth is paid for in the same change.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves), never `gh pr create`. It records `→ #<number>` on this branch's line in the plan; do not edit the plan by hand. Push the first real commit as soon as it exists. You claim the branch yourself, with the new commit form once the skill has it; before that, push a first real commit, not a bare ref.

### Scope guard

Owned by this branch: the claim block and its paragraph in `skills/plot-implement/SKILL.md` (and its `README.md` if it describes the claim), `claimBranch` in `packages/domain/src/adapters/refs/refs-remote-git.ts` and `packages/domain/test/refs-remote-tip.test.ts`, `docs/domain/model/` (`claim-push.sh`, `cfg.tsv`, `cites.tsv`, `README.md` rows 3 and 5), `docs/board-domain-model.md` (the claim section), and the changeset.

In flight elsewhere: `bug/the-delivery-checks-the-plan-it-books` (#4324), `bug/needs-design-decides-on-what-it-books` (#4326) and `bug/the-other-bookings-are-read` (#4331) edit `packages/board/src/server/entry/` and `test/reconcile/booking-callers.test.ts`, plus the caller table in the plan's `## Notes`; none edit the files above. The cited lines in `docs/domain/model/cites.tsv` are those of `76bd0003b`: another slice's merge can move a line you cite, so rebase on `main` and rerun `cite.sh` before each push.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
