# Verification panel: the-release-section-yields-to-an-extension

Judged at 5d1135cecb0b6c5dbf65c49a7c3b8e565251916e (the delivery commit), against the merged PRs #4285 and #4286.

Reconcile: unanimous, supported (deliverable, behaviour, changelog).

| Claim | deliverable | behaviour | changelog |
|---|---|---|---|
| 1. `replaces: ["release"]` hides the section behind a pointer | supported | supported | supported |
| 2. No hand-merge command for the release PR | supported | supported | supported |
| 3. Each absence said once | supported | supported | supported |

## What each juror looked at

- **deliverable** read both diffs against the plan's Design section and ran the domain unit tests (29) and the board unit tests (37) in the pin tree. It found every listed deliverable: the loader's `replaces` handling, `KNOWN_REPLACEABLE`, `releaseSectionShown`, `replaces` in `GET /api/extensions`, the TSDoc, the tests with the counts raised by one, and the patch and minor changesets.
- **behaviour** ran the same unit tests plus a script against the pin tree's real code. The script loaded extension modules from disk and fed the listing to `releaseSectionShown` with no extension, a non-array value, the unknown names `Release` and `42`, and two owners. It also rendered `ReleaseSection` and counted the visible phrases.
- **changelog** read both changesets and the plan's changelog against the diffs and ran the unit tests (61). It found no promise that was not built and no built change that the notes misdescribe.

## The gap all three share

No juror rendered the Planning tab. The pointer line in `App.tsx` ("Release: on the <label> tab") and its tab switch were read, not executed. Its one test is the stubbed browser test, which the brief excluded because the operator's board runs on port 7777. CI ran that test on both PRs (`board-integration`, `validate`), so the gap is in this panel's evidence, not in the delivery's.

## Minor notes, no claim affected

- The plan says "a link to that tab". The code renders a button that calls the tab setter. It does what the claim asks.
- The minor changeset does not quote the pointer's wording or name the first-owner rule.
- While the board refuses writes, the block reason replaces both captions, so each absence then shows zero times. That is the existing write-gate behaviour, not a repeat.
