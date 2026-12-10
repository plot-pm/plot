# plot-undeliver reads the config

> `plot-undeliver.sh` moves the index entry between the configured `Active index` and `Delivered index`, refuses when it cannot read the plan's branches or the reason holds a line break, and writes the state and the record it reports.

## Status

- **State:** Released
- **Type:** bug
- **Sprint:** plot-runs-axsy-unattended
- **Issue:** #2796, #2527
- **Review:** pr
- **Impl:** own branches
- **Approved:** 2026-12-05, jwloka, plan-PR #3907 merged
- **Started:** 2026-12-05, Jan Wloka, `bug/plot-undeliver-reads-the-index-config`
- **Started:** 2026-12-05, Jan Wloka, `bug/an-undelivery-writes-what-it-reports`
- **Started:** 2026-12-05, Jan Wloka, `bug/the-deliver-scan-test-sees-the-scan-run`
- **Delivered:** 2026-12-05
- **Released:** 2026-12-07, v2.42.0

## Changelog

- `plot-undeliver.sh` moves the plan's index entry between the paths `Active index` and `Delivered index` name, instead of `active/` and `delivered/` under the plan directory.
- `plot-undeliver.sh` refuses when it cannot read the plan's branches, and refuses a `--why` that holds a line break or a tab, instead of reverting a delivery it did not check.
- An undelivery writes `Approved` into a state line spelled in any case or without bold, and writes its `Rejected:` record inside `## Status` even where another `Rejected:` line exists elsewhere in the file.

<!-- Board impact: none beyond the index symlink, which the board does not read for decisions. No plan-format, template or docs/plans layout change. -->

## Motivation

Verified on `origin/main` at `e700e11e3` on 2026-12-05.

- **The index paths are fixed.** `skills/plot/scripts/plot-undeliver.sh:130-132` runs `mkdir -p "$plan_dir/active"`, links `../<file>` there and removes `$plan_dir/delivered/$slug.md`. `Active index` and `Delivered index` are their own config keys, which `plot-release-refs.sh` and `plot-fleet-scan.sh` read through `plot-config.sh`. In a repository that sets either key to another path, the delivered entry stays and a stray `active/` directory appears (#2796).
- **A failed branch read passes.** The branch loop at `:86` is `for b in $(bash plot-plan-meta.sh … | jq … | sort -u)`. A failure inside the substitution is not seen by `set -e`, the loop runs zero times, and the domain receives `n=0` and decides Approved. That is the case `refs-unknown` exists to refuse (#2796).
- **A multi-line reason damages the plan.** `:110` writes the header line `on\twhy\tslug\tn` to the bundle on stdin with no check of `why`. A newline in `--why` moves the rest of the reason, the reading lines and the plan into `content`, and the script writes that text into the plan file (#2796, second review).
- **`reverseDelivery` reports a write it did not make.** `packages/domain/src/rules/plan-record-edit.ts:238` matches a state bullet in any case and without bold, while the replace at `:289` matches only `State:**`. A `- **Rejected:**` line outside `## Status` sets `rejectedSeen` (`:296`), so no record is written. The script then prints `→ Approved` (#2796, second review).
- **#2527's front-matter finding is fixed.** `reverseDelivery` now flips the first `status:` and the first `phase:` key separately, quotes kept (`plan-record-edit.ts:262`, `:279-283`), and `test/reconcile/undeliver-two-format-scan.test.mjs` asserts `attention=0` after an undelivery of a two-key plan. What remains of #2527 is its other MEDIUM: `test/reconcile/deliver-two-format-scan.test.mjs:80-85` keeps a failed scan's output and asserts only `doesNotMatch(/disagrees with phase/)`, so a scan that dies early passes all three tests.

## Design

### Approach

- **The script reads the index keys.** `plot-undeliver.sh` reads `Active index` and `Delivered index` through `plot-config.sh` with today's paths as defaults, and computes the link target relative to the active index directory.
- **The branch list is read before the loop.** The list is captured into a variable with its exit status checked; a failure prints the cause and exits 1 with nothing written.
- **The reason is one field.** A `--why` that holds `\n` or `\t` refuses before any read, naming the character.
- **`reverseDelivery` replaces what it matched.** The state replace uses the same pattern as `isStateBullet`. Only a `Rejected:` bullet inside `## Status` counts as seen, so the record is written inside `## Status` whatever the rest of the file holds. `scripts/check-shell-lines.sh` ratchets shipped shell lines, so the shell slice removes as many lines as it adds.
- **The two-format deliver test asserts the scan ran.** `deliverThenScan` returns the scan's exit code, and each test asserts exit 0 and the summary line `attention=0`, as the undeliver test already does.

### Open Questions

None.

## Slices

### Index and reads

- `bug/plot-undeliver-reads-the-index-config` — `plot-undeliver.sh` reads `Active index` and `Delivered index`, refuses a failed branch read, and refuses a `--why` with a line break or tab <!-- tests: test/reconcile/undeliver-reads-slices.test.mjs cases that fail before the fix: a repo whose Plot Config sets Active index to docs/index/active/ and Delivered index to docs/index/done/ gets its link moved there and no docs/plans/active/ directory; a plot-plan-meta.sh stub that exits 1 makes the script exit 1 with the plan unchanged; --why "a\nb" exits 1 with the plan unchanged --> → #3919

### State and record

- `bug/an-undelivery-writes-what-it-reports` — `reverseDelivery` replaces a state bullet spelled in any case or without bold, and writes the `Rejected:` record inside `## Status` regardless of a `Rejected:` line elsewhere <!-- tests: plan-record-edit domain tests that fail before the fix: "- State: Delivered" and "- **state:** Delivered" become Approved; a plan with a Rejected line under Notes gets its record inside Status; the existing test that asserts the record is written nowhere is inverted --> → #3926

### Scan test

- `bug/the-deliver-scan-test-sees-the-scan-run` — `test/reconcile/deliver-two-format-scan.test.mjs` asserts the scan's exit code and its `attention=0` summary line <!-- tests: the three deliver tests fail when plot-reconcile-scan.sh is replaced by a script that exits 1; they pass on main's scan --> → #3938

## Notes

Created on 2026-12-05 from the triage of open issues for sprint `plot-runs-axsy-unattended` (2026-12-07 to 2026-12-11, release 2.42.0). Intended sprint: `plot-runs-axsy-unattended`; the sprint file is unchanged.

**Proposed MoSCoW tier:** Should, all three slices. The three slices touch different files and do not depend on each other; the heading order puts the adopter-facing slice first.

**Reshaped after checking main:** #2527's headline finding, that undeliver flips only one front-matter key, is fixed on main by `reverseDelivery` (PR #2795) and covered by `undeliver-two-format-scan.test.mjs`. The plan carries only #2527's remaining test finding. #2527's LOW findings (no repair of plans delivered before the fix, `phase=already` for a front-matter-only flip, duplicated test setup) and #2796's LOW findings (the script's header comment, unchecked reading values in `requestFrom`, the `gh` stub's `--state closed` filter, the `plan-undeliver.ts` usage example) stay on the issues.
