## Implementation brief — a-plan-names-its-shape-and-what-it-keeps (slice: Shape and slices lens)

- **Plan (canonical):** `docs/plans/2026-12-08-a-plan-names-its-shape-and-what-it-keeps.md` on `main`
- **Approved:** 2026-12-08, jwloka, plan-PR #4041 merged
- **Branch:** `feature/a-plan-names-its-shape-lens` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** per repo convention (`Auto-review: true`, the review app writes `plot/review`)

Seventh and last of seven slices, in heading order: Method skill (merged, #4050) → Shape field (merged, #4054) → Duplicate builds (merged, #4055) → Blind copy (#4058) → Shape tally (#4059) → Author step (#4061) → Shape and slices lens. No `waits:` line. Nothing waits on this slice. It writes the files the tally slice reads (`shape-r<N>-shape-and-slices.md`, `shape-r<N>-panel.md`), so `[decision-shape-round-files]` is the interface and the tally's tests are the check that the two agree.

### What to build

Prose, and one test. The slice changes `skills/challenge-the-plan/SKILL.md` so that the skill runs a second `/plot-panel` call, the shape panel, at the start of every round on both of its engines. It adds no domain rule, no bundle verb and no `.sh` line: every verb it calls (`plot-plan-checks.mjs blind`, `duplicate-builds`, `shape-tally`) and `plot-panel.mjs check` already exist on `main`.

The failure it serves: of 296 factory PRs, 25 needed fix commits after the first review. 11 of the 25 changed behaviour that already existed (Feature Overlap), and 7 of the 25 missed a failure, edge or concurrency case. No lens of the existing panel reads the plan against the code. The Contradiction lens compares a plan with sibling plans (`skills/challenge-the-plan/SKILL.md:206`), and the Estate lens asks whether the deliverable exists (`:205`). The new lens reads the plan's `### Kept behaviour` list against the code the slices touch. It also records its own shape letter beside the author's, which is what `shape-tally` and the prospective test read.

What exists on `main` to build on (verified at `6657e642b`): `plot-plan-checks.mjs` with `shape`, `blind`, `duplicate-builds` and `shape-tally`; `plot-panel.mjs check|reconcile`; `readJuror` and the `Shape: V|A|H|I|O` gate in `packages/domain/src/rules/panel.ts`; `ShapeLetter` and `normalizeShape` in `packages/domain/src/rules/plan-shape.ts`; `skills/feature-shapes/SKILL.md` with its sentence on `shape-tally`. The plan is canonical; this brief is orientation.

Edit these places in `skills/challenge-the-plan/SKILL.md` (line numbers are at `6657e642b` and drift):

- **Phase 3P (`:143`) and the start of Phase 3.** Add one section, `The shape panel`, that both engines point to, so that the text exists once. The interview engine runs it before Phase 3. The panel engine runs it before the four-lens call. Do not copy the section into both phases.
- **`:239`, the sentence "If you are writing a second rubric for a second lens, the lens is doing work the rubric should".** Name the shape lens as its one exception, because it reads a different subject (the blind copy).
- **Phase 5b (`:328`).** Say in one sentence that the `shape-` call records no round, and that the round counts once.
- **`## Model Guidance` (`:686`).** Add the row for the shape panel (Frontier: the juror checks a plan against code).
- **`metadata.version`** is `1.6.2`. Do not edit it by hand; the changeset declares the bump.
- **`skills/feature-shapes/SKILL.md`.** Name the lens as the hook that records the juror's letter. Keep the edit to one sentence, beside the existing `shape-tally` sentence at `:23`.

### Decisions the plan settles — do not re-derive them

- **The lens is its own one-juror panel, not a fifth lens of the existing panel** (`[decision-separate-panel]`). `/plot-panel` requires one rubric and one subject for every juror (`skills/plot-panel/SKILL.md:62-66`). The lens has its own rubric and a different subject, the blind copy, so a fifth juror in the four-lens call cannot hold it. The call uses prefix `shape-r<N>-`, one lens `shape-and-slices`, and two commitments: `Position: proceed|amend|reject` and `Shape: V|A|H|I|O`. The panel reconciles over `Position`, the first label, and the gate checks both.
- **The round file contract is settled** (`[decision-shape-round-files]`): N is 1 for the first shape round on a plan, otherwise one more than the highest N in `.plot/panels/<subject>/`. The juror file is `shape-r<N>-shape-and-slices.md`. The moderation is `shape-r<N>-panel.md` and is never a juror file. Each round has its own prefix, so the "Two rounds with the same prefix write the same files" warning never applies and nothing is archived or moved. Do not call `archiveRound`: it serves the delivery verify round only.
- **The juror reads a blind copy** (`[decision-blind-copy]`). The caller runs `plot-plan-checks.mjs blind < <plan>` and writes the output to a temporary directory under the plan's own basename, so `/plot-panel` files the verdict under the plan's own `.plot/panels/<subject>/`. A different basename files the verdict in the wrong directory and the tally never finds it. Create the temporary directory with `mktemp -d` and remove it by that name.
- **The juror is blind by instruction only, and the record says when it was not** (`[decision-blindness-limits]`). The brief tells the juror not to open the original plan file, not to run `git log` or `git show` on the plan path or the idea branch, not to read `.plot/panels/<subject>/`, and not to run `plot-plan-meta.sh` or `plot-plan-checks.mjs shape` on the original. After the verdict, the caller searches it for the original plan path and writes `Cited original: yes` or `Cited original: no` in `shape-r<N>-panel.md`. This is a rule, not a gate. Say so in the skill text and do not claim blindness the mechanism does not enforce. The tally and the primary analysis exclude `yes`.
- **Both engines run it, and a refused shape juror does not stop the round** (`[decision-lens-coverage]`). A refusal (exit 3 or 2 from `plot-panel.mjs check`, or a missing bundle) writes `shape-r<N>-panel.md` with the word `refused` and the reason and no juror file. The round continues, because the lens gates nothing. The existing text for the four-lens panel stops on a refusal; the shape panel is the exception, and the new section says so. A missing bundle still means "could not ask", not "clean": record it as refused.
- **The shape call records no round** (`[decision-lens-coverage]`). `/plot-panel` step 6 tells every Draft caller to record one (`skills/plot-panel/SKILL.md:173`, and unattended `:183`), and Phase 5b records the challenge round once. Without the sentence, a reader of `/plot-panel` step 6 adds a second `Rounds:` increment and the count doubles. This is the sentence a naive draft omits.
- **The caller writes `Cost:` in the moderation** (`[decision-lens-cost]`): `Cost: <seconds> s, <tokens> tokens` from the wall time the caller measured and the token count the subagent result reports, or `Cost: <seconds> s, tokens unread` where the result reports none. Never write `0` for a count the result did not report. Absent is not false.
- **The five checks are the rubric and only those** (`[decision-lens-checks]`): Feature Overlap against the `### Kept behaviour` list and the code the slices touch; behaviour-slicing symmetry (for each scenario its failure, for each input its output); Scattered Slices (a scenario or aspect that maps to no slice); Feature Gap (scenarios that name only new elements and no element of the increment before); Obfuscated Slices (the `duplicate-builds` output the caller hands over, plus the juror's own reading of near-identical names). `Not derived:` under `### Kept behaviour` reads as an open Overlap question, and the juror checks the code itself. Overlap between plans stays with the Contradiction lens and Feature Fragment with the Deliverable lens. Do not add a check the data does not support; the plan lists what it left out and why.
- **The caller runs `duplicate-builds` on the blind copy** and hands the output to the juror. The verb reads `plot-plan-meta.sh` JSONL on stdin: `plot-plan-meta.sh <blind copy> | plot-plan-checks.mjs duplicate-builds`. Its baseline on `main` is 0 shared names, so an empty report is the expected reading and no evidence the check works. Say "no shared name" to the juror, not "no problem".
- **Each finding becomes an Open Point by the panel's existing write-back.** Do not add a second write-back.
- **Nothing acts on the two letters.** The disagreement finding, the O examples gate and the H split finding are step 3, a separate plan. The skill text says that nothing acts on the letters, and the test asserts it. A gate here would make this plan the thing it says step 3 is.
- **Brief the juror to look, not to agree** (`/plot-panel` step 2). The lens is a reading position. A juror told "find overlap" finds some whether or not it exists.
- **A plan that gets no Draft review gets no juror letter**, and the prospective test states that selection. The skill need not claim otherwise.

**Rules carried over unchanged from the related slices:**

- **Absent is not false.** No juror file, no `Cited original:` line, no `Cost:` line and no shape letter each stay absent. The tally prints an empty column for each; do not write a default into the moderation to make a row look complete.
- **Read the exit code, not the emptiness.** `plot-panel.mjs check` exits 3 for a refusal and 2 for unusable arguments. The skill text names both and what each records.
- **Use `Slice`, never `Wave`,** in new text; `./scripts/check-prose-says-slice.sh` fails on it.
- **Write prose to ASD-STE100 style:** imperative for instructions, present tense for descriptions, one instruction per sentence, one paragraph per line with no hard wrap. In the skill file's existing hard-wrapped paragraphs, wrap only what you add if the file's neighbours are wrapped; do not reflow the existing text.
- **The existing lens text stays.** The four lenses, their one shared rubric, `runs instead of Phases 3–4, never beside them` (`:145`) and Phase 5b are unchanged except for the three named edits. The shape panel is not an interrogation engine and not an interview question. The plan's `### Kept behaviour` lists these; a changed byte elsewhere in the skill is a finding.

### Done when

The plan's slice line and its `tests:` annotation are the specification. Write `test/reconcile/shape-lens.test.mjs` first and see it fail. Model it on `test/reconcile/plot-idea-shape.test.mjs` and `test/reconcile/feature-shapes-skill.test.mjs`. It asserts that `skills/challenge-the-plan/SKILL.md`:

- names the `Shape and slices` lens and the prefix `shape-r<N>-`, with N one more than the highest shape round in the panel directory;
- names the moderation `shape-r<N>-panel.md`;
- names a call of `plot-plan-checks.mjs blind` and of `duplicate-builds` on the blind copy, by the caller;
- names the commitment `Shape: V|A|H|I|O` and the five checks;
- says the shape panel runs before Phase 3 and before the four-lens call of Phase 3P;
- names the three places the juror must not read (the original plan path, the idea branch history, `.plot/panels/<subject>/`);
- names `Cited original:` and `Cost:` as lines the caller writes;
- says the `shape-` panel call records no round in `Rounds:`;
- says a refused shape panel is recorded and the round continues;
- says nothing acts on the two letters;
- names the shape lens as the exception in the one-rubric sentence.

Plus the assertion added by the plan: **the test reads the commitment letters from the SKILL.md text and asserts they equal the letters `planShape` accepts, so the lens and the rule cannot drift.** `ShapeLetter` is a type and has no runtime value, so derive the accepted set by calling `planShape` on a fixture plan with `Shape: <letter>` for each of A to Z and keeping the ones that read as a letter and not `UNKNOWN`. Compare that set to the letters in the skill's `Shape: V|A|H|I|O` text. This catches a skill that lists four letters or six. Do not hardcode the set a second time in the test.

The existing case in `packages/domain/test/panel.test.ts` ("a list gates every label") already passes on `main`. It is a regression pin, not a test of this slice: run it, do not rewrite it.

Beyond the test, three checks a naive implementation passes without:

- A fresh reader of `challenge-the-plan` follows the shape panel's steps end to end on both engines without opening `/plot-panel` for the round count. This is the "records no round" sentence; the assertion above pins its words and cannot pin its placement, so put it where Phase 5b and the panel engine's write-back both reach it.
- Run the verbs the new text names on a real plan, once, and paste the exit codes in the PR: `node skills/plot/scripts/board/plot-plan-checks.mjs blind < docs/plans/2026-12-08-a-plan-names-its-shape-and-what-it-keeps.md | node skills/plot/scripts/board/plot-plan-checks.mjs shape` must print `"shape":"NONE"`. The commands in the skill text must be the ones that work. Run the bundle only where `pnpm build:board` made it, and restore the generated paths before the push.
- `node skills/plot/scripts/board/plot-plan-checks.mjs shape-tally` still exits 0 after your edit. The tally slice reads the file names this slice's text tells the caller to write.

Plus the repo's gates: `./scripts/check-prose-says-slice.sh` and `./scripts/check-skill-script-paths.sh` pass on the changed skill text (every script path in it resolves from the skill's directory, as `../plot/scripts/board/plot-plan-checks.mjs`); `./scripts/check-agents-md.sh` stays green (the slice changes no `CLAUDE.md` text); `./scripts/check-changeset-packages.sh` passes. The slice changes no `.sh` file, so `./scripts/check-shell-lines.sh pr` passes with no added line. If it does touch a `.sh` file, growth is paid for in the same change: remove shell elsewhere or write the rule in the domain and ask it through a bundle; the gate counts commands, not lines, and has no override. The generated bundle `skills/plot/scripts/board/plot-plan-checks.mjs` must not appear in the PR diff (`scripts/check-no-bundle-diff.sh`).

For tests, commit, then run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Run no full suite locally, and never `pnpm run test:e2e`.

**One changeset**, in `.changeset/`, with the description first and the `plan:` line in the comment block, modelled on `.changeset/a-plan-names-its-shape-tally.md`. The package is `plot` (a `bumps:` block names skills, and the package name must be `plot` or `@plot-pm/board`):

```
---
'plot': minor
---

<description>

<!--
plan: docs/plans/2026-12-08-a-plan-names-its-shape-and-what-it-keeps.md
bumps:
  skills:
    challenge-the-plan: minor
    feature-shapes: patch
-->
```

The description is at least 20 characters and states current behaviour: `/challenge-the-plan` runs a "Shape and slices" panel juror first on both engines, over a copy of the plan without its shape, records the juror's letter beside the author's, and continues the round when the juror is refused. Do not edit any version by hand.

### Bookkeeping

- Push the first real commit as soon as it exists.
- Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work still moves). It takes the title from the slice heading and records `→ #<number>` in the plan. Never run `gh pr create`, and never edit the plan by hand.
- The PR body states what you ran and its exit code, and names the one open point of the plan this slice leaves open: `[question-shape-hypothesis]`, which needs the minimum sample and is not answered here.

### Scope guard

This branch owns: `skills/challenge-the-plan/SKILL.md` (the five edits above), one sentence in `skills/feature-shapes/SKILL.md`, `test/reconcile/shape-lens.test.mjs`, and one `.changeset/*.md`. It touches no `.sh` file, no generated bundle, no `packages/` file, no plan or sprint file, and no existing export of `plan-shape.ts` or `panel.ts`. It does not change `/plot-panel`: the plan says this slice is a caller, and a refused shape panel is reported by the mechanism as it is today.

Other branches in flight on this plan: none. Every earlier slice has merged or has a PR (`-idea` #4061 edits `skills/plot-idea/SKILL.md` and both plan templates only, with no file in common with this slice). `skills/challenge-the-plan/SKILL.md` is the one file other plans have edited recently; fetch `origin/main` before the first push, and on a conflict in that file keep both sides' text and re-read the four lenses' section whole.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
