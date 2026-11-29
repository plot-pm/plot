# Testability juror: plots-documents-describe-the-automation-that-runs

Position: amend

Lens: testability. Read against `origin/main` at `e15c9d319` (2026-11-23).

## 1. Sprint goal

The plan serves the clause "a second operator follows Plot's own documents to an unattended run". A second operator who reads the README, the manifesto or the merge-queue skill today learns that a person merges and that no autonomous merger exists, which is the opposite of what fleetd does. The station table also names the levers that keep an unattended run bounded, which supports "that run has a spend cap" indirectly.

Parts that do not serve the goal: the `CLAUDE.md`/`AGENTS.md` corrections (test counts, version line, "no unit tests") and the `skills/plot/README.md:122-123` lines. They are true defects, but a second operator follows the adoption guide and the automation page, not the agent instructions. They are cheap and can stay, but they are the first slice to drop if the sprint runs short.

## 2. Load-bearing claims on current main

- `README.md:25` "a person still lands it": true, same line.
- `README.md:79`, `:114`, `:138` ("Why merging stays yours"), `:146`, `:156` ("cannot drift"): true, same lines.
- `README.md:168` "`CI: jenkins` has no connector yet": true at `:168`; the table row is at `:166`, as cited.
- `skills/plot/MANIFESTO.md:175`, `:176`, `:180` ("no autonomous merger"), `:205` ("1.0.0-beta"), correction-note format at `:37`: true, same lines.
- `skills/plot-merge-queue/SKILL.md:26` and `:84`: true, same lines.
- `skills/plot/intro-to-using-plot.md:179`: true.
- `docs/fleet-user-test.md:7`, `:19`, `:96-99`, `:278`: true, same lines.
- `CLAUDE.md:548` ("`merge` has no endpoint"), `:640` ("75 files"), `:681`, `:781`: true, and `AGENTS.md` carries the same four lines at the same numbers.
- `test/reconcile/` file count: moved, 212 `*.test.mjs` files now (plan says 211). The replacement text names no number, so this does not matter.
- `package.json:3` version: moved, 2.36.0 now (plan says 2.35.1). The replacement names no number either.
- `skills/plot/README.md:122-123`: true, same lines.
- `skills/plot/docs/quickstart.md`: true, 0 matches for "plugin" and "plot-init".
- `build-resolve.ts:45-46` routes `jenkins` to `buildJenkins`: true.
- The 29 undocumented keys: true. `grep -cF` returns 0 for each of the 29 in `skills/plot/scripts/plot-config.sh`. `Slice max tokens` (#3698) also returns 0.
- `skills/plot/scripts/plot-config.sh:240-242` CI entry "not yet read by the board": true, but the phrase breaks across lines 241 and 242 ("not yet" / "read by the board"). See section 3.
- `fleet-settings-store.ts:72,73,79` defaults (Auto-dispatch false, Parallel agents 3, Machine override false): true. `:212-222` file-then-config read order: true (`readSwitch`), at about the cited lines.
- The two waits: `infra/root-entries-are-allow-listed` is PR #3637, OPEN. `docs/config-comments-match-the-code` is PR #3634, OPEN. The plan's note that neither has a PR is out of date; the waits now read `waiting`, not `blocked`.

The motivation holds. No quoted stale line has been fixed since `532a0e6c6`.

## 3. Slices and their done-when

Each slice touches disjoint files and fits one agent run. Nothing it builds already exists on main: `docs/automation-spectrum.md` does not exist. The adoption guide (#3633) also describes "tier one" and "the tier-two boundary", so the two tiers would get two descriptions (section 5).

Testability, slice by slice:

- **Page** (`docs/automation-spectrum-page`). The proposed test `test/reconcile/automation-spectrum.test.mjs` checks one direction only: each key that the page names must occur in the source. The motivation's drift went the other way, with 29 keys read by code and missing from the reference. A test that only checks page-to-code passes when the next key, for example `Slice max tokens` from #3698, lands with no row. The test must also check code-to-page: enumerate the keys read by `readConfig`/`readConfigAsync`/`configKey` in `packages/*/src` and by `plot-config.sh get` in `skills/plot/scripts`, and fail when one is on neither the page nor a declared exclusion list in the test. Without that, the page has the same "cannot drift" claim as `plot-config.sh` and no check behind it.
- The default check reads only `fleet-settings-store.ts`. The table also cites defaults in `worker-loop.ts:2708,2811,2812`, `auto-merge.ts:383`, `registryd-main.ts:4124` and `fixer-attempts.ts:5`. The test must name each source file and constant it compares, or the acceptance line must say which defaults stay unchecked.
- Several acceptance lines for the page are prose that a person must judge: "states that this tier needs the plugin…", "states that deliver, the fixer, the merge arm and the release tick have no switch", "states what Plot's own repository sets for the fixer's scope". Each needs a fixed sentence or phrase that the test greps for, for example the literal sentence "no switch of their own while the supervisor runs".
- "The station table has 14 rows, numbered 0 to 13, and each row names a switch, a default and what Plot's own sets" can be a parse in the same test: count the rows and fail on an empty cell. The plan should say that the test does this.
- **README** (`docs/readme-describes-what-runs`). Its greps are objective. The new row "Your choice, off by default" and the link from the merge section need a grep each (`grep -n "Your choice, off by default" README.md`; a link to `docs/automation-spectrum.md` inside the renamed section). Today only "README links the page from the merge section" is stated, and no command checks *where* the link sits.
- **Self-description**. Greps exist for `:548` and `:781`. No grep covers `:640` ("75 files") or `:681` ("The skills have no unit tests"). Add `grep -n "75 files\|skills have no unit tests" CLAUDE.md AGENTS.md` returns nothing. The quickstart acceptance is objective.
- **Config keys**. `grep -cF "<key>" >= 1` is a one-time check. It does not stop a 30th key, which is the stated failure. The code-to-page test above should also assert that every enumerated key occurs in the `plot-config.sh` header; then one test keeps both references true. The acceptance `grep -n "not yet read by the board" skills/plot/scripts/plot-config.sh returns nothing` **passes on current main without any change**, because the phrase breaks across lines 241 and 242. Replace it with a positive check, for example `grep -n "build-resolve.ts" skills/plot/scripts/plot-config.sh` inside the `CI` entry, or `grep -c "not yet"` over lines of the CI entry.
- **Manifesto**. The greps and the note format are objective. The precondition (both maintainers' go) is checkable if the plan names where the go is recorded: one PR comment per maintainer, named by handle. It says "in a comment on the slice's PR or in this plan's PR"; that is acceptable.
- **Link check**. "Every relative link … resolves to a file" names no command, and no link checker exists in `scripts/`, `test/reconcile/` or `ci.yml`. A reviewer then checks by eye. Either name the command (a few lines in the new test that resolve every `](relative)` target in the six files) or drop the line.

## 4. Open questions

Blocking before approval:

- `[question-page-drift]`: blocking, because it decides what the page slice builds. Recommended answer: keep the page by hand and add the two-direction contract test (code-to-page and page-to-code, plus the `plot-config.sh` header). Generation is a larger plan; the test is enough to make the drift fail CI.
- `[question-readme-merging-section]`: blocking for the slice boundary. Recommended answer: adopt the same two-maintainer condition for the "Why merging stays yours" section and move that edit into the manifesto slice. The README promise and the manifesto principle say the same thing and should change under one go.

Can stay open into implementation:

- `[question-manifesto-go]`: a precondition of the last slice, not of approval; the plan already defers that slice cleanly if the go is withheld.
- `[question-multi-repo-line]`: the line stays until answered; no slice blocks on it.
- `[question-fleet-user-test-retire]`: out of scope here; the adoption guide plan is the natural place to decide.
- `[question-release-approval-identity]`: the page can say "a person, proven by passkey" (station 13) without naming an identity.

## 5. Overlaps with related plans

- `a-guide-leads-from-install-to-the-first-autonomous-run` (#3633): both plans edit `skills/plot/docs/quickstart.md` (this plan replaces the install section and adds a last line to the page; #3633 adds a last line to the guide) and `README.md` "Configuration" (both add a link). Both define the two tiers, in `docs/automation-spectrum.md` and `docs/adoption-guide.md`. One page must own the tier definition and the other must link it, or the two will drift. Order: the quickstart install rewrite should land first, and #3633's link line second.
- `github-refuses-a-merge-into-a-red-main` (on main): adds a required `plot/main` status. Station 8 ("A person does it": `gh pr merge --match-head-commit`) and the replacement text for `README.md:25` and the merge-queue skill must name that GitHub refuses a merge into a red main. The station 8 "needs" list must add `plot/main` once that plan's slice merges. The page slice reads the source again on its day, but the test does not catch this; a reviewer must.
- `the-default-runner-has-a-spend-cap` (#3698): adds `Slice max tokens`. It must appear in the `plot-config.sh` header list (the count becomes 30) and in station 4's switch column. With the code-to-page test, the later of the two changes fails CI until the key is documented, which is the desired order dependency.
- The two waits (#3637, #3634) are open PRs; `plot-config.sh` and `CLAUDE.md`/`AGENTS.md` are shared files with them.

## 6. Required changes, most important first

1. Make the page's contract test check both directions: every key that code or shell reads (`readConfig`, `readConfigAsync`, `configKey`, `plot-config.sh get`) appears on the page and in the `plot-config.sh` header, or on a named exclusion list in the test. Compare each documented default against its named source constant, not only `fleet-settings-store.ts`. This replaces the one-time `grep -cF` acceptance and answers `[question-page-drift]`.
2. Replace the vacuous and prose acceptance lines with checks a command answers: the `not yet read by the board` grep (it passes today because the phrase breaks across lines 241-242), the "states that…" lines for the page (fixed phrases the test greps), the missing greps for `CLAUDE.md:640` and `:681`, and the relative-link line (name the command, or drop it).
3. Settle the tier definition between this page and `docs/adoption-guide.md` (#3633): one page owns it, the other links it. Add `plot/main` (from `github-refuses-a-merge-into-a-red-main`) to station 8 and to the merge-related replacement texts, and add `Slice max tokens` (#3698) to the key list.
