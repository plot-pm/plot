## Implementation brief — a-foreign-branch-is-asked-of-its-own-host (slice: Foreign-slice docs)

- **Plan (canonical):** `docs/plans/2026-12-04-a-foreign-branch-is-asked-of-its-own-host.md` on `main`
- **Approved:** 2026-12-04, jwloka, plan-PR #3881 merged
- **Branch:** `docs/a-bare-foreign-branch-is-asked-here` (base: `main`)
- **Ends as:** one PR to `main`, opened with `skills/plot/scripts/plot-open-pr.sh`
- **Review of the code:** per repo convention — the PR is reviewed as a diff; CI is the authority

This slice waits on the slice above it, `bug/delivery-asks-the-foreign-reference-first` (PR #3898). The docs describe the behaviour that slice ships, so do not start before it has merged. The slice below it, `bug/a-quoted-reference-places-no-branch`, is independent text.

### What to build

Three shipped texts tell the reader to write a foreign branch bare, with no arrow, "before the foreign PR exists", and call the bare form the one checked against the right host. That is false. Verified 2026-12-04: `deliverability.ts` asks this repository's index by branch name and then `prMerged(branch)` for any branch with no `→ owner/repo#N` reference, and `plot-impl-status.sh:145-146,175` asks this repository's `pr-list --branch`. An arrow with no `#N` produces no reference (`cross-repo-reference.ts:41`), so the arrowed and the bare form behave alike. A plan author who follows the text still gets a foreign slice checked against this repository's host.

Rewrite three places:

- `skills/plot/SKILL.md`, "Slices in Another Repository": the paragraph at `:340` (starts "Before the foreign PR exists, name the branch with no arrow at all") and the last sentence of `:344` ("A foreign branch without a PR yet stays bare — no arrow, not `@branch`").
- `skills/plot/templates/plan.md:85-97`, the HTML comment on a slice in another repository.
- `skills/plot-idea/SKILL.md:236-239`, "Writing a slice for `Impl: other repo`".

Each text says: a foreign branch with no `→ owner/repo#N` reference is checked against this repository's host, the same as a same-repo branch; add `→ owner/repo#N` as soon as the foreign PR opens. The "arrow versus no arrow" contrast goes, and so does "stays bare". Keep `owner/repo@branch is not a form` and its reason. Write in the simple present and the imperative, one instruction per sentence, no hard wrap in `SKILL.md` prose (the template comment keeps its existing wrap).

Also fix the two LOW findings of #2888 where they still hold in these three texts: the split "How to decide" list in `plot-idea/SKILL.md` and the nested backticks in the template comment. Read each text first; if it no longer holds, leave it.

Add a changeset in `.changeset/` for package `plot`. Put the description first and the `bumps:` block last, with `plan: docs/plans/2026-12-04-a-foreign-branch-is-asked-of-its-own-host.md` and `skills: plot: patch, plot-idea: patch`. Never edit `metadata.version` by hand. `./scripts/check-changeset-packages.sh` refuses a description under 20 characters or a `bumps:` block first.

### Decisions the plan settles — do not re-derive them

**Do not add a refusal for an unreferenced foreign line.** The plan's open question `question-refuse-unreferenced-foreign` is left to a person. Delivery would need `branchesOf` to carry each line's foreign repository, and `slice-foreign-repo.ts:74-83` reads only the `owner/repo:` prefix form, not the free-prose `ewz-kus-portal (Bitbucket):` form, so a refusal would cover one of two written forms. This slice changes text only. No `.ts` or `.sh` file changes.

**The docs state what the code does, not what it should do.** The text must say the bare foreign branch is asked of this repository's host. It must not promise a refusal or a foreign lookup for a branch with no reference.

**Do not touch the pulse paragraph** (`SKILL.md:342`). It already states that a foreign slice with no arrow reads `foreign`; that stays true.

### Done when

The plan's tests for this slice are the specification: the existing template tests (`branchClaims`, `crossRepoReferences`, `unread_branch_items`) still pass on the documented example, and a grep over `skills/` finds no "no arrow at all" and no "stays bare".

Assertions a naive edit would pass without:

- `grep -rn "no arrow at all\|stays bare\|stay bare" skills/` returns nothing. Rewriting one of the three texts and missing the other two passes the template tests, and this grep catches it.
- The documented example line in the template still parses as one slice with a reference. Reflowing the comment must not turn the inline example into a real slice line (it sits inside an HTML comment; check the backticks).
- Both the `plot` and the `plot-idea` bumps appear in the changeset. A changeset naming only `plot` leaves `plot-idea`'s text shipped under the old version.

Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. List no full suite. The slice touches no `.sh` file, so `scripts/check-shell-lines.sh` is not at stake; if you find you need one, stop and report. After editing `skills/plot/SKILL.md`, run `./scripts/check-agents-md.sh` only if `CLAUDE.md` changed (it does not here).

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh`, which records `→ #<number>` in the plan. Never edit the plan by hand. Push the first real commit as soon as it exists. Commit message: `plot: a bare foreign branch is asked of this repository's host`.

### Scope guard

This branch owns `skills/plot/SKILL.md`, `skills/plot-idea/SKILL.md`, `skills/plot/templates/plan.md` and one new file in `.changeset/`. In flight on the same plan: `bug/delivery-asks-the-foreign-reference-first` (`packages/board/src/server/controllers/deliverability.ts` and its test) and `bug/a-quoted-reference-places-no-branch` (`rules/slice-foreign-repo.ts`). Neither touches the three texts. Do not edit the bundles under `skills/plot/scripts/board/`. `main` builds them.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
