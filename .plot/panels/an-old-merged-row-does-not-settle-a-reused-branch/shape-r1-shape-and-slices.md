Position: amend
Shape: I

## Findings

1. Feature Overlap: the plan has no `### Kept behaviour` list. The code it touches has consumers the plan does not name. `queue-reading.ts:400` builds one global `merged` set. Besides `queueOfPlan` (:441) and `landedWithoutListing` (:404), that set feeds `subjectProofOf` (:401, :648, where it is excluded from the subject read), `claimReadingsOf` (:493) and the `settled` check at :565/:692. `landedWithoutListing` also mutates it (:708, `merged.add(branch)`). The plan moves index heads out of the global set and into a per-plan set, but it names only `readQueue` and `landedWithoutListing` as changed. It does not say whether `claimReadingsOf` (orphaned/dead claims) and `subjectProofOf` keep reading index heads. If they lose them, a claimed branch with an old merged row changes behaviour with no test. Add a Kept behaviour list: a merged row dated after the plan still settles `claimReadingsOf`; the listing and foreign heads stay global; `landedWithoutListing` still adds a landed answer to the set.
2. Behaviour-slicing symmetry: most failures are named (undated row, unparseable date, no adding commit, failed read, OPEN row, draft). Missing: a `mergedAt` equal to the adding commit's date (the plan says "strictly later" but no test pins the boundary); a failed `planAdditionDates` read against a plan that has no addition (the plan treats both as one case, so a test for each is owed); the sprint-only plan case (`question-sprint-plans`) is accepted in prose but has no test in the slice's list, though the plan says "name the case in the test".
3. Scattered Slices: `question-listing-union` (`registryd-main.ts:1251`) and the CLAUDE.md "A Decision Reads The Index" doc update map to no slice. The first is deferred on purpose; the second is listed only under Notes "Docs to update" and is not in the slice's builds or tests. No scenario is unmapped within the one slice.
4. Feature Gap: none. Each scenario starts from an existing element (`indexMergedHeads`, `readQueue`, `landedWithoutListing`, `planAdditions`).
5. Obfuscated Slices: none. One slice, one `builds:` list; duplicate-builds report is empty, which is no evidence for a one-slice plan.
6. Groundwork first: not applicable (my shape is I).
7. Tracer first: not applicable (my shape is I).

Shape reasoning: a small bug fix, one slice, one new rule and one port method, correctness stated in dates and not in domain examples. I fits; the plan carries no slice letter and no second slice.

Minor: `[decision-row-guard]` says `indexOpenHeads` "still" removes an OPEN head, but `indexMergedHeads` (`known-pr.ts:60`) does not call `indexOpenHeads`; the plan must say where that removal happens for the new export.
