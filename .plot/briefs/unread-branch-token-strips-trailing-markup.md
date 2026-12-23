## Implementation brief — unread-branch-token-strips-trailing-markup

- **Plan (canonical):** docs/plans/2026-12-10-unread-branch-token-strips-trailing-markup.md on main
- **Approved:** 2026-12-10, jwloka, plan-PR #4109 merged
- **Branch:** `bug/unread-branch-token-strips-trailing-markup` (base: `main`)
- **Ends as:** one PR to main
- **Review of the code:** PR review per repo convention

The plan has one slice. Nothing waits on it and it waits on nothing.

### What to build

Issue #2859 records review findings on PR #2858. `unread_branch_token` in `skills/plot/scripts/plot-plan-meta.sh` (about `:1074`) matches `[^ \t,)`:]+` after the prefix, so the token keeps trailing punctuation and markup. The `.` test then skips `bug/foo.` as a file path, and the `*` test skips `**bug/foo**` as a glob. Result: the item never reaches `unread_branch_items`, and delivery does not refuse it. A quoted `"bug/foo"` reports `bug/foo"`. The opposite failure also exists: `record_unread_branch_item` never reads `branches`, so an item that names a branch a claim already reads is reported, and 24c prints a rewrite asking for a second claim line.

Change these places, all in shell and test:

- `unread_branch_token` strips trailing punctuation and markup, then runs the `.` and `*` tests on the stripped token, and returns every non-skipped token on the line, space-separated.
- `record_unread_branch_item` stores that list. `emit_record` rewrites each item's `branch` to its first token no claim reads, and drops an item only where every token is claimed.
- `plot-reconcile-scan.sh` gets a `print_or` helper that replaces the 23 `[ -n "$x" ] && printf '%b' "$x" || echo "…"` lines. This pays the shell growth.
- The field comment, the 24c comment and `skills/plot-reconcile/SKILL.md` (about `:208`) name `<!-- moved -->` beside `<!-- deferred: … -->`. The 24c fallback sentence is reworded.
- One changeset.

The plan is canonical. This brief orients you and records what the plan settled.

### Settled decisions — do not re-derive

- **Strip set.** Trailing run of `.` `!` `?` `;` `'` `"` `]` `}` `>` and the typographic closers `“` `”` `»` `’` `›`, written as UTF-8 bytes under `LC_ALL=C`. `_` is not in the set: the boundary class `[^A-Za-z0-9_/-]` already stops `_bug/foo_` from matching. Opening marks `„ « ‹` are boundary characters already.
- **Quoting inside the awk program.** The program sits in a single-quoted bash string. Write `'` as `\047` and `"` as `\042`. A literal `'` ends the bash string and breaks the whole script.
- **Star rule.** A trailing `*` run strips only where the boundary character the match consumed ahead of the prefix is `*` (`**bug/foo**`, `*bug/foo*`). Every other token holding a `*` stays a glob and skips: `bug/*`, `bug/foo-*`, `bug/fix*`, `bug/pref*`. Rejected: strip `*` always. It would report `bug/fix*` (prose for "every fix branch") as branch `bug/fix`. Known residue, pinned by a test: bold glob `**bug/fix***` reads `bug/fix`.
- **Per token, not per item.** Rejected: drop an item whose first token is claimed. Under a claim of `bug/x`, `- bug/x replaces the reader, see bug/y in billing` would drop whole, delivery would pass, and 24c would print "(none — …)", which reads like a clean plan.
- **The claim key is `(repository, branch)`.** The branch name alone never decides. Measured on the adopting project: plan 3853 names one branch in six repositories. With one claim line for one repository and a name-only filter, 6 items before and 0 after, so delivery passed with five repositories unread. This repository's `docs/plans` holds no such instance (0 before, 0 after over 861 plans), so a sweep here is blind to the shape. The fails-first test carries it.
  - A claim's repository: the `owner/repo` of the `→ owner/repo#N` arrow, else the word before the colon in `— <repo>:`, else the plan's own repository (the empty string).
  - An item's repository: the claim repository the item text names as a whole word. An item that names no such word, and holds no `owner/repo` token and no hyphenated letter-and-digit word that is not a branch token, names the plan's own repository. An item that names a repository no claim names belongs to that repository, so no claim clears it.
  - Build both sets (claimed branches, claim repositories) from the whole plan before judging any item. A claim can follow its item. A deferred claim counts as a claim.
  - The rule errs toward reporting. A wrong reading shows an item a person clears with a claim line or marker. A silent pass is the failure to avoid.
- **Shell budget.** `scripts/check-shell-lines.sh pr` refuses any growth in command count. Measured at `4f27712ec`: `plot-plan-meta.sh` 919 commands, three scratch implementations +27 to +31 (the claim key adds a few more). `plot-reconcile-scan.sh` 1821, and `print_or` brings it to 1775–1783 (−38 to −46). Ceiling while you work: `plot-plan-meta.sh` at or below 957 commands, checked through `check-shell-lines.sh pr`. `print_or() { if [ -n "$1" ]; then printf '%b' "$1"; else echo "$2"; fi; }`. The 24th SC2015 line (`printf '%s\n' "$desk_out" || echo`, about `:2816`) prints through another format and stays.
- **Shell only.** The wire field `unread_branch_items` keeps its shape. `PlanRecord`, `PlanSchema`, `deliver` and `plan-store.corpus.test.ts` stay as they are. No corpus pair is owed: the domain only counts the field and matches no branch token.
- **Markdown links stay out of scope.** `[bug/foo](https://x)` reads `bug/foo](https` before and after. A test pins it.
- **Carried rules.** Read an exit code, not an empty output. Absent is not false. A wrong reading must err toward reporting.

### Done when

The plan's `## Slices` `<!-- tests: … -->` comment is the specification. Assertions that exist because a naive implementation would pass without them:

- `LINES_3853` plus one claim line for `ewz-kus-contracts` gives at least 5 entries and none naming contracts. A name-only filter gives 0. This catches the silent pass.
- The same plan with one claim line per repository gives none. This catches an over-strict key.
- A claim for `ewz-kus-contracts` and `- bug/x replaces the old reader` (no repository named) gives one entry. This pins the errs-toward-reporting reading.
- `- bug/x replaces the reader, see bug/y in billing` under a claim of `bug/x` gives exactly one entry, branch `bug/y`. This catches a per-item filter.
- A claim in a later slice clears an earlier item, in two fixtures: heading dialect (`### One (Branch: bug/v)`, claim in `### Two (Branch: bug/w)`) and list dialect. A `### ` heading with no `Branch:` claims nothing, so it is no fixture. This catches a filter built while parsing.
- `bug/*`, `bug/foo-*`, `- every bug/fix* branch`, `- see bug/pref* for all`, `docs/plans/x.md`, `bug/foo.bar` and `idea/x.` give none. This catches an over-wide strip.
- `- „bug/de“` gives `bug/de` and `- «bug/ch» zitiert.` gives `bug/ch`. Both fail before the change.
- `scan-unread-branch-items.test.mjs`: the new 24c fallback sentence, and `unread_branch_items=0` for a claimed prose item.
- A fixture over a plan with every unconditional section empty pins the fallback text of the 23 `print_or` sections, one assertion per section. It passes before and after.
- `print_or` helper test: empty text prints the fallback and one newline. Non-empty text prints the `%b` expansion with no added newline.

Plus: add a changeset (description first, `bumps:` block last; package `plot` patch, `skills: plot-reconcile: patch`; a `plan:` line is optional and comes after the description). Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` key run in CI. Do not run `test:e2e`. Run `pnpm build:board` for local tests only and commit no generated bundle.

`scripts/check-shell-lines.sh pr` refuses a pull request whose shipped shell is longer than at its merge base. The `print_or` replacement pays for the parser's growth in this same change. The gate counts commands, so joining statements with `;` or `&&` is no payment. It stores no number and has no override.

New functions are arrows in TypeScript. This slice writes shell and `.mjs` tests only. Do not rewrite neighbouring declarations.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves), never `gh pr create`. The opener records `→ #<number>` in the plan. Push the first real commit as soon as it exists.

### Scope guard

Owned: `skills/plot/scripts/plot-plan-meta.sh` (`unread_branch_token`, `record_unread_branch_item`, `emit_record`, the field comment), `skills/plot/scripts/plot-reconcile-scan.sh` (section 24c and the `print_or` replacement), `skills/plot-reconcile/SKILL.md` (section 24c paragraph), `test/reconcile/parser.test.mjs`, `test/reconcile/scan-unread-branch-items.test.mjs`, and a changeset.

Not owned: `packages/domain` (`deliver.ts`, `deliverable.ts`, `fleet.ts`), `plan-store-shell.ts`, `deliverability.ts` and the corpus test. Nearby work: `scan-unread-heading-items.test.mjs` covers the heading dialect, so run it and keep it green.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
