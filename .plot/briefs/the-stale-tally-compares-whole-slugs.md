## Implementation brief — the-stale-tally-compares-whole-slugs

- **Plan (canonical):** `docs/plans/2026-12-15-the-stale-tally-compares-whole-slugs.md` on main
- **Approved:** 2026-12-15, jwloka, plan-PR #4258 merged
- **Branch:** `bug/the-stale-tally-compares-whole-slugs` (base: `main`)
- **Ends as:** one PR to main
- **Review of the code:** repo convention (CI green + review)

The plan has one slice. Nothing waits on it and it waits on nothing.

### What to build

`skills/plot/scripts/plot-reconcile-scan.sh` section 13 (the stale sprint tally) de-duplicates sprint items with a substring test. After `foo-bar` is recorded in `seen_stale_in_sprint`, `foo` matches `*"$local_slug"*` and `continue` skips it before `lookup_plan_phase` runs. The finding never reaches `stale_tally_out` or `n_stale_tally`, so the `stale_tally=` footer undercounts. Issue #4256, measured 2026-12-15.

Three changes, all in one branch:

1. Replace the `case` at about `:1864-1866` with a whole-line match: `case $'\n'"$seen_stale_in_sprint" in *$'\n'"$local_slug"$'\n'*) continue ;; esac`. The list holds one slug per line, each terminated by `$'\n'`, and the slug regex `[^\]]+` cannot match a newline.
2. Change the comment above the double-claimed section (`# 12. Double-claimed branches`, about `:1888`) to `# 14.`. The printed header already reads `== 14.`.
3. Add one contract test in `test/reconcile/scan.test.ts` (section 13 fixtures start at about `:1725`).

The plan is canonical; this is orientation.

### Settled decisions — do not re-derive them

- **The rule stays in the shell.** The section runs once per operator command and decides only a de-duplication key. A domain rule would add a bundle call and lines for one string comparison, and no second implementation exists, so no corpus pair applies.
- **No renumbering of the file's comments.** Only the double-claimed comment changes. Other comments trail their headers by two (`# 10.` over `== 12.`), and renumbering them is a diff with no behaviour change that destroys `git blame`.
- **The fix is a two-line replacement for a two-line pattern**, so `scripts/check-shell-lines.sh pr` sees no growth. Do not add lines to the `.sh` file; the gate counts commands, not lines, and joining statements with `;` or `&&` is not a payment. If the sibling fix below adds a line, remove one elsewhere in the same change.
- **Open question `[question-other-substring-seen]`, already answered for one hit.** The section that tracks `seen_in_sprint` (about `:1757`, `*"$member_slug"*) continue ;;`, the unplanned-members check) has the same substring shape. Fix it in this slice only if it is the same two-line replacement, and say so in the PR body. For any other hit that needs more than that, file an issue and do not widen the slice. Grep the file for every `*"$…"*) continue` and report each hit in the PR body, fixed or not.
- **Tests must not pass without the change.** The test would also pass against the old code if the fixture's items are listed `[nest-a]` first: the shorter slug is recorded first and `nest-a-b` does not match it. The order that exposes the bug lists `[nest-a-b]` before `[nest-a]`, so the substring test drops `nest-a`.

### Done when

The plan's `## Slices` entry is the specification. Lift these assertions:

- A fixture sprint lists two unchecked items, `[nest-a-b]` then `[nest-a]`, whose plans are both delivered. Section 13 shows both lines. This fails before the change, where the `nest-a` line is absent.
- The footer `stale_tally=` reads one higher than the existing fixture's count. It catches an implementation that fixes the output text but not the counter.
- The existing section 13 tests (delivered, released, approved, unresolvable, checked item, `attention=` unchanged) stay green.

Plus: add a changeset (package `plot`, patch, description first and the `bumps:` block last; no skill bump is needed for a script fix, so omit `bumps:` unless a skill's text changes). Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` key run in CI, and a failure there comes back as a correction. Do not run `test:e2e` locally.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh`, which records `→ #<number>` in the plan. Never edit the plan by hand, and never run `gh pr create`. Push the first real commit as soon as it exists. Commit subject: `plot-reconcile: compare whole slugs in the stale tally`.

### Scope guard

This branch owns `skills/plot/scripts/plot-reconcile-scan.sh`, `test/reconcile/scan.test.ts` and one `.changeset/*.md`. No other plan names these files in flight at dispatch. Leave the plan file, the sprint file and the board bundles untouched (`scripts/check-no-bundle-diff.sh` refuses a generated bundle in the diff).

If you find something the plan did not anticipate, report it rather than improvising outside scope.
