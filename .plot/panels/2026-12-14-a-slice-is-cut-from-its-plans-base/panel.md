# Panel round 1: a-slice-is-cut-from-its-plans-base

- **Subject:** docs/plans/2026-12-14-a-slice-is-cut-from-its-plans-base.md (PR #4229, issue #4216)
- **Commitment:** `Position` — `proceed`, `amend`, `reject`
- **Jurors:** contracts, fleet-operator, domain-layering, failure-modes
- **Code read at:** origin/main c98ac4a10
- **Reconciliation:** unanimous — amend (contracts, fleet-operator, domain-layering, failure-modes)
- **Gate:** each verdict passed `plot-panel.mjs check Position "proceed,amend,reject" <lens>` on its first run; no juror was sent back. The caller wrote the positions as `proceed|amend|reject`; the gate refuses `|` with exit 2 (argument error), and the run used the same three words separated by commas.

## Evidence

All four jurors read code on origin/main through `git show` and `git grep` and cited file:line. No juror ran a test, a bundle or a fixture repository. Every finding below is a reading of source, not an observed behaviour.

## Findings held by all four jurors

- **The plan's home and the slice base are two answers, and the plan gives one.** Today a main-held plan answers `''` for both. With `Base:` declared they differ. `record-pr.ts:92` (`planBaseFor`) books `→ #N`, `originPlanHome` (`origin-desk.ts:210-220`, callers `implement.ts:238`, `dispatch-command.ts:117`, board `dispatch.ts:395`) books the brief, and `brief-ref.ts:39` reads the brief at `origin/<sliceBase>`. Rewired, the bookings land on a branch that may not hold the plan; not rewired, every slice holds as `no-brief`. The plan has to name both answers and assign each consumer to one.
- **`[question-merged-base]` has no input.** `sliceBaseOf`'s listed readings check only that the ref resolves. domain-layering and failure-modes add that a containment reading would refuse the case the plan exists for: it cannot tell a merged base from a freshly cut integration branch with no commits, because `origin/main` contains both tips (see Named disagreements).

## Findings held by three jurors

- **The `base-unreadable` hold names the wrong mechanism** (fleet-operator, domain-layering, failure-modes). `ports/refused-slices.ts:13-30` is a persisted record that only a person's dispatch clears; the plan also says the next tick asks again. The fix all three name is a new derived hold in `rules/queue.ts` (`QUEUE_HOLDS` :525, `whyNotReady` :644).
- **Site (4), `dispatch.ts:375`, is dead code** (contracts, fleet-operator, domain-layering). `dispatch` has no production caller; the claim cut runs at `agent-loop.ts:785` through `worker-loop.ts:1080`.

## Findings held by one juror

- **contracts:** a declared base winning over a sprint carrier has no call site; `sprintPlansOf` (`registryd-main.ts:1011-1044`) and `origin-desk.ts:122-136` bypass `sliceBaseOf`. `continuation.ts:1228` deletes `manifest.base` on a free desk's stamp. PR CI (`ci.yml:5`) runs only into `main` and `sprint/**`.
- **fleet-operator:** the Delivery tab cannot show the hold; queue holds reach only fleetd's tick line (`registryd.ts:797-800`), and the board row (`slice-reading.ts:55-57`) keeps an enabled Dispatch button. `plan-lookup.ts:69/71` fails open to the default branch. Adopters copy `skills/plot/templates/plan.md`, which the plan does not change; plot-idea and plot-sprint do not mention `Base:`.
- **failure-modes:** a reused desk keeps its cut from `main` because `resetOnto` falls back to `git checkout <branch>` (`trees-git.ts:727-737`), and the manifest test cannot see that. The plan does not say which copy of the plan supplies `Base:` (`plan-for-branch.ts:100-108` reads the desk's tree). The new base changes the claim range (`queue-reading.ts:607`) and the restart's work count (`origin-desk.ts:264-266`) for branches already cut from `main`.

## Named disagreements

- **Merged base.** domain-layering and failure-modes answer `[question-merged-base]`: refuse only an absent or unread ref, read through `Refs.remoteHead` (`refs.ts:890-903`). fleet-operator keeps the refusal and asks for a containment reading with three reasons (`base-missing`, `base-merged`, `base-unreadable`). contracts names the missing input and does not choose. The disagreement is whether a merged base is detectable at all: fleet-operator's containment reading meets failure-modes' counter-example, a new integration branch with no commits, which it would refuse. The plan has to decide which signal separates the two cases, or drop the clause.
- **Home of the shared reader.** domain-layering and failure-modes put it in `packages/domain/src/workflows`, following `briefRefOf`; contracts puts it in `packages/fleet/src/shared`, since the board already imports fleet (`board/package.json:55`). All three agree that it returns two answers and that no layering change is needed.

## Shared blind spot

All four jurors judged the plan's code sites and none judged its shape. The plan holds one slice, and the four verdicts together add a second answer (plan home), a derived queue hold, a board display, a containment or ref reading, a desk-reuse cut check, two template changes and a migration question for the four slices already cut from `main`. No juror asked whether that is still one testable slice, or whether the plan-home split should land first so a declared base has somewhere for its brief to live. No juror asked how the four branches of `plot-runs-as-typescript-on-node-26` that were already cut from `main` get repaired; failure-modes names the refused claim push and stops there.
