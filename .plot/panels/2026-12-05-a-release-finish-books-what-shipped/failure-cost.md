# Juror: failure and cost

Position: amend

## What I read and what I ran

Read: the plan; issue #3905 with its one comment; `packages/domain/src/workflows/release-finish.ts` (whole); `packages/domain/src/rules/release-scope.ts` (whole); `packages/domain/src/rules/release-unbooked.ts:1-110`; `packages/board/src/server/entry/release-finish.ts` (whole); `packages/board/src/server/entry/release-tracker.ts:1-80`; `packages/domain/test/workflows-release-finish.test.ts:110-140`; `skills/plot-release/SKILL.md` grep for the Must gate; CLAUDE.md. Ran: no test and no build, only `cat`, `sed` and `grep`.

## 1. Does the plan solve the stated problem?

Yes for the 2.40.0 case. Dropping the `plan-unbookable` return at `release-finish.ts:153-162` lets `releaseOwed` (`release-scope.ts:287-297`) book the Delivered sprint plans, and the notes path already exists. The claims about `:121-123`, `:153-162` and `:198-220` match the code.

What the plan gets wrong is the consequence of its second bullet. Leaving the sprint open while it still names `Release: X` creates a new path that books the wrong plan.

- The sprint arm books a sprint plan on its phase alone. `releaseOwes(plan, true)` (`release-scope.ts:274-278`) asks for Delivered with no record and never asks whether the plan's slices are in tag X. The tag check (`tagVerdict`) runs only for plans outside the sprint and the changesets (`tagArm`, `:174-206`, `taken` excludes sprint slugs).
- `releaseUnbooked` (`release-unbooked.ts:69-70`) keeps returning `{plans: [], sprintOpen}` for the newest tag while the sprint stays open. The board's `release unbooked` finding therefore stays up and keeps offering Book as Released for X until X+1 is tagged.
- Suppose an unfinished plan of the sprint reaches Delivered between tag X and tag X+1, and a person presses the button or runs `plot-ask.mjs release-finish X`. The finish then books that plan as `Released: <date>, vX`, although its slices merged after tag X. It also tells the plan's tracker that X shipped it (`tellTrackerAbout`, `entry/release-finish.ts:471`).
- Today the refusal hides this path. Under the plan the board invites it.

**Cost to undo.** No controller moves Released back to Delivered: `plot-reject` covers Delivered → Approved only. `plot-state-gate.sh` refuses a hand edit of `State:` without a receipt. The tracker's issue has already been closed against the wrong fixVersion. So the undo costs a person a hand repair that the gate refuses, plus a tracker correction. That is the most expensive failure this change can cause.

**The plan's own close path does not work.** "A later finish … closes it" means only a re-run of finish X: the X+1 finish never has the X sprint in scope (`releaseScope` `:244-251`; once X+1 has its own sprint, the X sprint is not even named in notes, `release-finish.ts:164-169`). That re-run is the exact path that books the wrong plan above. In practice `/plot-sprint close` is the only safe closer, and nothing prompts a person to run it. The X sprint then sits in `docs/sprints/active/` next to the next sprint for an unbounded time.

## 2. Slices

One slice is the right size, and each named test fails before the fix (the three `plan-unbookable` cases at `workflows-release-finish.test.ts:122-135` flip to booked). The slice lacks two tests:

- A test that the close condition reads the open sprint's own `slugs`, not `scope.sprintSlugs`. A closed sibling sprint that names the same version (allowed: `releaseScope` admits closed sprints, `:244`) must not hold the open one open with its carried-over plan.
- A test for the re-run case: a sprint plan that turns Delivered after the tag must not be booked into X (see amendment A).

## 3. What can go wrong when this ships

| State | Behaviour under the plan | Guarded? | Cost |
|---|---|---|---|
| Plan Delivered after the merge, finish X re-run while the sprint stays open | Booked as Released X; tracker told X | **No** | Hand repair that the gate refuses; tracker correction |
| Re-run with nothing owed and the sprint open | Refuses `already-released` with the detail "every scope plan holds its Released record … and the sprint is closed" (`:226`) | **No.** The detail is false. The plan's "the notes name the unfinished plans" cannot hold: a refusal carries no `notes` (`FinishOutcome` `:102`; `recordedOutcome` writes notes only for `booked`, `:140`) | A misleading record in `.plot/state/release-finish/vX.json`; the board finding stays up |
| Two sprints name X, one closed with a carried-over plan | Depends on whether the condition reads `scope.sprintSlugs` or `open.slugs`; the plan does not say which | Partly | Open sprint never closes |
| Unreadable plan file | The entry maps a read failure to `file: ''` (`entry/release-finish.ts:389`), so the note says "no plan file". The sprint stays open (safe) | Safe, but the note is inaccurate | Low |
| Failed push | `push-rejected`; the next run recomputes from fresh text | Unchanged, safe | Low |
| Tracker refuses one plan | Logged per plan; a re-run answers `already-released` and never retries the tracker | Unchanged from today, but more plans now reach this path | Per-plan `plot-deliver --release` repairs it |
| Sprint file unreadable | Reads as `state ''`, `release ''`, no slugs. It can fall into scope as an "unnamed open sprint" and, with zero plans, meets "every plan Delivered" trivially | Today's code closes it the same way; `closeSprintText('')` writes `''` | Low likelihood, but an empty sprint file is a bad write |

The request budget does not change: no new host calls.

## 4. Open question

`[question-must-still-refuses]`: the recommended answer "no" is right. The `/plot-release` step 0 gate (`SKILL.md:86-156`) refuses an unfinished Must before the cut, and after the merge a refusal only leaves shipped plans unbooked. The plan should add one point: a cut with `--ignore-sprint` passes that gate, and step 5c records the open Musts. The finish's note should name a plan's tier where the plan is a Must, so the record matches what step 5c wrote.

The plan misses one question: **should the finish close the sprint anyway?** A sprint is a time box. `setSprintState` reads only state and start date, so closing with carried-over items is the normal `/plot-sprint close` outcome. Closing at the finish and naming the carried plans in notes removes the trap in §1 entirely. The issue's request to leave it open is the cause of the trap.

## 5. Amendments required

A. **Design › Approach, second bullet.** Choose one option and write it down:
   - (preferred) Close the open in-scope sprint as today, and add the note `sprint <slug> closed with <n> plan(s) unfinished: …`; or
   - keep the sprint open, and restrict the sprint arm so that a sprint plan is booked into X only where its slices are in tag X. Apply `tagVerdict` to sprint plans and skip `slice-after-tag` / `outside` with a note. Add the test "a sprint plan Delivered after the tag is not booked into X on a re-run".

B. **Design › Approach, third bullet.** Rewrite the `already-released` detail when the sprint is left open, so it names the unfinished plans and does not say "the sprint is closed". The plan's claim that notes carry them on a refusal cannot hold as written.

C. **Design › Approach.** State that the close condition reads the open sprint's own `slugs`, not `scope.sprintSlugs`, and add a test for it.

D. **Board-impact comment.** If the sprint stays open (option 2 of A), state that `releaseUnbooked` keeps the `release unbooked` finding up with `sprintOpen` set until X+1 is tagged, and decide whether that finding should offer Book as Released at all when `plans` is empty.

E. **Docs.** The CLAUDE.md paragraph "closes the release's open sprint in one commit" (The Master Agent Uses The Controllers) and its `AGENTS.md` mirror must change with the behaviour, next to `skills/plot-release/SKILL.md` 5b.
