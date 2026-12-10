## Implementation brief — the-controller-gate-passes-a-print-only-read

- **Plan (canonical):** `docs/plans/2026-12-07-the-controller-gate-passes-a-print-only-read.md` on main
- **Approved:** 2026-12-07, jwloka, plan-PR #3995 merged
- **Branch:** `bug/the-controller-gate-passes-a-print-only-read` (base: `main`)
- **Ends as:** one PR to main
- **Review of the code:** repo convention (CI green + review)

One slice. Nothing waits on it and it waits on nothing.

### What to build

Add one arrow function, `isPrintRead(words)`, to `packages/domain/src/rules/ci-suite.ts` and call it from `isReader` (`ci-suite.ts:126`) beside `isProcessRead`. Then `isReadSegment` admits a print-only `sed`, a print-only `awk`, `nl` and `less`, and the controller gate stops refusing them. Build the gate bundle from it (`pnpm build:board`) to run the hook test; do not commit the bundle.

The failure it fixes, issue #3967 (third report after #2530 and #2706): on 2026-12-07 the gate refused `sed -n '1680,1720p' skills/plot/scripts/plot-dispatch.sh` and `awk 'NR>=1680 && NR<=1720' …/plot-dispatch.sh` as a dispatch action, and so refused `nl -ba` and `less` over the same file. Measured on `origin/main` at `1a37fdf35`, `cat`, `grep -n`, `head` and `tail` over that file exit 0 and the four programs above exit 2. Cause: `READERS` (`ci-suite.ts:68`) lacks `sed`, `awk`, `nl` and `less`, so their segments go word by word through `scriptNamed`, which reads the file operand as a run.

Model `isPrintRead` on `isProcessRead` (`ci-suite.ts:93`): re-read the segment with `readShell(words.join(' '))`, take the quote-free values, and answer `true` only for one simple command with no heredoc, no word where `executes` is true, and a plain program word with no `=`. The plan holds the full grammar; the plan is canonical, this is orientation.

### The decisions the plan settles — do not re-derive them

**Do not parse `sed` or `awk` scripts. Admit one closed print-only grammar and refuse everything else.** The plan reverses #2706's and #2530's "keep `sed` and `awk` refused" decision for this grammar only, and the plan PR (#3995) is where a reviewer confirmed it. An ambiguous form stays a run. The decision `[decision-reverse-2706]` is closed; do not reopen it.

- **`sed`:** options only `-n`, `--quiet`, `--silent`, `-E`, `-r`, `-e <script>`. Each `;`-separated command is `ADDR(,ADDR)?CMD` or `CMD`, `ADDR` a line number, `$` or `/re/` with no `/` or `\` inside, `CMD` one of `p`, `d`, `=`, `q`. Everything else answers `false`: `-i`, `--in-place`, `-f`, `-s`, `-z`, `--posix`, and the commands `s`, `e`, `w`, `W`, `r`, `R`, `y`, `{`, `!`, `a`, `i`, `c`. A `s` command with no `e` or `w` flag would be safe, and it stays out on purpose: the grammar stays print-only.
- **`awk`, `gawk`, `mawk`:** options only `-F <sep>`, `-F<sep>`, `-v <name>=<value>`. The program is the first operand and holds none of `system`, `getline`, `|`, `@`, and no `>` after a `print` or `printf` in the same statement (`/\bprintf?\b[^;{}]*>/`). **A `>` or `>=` comparison outside a print statement must pass**, or `NR>=1680 && NR<=1720` refuses, which is the reported case. A naive "no `>` anywhere" rule fails that row. `-f`, `--file`, `-i`, `--include`, `-l`, `--load`, `-E`, `--exec`, `--source` answer `false`.
- **`nl`:** any option and operand; `nl` runs no operand.
- **`less`:** no word starts with `+`, no option is `-k`, `--lesskey-file`, `--lesskey-src`. A `+` word is a command (`less '+!bash x'`).

**`isReadSegment`'s guards stay in front.** A substitution, an assignment or an `env` prefix still makes the segment a run, so `sed -n "1,5p" $(…/plot-dispatch.sh x)` keeps refusing.

**`awk` stays in `RUNS_TEXT`** (`ci-suite.ts:512`). An `awk` segment that `isPrintRead` refuses is still scanned in its program text by `gluedScript` (#3145). Do not remove it.

**Do not add `rg`, `more`, `bat`, `od`, `xxd`, `file` or `git blame`.** `rg --pre` runs a program and `RIPGREP_CONFIG_PATH` can set it; no report names the others.

**The refusal text does not change.** The one refusal that named `plot-deliver.sh` for a `plot-deliver.mjs` read now passes, so no refusal shows it.

**Known hole, pinned and not fixed:** `sed -n '1,$p' …/plot-dispatch.sh | bash -s x` passes, as `cat …/plot-dispatch.sh | bash -s x` passes today. #2706 pinned that hole for every reader. Add a `sed` row beside the `cat` pin at `null`. Closing it here would widen the plan.

**Three callers read `isReadSegment` and each gains the same reads and nothing else:** `controllerInvocation` and `controllerHttpAction` through `nonReadSegments` (`ci-suite.ts:399`), `withoutDataLists` for a `for` loop whose body only reads, and `unpinnedMerges` (`controller-gate.ts:249`). `controllerGateArm` (`controller-gate.ts:634`) is not involved.

**A probe from a linked worktree proves nothing**: `controllerGateOf` allows every call there. Reproduce and verify in the main checkout against the built bundle (`node skills/plot/scripts/board/plot-gate.mjs --all`, exit 2 is a refusal).

### Done when

The plan's `## Slices` `tests:` annotation is the specification; write each row failing first in `packages/domain/test/ci-suite.test.ts`, splitting the test `sed and awk stay refused on purpose` (around :309-313).

- **Read, give `null`:** `sed -n '1680,1720p'`, `awk 'NR>=1680 && NR<=1720'`, `awk 'NR>=1680 && NR<=1720 {print}'`, `awk 1`, `nl -ba`, `less` over `plot-dispatch.sh`; `sed -n '1,5p'` over `plot-approve.sh`; `sed -n '/claim/p'` over `board/plot-deliver.mjs`; `for f in plot-dispatch.sh; do sed -n 1p $f; done`. The `for` row catches a fix that widens `isReadSegment` and forgets `withoutDataLists`.
- **Stays `'dispatch'`:** `rg -n x …/plot-dispatch.sh`. It catches a fix that admits any program with a print flag.
- **Still refused, give their action:** `sed -i '' 's/a/b/'`, `sed 's/a/b/e'`, `sed -n 'w /tmp/x'`, `sed -n '1p;e …/plot-dispatch.sh x' README.md` (the `e` hides behind a `;` and a README operand, so only the grammar check catches it), `sed -f p.sed`, `sed -n "1,5p" $(…/plot-dispatch.sh x)`, `awk '{system($0)}'`, `awk '{print > "/tmp/x"}'`, `awk '{print | "sh"}'`, `awk -f p.awk`, `less '+!bash x'`, `bash …/plot-dispatch.sh x`, `./skills/plot/scripts/plot-dispatch.sh x`, `sh -c '…/plot-dispatch.sh x'`, `node …/board/plot-deliver.mjs x`, `echo …/plot-dispatch.sh | xargs bash`, `source …/plot-dispatch.sh`, `. …/plot-dispatch.sh`. Each over `plot-dispatch.sh` unless named.
- Lines :457 and :477 of that test file stay unchanged.
- **Hook test:** `test/reconcile/controller-gate.test.mjs:870-876`, `sed stays refused on purpose`, becomes status 0 and is renamed to cite #3967. Add one status-2 row for `sed -i '' 's/a/b/' ${D}`.
- TSDoc of `controllerInvocation`, `isReadSegment` and `withoutDataLists` names the new forms (factual API text, no history).

Plus: a changeset for `plot` as `patch`, description first, `plan: docs/plans/2026-12-07-the-controller-gate-passes-a-print-only-read.md` in the trailing `<!-- -->` block (see `.changeset/README.md`; `./scripts/check-changeset-packages.sh` checks it). The plan's changelog line is the description's source. Add `isPrintRead` as an arrow function (domain style rule). Run `node skills/plot/scripts/board/plot-local-checks.mjs` after committing and before each push, and run what it prints; `pnpm build:board` first for the hook test, then restore the generated paths before the push (`scripts/check-no-bundle-diff.sh`). The suites in `CI suites` run in CI and a failure there comes back as a correction. Run no full suite and not `test:e2e`.

`scripts/check-shell-lines.sh` refuses a pull request whose shell under `skills/` grows. This slice touches no `.sh` file; if one gets touched, pay for the growth in the same change.

### Bookkeeping

Open the PR with `../plot/scripts/plot-open-pr.sh` (use `--draft` while the work moves), which records `→ #<number>` in the plan. Do not edit the plan by hand and do not run `gh pr create`. Push the first real commit as soon as it exists.

### Scope guard

This branch owns `packages/domain/src/rules/ci-suite.ts`, `packages/domain/test/ci-suite.test.ts`, `test/reconcile/controller-gate.test.mjs` and one new `.changeset/*.md`. `controller-gate.ts` changes only if a caller needs it; the plan names no edit there. The plan names no other branch in flight on these files; check `git log origin/main -- packages/domain/src/rules/ci-suite.ts` before the first push.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
