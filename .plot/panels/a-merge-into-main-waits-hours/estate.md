# Estate juror verdict: a-merge-into-main-waits-hours

Position: amend

## 1. Claims checked
- HOLDS: `mergeAt` refuses `default-branch-unsettled` on a moved tip (packages/domain/src/workflows/merge.ts:429, :680). It already calls `settledPast` (merge.ts:427, :672; rules/slice-pr-next.ts:563).
- HOLDS: `settledPast` and `readUnsettled` exist (packages/domain/src/rules/settled-past.ts; workflows/unsettled-line.js; imported at packages/fleet/src/shared/auto-merge.ts:43). `plotPaths` exists as a local in auto-merge.ts:458, built by `plotPathSetOf` (auto-merge.ts:323-338) as `syncPathSet` plus build.mjs shipped bundles.
- HOLDS: plot-push-main.sh exists (skills/plot/scripts/plot-push-main.sh). It has no `cancel` logic (grep empty), so it does not cancel runs.
- DOES NOT HOLD AS WRITTEN: "ci.yml sets cancel-in-progress to false for a push, yet 5 of 8 ended cancelled" is presented as a puzzle. ci.yml:72-76 and :93-94 already explain it. Push runs share group `main-push` with `cancel-in-progress: false`. GitHub keeps one running and one pending run, and a newer push cancels the PENDING run before it starts. Pushes every ~10 min against a ~20 min run cancel about half. That is the whole `question-cancel-source`.
- `question-cancel-source` is settled in the repo. Commit 8f40afb6f (2026-11-22, "main CI push runs share one concurrency group") added the group, one day before the plan's measurement window (2026-11-24). The plan never mentions it.

## 2. Already answered or already decided
- Plan 2026-11-21-main-ci-runs-only-for-the-newest-head (Released, v2.36.0) states the design: "a newer push replaces a run that has not started yet". It also rejects `cancel-in-progress: true` with numbers (ci.yml:80-85: median push gap 1.9 min, full run at least 19.9 min). Slice 1 of this plan would re-measure that.
- The same plan's second slice, df73b7222 (2026-11-23, "a bookkeeping push to main runs only the gates"), cuts a plan-only push to the gates run, 9.3-17.3 min against a 148.5 min median. The plan does not say whether the 2026-11-24 runs it measured include this change. Its "CI takes about 20 minutes" may already be post-fix for plan-only pushes only.
- `question-uncovered-commits`: ask `plotPathSetOf` directly. The repo holds the set (auto-merge.ts:323) and sibling 2026-11-17 documents that bundle and bookkeeping commits are covered. The open item is which fleetd commit kinds fall outside it. That is a query over git log for 2026-11-24, not a design question.
- `question-person-retry`: sibling 2026-11-17 and CLAUDE.md already settle the `unknown` head bound (merge.ts:288 area: tip equals reading `headSha`, `headSince` older than `Checks wait`, `unknown` only). The plan asks about extending it to `pending`. CLAUDE.md says the bound "does not cover a `pending` head". That is a decision to take, not a measurement. Name it as the decision.
- `question-batch-pushes` is a design lever with a stated cost (plan phase timing). It is correctly open, but it conflicts with the Released design, where one run finishes and the newest head runs next. The plan should say which lever it supersedes.
- The plan says "starts by finding why that rule does not cover the commits fleetd pushes". The reading `settled` is still the newest CONCLUDED commit (default-branch-refresh.ts:110-133, per sibling). A cancelled run of a covered commit may never conclude. Check whether `settledPast` fails because the settled commit sits behind more than ANCESTOR_ASKS_MAX (5) commits (settled-past.ts, `commits.length > ANCESTOR_ASKS_MAX`). At 1 push per 10 min and a 20 min run that is unlikely, so a cancelled-and-uncounted `pending` reading is the more likely cause. Neither is named.

## 3. Slices
- Measurement slice ships only a Notes table. It is not changeable behaviour, and it answers questions the repo mostly answers already. Fold it into the fix slice, or restrict it to the one real unknown (why `settledPast` returns false for the 2026-11-24 sequence).
- Fix slice names a replay test and "waits: 20 minutes", which is a bound. It does name a shipped change, but the approach is "the lever the measurement supports", so the Changelog is knowingly provisional ("Final wording follows the chosen approach"). Approve only after the lever is picked.
- The Changelog describes an outcome (no wait of hours). The slices do not yet commit to a build that delivers it.

## 4. Read versus run
Read: the plan; ci.yml:60-95; settled-past.ts; merge.ts excerpts; auto-merge.ts:323-338, :440-520; sibling plans 2026-11-17 (head) and 2026-11-21 (head); git log of ci.yml and plot-push-main.sh; df73b7222 stat. Did not read sibling the-bitbucket-client-sends-an-access-token or the sprint file beyond a grep (no match for this plan, so it is not a member). Ran: grep, git log/show only. No tests, no CI, no `gh` calls, so the 5-of-8 cancelled figure is unverified.

## Named changes for amend
1. Replace `question-cancel-source` with its answer (pending-run replacement in `main-push`, ci.yml:72-76, commit 8f40afb6f) and cite plan 2026-11-21-main-ci-runs-only-for-the-newest-head.
2. State whether 2026-11-24 runs were measured after df73b7222.
3. Recast `question-person-retry` as a decision (extend the bound to `pending`), and mark `question-batch-pushes` as the alternative to the released design.
4. Merge the measurement slice into the fix, or cut it to the single open fact.
