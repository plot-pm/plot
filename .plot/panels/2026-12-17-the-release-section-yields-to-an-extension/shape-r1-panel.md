# Shape panel, round 1 — the-release-section-yields-to-an-extension

Reconcile: unanimous, amend (one juror, `shape-and-slices`).

Shape: the juror commits I, and the author's letter is I. The author first wrote A and corrected it to I before the juror ran; the juror read a blind copy carrying neither letter.

## What the juror found

- **A malformed `replaces` skips the whole extension.** `BoardExtensionModuleSchema` (`packages/board/src/contract/extension.ts:68`) is a non-strict object, so a `replaces` key is dropped today and the extension loads. A typed field makes `replaces: "release"` or `["Release"]` fail the parse, and `loadRoot` (`packages/board/src/server/extensions.ts:132`) skips the extension. This contradicts the plan's own reason for ignoring unknown names. Confirmed by the moderator against the code.
- **The rule's input was unnamed.** `App.tsx:447` stores the `shownExtensions` result, not the raw listing. Confirmed by the moderator. The plan now names that filtered state as the rule's input.
- Outside the plan's scope: where no release PR is open, the PR line and the Approve caption print the same reason. Recorded as an Open Point.

## What the juror looked at

The juror read the blind plan and the source with `wc`, `grep` and `sed`. It ran no tests and no build. Both findings are readings of the code, which the moderator re-read at the cited lines.

## Shared blind spot

One juror cannot disagree with itself. The panel did not question whether the pointer line belongs in the public board at all, and it did not read plot-factory's extension.

Cited original: no
Cost: 72 s, 167553 tokens
