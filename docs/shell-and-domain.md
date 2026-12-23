# A shell script asks the domain

Plot's rules live in `packages/domain`. Its scripts live in `skills/plot/scripts` and run in bash. This document answers three questions about the seam between them, and no more:

1. **When does a shell script call the domain rather than duplicate it?**
2. **Where does the call go?**
3. **How does a test prove a duplicate agrees?**

It settles the estate's existing practice. `plot-pr-merged.sh` is sourced by six scripts and asks `gh` itself, while the TypeScript host adapter's `prMerged` (`adapters/host/host-shell.ts`) asks `plot-host.sh pr-merged` — two LOOKUPS answering *did this land*, the most consequential refusal here, deliberately implemented twice and held together by `corpus/pr-merged.corpus.test.ts`. The RULE is not the duplicate: both sides reach `rules/landed.ts`, the shell through `board/plot-landed.mjs`, and one implementation cannot disagree with itself. `plot-approve.sh` pays a `node` hop once per run and holds no copy of the transition rule. Both are correct, and the difference between them is measured rather than preferred.

## 1. When a shell script calls the domain

**The cost rule is a measurement.** Measured 2026-09-07 on this machine: bare `node -e ''` starts in **34 ms**, and a shipped bundle under `skills/plot/scripts/board/` answers in **39 ms**.

| how often the script runs | what it does |
|---|---|
| once per operator command | **calls the domain.** 39 ms against a command a person waited to type is free. |
| once per subject in a loop | **may duplicate the rule**, and a test holds the pair. |

`plot-approve.sh` and `plot-deliver.sh` are the first case: each pays one hop through `board/plot-transition.mjs`, and `plot-deliver.sh` pays a second through `board/plot-ask.mjs`.

**One `node` start may replace several `bash` starts, and then it is cheaper.** The cost rule above compares one hop against nothing. `the-gates-are-launchers` (2026-10-10) found the case where the comparison is one hop against five: every Bash call starts the five `plot-*-gate.sh` PreToolUse hooks, each paying its own `bash` and `jq`. Measured on `main` at `c9d63311d` for `ls -la` (no commit, no gated script): the five shell gates cost **70.5 ms wall and 59 ms CPU** summed, and one `bash` → `exec node` launcher over a small bundle costs **33.9 ms wall and 28 ms CPU**. Five launchers would cost 140–310 ms CPU, so the shape that costs less than what it replaces is one launcher over one bundle that answers every gate: `plot-gates.sh` over `board/plot-gate.mjs`. This is inside the *purpose* of the rule (less CPU per call than the shell it replaces) and outside its *letter* (the table has no fan-in row). The acceptance test is therefore relative, not a fixed figure — no more CPU than the shell gates at the same load — and `scripts/measure-gates.ts` takes it.

**The boundary is the frequency, not the caller's language and not the rule's importance.** `plot-approve.sh` runs once per operator command and calls the domain for a lifecycle transition. `plot-pr-merged.sh` answers *did this land* and is duplicated, because it is sourced inside loops.

**The target: a command is a JS entry point.** `the-shell-shrinks-into-the-domain` names it directly — a command goes entry → domain → port → adapter, the layering rule above. A `.sh` file that remains is a **launcher**: it resolves its bundle and `exec`s it, and decides nothing. `skills/plot/scripts/README.md`'s *kind* column names which scripts already are one and which still hold a decision or a looped duplicate the rest of this section allows.

**The price: a new declared duplicate pays in lines, not just in prose.** Both seams this section permits — the looped duplicate above and the quoted heredoc in §2 — remain allowed, and both now cost: `scripts/check-shell-lines.sh` ratchets the shipped shell's size against its merge base, so a change that adds a new duplicate must remove an equal number of lines elsewhere in the same change. The unit is commands per line (`a; b`, `a && b` and `x; fi` count two), so joining statements is not a payment. The gate stores no number and grants no exemption for a declared duplicate; the price is paid in the same diff that incurs it.

**A rule that cannot be asked refuses.** Where a script calls the domain, `node` missing, an import failing, or the module throwing must leave the script refusing, not proceeding. Silence is never permission.

**Refusing means not taking the action the rule would have licensed, which is not always stopping.** The test is what the refusal WITHHOLDS, not whether the script continues.

## 2. Where the call goes

There are two seams, and which one applies follows from where the script ships.

**A shipped bundle under `skills/plot/scripts/board/`.** This is the seam for a script that ships in the published npm package, where `packages/` does not exist. `plot-movable.mjs`, `plot-landed.mjs`, `plot-branch-state.mjs`, `plot-task.mjs` and their siblings are each one entry point in `packages/board/src/server/entry/`, bundled by `pnpm build:board`, resolving in both the repo checkout and the published layout.

- **One bundle per question.** `plot-ask.mjs` answers `board` from the board's scan, so a rule question routed through it pays for a scan. A bundle that spawns nothing gets its own artifact.
- **Tab-separated in, tab-separated out**, where the caller is bash reading one line per subject. A JSON round trip means `jq` per line — a second process to avoid a second format.
- **A new bundle is a new entry point plus a `build.ts` block.** `main` builds its own bundles after every merge (`build-bundles.yml`) and a pull request carries none (`scripts/check-no-bundle-diff.sh`) — `a-branch-carries-no-built-bundle`'s contract, adopted whole here.

**A quoted heredoc importing the rule directly.** This is the seam for a script that runs only inside the plot checkout. The script imports the rule through a path derived from its own `BASH_SOURCE`, never from the cwd: Node strips the types, so there is no build step between the script and the decision. No shipped script uses this seam on 2026-12-19.

**Never `plot-ask.mjs` for a new rule.** It is the board controller's entry point and it runs the board scan. A rule question routed through it buys a scan nobody asked for.

## 3. How a duplicate is held

**Neither side is authoritative. The test says they agree.**

A duplicated rule joins the corpus tier at `packages/domain/corpus/`, which already compares adapters against production over this repository's live estate. A rule-versus-shell comparison is the same shape with a different pair:

> **Read every X on the estate, score it both ways, assert equal.**

The comparison is parameterised over what is read. Production supplies the *readings* and its own *verdict*; the domain rule re-scores the same readings; the two verdicts are compared. Production's parsing is never reused to build the domain's input in a way that could only agree — the readings are the wire's own fields.

**A disagreement names both answers and the subject.**

```
the-scripts-say-slice :: state :: shell=open rule=withdrawn
```

`describeDisagreement` in `corpus/compare.ts` renders this, and one empty-array assertion collects every disagreement rather than failing on the first. One item disagreeing and every item disagreeing are different findings pointing at different bugs.

**A known divergence is declared, not skipped.** Where the shell answers a case the domain cannot yet express, the comparison lists those subjects by name with the reason, and asserts the list is exactly what is expected — so the divergence shrinks when the plan that closes it lands, and a *new* one still fails.

**On a disagreement the branch stops.** Which side is wrong is judgement. Adjusting either side to make the comparison pass is the one move forbidden — it is the permissive failure, and it cements a production bug behind a green test.

**A comparison that can only pass proves nothing.** Every rule comparison asserts a floor on its corpus size and asserts that the corpus exercises each answer the rule can give. A universal claim over an empty set is true.

## The first comparison

`corpus/sprint-score.corpus.test.ts` compares `scoreItem` (`entities/sprint.ts`) against what `plot-sprint-release.sh` reports over every MoSCoW item in every sprint file on the estate — 47 sprint files on 2026-12-19, exercising `done`, `open` and `disputed`.

It was the smallest case on purpose: 12 lines of bash, one function. **Proving the contract on the smallest case is the point** — and the case was small enough to go the whole way, so the 12 lines are gone and the script now asks.

It carried a declared divergence until 2026-09-08, and that divergence is now closed rather than described. `item_state` takes a third reading — `delivered: "none"`, meaning the item names no plan — and takes such an item at its checkbox; `scoreItem` had no way to say *no plan named*, so it read the same item as `disputed`. [`a-sprint-item-has-one-scorer`](plans/2026-09-07-a-sprint-item-has-one-scorer.md) gave the domain `PlanDelivery`, and the comparison now skips no item.

**AND `plot-sprint-release.sh` STOPPED BEING THE SECOND IMPLEMENTATION.** The same plan made it CALL `scoreItem` through `board/plot-sprint-score.mjs` — section 1's first case, a script that runs once per operator command — so the pair this file compares is now a rule against the shipped shell that asks for it. The comparison is worth no less for that: it is what proves the wire carries the shell's readings unchanged, and it is what fails if the two ever part again.

## The merge-lookup comparison

`corpus/pr-merged.corpus.test.ts` compares `pr_merged` (`plot-pr-merged.sh`) against the host adapter's `prMerged` (`adapters/host/host-shell.ts`). It is the one comparison here whose pair is two LOOKUPS rather than a rule and its shell copy: the rule moved into `rules/landed.ts` and both sides reach it, so what can still drift is how each asks the host. The shell calls `gh` directly — `plot-pr-merged.sh`'s header states why, and `scripts/check-host-cli-callers.sh` exempts it by name — and the adapter calls `plot-host.sh pr-merged`, which calls `gh` too. One stub `gh` on `PATH` is therefore reachable by both sides, and that is what makes a single-stub comparison possible.

**The compared verdict is one boolean: may a caller treat this branch as merged.** The shell's is `pr_merged`'s exit code 0; the adapter's is an `ok` result whose value is `merged`, with a failed result, `not-merged` and `unknown` all refusing, exactly as the corpus file's header maps them. The three-valued answer is deliberately not compared — the shell has no `not-merged`/`unknown` distinction at exit-code level, so unequal vocabularies could only be made to agree by translating one into the other, which is the permissive failure section 3 forbids wearing a different hat.

**The corpus is built rather than read**, because the case the plan exists for is an EMPTY branch, and no branch on the estate is empty. Where a subject cannot be checked in, the corpus builds it; what it must never build is the READING, which comes from the shipped shell. Seven cases — an empty branch, one merged PR, a newer unmerged PR in front of a merged one, no PR, only an open PR, `gh` absent from `PATH`, and `gh` failing with an authentication error.

**Two assertions exist because the verdict sweep alone would pass without them.** The empty-branch case asserts the shell recorded no `gh` call: the stub appends its argv on every invocation, so a guard moved after `command -v gh` answers the same boolean and fails here. And the stub HONOURS `--limit`, so a lookup regressed to `--limit 1` reads only the newer unmerged PR and reports *not merged* about a branch whose work is on main — the regression measured against the live host on 2026-08-27. Both were injected on 2026-10-02 and both were caught, naming opposite sides: `subject="" (empty) :: may-treat-as-merged :: adapter=false shell=true`, and `subject="feature/masked" (newer-unmerged-in-front) :: may-treat-as-merged :: adapter=true shell=false`.

**What it leaves out is named in the file.** `pr_open` has no TypeScript counterpart to compare against, so `test/reconcile/host.test.ts` holds `pr_open ""` instead; and the comparison covers `github` only, because `_plot_merged_lookup` asks `gh` on every backend while `plot-host.sh pr-merged` also serves Bitbucket.

## The listing-page comparison

`corpus/listing-page.corpus.test.ts` compares `pagePossiblyTruncated` (`rules/listing-page.ts`) against `pr_list_report_truncation` (`plot-host.sh`). `pr-list` runs on every board refresh, so the shell keeps its copy. The corpus is built: 76 cases over GitHub and three `bb` versions, three limits, seven row counts and three envelope shapes, run through `plot-host.sh pr-list` against stub CLIs. With a limit, the shell walks `next` over Bitbucket pages and asks `walkStep` (`rules/listing-page.ts`) after every page through `board/plot-listing-walk.mjs`, one `node` start per page and at most ceil(limit / 50) per state, so the walk's stop rule has no shell copy. The rule reads each Bitbucket case through `walkToLimit`, which runs `walkStep` over the pages, and each case's paging through `listingPagingFor`, so the comparison also holds the two page-length tables together: `BITBUCKET_PAGE_LENGTHS` in `adapters/host/listing-paging.ts` and `BB_LIST_PAGE_VERSIONS` in the script.

## The ref-files comparison

`corpus/ref-files.corpus.test.ts` compares `refFilesFs` (`adapters/refs/ref-files-fs.ts`, over `rules/ref-files.ts`) against `refsGit` and `treesGit`. The duplicate here is of git itself, not of a shell script: the reader answers ref and worktree questions from the files under `.git`, so it starts no process. The corpus is this repository and a sandbox built with a loose ref over a packed one, an annotated tag, a tag and a branch of one name, `refs/remotes/origin/HEAD`, and a detached, a locked, a prunable and a locked-and-gone worktree. Linked worktrees are compared by path. A question the reader answers `unaskable` goes to git and is not compared; a reftable sandbox asserts that every method answers `unaskable`.

