# A fleet implements a plan from a planning repository

> A fleet that runs in a code repository reads the approved plans of a declared planning repository, claims and builds the slices that name the code repository, and writes each slice's records back into the planning repository's plan file.

## Status

- **State:** Released
- **Type:** feature
- **Sprint:** plot-builds-axsy
- **Issue:**
- **Review:** pr
- **Impl:** own branches
- **Approved:** 2026-12-01, jwloka, plan-PR #3820 merged
- **Started:** 2026-12-01, Jan Wloka, `feature/a-fleet-reads-plans-from-a-planning-clone`
- **Started:** 2026-12-02, Jan Wloka, `feature/a-slice-record-lands-in-the-planning-repository`
- **Started:** 2026-12-02, Jan Wloka, `feature/a-planning-repository-delivers-a-slice-built-elsewhere`
- **Started:** 2026-12-02, Jan Wloka, `feature/the-board-shows-plans-from-the-planning-repository`
- **Started:** 2026-12-03, Jan Wloka, `docs/a-code-repository-implements-a-planning-repository`
- **Delivered:** 2026-12-03
- **Released:** 2026-12-03, v2.40.0

## Changelog

- A code repository can declare `Plan source`, the planning repository whose plans it implements. Its fleet reads that repository's approved plans, claims each slice whose line places its branch in the code repository, and opens, reviews and merges the slice's pull request in the code repository.
- The Started record, the brief and the slice's pull request reference `owner/repo#N` land in the plan file in the planning repository, so a delivery there reads the merged pull request from the code repository's host.

<!-- Board impact: yes. The board of the code repository lists the plans of its plan source; the plan format does not change. -->

## Motivation

- PR #3743 (merged 2026-11-27) stops a fleet from claiming a slice that names another repository. `branchState` returns `foreign` for every line with a foreign repository and no merged foreign pull request (`packages/domain/src/rules/branch-state.ts:410-414`), `isAutoDispatchable` excludes any branch with a `foreign_repo` (`packages/domain/src/rules/auto-dispatch.ts:279`), and a person's dispatch refuses `branch-foreign` (`auto-dispatch.ts:753-754`).
- PR #3765 (merged 2026-11-28) reads a foreign slice as `merged` when the pull request that its `owner/repo#N` reference names merged. PR #3807 (merged 2026-12-01) keeps a foreign slice out of fleetd's hand-over queue. So a planning repository can deliver a plan whose slices merged elsewhere, but no fleet builds those slices: a person does.
- `sliceForeignRepo` (`packages/domain/src/rules/slice-foreign-repo.ts`) answers `null` for a line whose `owner/repo:` prefix or `owner/repo#N` reference names the repository it runs in. The same line is foreign in the planning repository and native in the code repository it names. This is the seam this plan uses.
- `planStoreRef(refs, context, ref, planDir)` (`packages/domain/src/adapters/plan-store/plan-store-ref.ts:63`) reads plan blobs at one ref of one `Refs`. fleetd builds it over its own repository at three sites (`packages/fleet/src/server/entry/registryd-main.ts:931`, `:1812`, `:1859`).
- The measured case: `quatico/axsy-workspace` declares `Hosts plans: yes`, `Plan PRs: never`, `Implementation home: none, or the repo the plan names` and `Plan directory: plans/`. Its two plans (2026-11-19 and 2026-11-20, both Delivered, `Impl: other repo`) were built in `quatico/axsy-portal` by hand. They name the code repository as prose (`axsy-portal (Bitbucket): …`) and with a `quatico/axsy-portal#5` reference; the prose form is not an `owner/repo:` prefix, so no reader places a bare branch from it.
- The sprint's code repository, `quatico/axsy-integrationlayer`, is not without Plot: its `AGENTS.md:67-83` holds a `## Plot Config` (`Git host: bitbucket`, `CI: jenkins`, `State branch: plot/state`, `Worker command`), its `docs/plans/` holds six plans of its own (one Delivered, four Approved, one Design), and its fleetd ran on 2026-12-01 with 3 agents.

## Design

### Approach

**The fleet runs in the code repository.** The desk, the claim, the CI run, the pull request, the review and the merge all live in the code repository's git and host. In the planning repository only two things happen: the fleet reads plans there, and it writes records there. The reverse direction (a fleet in the planning repository that cuts desks in a second clone) moves every one of those six steps across the boundary and keeps only the plan reads local. The code repository is also where an operator already runs fleetd and the board, as the measured case shows.

**One config key names the planning repository.** `Plan source: <path to a local clone>` in the code repository's `## Plot Config`. The clone is the operator's own checkout; fleetd fetches its default branch and reads plans at `origin/<default>` through `planStoreRef` over a `Refs` built for that clone, with the planning repository's own `Plan directory`. An absent key keeps today's behaviour: plans come from this repository.

**Native means the line names this repository.** The code repository's readers pass their own `owner/repo` to `sliceForeignRepo` as today. A slice line in the planning repository that starts `quatico/axsy-integrationlayer:` (or carries that repository's `#N` reference) reads native in that code repository and foreign everywhere else. A line that places no repository is not native in the code repository, because `Impl: other repo` in the planning repository means the work is not there. No new line form is added.

**Records go to the planning repository, through its own write path.** The Started record, the brief commit and the `owner/repo#N` reference (`openSlicePr`, `packages/domain/src/rules/slice-pr.ts:309`) are written into the plan file in the planning clone and pushed to its default branch, or to its `State branch` where it declares one. The reference is always the long form, because a short `#N` in the planning repository names a pull request of the planning repository. The state gate (`plot-state-gate.sh`) runs in the planning clone; no `State:` line changes in this plan except the delivery's.

**Delivery stays a planning-repository action.** `deliverabilityOf` and the fleet scan already read a merged foreign pull request (PR #3765). fleetd's auto-deliver in the code repository runs the planning repository's `plot-deliver.mjs` in the planning clone, so the `State:` write carries that script's receipt there.

**What stays out.** A plan source on another machine or reached only through the host's API, two plan sources in one fleet, and a code repository that also hosts its own plans and a plan source at once (see `[question-two-homes]`).

### Open Questions

- [ ] `[decision-design-phase]` Draft or Design? Recommended: move to Design through `plot-needs-design.mjs` after the plan PR's review. The direction, the record path and the credentials are three decisions that each change every slice, and a `## Spec` should settle them before the first slice is approved.
- [ ] `[question-direction]` Fleet in the code repository or in the planning repository? Recommended: the code repository, for the six-to-two count of cross-boundary steps above.
- [ ] `[question-source-form]` A local clone path or `owner/repo`? Recommended: a local clone path. Every reader is a git reader today; an `owner/repo` would need a host read of plan files, which no port offers.
- [ ] `[question-record-push]` Which credential pushes records to the planning repository? Recommended: the operator's git credential for that clone, as for the code repository. A planning repository with `Plan PRs: never` accepts direct pushes by its own declaration.
- [ ] `[question-two-homes]` May a code repository hold its own plans and a plan source? Recommended: no in this plan. `quatico/axsy-integrationlayer` hosts six plans today; declaring `Plan source` there must refuse by name while `docs/plans/` holds an unfinished plan, until a person decides where its plans live.
- [ ] `[question-prefix-form]` The measured planning repository names the code repository in prose. Recommended: the planning repository's slice lines use the existing `owner/repo:` prefix; `/plot-idea` in a repository with `Implementation home` naming a repository writes that prefix.
- [ ] `[risk-two-fetches]` fleetd fetches a second repository each tick. Recommended: fetch the planning clone at the same cadence as the plan store's own ref today, and read the plan store from the fetched ref only.

## Slices

### Source

- `feature/a-fleet-reads-plans-from-a-planning-clone` — a `Plan source` key; fleetd, the fleet scan and the pulse read approved plans from the declared clone's `origin/<default>` with that clone's `Plan directory`, and a line that names this repository reads native <!-- builds: Plan source, a plan store over a declared planning clone --> <!-- tests: with the key, fleetd's eligible set holds a slice whose line starts with this repository's owner/repo prefix and no slice whose line names no repository or another one; without the key, the eligible set equals today's on the same fixture; an unreadable clone answers unknown and claims nothing --> <!-- spike --> → #3823

### Records

- `feature/a-slice-record-lands-in-the-planning-repository` — the Started record, the brief and the long `owner/repo#N` reference are written into the plan file in the planning clone and pushed to its default branch or its `State branch` <!-- waits: feature/a-fleet-reads-plans-from-a-planning-clone --> <!-- builds: a plan-record writer over the planning clone --> <!-- tests: a dispatched slice leaves its Started line and brief in the planning clone and none in the code repository; openSlicePr writes the long reference; a refused push leaves the slice claimed and names the planning repository --> → #3834

### Delivery

- `feature/a-planning-repository-delivers-a-slice-built-elsewhere` — fleetd's auto-deliver runs the planning repository's deliver command in the planning clone once every slice the plan places in this repository has merged <!-- waits: feature/a-slice-record-lands-in-the-planning-repository --> <!-- builds: auto-deliver over a plan source --> <!-- tests: a plan with every native slice merged is delivered in the planning clone with the deliver script's state receipt; a plan with a slice in a third repository still open is not delivered --> → #3846

### Board

- `feature/the-board-shows-plans-from-the-planning-repository` — the code repository's board lists the plan source's plans, names the planning repository on each card, and shows a slice that names another repository as foreign <!-- waits: feature/a-fleet-reads-plans-from-a-planning-clone --> <!-- builds: the plan-source line on the board's plan card --> <!-- tests: a domain property names the plan source for each card; a board unit test renders it --> → #3851

### Docs

- `docs/a-code-repository-implements-a-planning-repository` — `skills/plot/SKILL.md` "Slices in Another Repository" and `skills/plot-init/SKILL.md` describe `Plan source`, the native rule and where records land, with one changeset <!-- waits: feature/a-planning-repository-delivers-a-slice-built-elsewhere --> <!-- builds: the Plan source section of the hub skill --> <!-- tests: the plan-routes and helper-table gates pass --> → #3855

## Notes

Created on 2026-12-02 for the sprint plot-builds-axsy.
