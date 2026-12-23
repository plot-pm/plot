# The stale tally compares whole slugs

> `plot-reconcile-scan.sh` section 13 skips a finding when its slug is a substring of a slug already reported in the same sprint file, so an unticked item whose plan is delivered or released goes unreported and `stale_tally=` undercounts; the de-duplication compares whole slugs, and the comment above the double-claimed section carries its real number.

## Status

- **State:** Released
- **Type:** bug
- **Sprint:** public-plot-narrows-to-planning
- **Issue:** #4256
- **Assignee:** jwloka
- **Review:** pr
- **Impl:** own branches
- **Approved:** 2026-12-15, jwloka, plan-PR #4258 merged
- **Started:** 2026-12-15, Jan Wloka, `bug/the-stale-tally-compares-whole-slugs`
- **Delivered:** 2026-12-15
- **Released:** 2026-12-19, v3.1.0

## Changelog

- The stale sprint tally reports `foo` and `foo-bar` separately when both are unchecked and both plans are delivered or released. `stale_tally=` counts both.
- The comment above the double-claimed branches section reads 14, the number its header prints.

<!-- Board impact: none on the plan format, the template, the helper scripts or the `docs/plans` layout. The board reads no `stale_tally=` count. -->

## Motivation

Issue #4256 was seen while reviewing #3667 and measured on 2026-12-15. Verified on `origin/main` on 2026-12-15, no merged change since 2026-12-10 touches the section:

- **The de-duplication matches a substring.** `skills/plot/scripts/plot-reconcile-scan.sh:1864-1868` keeps `seen_stale_in_sprint` as a newline-separated list and tests `case "$seen_stale_in_sprint" in *"$local_slug"*) continue ;;`. After `foo-bar` is recorded, `foo` matches the list and `continue` skips it before `lookup_plan_phase` runs.
- **The finding is lost and the footer undercounts.** The skipped item never reaches `stale_tally_out` or `n_stale_tally`, so the footer line `stale_tally=` reads lower than the number of stale items.
- **The comment is misnumbered.** The header at `:1888` reads `# 12. Double-claimed branches`, while the section prints `== 14. Double-claimed branches` and runs after section 13.
- **No test covers nesting.** `test/reconcile/scan.test.ts` section 13 (`:1725` onward) uses slugs `delivered-plan`, `released-plan` and `approved-plan`, none of which contains another.

## Design

### Approach

- **`[decision-whole-slug]` The de-duplication compares the whole slug.** The list keeps one slug per line, so the test wraps both sides in newlines: `case $'\n'"$seen_stale_in_sprint" in *$'\n'"$local_slug"$'\n'*) continue ;;`. The change replaces two lines with two lines, so `scripts/check-shell-lines.sh pr` sees no growth and needs no offsetting removal. The slug regex `[^\]]+` cannot match a newline, so a slug never spans two list entries.
- **`[decision-stays-shell]` The rule stays in the shell.** The section runs once per operator command and decides nothing beyond a de-duplication key. A domain rule would add a bundle call and lines for one string comparison, and no corpus pair is needed because no second implementation exists. "A Shell Script Asks The Domain" applies to a rule that the domain already holds, and the domain holds none for this section.
- **`[decision-comment-number]` The comment above the double-claimed section reads 14.** Only the comment changes. The printed header already reads 14. The comment above the index drift section (`# 10.`, header `== 12.`) and the other comments that trail their headers by two stay as they are, because renumbering the whole file is a diff with no behaviour change.
- **`[decision-test]` One contract test with nested slugs.** A fixture sprint lists two unchecked items, `[nest-a]` and `[nest-a-b]`, whose plans are both delivered, with `nest-a-b` listed first. The test asserts that both lines appear in section 13, that the body has the two findings, and that the footer reads the matching `stale_tally=` count. The listing order matters: it is the order in which the substring match drops the shorter slug.

### Open Questions

- [ ] `[question-other-substring-seen]` Other sections of the scan keep a seen-list with the same `*"$slug"*` shape. The slice greps `plot-reconcile-scan.sh` for each and reports any that drop a finding the same way. Recommendation: fix a hit in the same slice only when it is the same two-line shape, and file an issue for anything larger.
- [ ] `[question-renumber]` Does the file get a full comment renumbering? Recommendation: no, as above.

## Slices

### The stale tally compares whole slugs

- `bug/the-stale-tally-compares-whole-slugs` — section 13 de-duplicates on the exact slug and the double-claimed comment carries number 14 <!-- builds: the `case` pattern at plot-reconcile-scan.sh:1864-1868 and the comment at :1888 --> <!-- tests: test/reconcile/scan.test.ts, fails before the change: a fixture sprint with unchecked items [nest-a-b] then [nest-a], both plans delivered, reports both in section 13 and reads stale_tally= one higher than the existing fixture's count; before the change the nest-a line is absent --> → TBD → #4261

## Notes

Created on 2026-12-15 from issue #4256. The sprint file is unchanged and `Sprint:` stays empty until a person assigns it.

The slice stays one branch: the pattern, the comment and the test are one behaviour.

**Docs to update:** none.

**Proposed MoSCoW tier:** Should. The defect hides a stale sprint item from a person who reads the report to find items to tick, and gates nothing.
