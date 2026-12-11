---
name: challenge-the-plan
description: "Systematically interrogate implementation plans through adaptive depth interviews covering technical, domain, UX, and non-functional dimensions to uncover gaps and validate decisions. Use when: user wants to challenge, refine, or validate a plan, spec, or idea. Triggers: challenge the plan, challenge me, quiz me, interview me, refine plan, validate plan, review plan, interrogate plan, stress-test plan, challenge the spec, challenge the story, review spec, review story."
globs: []
license: CC0-1.0
metadata:
  author: eins78
  repo: https://github.com/plot-pm/plot
  version: "1.8.1"
  source: "Adopted from quatico-solutions/agent-skills"
compatibility: Designed for Claude Code and Cursor.
---

# Challenge the Plan

> **Reads an implementation plan and interviews you systematically across all dimensions to uncover gaps, validate assumptions, and refine decisions.**

## Input

**$ARGUMENTS**: `./path/to/PLAN.md` (optional)

1. If `$ARGUMENTS` provides a file path, read that file as the plan
2. If empty, search the current working directory for files matching:
   - `PLAN.md`, `PLAN-*.md`, `*-PLAN.md`
   - `SPEC.md`, `SPEC-*.md`, `*-SPEC.md`
   - `STORY.md`, `STORY-*.md`, `*-STORY.md`
3. If no match in cwd, auto-detect the most recent plan file in:
   - `~/.claude/plans/` (Claude Code)
   - `./.cursor/plans/` (Cursor)
4. If nothing detected, ask the user which file to challenge — do NOT proceed without a confirmed plan file

## Two engines, one surface

**The questioning is parallel or sequential; the skill, the Open Questions
section and the `Rounds:` record are the same either way.**

| | **Interview** (Phases 3–4) | **Panel** (Phase 3P) |
|---|---|---|
| shape | 4 questions per round, one at a time | N lenses at once, each writing a file |
| needs | a person answering | nobody |
| subject | the plan | the plan **and its siblings** |
| output | Open Points + `Rounds:` | Open Points + `Rounds:` |

**Measured 2026-09-12 on this repo: 268 plans, 73 carrying a `Rounds:` field —
27.2%.** That is a cost measurement rather than a verdict on interviewing. Rounds
are serial and each one spends a person's attention, so the uptake measures what
that attention costs. The panel is the unattended shape of the same question.

**The interview is not replaced.** A person who wants to answer questions
directly still can, and every one of the 73 existing rounds came from that mode.
Deleting it would delete the only engine with a track record.

**A second interrogation surface was the alternative and it is refused.** Plans
would get challenged two ways and neither would be authoritative. One surface,
two engines.

### Choosing the engine

- **`PLOT_UNATTENDED=1`** → the panel. The interview has no shape with nobody to
  interview; Phase 4 already says so and stops.
- **A person is present** → ask which, and default to the interview. It is the
  mode with 73 rounds behind it, and a person who invoked this skill directly is
  the resource the panel exists to spare.

> **Unattended (`PLOT_UNATTENDED=1`):** run the panel. This is the case the
> panel was built for, and the interview's own unattended note stops rather than
> guessing — so with nobody present there is exactly one engine that can run.
> `PLOT-UNASKED: Interview or panel? — default — panel run; the interview needs a person to answer`

## Execution Workflow

### Phase 1: Plan Discovery

1. Resolve plan file (from argument or auto-detect), and record its path for
   the later phases:

   ```bash
   PLAN_FILE=<resolved plan path>
   ```
2. Read plan content
3. Parse structure to identify sections, decisions, and assumptions
4. Check for an existing "Open Points" section (indicates a previous session)
5. Extract the `CHALLENGE-THE-PLAN-METADATA` block to reconstruct round state
   (see [Phase 5b](#phase-5b-record-the-round)) — its `round` is where the count
   resumes, so a second interrogation continues from it rather than restarting

### Phase 2: Initial Analysis (first run only)

Scan plan for:
- Implicit assumptions (words like "will", "should", "could" without justification)
- Technical decisions lacking rationale
- Business logic without domain validation
- UX flows missing edge case handling
- Non-functional risks (security, performance, scalability)

### The shape panel

**Both engines run this section first in every round: the interview engine runs it before Phase 3, and the panel engine runs it before the four-lens call of [Phase 3P](#phase-3p-panel-the-parallel-engine).** It is a second [`/plot-panel`](../plot-panel/SKILL.md) call with one juror, the "Shape and slices" lens. The juror reads the plan's `### Kept behaviour` list against the code the slices touch, and records its own shape letter beside the author's. It is not an interrogation engine and not an interview question.

**The lens is its own one-juror panel, not a fifth lens of the four-lens panel.** `/plot-panel` gives every juror one rubric and one subject. This lens has its own rubric and a different subject, the blind copy, so it runs as a separate call.

#### The round number and the files

N is 1 for the first shape round on a plan. Otherwise N is one more than the highest N of a `shape-r<N>-*.md` file in `.plot/panels/<subject>/`:

```bash
SUBJECT=$(basename "$PLAN" .md)
N=$(ls ".plot/panels/$SUBJECT" 2>/dev/null | sed -n 's/^shape-r\([0-9][0-9]*\)-.*\.md$/\1/p' | sort -n | tail -1)
N=$(( ${N:-0} + 1 ))
```

The prefix is `shape-r<N>-`. The juror file is `shape-r<N>-shape-and-slices.md`. The moderation is `shape-r<N>-panel.md`, and it is never a juror file. Each round has its own prefix, so no round overwrites another, and nothing is archived or moved.

#### The blind copy

The caller makes the copy. Write it under the plan's own basename in a new temporary directory, so that `/plot-panel` files the verdict under the plan's own `.plot/panels/<subject>/`. A different basename files the verdict in another directory, and `shape-tally` does not find it.

```bash
BLIND_DIR=$(mktemp -d)
BLIND="$BLIND_DIR/$(basename "$PLAN")"
node ../plot/scripts/board/plot-plan-checks.mjs blind < "$PLAN" > "$BLIND"
```

The caller also runs `duplicate-builds` on the blind copy and hands its output to the juror:

```bash
../plot/scripts/plot-plan-meta.sh "$BLIND" | node ../plot/scripts/board/plot-plan-checks.mjs duplicate-builds
```

An empty report is the expected reading, and it is no evidence that the check works. Tell the juror "no shared name", not "no problem". Remove the temporary directory by its name, `$BLIND_DIR`, after the verdict.

#### The juror brief

Hand `/plot-panel` these parameters:

- **Subject:** the blind copy, `$BLIND`.
- **Lenses:** one, `shape-and-slices`, the "Shape and slices" reading position.
- **Prefix:** `shape-r<N>-`.
- **Commitment:** two labels. The panel reconciles over `Position`, the first label, and the gate checks both.

```
Position: proceed | amend | reject
Shape: V|A|H|I|O
```

- **Rubric:** the seven checks below, and only those.

1. **Feature Overlap** — read the `### Kept behaviour` list against the code the slices touch. Does a slice change behaviour that already exists? A `Not derived:` line under `### Kept behaviour` is an open Overlap question: check the code yourself.
2. **Behaviour-slicing symmetry** — for each scenario, does the plan name its failure? For each input, does it name its output?
3. **Scattered Slices** — does a scenario or an aspect map to no slice?
4. **Feature Gap** — does a scenario name only new elements and no element of the increment before it?
5. **Obfuscated Slices** — read the `duplicate-builds` output the caller hands over, and the slices' own names for near-identical builds.
6. **Groundwork first** — where your own commitment reads `Shape: V`, does the first slice under `## Slices` carry the shared seam, so the later slices stay independent of each other? A V plan that opens with any other slice gets `Position: reject`. The rule is [Slicing by Shape](../feature-shapes/SKILL.md#slicing-by-shape), rule 2: a groundwork slice first for V.
7. **Tracer first** — where your own commitment reads `Shape: A`, is the first slice under `## Slices` a tracer, a thin slice through every layer that proves the technology? An A plan that opens with any other slice gets `Position: reject`. The rule is [Slicing by Shape](../feature-shapes/SKILL.md#slicing-by-shape), rule 2: a technology tracer first for A.

Overlap between plans stays with the Contradiction lens, and Feature Fragment stays with the Deliverable lens.

Checks 6 and 7 read the letter the juror commits, because the blind copy carries no author letter. Whether a first slice is groundwork or a tracer is a judgement, so the checks stay in this rubric and no script reads them. A `reject` refuses the approval at [`/plot-approve` step 2c](../plot-approve/SKILL.md#2c-the-panel-verdict-gate).

**Brief the juror to look, not to agree.** A juror told "find overlap" finds some whether or not it exists.

**The brief tells the juror where not to read:** the original plan file at its path, the idea branch history (no `git log` or `git show` on the plan path or the idea branch), and `.plot/panels/<subject>/`. It also tells the juror not to run `plot-plan-meta.sh` or `plot-plan-checks.mjs shape` on the original plan. The juror is blind by instruction only. This is a rule, not a gate, and the record says when the juror was not blind.

#### The moderation

`/plot-panel` gates the verdict and writes the moderation to `shape-r<N>-panel.md`. The caller then adds two lines to that file:

- `Cited original: yes` or `Cited original: no` — search the verdict for the original plan path. `shape-tally` and the primary analysis leave out a `yes`.
- `Cost: <seconds> s, <tokens> tokens` — the wall time the caller measured and the token count the subagent result reports. Write `Cost: <seconds> s, tokens unread` where the result reports no count. Never write `0` for a count the result did not report.

**A refused shape panel does not stop the round.** `plot-panel.mjs check` exits `3` for a refusal and `2` for unusable arguments, and a missing bundle means "could not ask", not "clean". In each case, write `shape-r<N>-panel.md` with the word `refused` and the reason, and keep no juror file: delete `shape-r<N>-shape-and-slices.md` if it exists. Then the round continues, because the lens gates nothing. This is the exception to the four-lens panel, which stops on a refusal.

**Each finding becomes an Open Point** through the panel's existing write-back in [What the panel writes back](#what-the-panel-writes-back). Add no second write-back.

**The `shape-` call records no round in `Rounds:`.** `/plot-panel` step 6 tells a Draft caller to record a round, and that instruction does not apply to this call. The challenge round counts once, in [Phase 5b](#phase-5b-record-the-round).

**The approval reads the two letters.** `../plot/scripts/board/plot-plan-checks.mjs shape-tally` prints the author's letter and the juror's letter side by side, and [`/plot-approve`](../plot-approve/SKILL.md) acts on them under the `Shape gates` config key. A plan that gets no Draft review gets no juror letter. The key has three levels besides `off`, and each level adds to the one before:

- `on` — the approval refuses `shape-h` where the author's letter or the juror's letter is H, and the slice-letter refusals `shape-i-slices`, `shape-slice-letter-on-i`, `shape-slice-letter-invalid` and `shape-slice-exception-not-first`. It also refuses `shape-juror-ambiguous` for a round with two juror files and `shape-juror-unreadable` for a juror file with no letter.
- `disagree` — where the author's letter and the juror's letter differ, the approval needs a person: it refuses `review-human` with the cause `plan '<slug>' reads author V, juror O on <sha> — a person approves it`, and approves only with `--who` naming a declared handle.
- `all` — a plan whose author letter, juror letter or slice letter is O needs a person too, also where the letters agree. After the person is named, the approval refuses `shape-o-expert-unnamed` where `## Status` names no domain expert, and `shape-o-examples-absent` where `## Design` holds no `### Domain examples` section.

[Feature Shapes](../feature-shapes/SKILL.md#shape-gates-in-the-plot-factory) names who moves the key.

> **Unattended (`PLOT_UNATTENDED=1`):** run the round as above. Where the plan carries an author letter and the juror commits a letter, and the two differ, stop after the round: write the juror file and the moderation, and change nothing else. The disagreement is a person's call, and the skill picks no letter. A run with no author letter or no juror letter has no disagreement and does not stop here.
> `PLOT-UNASKED: The author's letter and the juror's letter disagree — which letter does the plan carry? — stopped — juror file and moderation written; plan, letters and Open Points unchanged`

### Phase 3: Question Generation (4 per round)

Run [The shape panel](#the-shape-panel) first.

Generate 4 questions focused on a single category or cross-cutting theme:

**Technical (Stack -> Architecture -> Implementation)**
- Stack: Why this framework/library? What are alternatives?
- Architecture: How do components communicate? Where does logic live?
- Implementation: Error handling? Edge cases? Rollback strategy?

**Domain (Business Rules & Workflows)**
- What defines valid entities and constraints?
- Who can perform operations? Authorization rules?
- Complete entity lifecycle?
- Workflow triggers and state management?

**UX (Happy -> Edge -> Error -> Accessibility)**
- Happy path: User journey when everything works
- Edge cases: Rapid clicks, unusual input, navigation away
- Error states: Error messages, recovery, debugging
- Accessibility: Screen readers, keyboard nav, color contrast

**Non-Functional (Hypothesis-Driven)**
- Security: Input sanitization, authorization, credential storage
- Performance: Response times, query optimization, indexing
- Scalability: Traffic spikes, rate limits, horizontal scaling

**Trade-offs**
- What alternatives were considered? Why rejected?
- What's the downside of the chosen solution?
- What would trigger reconsidering this decision?

**Question Complexity Assessment:**
- **Complex** (include "I don't know / leave for team" option):
  - Questions requiring domain expertise
  - Questions with significant trade-offs
  - Questions about future concerns
  - Questions about non-obvious edge cases
- **Simple** (no deferral needed):
  - Yes/No validations
  - Confirming stated facts
  - Choosing from clear alternatives
  - Obvious constraints

**Tone Adaptation:**
- **Neutral**: Information gathering (happy path flows)
- **Skeptical**: Challenging assumptions (security, edge cases)
- **Socratic**: Complex trade-offs (architecture decisions)

**Audience Adaptation:**
- **Technical phrasing**: Implementation details, code organization
- **Business phrasing**: Requirements, user needs, domain rules

### Phase 3P: Panel (the parallel engine)

Run [The shape panel](#the-shape-panel) before the four-lens call.

**Runs instead of Phases 3–4, never beside them.** A plan questioned twice in one
run would count two rounds for one interrogation.

This phase **calls [`/plot-panel`](../plot-panel/SKILL.md) and implements none of
it.** The verdict gate, the commitment check and the reconciler belong to that
mechanism. If you find yourself parsing a verdict file here, stop: that is the
mechanism's job and a second copy will drift from it.

> **If `skills/plot-panel/` is absent, this phase cannot run.** That is a broken
> or partial installation, not a clean panel — say so and fall back to the
> interview rather than reporting a plan as questioned. Absent is not false.

#### The subject: the plan and its siblings

**A plan is questioned alone, so a contradiction between siblings is invisible.**
Measured in this story's own preparation: a plan proposed fixing a per-board cap
that `fleet.ts:2691` already read from the shared registry. A juror holding the
sibling plans would have seen it.

Resolve the sibling set:

```bash
# The active sprint, if there is one.
SPRINT=$(ls docs/sprints/active/*.md 2>/dev/null | head -1)
```

- **A sprint is active** → its members are the siblings.
- **No sprint is active** → every unfinished plan (phase neither `Delivered` nor
  `Released`) is the sibling set.

**Measured 2026-09-12: sprint `an-agent-is-declared-and-corrected` is Active with
10 items, and 11 plans on the estate are unfinished.** So the sprint arm is the
normal case today and the fallback is the exception — the reverse of what this
plan assumed when it was written. **Both arms are built**; the rule is unchanged.

**The set is bounded and the panel names what it dropped.** Order the siblings
**most recently amended first** (`git log -1 --format=%cI -- <plan>`), take up to
N, and **state in the output how many went unread**:

```
siblings: 10 read, 0 unread (sprint an-agent-is-declared-and-corrected)
```

**A panel that silently truncates is a panel whose blind spot is invisible** —
`plot-reconcile-scan.sh`'s rule, that a finding is reported rather than decided.
With 10 sprint members the bound may not bind today; the report of what was
dropped is still owed, because it is what makes the bound safe when it does.

**The subject parameter stays ONE plan.** `/plot-panel` refuses a directory or a
cohort by design — *"four personas asked to interrogate a scheduling cohort
produce four answers with no shared subject."* The siblings are **context in the
rubric**, not additional subjects.

#### The lenses

Four is a guess and nobody has measured it — **the first real number comes from
running this.** Do not hardcode one in the mechanism; it takes N.

| Lens | The reading position |
|---|---|
| **Estate** | Does this already exist? Read the siblings and the estate before the plan's claim that it does not. |
| **Contradiction** | Does this disagree with a sibling plan, or with a decision this repo already made? |
| **Deliverable** | Does every slice name something that ships, and does the changelog describe what the slices actually build? |
| **Cost** | What does this spend — attention, CI, blast radius — and is the plan honest about it? |

**Brief each juror to look, not to agree.** A juror told *"you are the estate
lens"* and asked what it finds is doing the job; one told *"find duplication"*
will find some whether or not it is there.

**These lenses are this caller's and do not transfer.** An estate lens asking
*does this already exist?* is meaningless at delivery, where the thing is built.
They live here and not in `packages/domain/`.

**Prose quality is deliberately not a lens.** A juror reporting awkward wording
alongside a missed deliverable dilutes both.

#### The commitment

```
Position: proceed | amend | reject
```

**`/plot-panel` knows none of these words** — it takes the label and the
vocabulary as parameters and validates against them. That is what makes the
delivery caller possible with a different vocabulary.

#### Running it

Hand `/plot-panel` its four parameters — Subject, Lenses, Commitment, Rubric —
and let it fan out, gate every verdict and reconcile. **Read the exit code, not
the emptiness**: `plot-panel.mjs` exits `3` for a refusal and `2` for unusable
arguments, and a missing bundle means the panel ran ungated rather than clean.

The rubric is **identical across lenses**; only the persona line differs. If you
are writing a second rubric for a second lens, the lens is doing work the rubric
should.
The shape lens of [The shape panel](#the-shape-panel) is the one exception: it reads a different subject, the blind copy, in its own `/plot-panel` call.

#### What the panel writes back

The moderation at `.plot/panels/<subject>/panel.md` is the panel's own artifact.
This phase then does what an interview round does, and **nothing more**:

1. **Open Points** — each juror's unresolved finding becomes an open point, in
   the section this skill already owns. A `reject` is recorded with the lens that
   holds it, because that is what a later round must clear.
2. **Phase 5b, unchanged** — one round, recorded by exactly the rule below.
3. **Phase 7b, unchanged** — the panel never runs Phase 6 or 7 (there is no
   interview loop to complete), but it owes the same push: if this run's plan
   file is a detached checkout of a plan PR's head, the round is lost the
   moment this run ends unless Phase 7b carries it back to that branch.

**A panel round that changed nothing is still a round.** Absent and `0` are
deliberately different: absent means nobody looked.

**`Rounds:` does not yet distinguish a panel round from an interactive one.** They
are not equivalent work, and a second field is a plan-format change that needs its
own argument — it is not invented here.

> **Unattended (`PLOT_UNATTENDED=1`):** run the whole phase. Fan out, gate,
> reconcile, write Open Points and record the round. The panel exists for this
> case, and every sub-decision below it has a defined default — except acting on
> a divided panel, which `/plot-panel` itself stops on.
> `PLOT-UNASKED: The panel is divided — proceed on the majority, or hold? — stopped — moderation and round written, nothing approved`

### Phase 4: Interview Execution

Use the structured question tool to present 4 questions per round:
- Claude Code: `AskUserQuestion` tool
- Cursor: `ask_question` tool

> **Unattended (`PLOT_UNATTENDED=1`):** stop before the first round, and write
> nothing to the plan. This skill is an interview — the answers *are* the
> output, and there is no shape of it that survives having nobody to interview.
> An unattended run that answered its own questions would produce the most
> dangerous artefact this repo can make: a plan that looks interrogated,
> carrying an agent's guesses under a human's name.
>
> Do the half that needs no one. Report the gaps the analysis found and the
> questions the first round would have asked, so a person can answer them in
> one pass rather than rediscovering them.
> `PLOT-UNASKED: <n> interrogation questions across <dimensions> — stopped — questions listed; plan unchanged`
>
> See [Running unattended](../plot/docs/unattended.md).

**Question format:**
1. Each question gets 2-4 concrete choices (A/B/C/D)
2. Complex questions include: "I don't know / leave as open question for the team"
3. "Other" option is automatically provided by the tool for free-form text
4. Track question history to prevent redundancy

**Deferral options** (for complex questions):
- "I don't know"
- "Let's discuss with the team"
- "Leave question for [name]" (e.g., "Leave question for a colleague")

Collect deferred responses for the Open Points section.

### Phase 5: Plan Refinement

**Narrative Weaving Principles:**
1. **No meta-commentary**: Don't add "Validated:" or "Interview finding:" markers
2. **Natural integration**: Expand existing sections with details as if always there
3. **Maintain voice**: Keep plan's original writing style and tone
4. **Add detail, not sections**: Enrich existing content rather than appending

**Example Transformation:**

Before:
```
## Authentication
We'll use JWT tokens for authentication. Users log in and receive a token.
```

After:
```
## Authentication
We'll use JWT tokens for authentication with a 15-minute access token expiry and 7-day refresh token. Users authenticate via email/password, receiving both tokens stored in httpOnly cookies to prevent XSS attacks. When multiple tabs are open, token refresh is coordinated via BroadcastChannel API to avoid race conditions. If a user's session expires mid-form-fill, we preserve form state in sessionStorage and restore after re-authentication via a modal overlay (no redirect, preventing data loss).

The alternative of session-based auth was rejected due to horizontal scaling requirements—JWT allows stateless authentication across multiple API servers without session store synchronization overhead.
```

Update the original plan file with refined content.

### Phase 5b: Record the round

**This runs at the end of every round, before the completion check — and it runs
even when the round changed no decision.** The count is the record that the plan
was interrogated; a round that survives scrutiny unchanged is still a round, and
must still be counted. A plan that reads as unexamined for having answered every
question cleanly is the exact failure this step prevents.

The `shape-` panel call records no round: the round counts once, here, whatever [The shape panel](#the-shape-panel) ran.

**The round is owed by anyone who interrogates a plan, whether or not this skill
did the interrogating** — an interrogation conducted directly writes `- **Rounds:**
N` to `## Status` by the same rule below, and needs no metadata block to do it.

State lives in a single HTML comment in the plan file, keyed on the
`CHALLENGE-THE-PLAN-METADATA` sentinel:

```html
<!-- CHALLENGE-THE-PLAN-METADATA
{
  "round": 2,
  "questionHistory": [
    {"q": "Why JWT over sessions?", "a": "Stateless scaling", "category": "technical"}
  ],
  "deferredItems": [
    {"q": "Token refresh race conditions?", "category": "technical", "context": "Auth section"}
  ],
  "categoriesCovered": {
    "technical": {"stack": true, "architecture": true, "implementation": false},
    "domain": false,
    "ux": {"happyPath": false, "edgeCases": false, "errors": false, "accessibility": false},
    "nonFunctional": {"security": false, "performance": false, "scalability": false},
    "tradeOffs": false
  }
}
END-CHALLENGE-THE-PLAN-METADATA -->
```

**Read, modify, write — never append a second block:**

1. At the start of the run (Phase 1) read the plan and extract the block by
   regex: `<!-- CHALLENGE-THE-PLAN-METADATA\n(.*?)\nEND-CHALLENGE-THE-PLAN-METADATA -->`.
   Parse the JSON to reconstruct state. If there is no block, start fresh at
   `round: 0`.
2. At the end of each round, increment `round` by 1, append this round's
   questions to `questionHistory`, update `deferredItems` and
   `categoriesCovered`, and write the block **in place** — replace the existing
   block, do not append a new one. A second block would freeze the count: the
   parser reads only the first `"round":` line it finds.
3. **In the same step, write `- **Rounds:** N` to `## Status`** using the same
   incremented value. This is the field a person reads; the block is machine
   state. Both writes, one value — they cannot disagree by construction.

   **The write is replace-or-insert-after-`Impl:`, and touches nothing else:**
   - If a `- **Rounds:**` line exists in `## Status` → replace that line
   - If it does not → insert `- **Rounds:** N` immediately after `- **Impl:**`

   Never a rewrite of the section, never a reflow, never an insert computed from
   a line number. `## Status` holds `State:`, `Type:`, and the `Approved:` /
   `Started:` / `Delivered:` / `Released:` transition records — facts nothing in
   the repo can reconstruct. A greedy match there destroys history.
4. The block must stay a multi-line HTML comment with `round` on its own line as
   `"round": <integer>` — that exact line is the only thing `plot-plan-meta.sh`
   reads out of the block, and it reports it as the plan's `rounds`. A
   single-line `<!-- … -->` block is treated as a placeholder and produces no
   count.

The count is the deliverable: `plot-plan-meta.sh` surfaces it as `rounds` and
the board renders it as a `1 round` / `N rounds` badge. Absent and zero are
deliberately different — an absent block means nobody has looked, `0` would mean
interrogated and found nothing. This step never writes a plan without at least
one completed round, so it never emits `0`; it starts counting at the first
round's end.

### Phase 6: Completion Check

Exit when:
1. User explicitly says "done", "complete", or "satisfied"
2. All categories covered comprehensively AND
3. No more gaps detected in plan AND
4. All open questions have been answered

If not complete, return to Phase 3 with adaptive depth.

### Phase 7: Open Points Review (before completion)

Re-ask all deferred questions for final validation. Remove resolved items from the Open Points section.

### Phase 7b: Push to a plan PR branch

**Runs once, after the plan file's last write for this run — after Phase 7
on the interview path, after Phase 5b on the panel path (which never reaches
Phase 6 or 7) — and only when that worktree has no branch of its own to
commit to.** A plan read from the `## Plot Config` checkout — the normal
case, the one almost every round uses — already commits locally there; this
phase changes nothing about that path.

A plan resolved from an open plan PR's head is read in a worktree checked
out **detached** at that branch's tip (`prepareInterrogateWorktree` in
`packages/board/src/server/interrogate.ts`). Detached HEAD has no branch to
commit to, so Phase 5b's and Phase 7's writes land only in that worktree's
working tree and are discarded when the run ends — unless this phase pushes
them back to the branch they came from.

**Detect which case this is before doing anything else:**

```bash
git symbolic-ref -q HEAD >/dev/null 2>&1 && echo attached || echo detached
```

- **attached** → an ordinary branch checkout: the `## Plot Config` checkout,
  which the board uses only for a plan that neither an open plan PR nor the
  default branch holds. Stage the plan file with `git add -- "$PLAN_FILE"`,
  commit it with `git commit -q -m "challenge-the-plan: round <N>"`, and
  push nothing. Nothing below applies.
- **detached** → the branch to push to is the one the board named. `POST /api/interrogate` cuts this worktree at the tip of the plan PR that carries the plan (`idea/<slug>` or a batch PR such as `idea/batch-<first-slug>`), or at the default branch when only the default branch holds the plan, and names that branch in the prompt and in `PLOT_INTERROGATE_BRANCH`. Without that variable, find which remote branch HEAD came from, skipping the `origin/HEAD` alias:

  ```bash
  BRANCH=${PLOT_INTERROGATE_BRANCH:-$(git for-each-ref --points-at=HEAD --format='%(refname:lstrip=3)' refs/remotes/origin/ | grep -vx HEAD | head -1)}
  ```

  An empty result means HEAD matches no remote branch tip — stop and report
  it rather than guessing a target; this should not happen for a worktree
  `prepareInterrogateWorktree` just created, and a guess here risks pushing
  to the wrong branch.

**Then commit and push, mirroring `bookOnPlanPr`
(`packages/board/src/server/entry/needs-design.ts:501-543`) — the one place
this repo already pushes a write onto an open plan PR's branch. That
function uses the `Trees` domain port because it is board TypeScript code;
this phase is markdown run by an agent, so it runs the same steps as plain
`git`:**

1. **Refuse if the branch moved underneath this run.** Fetch and compare the
   remote tip to the commit this worktree started from (its merge base with
   `origin/<branch>`, or simply its own pre-round `HEAD` if that was recorded
   — the point is: did someone else push to `<branch>` while this round ran?):

   ```bash
   git fetch -q origin "$BRANCH"
   STARTED_AT=$(git merge-base HEAD "refs/remotes/origin/$BRANCH")
   REMOTE_NOW=$(git rev-parse "refs/remotes/origin/$BRANCH")
   ```

   If `origin/$BRANCH` advanced to a commit this worktree's `HEAD` does not
   already contain as an ancestor, **refuse by name**: do not rebase, do not
   retry, do not overwrite. Leave the worktree's uncommitted plan edits and
   the remote branch exactly as they are, and report
   `plan-pr-branch-moved: origin/$BRANCH advanced during this round; the
   round's edits are uncommitted in <worktree path> for a person to
   reconcile.` This matches `bookOnPlanPr`'s own guard
   (`needs-design.ts:512-514`): a branch holding someone else's work is not
   this skill's to discard.

2. **Stage and check for an empty diff** — the existing idiom for "nothing to
   commit" (`hasStagedChanges` in `bookOnPlanPr`):

   ```bash
   git add -- "$PLAN_FILE"
   git diff --cached --quiet && echo nothing-to-commit
   ```

   This should not fire in practice: Phase 5b always increments `Rounds:`,
   even on a round that changed no decision, so the round count itself is
   always part of the staged diff. Treat it as a defensive no-op, not the
   normal path — if it fires, skip the commit and push and report that
   nothing changed, rather than committing an empty change.

3. **Commit and push:**

   ```bash
   git commit -q -m "challenge-the-plan: round <N>"
   git push origin "HEAD:refs/heads/$BRANCH"
   ```

   Pushing `HEAD:refs/heads/<branch>` works from a detached HEAD without
   creating a local branch — there is nothing to clean up afterward. A
   rejected push (the branch moved between the fetch above and this push)
   is the same refusal as step 1: report it by name, do not retry.

**The default branch is the one exception to "do not rebase".** When
`$BRANCH` is the default branch (`git symbolic-ref --short
refs/remotes/origin/HEAD` names `origin/$BRANCH`, and the prompt says so),
other merges move it during almost every round. Step 1 and a rejected push
in step 3 then rebase the round instead of refusing, under one condition:
the plan file is unchanged between the round's start and the new tip.

```bash
git diff --quiet "$STARTED_AT" "refs/remotes/origin/$BRANCH" -- "$PLAN_FILE" || echo plan-file-moved
```

- **unchanged** → commit the round if it is not committed yet, run
  `git rebase "refs/remotes/origin/$BRANCH"`, and push again. Fetch and
  repeat at most three times; after the third rejection, refuse by name as
  `default-branch-moved`, leave the round committed in the worktree, and
  name the worktree path.
- **changed** → someone else edited the plan during this round. Refuse by
  name as `plan-file-moved`, leave the round as it stands (committed or
  not) in the worktree, and name the worktree path for a person to
  reconcile.

Rebase only on a non-fast-forward rejection (the push output says
`non-fast-forward` or `fetch first`). Any other rejection, such as a branch
rule that refuses direct pushes, refuses by name as
`default-branch-push-refused` with the remote's message, and the round stays
committed in the worktree.

A round that was not pushed is never reported as done: the board reads the
plan from the default branch, and a round that stays in the worktree leaves
the card at "not interrogated".

**One commit carries all three artifacts**, because Phase 5b's `Rounds:` and
metadata-block writes and Phase 7's Open Points edits all land in the same
plan file before this phase ever runs — there is exactly one staged diff to
commit, not three.

## Open Points Tracking

Deferred questions are tracked as a plain text section appended to the plan file. Each line is `` - [ ] `[question-<name>]` <question> ``: a descriptive name with the `question-` prefix, in square brackets, as inline code, so another place can cite the point without a number. A name is unique within the plan and stays fixed once another place cites it.

```markdown
## Open Points

- [ ] `[question-token-refresh-race]` How to handle token refresh race conditions? — *Technical; deferred: discuss with the team*
- [ ] `[question-admin-authorization]` What authorization rules apply to admin users? — *Domain; deferred: leave question for Egemen*
- [ ] `[question-session-expiry-mid-form]` What happens when session expires mid-form-fill? — *UX; deferred: I don't know*
- [x] `[question-credential-storage]` Where are credentials stored? — *Security; answered round 3: Vault with rotation*
```

**Tracking rules:**
1. After each round, append new deferred items to Open Points
2. When a deferred item gets answered in a later round, mark it `[x]` with the answer
3. If no Open Points section exists, create it at the end of the plan file
4. On completion, remove fully-resolved items (keep only genuinely open ones)

## Adaptive Depth Strategy

**Round 1: Surface Scan**
- Identify sections with decisions but no rationale
- Find unvalidated assumptions
- Detect missing error handling
- Flag vague requirements

**Round 2+: Adaptive Deepening**
- Detailed answers: Continue at current depth
- Frequent deferrals: Pivot to different category
- Terse answers: Ask Socratic follow-ups
- Gaps filled: Move to next category

**Category Progression:**
1. Technical (Stack -> Arch -> Impl)
2. Domain (Rules -> Workflows -> Data)
3. UX (Happy -> Edge -> Error -> A11y)
4. Non-functional (Security -> Perf -> Scale)
5. Trade-offs (Alternatives -> Rationale -> Risks)

## Question Templates

### Technical - Stack Level
- "Why [framework X] instead of [alternative Y]? What's the decision rationale?"
- "How does [library] integrate with existing [component]?"
- "What's the upgrade path if [dependency] becomes unmaintained?"

### Technical - Architecture Level
- "How does [component A] communicate with [component B]?"
- "Where does [business logic] live - controller, service, or domain model?"
- "How is [state] synchronized across [contexts]?"

### Technical - Implementation Level
- "What happens when [operation X] fails mid-process?"
- "How are [edge cases] handled in [function]?"
- "What's the rollback strategy if [transaction] fails?"

### Domain - Business Rules
- "What defines a valid [entity]? What constraints must hold?"
- "Can [action A] and [action B] happen simultaneously? What should occur?"
- "Who can perform [operation]? What authorization rules apply?"

### Domain - Workflows
- "What's the complete lifecycle of [entity] from creation to deletion?"
- "Which user actions trigger [workflow]? Are there batch/scheduled triggers?"
- "Can [workflow] be paused and resumed? What state needs persisting?"

### UX - Happy Path
- "What does the user see when [action] succeeds?"
- "How many clicks/steps from [start] to [goal]?"
- "What feedback confirms [operation] completed?"

### UX - Edge Cases
- "What if user clicks [button] twice rapidly?"
- "What if form has [unusual input] like emoji, very long text, or special chars?"
- "What if user navigates away mid-[process]?"

### UX - Error States
- "What error message appears when [validation] fails?"
- "Can user recover from [error] without losing work?"
- "Does [error] log to monitoring? How will devs debug?"

### UX - Accessibility
- "How do screen reader users navigate [component]?"
- "Can [workflow] be completed keyboard-only (no mouse)?"
- "Do [error messages] have sufficient color contrast?"

### Non-Functional - Security
- "How is [user input] sanitized before [database/rendering]?"
- "What prevents [unauthorized user] from accessing [resource]?"
- "Where are [credentials/secrets] stored? Are they encrypted?"

### Non-Functional - Performance
- "What's the expected response time for [operation]?"
- "How does [feature] perform with [large dataset]?"
- "Are [queries] indexed? What's the query plan?"

### Non-Functional - Scalability
- "How does [component] handle 10x traffic spike?"
- "Are there rate limits on [API endpoint]?"
- "Can [operation] be horizontally scaled?"

### Trade-offs
- "What alternatives to [approach] were considered? Why rejected?"
- "What's the downside of [chosen solution]?"
- "What would make you revisit this decision?"

## Consistency pass (opt-in mode)

**A third mode, run only when asked.** `/challenge-the-plan consistency <plan>` checks every claim the plan takes from a source outside itself against that source, and writes each contradiction into the plan's `### Open Questions`. The interview and the panel never start it, and a plan that does not ask for it pays nothing. There is no per-repo key: opt-in is per invocation.

It complements the interview and the panel and replaces neither. It is the only one of the three that opens a file the plan does not contain.

### The commit it reads

The pass reads every source with `git show <commit>:<path>`, never from the working tree, so the answer is a function of recorded state. For `Review: pr`, the commit is the head of the plan PR at the time of the run; for any other review channel, it is the commit the approval would record. The pass writes that commit into the Open Questions entry it adds (see action 3). A run on a head that has since moved is stale and is repeated.

### The four actions

1. **List the claims.** Walk the plan and list every claim it takes from outside itself: spec or design ids, existing code and config (names, signatures, paths, defaults), other plans (what they build, what state they are in), and the environment (versions, intervals, limits).
2. **Check each claim at the commit.** Read the source with `git show <commit>:<path>`. A claim only a live system answers gets the mark `live check`. The pass runs nothing to answer it.
3. **Write each contradiction into `### Open Questions`.** One checkbox entry per contradiction, written `` - [ ] `[question-<name>]` <question> ``, with three parts: the quoted source line (`path:line` at the commit), the plan line that makes the claim, and a severity. A single line at the end of the section names the commit read and counts the claims found consistent and marked `live check`.
4. **List the claims found consistent.** Name every claim checked and found fine, and every `live check` claim, under that same closing line. Without this list nobody can compute a false-positive rate, and nobody can see what the pass did not look at. Keep untested flags apart from refuted ones when a person later judges the flags.

### Severity scale

| Severity | Meaning |
|---|---|
| `blocks` | A slice cannot be built as written. |
| `misleads` | The plan is wrong, but the build would notice. |
| `cosmetic` | A name or path differs. |

**This scale is a working draft.** The trial that was to test it recorded no run, and the scale ships as proposed in the plan. A flag that fits none of the three well goes in as the nearest word, with a note.

### What the pass does not do

- It runs nothing. It reads sources and marks what needs a live system.
- It does not see behaviour that only the running system shows: host reach, tooling on the build machine, a missing binary, an unbuilt metric. The plan's own live checks stay.
- It does not judge the design. A claim can match its source and still be a bad idea.
- It does not decide anything and does not edit a claim. A contradiction stays an Open Question until a person answers it.
- It writes nowhere except the plan's own `### Open Questions`. It adds no plan field and no status line.

> **Unattended (`PLOT_UNATTENDED=1`):** run the whole pass. It asks a person nothing, so it needs no question tool. The one choice it makes alone is the commit to read: the plan PR head for `Review: pr`, otherwise the commit the approval would record.
> `PLOT-UNASKED: Which commit does the pass read? — default — the plan PR head, or the approval commit; written in the Open Questions closing line`

## Model Guidance

| Steps | Min. Tier | Notes |
|-------|-----------|-------|
| Interview rounds (Phases 3–5) | Frontier | Generating questions and weaving answers into the plan is judgment |
| Panel (Phase 3P) | Frontier | Fan-out and reconciliation are owned by `/plot-panel` |
| The shape panel | Frontier | The juror checks a plan against code, and judges whether a first slice is groundwork or a tracer |
| The shape panel, unattended stop | Small | Compare the author's letter with the juror's letter; stop on a difference |
| Consistency pass, action 1: list the claims | Frontier | Deciding which sentences take something from outside the plan is judgment |
| Consistency pass, action 2: judge a contradiction | Frontier | Whether a source line contradicts a plan line, and how badly, is judgment |
| Consistency pass, action 2: read the source | Small | `git show <commit>:<path>` and quote the line |
| Consistency pass, actions 3–4: write the entries | Small | Fill the entry shape and the consistent list from the findings |

## Output

Original plan file updated with:
- Validated decisions woven naturally into narrative
- Technical rationale for choices
- Domain rules explicitly documented
- UX flows expanded with edge case handling
- Non-functional considerations integrated
- Trade-off analysis for major decisions
- Open Points section for unresolved items

No separate interview report — plan refinement is self-documenting.

## When to Use

- You have a plan that feels "complete" but want rigorous validation
- You need to ensure no assumptions are left unquestioned
- You want to document decision rationale comprehensively
- You're about to implement and want confidence in the approach
- You want the team to see what questions remain open
