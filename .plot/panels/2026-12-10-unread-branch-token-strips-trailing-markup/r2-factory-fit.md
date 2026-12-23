# Factory-fit verdict, round 2

Position: amend

Lens: can an unattended agent build each slice from the plan alone — sizing, order, blocking questions, and collisions with open plan PRs and open PRs that touch the same files.

## (a) The defect against origin/main

`origin/main` is `4f27712ec`, the commit the amended plan says it re-read. The three defects hold as stated, and the cited lines are true: `unread_branch_token` at `plot-plan-meta.sh:1074-1085`, `record_unread_branch_item` at `:1089-1096`, the `moved` exclusion at `:1090`, the 24c text at `plot-reconcile-scan.sh:1474-1476`, and `slices-unread` in `deliver.ts:201-211`. A scratch run of the unmodified parser reproduces each one: `bug/foo.`, `**bug/foo**` and `*bug/foo*` give no entry, `"bug/foo"` gives `bug/foo"`, and a claimed `bug/x` gives an entry.

The SC2015 count is 23 for the `printf '%b'` shape the plan names. A 24th line of the same `A && B || C` shape exists at `plot-reconcile-scan.sh:2816`: `[ -n "$desk_out" ] && printf '%s\n' "$desk_out" || echo "  (none — every desk is accounted for)"`. The triage's 24 was therefore right, and the plan's note "the triage said 24" reads as a miscount when it is not. `print_or` as written uses `%b` and cannot replace that line without changing its output, so one SC2015 line stays after the slice.

## (b) The Approach

I built the amended design in a scratch copy: a per-token `unread_branch_token` that returns every non-skipped token in line order, a strip of `.!?;'"]}>` written with `\047` and `\042`, a `*` run stripped only where the consumed boundary character is `*`, and an `emit_record` filter that rewrites each item to its first unclaimed token and drops an item whose every token is claimed. `bash -n` passes. Every fixture the slice's `tests:` comment names gives the stated result after the change and, where the plan says "fails before", a different result before (table in Evidence). The per-token rule reports `bug/y` for `- bug/x replaces the reader, see bug/y in billing` under a claim of `bug/x`, which closes the round-1 operator finding.

One ordering detail stays implicit. `- **bug/foo**.` reads `bug/foo` only if the `*` strip and the punctuation strip act as one combined run (or punctuation first, then `*`). An implementation that strips the `*` run first and then the punctuation leaves `bug/foo**` and skips it as a glob. The plan's wording "the strip set also takes a trailing `*` run" implies one combined class, which is the correct reading, but no test pins it.

## (c) Slices, size, order and tests

One slice is still the right size. The slice now holds three kinds of work in two scripts: the parser change, the comment edits, and a mechanical 23-line refactor in `plot-reconcile-scan.sh`. That is larger than round 1, but each part is small and the shell-lines gate couples them, so a split would make the first PR fail the gate. One PR is correct.

**The shell-lines arithmetic for `print_or` is correct, and the plan's margin is not.** With the `COUNT_AWK` program of `scripts/check-shell-lines.sh` under `LC_ALL=C`: `plot-reconcile-scan.sh` counts 1821 on `origin/main` and 1783 after replacing the 23 lines and adding the three-line helper, −38, exactly as the plan states. But the plan prices the parser side at +19 to +24, from the round-1 prototypes of the PER-ITEM filter. The per-token design that amendment 2 required needs more code: my scratch implementation counts 949 against 919, +30. The net is −8, so the gate passes, but the plan's "within budget by about 14 commands" is stale, and an implementation less compact than mine reaches the limit at +38 (957). An unattended agent that trusts the 14-command margin and writes a looser loop meets the gate refusal at the end, which is the failure amendment 4 of round 1 meant to remove.

**The `print_or` fallback test is underspecified.** The slice asks for "the scan's 23 `print_or` sections print the same fallback text for an empty section". No test under `test/` or `packages/` asserts any of the 19 distinct fallback strings today, except `(none — no remote ref outlives its merged PR)` once and the bare `(none)`. Five of the 23 sections are indented inside conditions (`:1407`, `:2504`, `:2633`, `:3013`, `:3259`) that depend on PR reliability, the host or `node`, so one scan over an empty fixture does not reach all 23. The test also cannot fail before the change, because the refactor preserves output; the plan does not say so. An agent can build something here, but which sections it covers is its guess.

The existing suites stay green under the scratch change: the 27 parser tests that match `unread|branch` pass, including the real-plan gate at `parser.test.mjs:3018`, and all 284 tests in `test/reconcile/scan*.test.mjs` pass with `print_or` in place.

**Open questions do not block.** `[question-same-name-other-repo]` is unticked with a recommendation, and no slice depends on it. `planOpenQuestions` is not read by the approve workflow, so it does not stop an approval.

**Collisions.** Of 16 open PRs, none changes `plot-plan-meta.sh`, `plot-reconcile-scan.sh`, `skills/plot-reconcile/SKILL.md`, `parser.test.mjs`, `scan-unread-branch-items.test.mjs` or `check-shell-lines.sh`. Among the open plan PRs, #4111 (`the-review-nits-of-october-are-fixed`) plans a one-line change at `plot-plan-meta.sh:1017` with an equal line count, in `read_notes`, away from `:1074-1096`, `:246-262` and `emit_record`; it does not collide textually and takes no ratchet room. #4104 names `plot-reconcile-scan.sh:3364` only in an answered question. `bug/the-board-reads-fleetds-listing` (#4115) touches neither script. The 23-line refactor spreads edits over `plot-reconcile-scan.sh:1144-3527`, so any later plan that edits one of those lines rebases against this slice; no open plan does today.

## (d) Round-1 amendments

1. `branches-unread` → `slices-unread`: applied; the plan holds 0 occurrences of `branches-unread`.
2. Per-token claimed test with a fails-first `bug/x … bug/y` test: applied in `[decision-claimed-excluded]`, `[decision-per-token-claim]` and the tests comment; verified by scratch run.
3. `*` kept as a glob unless a `*` opens before the token, with `bug/fix*` and `bug/pref*` tests: applied in `[decision-star-pair]`; verified.
4. Shell-lines cost named: applied in `[decision-shell-lines-paid]`, with the gate in the tests; the arithmetic for the payment is right and the parser-side estimate is stale (see (c)).
5. `_` removed from the strip set: applied, with the reason.
6. `\047` and `\042` stated: applied.
7. Fixture dialect named: applied, both dialects named and the no-`Branch:` heading excluded.
8. `"bug/foo"` and markdown-link tests: applied, plus `[decision-links-out-of-scope]`.
9. Scan test that a claim plus a prose mention does not refuse: applied in `scan-unread-branch-items.test.mjs`.
10. Blast radius recorded: applied in "Measured blast radius".

**Decisions on their merits.** `[decision-per-token-claim]` is right: the per-item filter hides `bug/y` and the scan then prints the clean-plan line, and my round-1 fixtures could not reach that case. `[decision-shell-lines-paid]` is right in kind: `print_or` is a real factoring, not statement joining, and pays the growth. Its numbers need the update below. The ticked `[question-sc2015]` is right, with the caveat that the 24th line stays.

## Amendments before approval

1. In `[decision-shell-lines-paid]`, replace "+19 to +24" and "about 14 commands" with the per-token figure: a scratch per-token implementation counts 949 (+30), so the net is −8 and the parser side may grow by at most +38. State the limit as a number the agent can check while it works (`plot-plan-meta.sh` at or below 957 with `print_or` landed).
2. Specify the `print_or` test: a direct test of the helper (empty first argument prints the fallback and a newline; non-empty prints the `%b` expansion of the text with no newline added) and a scan over a fixture that names which of the 18 unconditional sections it asserts. State that this test passes before and after, because the refactor preserves output.
3. Correct the SC2015 note: 24 lines carry the shape, 23 with `printf '%b'` and one with `printf '%s\n'` at `:2816`; say the slice leaves `:2816` as it is (or replaces it with an `if`).
4. Optional: add `- **bug/foo**.` gives `bug/foo` to the tests, which pins the combined strip run that `[decision-star-pair]` implies.

## Evidence

**Read:**

- The plan at the panel head `0e858c36b`, and the round-1 `panel.md` and `factory-fit.md` beside it.
- On `origin/main` (`4f27712ec`, after `git fetch -q origin main`): `plot-plan-meta.sh:770-800`, `:406-411`, `:1059-1100`; the 23 `|| echo` lines and the line at `:2816` of `plot-reconcile-scan.sh`, and its `:1474-1476`; `deliver.ts:201-211`; `scripts/check-shell-lines.sh` header and `COUNT_AWK`; `parser.test.mjs:948-956` and `:2895-2935`; `packages/domain/src/rules/plan-open-questions.ts`.
- The plan files of every open `idea/` PR, grepped for the two scripts, the SKILL file, the gate, `SC2015` and `print_or`; the lines found in #4111 and #4104.

**Ran:**

- `git archive origin/main skills/plot/scripts docs/plans CLAUDE.md test/reconcile scripts/check-shell-lines.sh` into a `mktemp -d` directory, with the original parser and scan copied aside.
- A Python patch of the scratch `plot-plan-meta.sh` to the per-token design, and of the scratch `plot-reconcile-scan.sh` to `print_or` (23 substitutions, helper after `set -uo pipefail` at `:300`); `bash -n` on both.
- `COUNT_AWK` under `LC_ALL=C`: `plot-plan-meta.sh` 919 before, 949 after; `plot-reconcile-scan.sh` 1821 before, 1783 after.
- 18 fixture plans through both parsers (original → patched): `bug/foo.` [] → bug/foo; `**bug/foo**` [] → bug/foo; `*bug/foo*` [] → bug/foo; `"bug/foo"` bug/foo" → bug/foo; `see bug/foo, then bug/bar)` bug/foo → bug/foo; `docs/plans/x.md`, `bug/foo.bar`, `bug/*`, `bug/foo-*`, `bug/fix*`, `bug/pref*`, `idea/x.` [] → []; `[bug/foo](https://x)` bug/foo](https → same; heading claim of bug/x with item bug/x: bug/x → []; claim bug/x with item `bug/x … bug/y`: bug/x → bug/y; `bug/x and bug/w` both claimed: bug/x → []; list claim then cited bug/y: bug/y → []; later heading claim: bug/w → []; later list claim: bug/w → []; unclaimed bug/z: bug/z → bug/z; `bug/foo!`, `'bug/bar'`, `bug/baz?`: bug/foo! → bug/foo; `**bug/foo**.` [] → bug/foo; `**bug/foo*` [] → bug/foo.
- Node 26.13.1: `node --test --test-name-pattern="unread|branch" test/reconcile/parser.test.mjs` on the patched copy, 27 of 27 pass; `node --test test/reconcile/scan*.test.mjs` on the patched copy, 284 of 284 pass.
- A grep of `test/` and `packages/` for each fallback string of the 23 sections.
- `gh pr list --state open --json number,headRefName,files` (16 PRs) filtered for the six files; `git fetch` of each open `idea/` branch and a grep of its plan.
- No shellcheck is installed, so the SC2015 count comes from the grep, not from shellcheck.
- The scratch directory is removed after this verdict.
