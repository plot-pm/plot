# The controller gate passes a print-only read of a controller's script

> The controller gate reads a `sed` print, an `awk` print, `nl` and `less` over a gated script as a read, and keeps refusing every form of those programs that can run or write.

## Status

- **State:** Released
- **Type:** bug
- **Sprint:** plot-proves-axsy-unattended
- **Issue:** #3967
- **Review:** pr
- **Impl:** own branches
- **Approved:** 2026-12-07, jwloka, plan-PR #3995 merged
- **Started:** 2026-12-07, Jan Wloka, `bug/the-controller-gate-passes-a-print-only-read`
- **Delivered:** 2026-12-08
- **Released:** 2026-12-08, v2.43.0

## Changelog

- The controller gate no longer refuses a print-only `sed` (`sed -n '1680,1720p' <script>`), a print-only `awk` (`awk 'NR>=10 && NR<=20' <script>`), `nl` or `less` that names `plot-dispatch.sh`, `plot-approve.sh`, `plot-deliver.sh` or their bundles as a file. A `sed` with `-i`, `-f`, an `s`, `e`, `w` or `r` command, an `awk` with `-f`, `system`, `getline`, a pipe or a print redirect, and a `less` with a `+` command still count as a run.

<!-- Board impact: none. A matching rule in `packages/domain/src/rules/` and the gate bundle built from it. No plan format, no template, no helper script, no docs/plans layout change. -->

## Motivation

Issue #3967 reports that on 2026-12-07 the controller gate of plot 2.39.0 refused `sed -n '1680,1720p' skills/plot/scripts/plot-dispatch.sh` and an `awk` range print over the same file as a dispatch action. The workaround is the Read tool.

### Measurement

Measured on 2026-12-07 on `origin/main` at `1a37fdf35` (after 2.42.0), with each command fed as a PreToolUse Bash call to `node skills/plot/scripts/board/plot-gate.mjs --all` in the main checkout. Exit 2 is a refusal.

| command | exit |
| --- | --- |
| `sed -n '1680,1720p' skills/plot/scripts/plot-dispatch.sh` | 2, `plot-dispatch.sh is a controller-owned action` |
| `awk 'NR>=1680 && NR<=1720' skills/plot/scripts/plot-dispatch.sh` | 2 |
| `awk 'NR>=1680 && NR<=1720 {print}' skills/plot/scripts/plot-dispatch.sh` | 2 |
| `less skills/plot/scripts/plot-dispatch.sh` | 2 |
| `nl -ba skills/plot/scripts/plot-dispatch.sh` | 2 |
| `sed -n '1,5p' skills/plot/scripts/plot-approve.sh` | 2 |
| `sed -n '1,5p' skills/plot/scripts/board/plot-deliver.mjs` | 2, names `plot-deliver.sh` |
| `cat`, `grep -n`, `head -20`, `tail -20` over `plot-dispatch.sh` | 0 |
| `cat -n skills/plot/scripts/plot-dispatch.sh \| sed -n '1680,1720p'` | 0 |
| `bash`, `./`, `sh -c '…'`, `source`, `.` over `plot-dispatch.sh`; `node …/plot-deliver.mjs x`; `echo …/plot-dispatch.sh \| xargs bash` | 2 |
| `sed -i '' 's/a/b/'`, `sed -n '1p;e …/plot-dispatch.sh x'`, `awk '{system("…/plot-dispatch.sh x")}'` | 2 |

### The matcher

`controllerInvocation` (`packages/domain/src/rules/ci-suite.ts:376`) splits the command into segments and skips each segment that `isReadSegment` (`ci-suite.ts:578`) admits. Every other segment goes word by word through `scriptNamed`, which matches any word whose basename is a gated name, so a file operand counts the same as a program. `isReadSegment` delegates to `isReader` (`ci-suite.ts:126`), whose `READERS` set (`ci-suite.ts:68`) holds `cmp`, `diff`, `cat`, `ls`, `grep`, `head`, `tail`, `wc`, `shasum`, `sha256sum`, `stat`, `test` and `[`. `sed`, `awk`, `nl` and `less` are not in it, so their segments are scanned and the file operand reads as a run. `controllerGateArm` (`packages/domain/src/rules/controller-gate.ts:634`) only selects which arm of the gate applies and plays no part in this.

### A decision this plan reverses

Two earlier plans kept `sed` and `awk` refused on purpose. `the-controller-gate-reads-a-grep` (#2706, Released 2.29.0) states: "`sed` runs with an `e` command and writes with a `w` flag, `awk` runs through `system()`, and a gate that parses either script is more code than one rewrite per use justifies." `controller-gate-refuses-read-only-commands` (#2530, Released 2.31.0) kept that decision because "nothing measured since changes that cost". #3967 is the third report of the same refusal, after #2530 and #2706. This plan does not parse `sed` or `awk` scripts: it admits one closed print-only grammar per program, and every script outside the grammar keeps refusing. The plan PR is where a reviewer confirms or refuses the reversal.

## Design

### Approach

One arrow function, `isPrintRead(words)`, in `packages/domain/src/rules/ci-suite.ts`, joins `isReader`'s answer beside `isProcessRead`. It reads the segment again with `readShell`, as `isProcessRead` does, so quoted operands are read as their values. It answers `true` only when the segment is one simple command that `readShell` reads, holds no heredoc and no word that executes, has a plain program word with no `=`, and matches one of these forms:

1. **`sed`.** Every option is one of `-n`, `--quiet`, `--silent`, `-E`, `-r` or `-e <script>`. The script is the `-e` values, or the first operand where no `-e` is given. Each `;`-separated command of the script matches `ADDR(,ADDR)?CMD` or `CMD`, where `ADDR` is a line number, `$` or `/re/` with no `/` or `\` inside `re`, and `CMD` is `p`, `d`, `=` or `q`. Every other operand is a file. Any other option (`-i`, `--in-place`, `-f`, `-s`, `-z`, `--posix`) and any other command (`s`, `e`, `w`, `W`, `r`, `R`, `y`, `{`, `!`, `a`, `i`, `c`) answers `false`.
2. **`awk`, `gawk`, `mawk`.** Every option is `-F <sep>`, `-F<sep>` or `-v <name>=<value>`. The program text is the first operand. It holds none of `system`, `getline`, `|`, `@` and no `>` after a `print` or `printf` within the same statement (`/\bprintf?\b[^;{}]*>/`). A `>` or `>=` comparison outside a print statement is allowed, so `NR>=1680 && NR<=1720` passes. Every other operand is a file. Any other option (`-f`, `--file`, `-i`, `--include`, `-l`, `--load`, `-E`, `--exec`, `--source`) answers `false`.
3. **`nl`.** Any option and operand. `nl` runs no operand.
4. **`less`.** No word starts with `+`, and no option is `-k`, `--lesskey-file` or `--lesskey-src`.

`isReadSegment`'s guards stay in front of the new predicate: a substitution, an assignment or `env` prefix still makes the segment a run. A form that the grammar does not admit stays a run, so an ambiguous command keeps refusing.

`awk` stays in `RUNS_TEXT` (`ci-suite.ts`), so an `awk` segment that `isPrintRead` refuses is still scanned inside its program text by `gluedScript`, as #3145 made it.

The change widens `isReadSegment`, and three callers read it: `controllerInvocation` and `controllerHttpAction` through `nonReadSegments`, `withoutDataLists` for a `for` loop whose body only reads, and `unpinnedMerges` (`controller-gate.ts:249`). Each gains the same reads and nothing else.

The refusal text does not change. The measurement shows that a refused read of `plot-deliver.mjs` names `plot-deliver.sh`; after this change that read passes, so no refusal shows it.

### Known holes, unchanged

`sed -n '1,$p' …/plot-dispatch.sh | bash -s x` passes after the change, the same as `cat …/plot-dispatch.sh | bash -s x` passes today. #2706 pinned that hole for every reader, and this plan adds a `sed` row to the same pin.

### Out of scope

- `rg`, because `--pre` runs a program and `RIPGREP_CONFIG_PATH` can set it.
- `more`, `bat`, `od`, `xxd`, `file`, `git blame`. No report names them.
- A `sed` script with `s///` and no `e` or `w` flag. The grammar stays print-only.

### Open Questions

- [x] `[decision-reverse-2706]` Does the plan reverse #2706's and #2530's decision to keep `sed` and `awk` refused? Yes, for the closed print-only grammar above only; every other `sed`, `awk`, `nl` and `less` form keeps refusing. Decided by jwloka on 2026-12-07.

## Slices

### Print-only reads

- `bug/the-controller-gate-passes-a-print-only-read` — `isPrintRead` admits a print-only `sed`, a print-only `awk`, `nl` and `less` into `isReadSegment`, and every other form of those programs stays a run <!-- builds: isPrintRead, the print-only reader forms of the controller gate --> <!-- tests: failing first in packages/domain/test/ci-suite.test.ts — split `sed and awk stay refused on purpose` (:309-313): `sed -n '1680,1720p' skills/plot/scripts/plot-dispatch.sh`, `awk 'NR>=1680 && NR<=1720' skills/plot/scripts/plot-dispatch.sh`, `awk 'NR>=1680 && NR<=1720 {print}' …/plot-dispatch.sh`, `awk 1 …/plot-dispatch.sh`, `nl -ba …/plot-dispatch.sh`, `less …/plot-dispatch.sh`, `sed -n '1,5p' …/plot-approve.sh`, `sed -n '/claim/p' …/board/plot-deliver.mjs`, `for f in plot-dispatch.sh; do sed -n 1p $f; done` give null; `rg -n x …/plot-dispatch.sh` stays 'dispatch'; still refused: `sed -i '' 's/a/b/' …/plot-dispatch.sh`, `sed 's/a/b/e' …/plot-dispatch.sh`, `sed -n 'w /tmp/x' …/plot-dispatch.sh`, `sed -n '1p;e …/plot-dispatch.sh x' README.md`, `sed -f p.sed …/plot-dispatch.sh`, `sed -n "1,5p" $(…/plot-dispatch.sh x)`, `awk '{system($0)}' …/plot-dispatch.sh`, `awk '{print > "/tmp/x"}' …/plot-dispatch.sh`, `awk '{print | "sh"}' …/plot-dispatch.sh`, `awk -f p.awk …/plot-dispatch.sh`, `less '+!bash x' …/plot-dispatch.sh`, `bash …/plot-dispatch.sh x`, `./skills/plot/scripts/plot-dispatch.sh x`, `sh -c '…/plot-dispatch.sh x'`, `node …/board/plot-deliver.mjs x`, `echo …/plot-dispatch.sh | xargs bash`, `source …/plot-dispatch.sh`, `. …/plot-dispatch.sh` give their action; :457 and :477 unchanged; pin `sed -n '1,$p' …/plot-dispatch.sh | bash -s x` at null beside #2706's `cat` pin; test/reconcile/controller-gate.test.mjs:870-876 `sed stays refused on purpose` becomes status 0 and is renamed to cite #3967, with one status-2 row for `sed -i '' 's/a/b/' ${D}`; TSDoc of controllerInvocation, isReadSegment and withoutDataLists names the new forms; changeset 'plot': patch naming this plan --> → #3999

## Notes

Created on 2026-12-07 from issue #3967. The reproduction ran the main checkout's built gate bundle at `1a37fdf35`; a probe from a linked worktree proves nothing, because `controllerGateOf` allows every call there (`2026-11-04-controller-gate-refuses-read-only-commands`, *Where a probe proves nothing*). The reconcile hook test runs the built bundle: run `pnpm build:board` before the local run, and restore the generated paths before the push.
