# Juror: cost

Position: amend

Findings (evidence against origin/main 13bfe341f):

1. Q still-merged answerable: the branch kind asks the host live on every run (reap.ts ~1255-1262, `hostMerged` feeds `firstBranchRefusal` at ~1276 before the recorded verdict at ~1332). `stillPrMerged` (recorded-reap.ts:144) has no non-test caller. Cost: wiring adds a second host call per recorded row (rate-limit budget on a connector) for no new information. Decide REMOVE now; drop the "wire it" branch and the hedged decision.
2. Stale doc claim: the Notes say to update the help text of plot-reap.sh "where it names --plan-slug". grep finds no `plan-slug` in skills/plot/scripts/plot-reap.sh. Remove that line from "Docs to update" (or point at the real place).
3. Wrong-refusal cost is understated. Refusing on live `tipSha === ''` also hits legitimate cases: a detached/unborn desk where `resolve('HEAD')` fails, and a claim row whose remote ref is already gone (`ctx.refs.resolve(br)` fails for a ref that no longer exists). Those rows now stay "keep" forever and are stranded, with no repair path. The plan must say whether a tip-unread row is retried on the next dry run (it is, since nothing is recorded) and name the operator-visible reason so the strand is diagnosable. State it; do not leave implied.
4. `tip-unread` is wanted for `recorded == ''` too, but a dry run that records no '' row means recorded '' cannot occur from the new code; only an old record can carry it. Say the recorded check is for old records within Checks wait, else it is dead code.
5. Ratchets: the plan is honest by omission only. Changes are in packages/domain and packages/board (TS), reconcile.ts drops a branch: no shell-line growth, no new spawn site (check-shell-lines.sh, spawn ratchet unaffected). Say so in one line; the slice should not touch plot-reap.sh beyond docs.
6. Failure exit: `repoIdentityOf` null returns 1 after printing rows. Existing callers/scripts (reconcile repair printed as dry-run-then-yes, fleet) that run `--dry-run` and treat non-zero as abort will now stop on a repo with no identity. Name which callers run --dry-run and confirm none treat 1 as fatal in an unattended path.
7. Open questions: question-plan-branch-map: answer no is right, the pair works without a reading (reconcile.ts:~447 fallback already exists for slug null). question-write-exit: 1 matches the entry's refused-run code. Both can be closed in the plan.
8. Repair change: the pair is two commands where one existed; attention cost is small but the --yes alone acts on nothing, so the pair is correct.
9. Test claim: workflows-reconcile.test.ts:242 uses equal slugs; the proposed differing-slug test is buildable. Test file test/reconcile/reap-failed-readings.test.mjs is a new contract test; it adds CI time under test:contracts only.

Required amendments: close question-still-merged as remove, fix the stale doc line, state the stranded-row behaviour (3), name --dry-run callers (6).
