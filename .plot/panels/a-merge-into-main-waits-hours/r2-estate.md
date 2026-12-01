# Round 2, estate lens (ran: git log, grep, git show; read: the rest)

Position: amend

Ran: `git fetch`; `git log origin/main --first-parent` over 2026-11-24 19:30 to 11-25 02:30 (57 commits, listed with paths); `git log -S main-push -- ci.yml`; `git show df73b7222`; `grep plotPaths` over packages/. Only read, not run: settled-past.ts, merge.ts, ci.yml:60-95, the 2026-11-17 sibling. No `gh` run data was fetched, so the 30 refusals and the CI conclusions stay unchecked.

## 1. False or contradicted claims
- "5 of 8 CI runs cancelled" is not a cause. `8f40afb6f` (2026-11-22) added `main-push` with `cancel-in-progress: false`; `df73b7222` (2026-11-23) made bookkeeping pushes run only the gates. Both predate the incident. ci.yml:72-79 says the cancellation is by design. Lever 1 and the Motivation bullet "each push cancels the run in progress" are wrong: a push cancels the pending run only.
- "fleetd pushes a delivery or bundle commit about every 10 minutes" is half right. First-parent log: 57 commits in 6.5 h, but 40 of them are plan-only (`approve`, `book the brief`, `record PR`) and fall in a 21:49-22:45 burst. After 23:51 there are 5 code PR merges (00:16, 00:34, 01:00, 01:19, 01:44), spaced 18-25 min. That is one CI settle per merge, not cancelled runs.
- "A person's retry found none of fleetd's windows" is not an accident. fleetd merged 5 PRs back to back, and each merge is a code commit that `settledPast` cannot cover (merge.ts:669-672 only covers Plot-path commits). The tip is unsettled for a full CI run after every fleetd merge. #3708 lost a serial race against a queue that always held a ready PR.

## 2. Open questions answerable now
- `question-person-merge-plotpaths`: yes, confirmed. `plotPaths` is set only in packages/fleet/src/shared/auto-merge.ts:458,492. The person's path is main.ts:308 -> `mergePortsFor`, and merge-ports.ts names neither `plotPaths` nor `unsettled`, so `covered` stays false (merge.ts:669). A person's merge gets no bookkeeping allowance. This is a one-wire fix.
- `question-cancel-premise`: the lever stands only as "fewer pushes", not "fewer cancellations". Answer: the premise is stale.
- `question-uncovered-commits`: in the window, every non-merge commit is in `syncPathSet` (plans, sprints, `.plot/briefs`) or a bundle under skills/plot/scripts/board/. None falls outside `plotPaths`. Widening `settledPast` has nothing to cover. The plan's second lever is empty.
- `question-cap-reach`: at most 5 commits are asked. After 23:51 the line was 2-4 commits between merges, so the cap was reached only in the 21:49 burst (about 30 commits, before any person's retry). Low cost to leave at 5.
- `question-refusing-clause`: from the log, the refusals after 01:47 came from a code merge commit (#3718) past `settled`, not from a path clause. Settled needs a green CI on that merge. Unverified against run data.

## 3. Slices
Measurement ships a Notes table plus a fixture (a ship). The Fix slice names no lever, so its deliverable is open. Fold them into one slice after the wire-up.

## 4. Cost
Honest on the cancellation side only after correction. The plan misses the cheapest change: wire `plotPaths` and `readUnsettled` into `mergePortsFor`. It also misses that fleetd's serial queue starves a person. A fairness rule (fleetd holds while a person's PR is ready) is the real lever and is absent from the plan.

## 5. Round 1 misses
Round 1 accepted the `question-widening-bound` and `question-pending-bound` framing. Both widen a rule whose paths are already all covered. Neither round noticed that code-merge serialisation, not path coverage, is the delay.
