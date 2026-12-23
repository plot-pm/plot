# Estate juror verdict

Position: amend

## (a) Does it already exist

No. Nothing in the tree dates an index row against a plan.

- `planAdditionDates` does not exist. Only `planAdditions` (sha) is in `ports/refs.ts:764`, `refs-git.ts:1163` and `refs-fixture.ts:502`.
- `indexMergedHeadsSince` does not exist. `indexMergedHeads` is at `known-pr.ts:60` and reads neither `mergedAt` nor the plan.
- `indexSettlesBranch` is at `known-pr.ts:187`, as the plan says.
- `PrIndexRow.mergedAt` exists (`entities/pr-index.ts:83`), optional, host-spelled. The guard has data to read.

Cited lines hold at the current tree:

- `queue-reading.ts:400`: holds.
- `queue-reading.ts:438-446`: holds (`new Set([...merged, ...provenFor(plan)])`).
- `registryd-main.ts:888`: holds (`subjectProvenOf`; the `contains` check against the adding commit is at :912).
- `registryd-main.ts:1251`: holds.
- `registryd-main.ts:1307`: holds (`subjectProven`).

## (c) Does the account hold: the fix is bypassed on the main path

`readQueue` builds `merged` from `listing.merged` (`queue-reading.ts:400`), and `listing.merged` already carries the index heads. In the delta path, `mergedBranches` (`registryd-main.ts:1251`) does `new Set([...deltaHeads, ...indexMergedHeads(store?.rows ?? []), ...carriedHeads])`. fleetd takes this path whenever the store is complete. The aged path unions `carriedHeads` the same way (`withCarried`, :1223).

So the old row reaches the queue through `listing.merged` even after the per-plan `indexMergedHeadsSince` guard is added to :400. The plan keeps that union unguarded. `[question-listing-union]` recommends "no, in this slice", which leaves the slice failing its own test: "index row for bug/x merged before the plan was added leaves the slice claimable". That test goes green only on a fixture whose `mergedBranches` stub omits the index heads. In production, with a complete store, the slice stays `already-merged`.

Required amendment, either of these:

- Make `mergedBranches` return the host heads and the index rows separately, and take the index heads out of `listing.merged`. Callers other than the queue need the union kept.
- Take the fix in the listing and state that the queue guard is only half of it.

Also not covered:

- The host listing's own heads (`mergedHeads(answer.rows)`) and the `carriedHeads` have the same reused-name exposure for any PR in the newest 500. The date guard cannot apply to them, because they carry heads without dates. The plan names this for the listing only. It never says the queue fix is partial for the same reason.
- `landedWithoutListing` (`queue-reading.ts:678`) runs only when `!listing.whole`. In the whole and delta paths the guard does nothing for the index heads already in `listing.merged`.

## (b) Siblings

- No contradiction with `fleetd-reuses-a-not-merged-reading`. That plan changes the memo bound. It does not touch which index rows count. The merge order in the Notes is sound; both edit near `queue-reading.ts:330-455` and `registryd-main.ts:1306`.
- Layering is fine. The new `Refs` method follows `planAdditions`, and the controller calls the domain.
- `a-merge-subject-proves-a-landing-the-host-cannot` supplies the model. The date guard here is that plan's "adding commit" definition applied to index rows.

## (d) Cost and ordering

- The cost claim is plausible. `planAdditionDates` is one extra `git log` per plan dir, the same walk as `subjectProvenOf`. The plan does not say whether it reuses that walk's result or runs a second walk per tick. Specify one shared read, or accept a doubled git cost per tick.
- Merge order "other plan first, then this" is consistent.

## Other findings

- `mergedAt` is "as the host spelled it". For Bitbucket it comes from `updated_on` (`pr-refresh.ts:1124`), frozen at the first MERGED sight. A stale row first observed merged after the plan was added gets a late `mergedAt` and still settles the reused name. The plan's "errs toward asking the host" claim (`question-date-precision`) holds for committer date skew and not for this Bitbucket case. Name it.
- `pr-list` carries no `mergedAt` (`registryd-main.ts:1204` comment). Rows written from the plain listing may have none, and the guard then settles nothing from them. This is safe but cuts the saved calls. The plan should measure how many merged rows carry `mergedAt` before it claims no regression.
- The CLAUDE.md "Decision Reads The Index" doc update is right to include.
