# Panel round 2: the-shape-gates-hold-approval

Reconciled 2026-12-08. Mechanism: `unanimous amend` (correctness, operator, factory-fit), on the plan as amended at `e0dc0cca9`. All three confirmed that the seven round-1 amendments hold and the code citations match main; correctness read the panel mechanism's archive code. None ran the project's tests. factory-fit and operator agree that routing disputed and O plans to a person moves the factory toward a sprint with no person, because approval happens before sprint start and a person already merges every plan PR.

## What all three found

- **Every questioned plan would be refused (correctness, operator; the same collision step 2's round-2 panel found).** A shape round writes the juror's `shape-<lens>.md` and the moderation `shape-panel.md` (`moderationPath`, `panel.ts:99-100`), so the reader as specified sees two current files and refuses `shape-juror-ambiguous`; a refused shape panel writes only `shape-panel.md`, which reads `shape-juror-unreadable` and refuses approval although step 2 says a refused panel must not stop the review. The archived fixture `shape-lens.1.md` does not match `isArchivedRound` (`shape-<n>-…`), and the refusal's "a re-run archives the round" is false — `archiveRound` runs only for `verify-` rounds. Required: cite step 2's shape-round file contract (its round-2 amendment 1) and exclude the moderation file.
- **The gates turn on before the measurement step 2 requires (operator, factory-fit).** Step 2 says step 3 reads the author-against-juror kappa before gating on that pair; this plan sets `on` at once from the blind-vs-blind 0.80, while the author is not blind and may be an agent choosing its own letter. More than one plan in seven could disagree.
- **The O window is too small (factory-fit; the round-1 risk only moved later).** Switching to `all` after 30 juror-O plans gives roughly 40% power to detect 31%→12%, while step 2 fixed a minimum of about 64 and reads nothing before it; the "re-decide on no O effect" rule would probably remove a gate that works.

## Where they add to each other

- correctness: `shape-juror-absent` has no defined proof — the start record or the ticket record (lines 61 and 68–69 differ), both local to fleetd's machine; how an author `UNKNOWN` counts, which cause wins on a disputed plan also in Design or in-session, and which tree the card reads letters from are unstated; step 1's sprint close reads `route` lines and will count the new shape routes without a rule.
- factory-fit: slice 2 does not wait on `feature/fleetd-plans-same-sprint-tickets`, the branch that writes the record it needs, and the plan still places that branch in step 1 (it moved to #4046); slice 10 can write `next-sprint shape-juror-absent` before slice 9's juror round finishes, and that line then counts as deferred; the shape route line names no PR and head, so step 1's close either double-counts or ignores it. Slices 9–10 wait on #4046's open approval question — move them out so slices 1–8 ship once step 2 lands.
- operator: state that shape route lines run only with `Auto-admit` on, and that a `no-reading` drift answer does not stop `/plot-implement`.

## A shared blind spot

All three examined the gates against today's two juror letters. None asked what the gate does when step 2's prospective test reports: the plan re-decides the O arms on "no O effect" but names no owner, date or rule for reading the result, and the same is true of the disagreement arm once the author-vs-juror kappa is known. Name who reads step 2's tally, when, and what result changes which switch.

## Required amendments

1. Cite step 2's shape-round file contract; exclude `shape-panel.md`; a refused shape panel reads as no letter, not unreadable; fix the archive fixture and the refusal text.
2. Gate the disagreement arm on step 2's author-against-juror kappa: `on` enables H and slice letters at once, and disagreement only once that kappa is read and meets a stated threshold.
3. Tie the move to `all` to step 2's pre-registered minimum (about 64 juror-O plans) and analysis, not 30; drop the before/after comparison step 2 did not define.
4. Define the `shape-juror-absent` proof record, and the `UNKNOWN`, cause-precedence and card-tree cases.
5. Fix the dependencies: slice 2 waits on #4046's planning slice, the branch is named as #4046's, and slice 10 waits for slice 9's juror round; name the PR and head on the shape route line and how step 1's close counts it.
6. Split slices 9–10 into #4046 or a follow-up so slices 1–8 can be delivered once step 2 lands.
7. Name who reads step 2's tally, when, and which result changes which switch.

Verdicts: `r2-correctness.md`, `r2-operator.md`, `r2-factory-fit.md` in this directory; round 1 in `panel.md`.
