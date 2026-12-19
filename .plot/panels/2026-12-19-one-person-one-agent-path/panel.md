# Panel: one person, one agent — the 30-minute path

Position: amend

Round 1, 2026-12-19. Four jurors, one rubric, four lenses: a first-time adopter (`adopter.md`), an agent reading the README (`agent-reader.md`), the repository's maintainer (`maintainer.md`), documentation and positioning (`docs.md`). The gate committed all four; the reconciliation is unanimous `amend`.

## Where the jurors agree

- **Slice order.** All four: the README and the path test wait on slices that are not on the path (#4251, #4295, #4305, #4267, #4247, #4244), and the path test merges after the README, so it can neither fail first nor guard what the README promises. Off-path slices must follow the path work, and the path test must precede the README.
- **Node.** Three jurors: the board probe compares Node with the adopting project's own `.nvmrc` major (`plot-board-probe.sh:122-132`) and `/plot-board-setup` stops on a mismatch, while the README slice says "Node 22.18 or newer" and `docs/adoption-guide.md:17-23` says 26. No slice reconciles them, and the path test runs on this repository's Node 26, so it cannot see the stop.
- **The started mark exists.** Two jurors: `phase.ts:86` gives `in-progress` and `plan-card-facts.ts:383-393` shows the starter, so `[question-started-mark]` is answered and its slice goes.

## Where they add to each other

- The adopter found a missing step: `/plot-idea` opens a draft PR and `/plot-approve` refuses a draft (`skills/plot-approve/SKILL.md:102`); neither the path nor the test marks it ready.
- The agent reader found that the approval in a fresh repository can refuse `review-human` and `reviewer-undeclared` (no `People` key), that the README slice marks no person-only step and gives no check per prerequisite, and that `/plot-init` deliberately writes no `Implement command` (`skills/plot-init/SKILL.md:672`) while the slice gives no default — the value in this repository carries `bypassPermissions`.
- The docs juror found runtime promises no slice names (`intro-to-using-plot.md:148-160`, linked from the README; the README's stories table; 33 lines in `automation-spectrum.md`) and that `/plot-init` still writes `Worker command` and four runtime role files.
- The maintainer found that the docs move breaks code: `docs/releases/` is the default `Release directory` (`board.ts:3212`, `state-sync.ts:41`) and `test/reconcile/automation-spectrum.test.ts:340` links `docs/fleet-user-test.md`; that #4289 must stay scoped to the board's cards because `board-card-reads.ts:86` and `plan-walk-estate.ts:88` share the origin-ref reading; and that #4244 is more than one branch and, with #4247, came from the runtime pilot.

## What the lenses had in common

Every juror read code and documents; none walked the path. The panel therefore confirms the plan's first slice — measure before fixing — and adds a second measurement after the README, because a README checked only against scripts can still promise a skill step that stops.

## Disagreements

None on the position. The jurors differ only in which off-path tickets to defer; the moderation takes the union.
