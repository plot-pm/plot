# Panel: the-shape-gates-hold-approval

Reconciled 2026-12-08. Mechanism: `unanimous amend` (correctness, operator, factory-fit). All three read the plan, the story, steps 1 and 2 and the cited code on `origin/main` (`95395dfb7`). None ran the project's tests. All three found the code citations correct, every `waits:` value naming a real branch, and the opt-in `Shape gates` the right default for a customer repository.

## What all three found

- **The admission arm (slice 6) gets it backwards (all three).** Step 1 admits only approved plans, and this plan lets an O or disputed plan be approved only by a named person. So every O or disputed plan that reaches `admitByCycle` has already been approved by that person, and the arm still sends it to the next sprint — against the story's "approval fixes the shape". A disputed or O ticket plan cannot be approved unattended, so it sits in Draft with no route recorded. The H arm can never fire, because approval already refuses an author H. Redesign slice 6 before it starts.
- **The person-arm refusal names a false cause (correctness, operator).** All four callers of `approvalArm` know two texts, "declares 'Review: in-session'" and "is in the Design phase" (`approve.ts:351`, `transitions/plan.ts:345`, `entry/approve.ts:1225`, `server/approve.ts:329`), so a disputed or O Draft plan is told it is in the Design phase. Slice 1's test asks only for "the person-arm sentence" and passes with the wrong text, and lists tests for two of the four callers (`transitions/plan.ts:339` and `server/approve.ts:328` are missing). The board server reads only phase and review (`readPlanFacts`) and cannot see a dispute.
- **An unread letter passes every gate (correctness, factory-fit).** An author who omits `Shape`, a plan with no shape round, and every plan fleetd writes unattended read `unread`, and pass everything except a juror's O; the H refusal reads only the author letter, so a juror's H alone is neither refused nor routed.

## Where they add to each other

- correctness: the plan never says where the juror letter is read from. A `Review: pr` Draft is approved from the plan at the PR head (`entry/approve.ts:1091-1093`) while the juror file sits on the idea branch; read from the main checkout the letter is `unread` and every pr-channel plan skips the person arm. It also calls the shape reading optional in one paragraph and required in another, gives no named answer for two juror files or an unparseable letter, and leaves open whether an O slice owes examples; slice 5 must change step 2's "nothing acts on the letters" test.
- operator: `Shape gates: true` silently leaves the gates off, because neighbouring switches use `true`; the Board impact comment promises a disabled reason and a handle prompt that no slice builds; the four slice-letter refusals have no next step; the refusal order against the plan PR merge is unstated. About a quarter to a third of plans would take the person arm (1 in 7 disagreements plus 22% reading O) — before sprint start, so no person is added during the sprint.
- factory-fit: the O arms switched on together with step 2 leave almost no ungated O plans, so the prospective test reads a smaller O effect if the gate works, and the plan's own re-decision rule would then remove a gate because it worked. The disagreement, H and slice-letter arms rest on kappa 0.80 and can go on now; the O arms need a stated ungated window or a with/without-examples comparison. A person already merges every plan PR (`fleet-scope.ts:125`), so the person arm adds a named handle, not a new touch.

## A shared blind spot

All three examined the gates at approval. None asked what happens to a plan approved before `Shape gates: on`, or to a plan whose letters change in review after the juror ran: the gate reads a letter at one moment while the plan keeps moving, and `[question-shape-drift]` (a shape change after approval) is still owned by no step. The plan should name which letter the gate reads (the juror's of the newest round on the head being approved) and what an earlier approval keeps.

## Required amendments

1. Redesign slice 6: a person's approval fixes the shape, so the admission arm does not override it; route a disputed or O ticket plan to a person's approval with a recorded route, and drop the unreachable H arm.
2. Name the shape cause and both letters in the person-arm refusal on all four callers, test each caller, and make the shape reading a required parameter; give the board server the reading.
3. Treat an unread letter explicitly: a plan fleetd writes gets a blind juror round, and a juror's H counts as H.
4. Read the juror letter from the reviewed head's branch, and name the outcome for two juror files and an unparseable letter.
5. Switch the disagreement, H and slice-letter arms on with step 2; hold the O arms behind a stated ungated window or a with/without-examples comparison so the prospective test can still read an O effect.
6. Accept `true` for `Shape gates` (or refuse an unrecognised word by name), build the card states the Board impact promises or remove the promise, give every refusal a next step, and state the refusal order.
7. Own `[question-shape-drift]` here or name the plan that does.

Verdicts: `correctness.md`, `operator.md`, `factory-fit.md` in this directory.
