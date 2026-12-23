## Implementation brief — a-cycle-plan-is-questioned-before-it-joins (slice: Juror-absent person arm)

- **Plan (canonical):** `docs/plans/2026-12-08-a-cycle-plan-is-questioned-before-it-joins.md` on `main`
- **Approved:** 2026-12-08, jwloka, plan-PR #4047 merged
- **Branch:** `feature/a-ticket-plan-without-a-juror-takes-the-person-arm` (base: `main`)
- **Ends as:** one PR to `main`, opened with `skills/plot/scripts/plot-open-pr.sh`
- **Review of the code:** per repo convention — the PR is reviewed as code; CI is the authority for e2e

This is the first slice of three. It waits on `feature/fleetd-plans-same-sprint-tickets` (writes the start record) and `feature/a-shape-disagreement-takes-the-person-arm` (gives `approvalArm` its shape reading). Slices 2 and 3 of this plan wait on this one. Cut from `main` after both prerequisites merged. On `81bc99b9f` the prerequisites' parts exist: `rules/approval-arm.ts` (`ArmShape`, `shapeDisputed`), `rules/person-cause.ts` (`PersonCause`), `entities/ticket-plan-record.ts` and `adapters/ticket-plan-record/ticket-plan-record-file.ts`.

### What to build

Under `Shape gates: disagree` or `all`, a plan that fleetd wrote and whose newest shape round holds no juror letter must take the `person` arm of `approvalArm` with the new cause `shape-juror-absent`. Today `approvalArm` answers `person` only for a disputed shape (`shapeDisputed`), so a fleetd-written Draft ticket plan with no juror letter reads `pr` and any approval path can admit it with its shape never questioned.

Build four things:

1. **`fleetdWroteOf(record)`** — a rule in `packages/domain/src/rules/`. Input: what `TicketPlanRecordStore.read` returns (`TicketPlanRecord | 'none' | 'unreadable'`, and a failed port read). Output: `'yes'` (a record), `'no'` (`none`), `'unread'` (`unreadable`, or a read that failed). `unread` must keep the person arm, so a damaged record never opens the approval path.
2. **The shape input of `approvalArm` and `personCause` carries the answer as a value.** Both already take `ArmShape`; the gated variant (`gates: 'on' | 'disagree' | 'all'`) gains an optional `fleetdWrote` (`'yes' | 'no' | 'unread'`; absent reads `no`). Both functions then agree on one predicate, a sibling of `shapeDisputed` (for example `jurorAbsentOwed`): gates `disagree` or `all`, `fleetdWrote` `yes` or `unread`, and `shapeAgreement(reading)` of `author-only` or `unread`.
3. **`personCause` gains `shape-juror-absent`** in `PersonCause`, answered after `shape-disagree` and before `design` and `in-session` (the plan's `[decision-cause-precedence]` places `shape-o` between; `shape-o` does not exist in this tree and this slice does not add it). `personCauseDetail` words it: `plan 'x' was written by fleetd for #12 and has no juror letter on 1a2b3c4 — a person approves it, or the shape round runs first. Name the reviewer with --who.` The head and the ticket come from the facts the caller passes; write the sentence from what `ArmShape` carries (`head`) and name the ticket only where the caller passes it. Update the TSDoc of `personCause` to name the cause.
4. **The entry and the board route read the record and pass it on.** `packages/board/src/server/entry/approve.ts` builds `ArmShape` through `approveShapeOf` (near `:1255`); `packages/board/src/server/approve.ts` builds it through `readPlanFacts` (near `:362`) and words a 409 per cause. Both read `.plot/state/ticket-plans/<key>.json` through `ticketPlanRecordFile(repoRoot)` (state home of the common git dir — not the worktree) and put the answer on the shape. `approve.ts` must word `shape-juror-absent` in its 409 beside `shape-disagree`, so the configured `Approve command` is not started only to refuse. `workflows/approve.ts` (`:378`) and `transitions/plan.ts` (`:348`) call the same two rules and need no new branch beyond receiving the value.

### Settled decisions — do not re-derive

- **The start record is the only proof that fleetd wrote a plan.** `.plot/state/tickets/<pr>.json` is not: a person can write a plan whose `Issue:` names a finding ticket. So the key is the plan's `Issue:`, matched against the record's file stem.
- **Match keys by `ticketPlanRecordStem`, not by `planOfIssue`.** The plan text says "after `planOfIssue` normalises both", but `planOfIssue` (`rules/plan-reference.ts:305`) is a lookup of an issue key in a `PlanIndex`, not a normaliser; it cannot answer here. `ticketPlanRecordStem` drops a leading `#`, so `#12` and `12` name one file, and returns `null` for an unsafe key. A `null` stem or an empty `Issue:` reads `no`. If this reading of the plan is wrong, report it in the PR rather than choosing silently.
- **`unread` counts as `yes`.** A record that exists and does not decode keeps the person arm. A failed read of an existing store (non-ENOENT) reads `unread` too; only an `ENOENT` is `no`.
- **`no` changes nothing.** A plan approved on a machine without the record, or written by a person for a finding ticket, reads `author-only` or `unread` and keeps approving through the plan PR a person merges. Under `Shape gates: on` or `off` the cause never applies: it rests on the same author-against-juror pairing as the disagreement arm, and `on` reads no pairing.
- **"No juror letter" is `author-only` or `unread` — not `ambiguous` or `unreadable`.** `shapeAgreement` counts an `ambiguous` or `unreadable` juror as absent; the file's own comment says the caller refuses those two first. Keep that order: do not let `shape-juror-absent` answer where the juror reading is `ambiguous` or `unreadable`, because a juror file exists there and "has no juror letter" would be false. Add a test for each.
- **Absent is not false.** A missing record file reads `no`; it never reads as "fleetd did not write it" for a decision that destroys anything. Here `no` only fails to add a person arm — the existing arm decides.
- **No new state, no new writer.** The slice reads the start record that `feature/fleetd-plans-same-sprint-tickets` writes. It writes nothing and adds no file under `.plot/state/`.
- **Alternative rejected: read the ticket record `.plot/state/tickets/<pr>.json`.** It proves a finding ticket exists, not that fleetd wrote the plan.

### Done when

The plan's `## Done when` is the slice's `<!-- tests: -->` list; it is the specification. Assertions that exist because a naive implementation would pass without them:

- `fleetd-wrote.test.ts`: key `#12` against `Issue: 12` answers `yes`, and `PROJ-123` against `PROJ-123` answers `yes` — catches an exact-string compare that misses the `#`. No file answers `no`; a file that does not decode answers `unread` — catches `unread` collapsed into `no`.
- `approval-arm.test.ts`: `fleetdWrote: 'yes'` and `author-only` under `disagree` answers `person` (fails on `main`: `pr`); the same plan under `on` answers `pr`; `no` answers `pr`; `unread` answers `person`. Add: a `juror: 'ambiguous'` and a `juror: 'unreadable'` reading with `fleetdWrote: 'yes'` do not take the cause.
- `person-cause.test.ts`: a fleetd-written plan with no juror letter in Design answers `shape-juror-absent` (not `design`); a disputed fleetd-written plan still answers `shape-disagree` — catches wrong precedence.
- `packages/board/test/unit/approve.test.ts`: the entry under `PLOT_UNATTENDED=1`, a start record for the plan's `Issue:` and `Shape gates: disagree` refuses with "has no juror letter" and not "Design phase". Add the board route's 409 for the same plan.

Plus the repo's gates: a changeset (description first, `bumps:` block last; package `plot` or `@plot-pm/board`), the arrow-function rule for every function you write, factual TSDoc (no narrated history). Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints; the suites in the `CI suites` key run in CI and a failure there comes back as a correction. Do not run `test:e2e` locally. This slice adds no `.sh` file; `scripts/check-shell-lines.sh` has nothing to count.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves); it records `→ #<number>` in the plan. Never edit the plan by hand and never run `gh pr create`. Push the first real commit as soon as it exists.

### Scope guard

This branch owns: `packages/domain/src/rules/{approval-arm,person-cause}.ts`, the new `rules/fleetd-wrote.ts`, `transitions/plan.ts` and `workflows/approve.ts` (value pass-through only), `packages/board/src/server/{approve,entry/approve}.ts`, and their tests, plus a changeset.

Other slices of the same plan, not this branch's: `feature/fleetd-questions-the-plans-it-writes` (fleetd's shape-round pass, `packages/fleet/src/shared/auto-shape-round.ts`, the `.plot/state/shape-rounds/` record) and `feature/a-ticket-plan-routes-to-a-person` (route lines, `sprintFindings`). Touch none of that. This slice adds no `route` line, starts no `Interrogate command`, and adds no `shape-o` or `shape-h` cause.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
