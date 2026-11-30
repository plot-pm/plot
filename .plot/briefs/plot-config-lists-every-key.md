## Implementation brief — plots-documents-describe-the-automation-that-runs (slice: Config keys)

- **Plan (canonical):** `docs/plans/2026-11-21-plots-documents-describe-the-automation-that-runs.md` on `main` (read at `6b0dc143b`)
- **Approved:** 2026-11-29, jwloka, plan-PR #3631 merged
- **Branch:** `docs/plot-config-lists-every-key` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** per repository convention (`Review: pr`; `Auto-review` is on)

This slice has no wait left. It waited on `docs/config-comments-match-the-code`, which merged as #3634 on 2026-11-29 (`7c2407a96`, `4e5239fbc` are on `main`). Nothing waits on this slice except the plan's delivery.

### What to build

`README.md:156` says the full config reference lives in `skills/plot/scripts/plot-config.sh` and "cannot drift". Measured at `6b0dc143b`: `grep -cF` of each of 30 keys in that file returns 0 for every one. The keys are `Auto-dispatch`, `Parallel agents`, `Machine override`, `Auto-review`, `Auto-verify`, `Auto-design`, `Review app`, `Merger app`, `Writer app`, `Review required since`, `Checks wait`, `Correction budget`, `Slice idle after`, `Main repair bound`, `Claim stale after`, `Notify command`, `Deliver command`, `Design command`, `Verify command`, `Implement command`, `Story command`, `State branch`, `Board port`, `Local checks`, `Workflow phases`, `CI suites`, `People`, `Question escalation`, `Release directory` and `Release hold`.

Add one header entry per key to the comment block at the top of `skills/plot/scripts/plot-config.sh`, in the existing `#   <Key>   <meaning>` layout under "Known keys". Each entry states the meaning, the default, the reader (file or constant) and a pointer to `docs/automation-spectrum.md`. Take every default from its source constant, not from memory: the page already documents most of them, and `test/reconcile/automation-spectrum.test.mjs` compares each page default with its constant. Where readers disagree, say so as the plan does: `Checks wait` is 1800 s in the worker loop (`worker-loop.ts`) and 3600 s in fleetd (`auto-merge.ts`); Plot's own repository sets 3600.

Also correct the `CI` entry (`plot-config.sh:252-254` at `6b0dc143b`). It says "Recorded by /plot-board-setup; not yet read by the board." Replace it with: read by the board and by fleetd to choose the build connector (`packages/domain/src/adapters/build/build-resolve.ts`). The phrase breaks across two lines, so a one-line grep for it finds nothing; edit both lines. If #3634 already corrected the entry on `main`, leave it.

Comment lines only. No code line changes, no default changes, no new key.

### Decisions the plan settles — do not re-derive them

- **A 31st key joins the 30: `Launched pid bound`.** The contract test excludes it from the header with the reason "not named by the plan; reported to `docs/plot-config-lists-every-key` on 2026-11-29". Document it too. The count of 30 is a floor: re-run the search over `readConfig`, `readConfigAsync`, `configKey` and `plot-config.sh get` in `packages/*/src` and `skills/plot/scripts` and document any further key the test names.
- **The page is not generated from the header, and the header is not generated from the page.** The plan keeps both by hand with the contract test as the check (`[question-page-drift]`). Do not write a generator; the plan names that as a larger plan.
- **No new switch, no changed default.** The plan puts both out of scope. An entry that states a default the code does not hold is the failure this slice exists to remove.
- **Shell cost is zero by construction.** `scripts/check-shell-lines.sh` counts commands, not comments. Comment-only edits leave the count equal. Do not add a command line to pay for anything.
- **`Board port`, `Workflow phases`, `People`, `State branch` and `Release directory` are layout or board keys.** They are not on the page on purpose (`EXCLUDED_KEYS` page half). They still get a header entry here.

### Done when

The plan's Acceptance for this slice is the specification:

- `grep -cF "<key>" skills/plot/scripts/plot-config.sh` returns at least 1 for each of the 30 keys above.
- `awk '/^#   CI  /,/^#   Default branch checks/' skills/plot/scripts/plot-config.sh | grep -c "build-resolve.ts"` returns 1, and the same awk with `grep -c "not yet"` returns 0. On `main` the first count is 0 and the second is 1.

Plus, because they fail without a deliberate edit:

- **Remove every `header:` half from `EXCLUDED_KEYS` in `test/reconcile/automation-spectrum.test.mjs`** for the keys you document: `Auto-design`, `Auto-dispatch`, `Auto-review`, `Auto-verify`, `Checks wait`, `Claim stale after`, `Correction budget`, `Deliver command`, `Design command`, `Implement command`, `Machine override`, `Main repair bound`, `Notify command`, `Parallel agents`, `Question escalation`, `Release hold`, `Review required since`, `Slice idle after`, `Story command`, `Verify command`, `Board port`, `People`, `Release directory`, `State branch`, `Workflow phases` and `Launched pid bound`. Delete an entry whose only half was `header` (the test refuses an entry with no reason). Keep the `page` half where it exists. `HEADER_REASON` then has no user: remove it. Without this edit the header test passes while the exclusion list still claims the keys are undocumented, and the "every entry of EXCLUDED_KEYS is a key the code reads" test hides the drift.
- **The header test reads only the leading `#` block** (`configHeader()` stops at the first line that does not start with `#`). Put the new entries inside that block, before the first code line, or the test and `grep -cF` disagree.
- A changeset in `.changeset/<name>.md` with `'plot': patch`, the description first (at least 20 characters, which names what the header now documents), then a closing comment block with `plan: docs/plans/2026-11-21-plots-documents-describe-the-automation-that-runs.md` and `bumps:` / `skills:` / `plot: patch`. Run `./scripts/check-changeset-packages.sh`.
- Gates: `./scripts/check-shell-lines.sh pr`, `scripts/check-no-bundle-diff.sh`, `./scripts/check-helper-table.sh`. Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` config key run in CI. Do not run `test:e2e` locally. List no full suite.
- Shell growth: this slice adds none. If a command line appears in your diff, remove it.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (never `gh pr create`). When the PR exists, append `→ #<number>` to this branch's line under `## Slices` › `### Config keys` in the plan. Push the first real commit as soon as it exists. Name in the PR description any stale statement from the plan's "Motivation" that this slice deliberately keeps.

### Scope guard

This branch owns `skills/plot/scripts/plot-config.sh`, `test/reconcile/automation-spectrum.test.mjs` (the `EXCLUDED_KEYS` header halves and `HEADER_REASON` only) and one new `.changeset/*.md`. The other slices of the plan (`docs/automation-spectrum-page`, `docs/readme-describes-what-runs`, `docs/stale-self-description-corrections`) are merged. `docs/manifesto-names-the-merge-arm` is in flight and touches `skills/plot/MANIFESTO.md` and `README.md` only. No collision with this branch.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
