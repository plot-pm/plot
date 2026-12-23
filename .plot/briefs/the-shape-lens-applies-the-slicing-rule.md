## Implementation brief — the-shape-gates-hold-approval (slice: Lens applies the slicing rule)

- **Plan (canonical):** `docs/plans/2026-12-08-the-shape-gates-hold-approval.md` on `main`
- **Approved:** 2026-12-08, jwloka, plan-PR #4043 merged
- **Branch:** `feature/the-shape-lens-applies-the-slicing-rule` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** per repo convention (`Auto-review: true`, the review app writes `plot/review`)

Eighth and last slice, in heading order. Its one `waits:` prerequisite, `feature/a-plan-names-its-shape-lens`, is merged (#4064). Slices 1 to 7 are merged too, so every gate this slice describes exists on `main`: `shapeGatesOf`, `shapeReadingAt`, `shapeAgreement`, `approvalArm` with `personCause`, `shape-h`, the four slice-letter refusals, the two O refusals, the card reasons, and `plot-ask.mjs shape-drift`. Preflight 2026-12-10: clean. None of the four skill files changed since approval except `plot-approve` (`818796085`, the slice-letter refusals) and `plot-implement` (`9cf4d46db`, which this slice does not touch).

### What to build

This slice is prose and its tests. It changes no TypeScript and no script.

The failure it fixes: `skills/challenge-the-plan/SKILL.md:168` still says **"Nothing acts on the two letters … no gate, refusal or finding reads them here."** That sentence has been false since the gate slices merged: `approve` reads both letters and refuses or routes by them. An agent that runs `/challenge-the-plan` reads the sentence, tells the author that the juror's letter is a record, and the author is then surprised by `shape-h` or a person-arm refusal at approval. The skills that describe the gates must say what the gates do. Four edits:

1. **The "Shape and slices" lens rubric** (`challenge-the-plan/SKILL.md`, `#### The juror brief`, the list of "five checks … and only those") gains the slicing rule as checks 6 and 7, so the list reads seven checks and the "five checks" wording changes with it (grep for `five checks` and `only those`, in the skill and in `shape-lens.test.mjs`). Check 6: a plan whose letter is V must open with a groundwork slice, one that carries the shared seam so the later slices stay independent. Check 7: a plan whose letter is A must open with a tracer, a thin slice through every layer that proves the technology. A plan that fails either is `Position: reject`. The two checks apply `feature-shapes` "Slicing by Shape" (`skills/feature-shapes/SKILL.md:71`); cite that section, do not restate the method.
2. **`challenge-the-plan` replaces "Nothing acts on the two letters"** with the gates that read them: the `Shape gates` levels, the refusals they raise (`shape-h`, the slice-letter four, `shape-o-examples-absent`), and the person arm for a disagreement. It also adds a `PLOT_UNATTENDED=1` rule: where the author's and the juror's letters disagree, the run stops with `PLOT-UNASKED: <question> — stopped — <what was written, what was left>` in the form the skill's other stops use (see `:351` and `:369`), writes the round and the moderation, and changes nothing else. The disagreement is a person's call; the skill does not pick a letter.
3. **`skills/feature-shapes/SKILL.md` gains its factory half**: a short section, after "The Anti-Patterns" or beside "The hook" paragraph at `:25`, that states the three levels `on`, `disagree` and `all`, what each turns on, each refusal with its next step, and who moves the key (jwloka, at a sprint close, by `[decision-tally-reader]`'s two readings: kappa 0.70 or more over at least 50 plans moves `on` to `disagree`; step 2's significant O result over at least 64 juror-O plans moves `disagree` to `all`). The method half keeps "works without Plot": the new section is headed as the Plot factory's use and says so in its first line. Bump nothing by hand.
4. **`skills/plot-approve/SKILL.md`** (`:300` onward) already names `shape-gates-unrecognised`, `shape-juror-ambiguous`, `shape-juror-unreadable`, `shape-h` and the four slice-letter refusals. It does not yet name the person arm for a disagreement under `disagree` and `all`, the O arm under `all`, or `shape-o-expert-unnamed` and `shape-o-examples-absent`. Add them, with the cause wording `personCause` gives (`rules/person-cause.ts`: `author V, juror O on <sha>`) and the next step each refusal prints. Read the strings from `packages/domain/src/workflows/approve.ts` and `rules/shape-refusal.ts`; do not paraphrase from the plan, which names the intent, not the final words.

Update each touched skill's `## Model Guidance` row where a step changed tier, and keep the `README.md` beside each skill in step if it lists the behaviour.

### Decisions the plan settles — do not re-derive them

- **The lens rule is a judgement, so it stays prose** (`[decision-skill-and-hooks]`). Whether a first slice is groundwork or a tracer cannot be read by a parser; the lens returns `reject` and step 2c refuses the approval over it. Do not add a script check or a `shapeSliceRefusal` rule for it. `[question-reject-in-script]` is open and not this slice's to close; if the prose invites it, name the question in the PR and stop.
- **The lens stays one rubric over one blind copy.** The juror reads the blind copy, so check 6 and 7 read the plan's `## Slices` section and the letter the juror itself commits (`Shape:`), never the author's letter, which the blind copy does not carry. A rubric line that says "the author's letter" cannot be applied by the juror. Word the checks over the juror's own letter.
- **The unattended stop is for a disagreement only.** The round itself runs unattended today (fleetd's shape pass, `shapeRoundPrompt`: "Act on no verdict"), and that behaviour does not change. Only a run that sees both letters and finds them different stops. A run with no author letter or no juror letter has no disagreement to stop on (`[decision-unread-is-explicit]`).
- **Say the levels, not a number the repo does not hold.** `Shape gates` is `on` in Plot's own config; the two higher levels wait on readings no one has taken. Write "moves only after jwloka reads the tally", not a date or a count of plans.
- **Carried over:** a rule needs a measurement or it reads as preference; where a sentence names a refusal word, the word is the one the code prints, so a grep finds both.

### Done when

The plan's `## Slices` annotation for this slice is the specification. Write the assertions first and watch them fail.

- `pnpm test` (the skills parse and carry their `## Model Guidance` rows).
- `test/reconcile/shape-lens.test.mjs:120` — "nothing acts on the two letters" becomes: `challenge-the-plan` names `shape-h` and the person arm for a disagreement under `disagree` (fails before: the old sentence). Also assert the old sentence is absent, so a re-added copy fails.
- `test/reconcile/skill-prose.test.mjs` — `challenge-the-plan` names `shape-h`, `shape-o-examples-absent` and the `PLOT-UNASKED` line for a disagreement (fails before: absent). `skills/feature-shapes/SKILL.md` names the levels `on`, `disagree` and `all` and the two readings that move them. Added by this brief: `plot-approve` names `shape-o-expert-unnamed`, `shape-o-examples-absent` and the person arm; the rubric names the groundwork and tracer checks; and **each refusal word in the three skills is a word the code defines** — read the words from `ApproveRefusal` and fail on a word the skills name that the type does not hold. That catches a skill that names `shape-juror-absent` (a follow-up plan's cause, not built) or a misspelt reason.

Plus the repo gates: a changeset for package `plot` with the description first and the `bumps:` block last, naming `challenge-the-plan`, `feature-shapes` and `plot-approve` at `minor` or `patch` as the semver rule reads (a new section is minor); no hand-edited versions. This slice touches no `.sh` file, so `scripts/check-shell-lines.sh` has nothing to count. Before each push, run `node skills/plot/scripts/board/plot-local-checks.mjs` and run what it prints; the `CI suites` run in CI and a failure there comes back as a correction. Do not run `test:e2e`. Run `scripts/check-agents-md.sh` if you touch `CLAUDE.md`; this slice does not.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves). It records `→ #<number>` in the plan; never edit the plan by hand and never run `gh pr create`. Push the first real commit as soon as it exists. No project board is configured. When this PR merges, all eight slices of the plan are merged and `/plot-deliver the-shape-gates-hold-approval` closes it.

### Scope guard

This branch owns: `skills/challenge-the-plan/SKILL.md` and its `README.md`, `skills/feature-shapes/SKILL.md`, `skills/plot-approve/SKILL.md`, `test/reconcile/shape-lens.test.mjs`, `test/reconcile/skill-prose.test.mjs`, and one changeset.

Not this branch's: any `packages/` file, any script, `skills/plot-implement/SKILL.md` (slice 7, merged), `CLAUDE.md`, the plan file, and Plot's `Shape gates` value. No other branch of this plan is in flight; `fleetd-questions-the-plans-it-writes` (`shape-round` pass) touches `packages/` only. If you find something the plan did not anticipate, report it rather than improvising outside scope.
