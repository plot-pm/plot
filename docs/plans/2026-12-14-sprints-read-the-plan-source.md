# Sprints read the plan source

> The board and the fleet read a sprint's members from the main checkout's working tree, because the read of `docs/sprints/active/` at the plan source's ref lists nothing: `active/` holds only symlinks (git mode 120000) and the ref readers keep regular files only. A sprint change that lands on `origin/main` through another worktree shows in `/api/board` and `/api/fleet` only after a person pulls the checkout, while the plans on the same payloads come from `origin/main`.

## Status

- **State:** Released
- **Type:** bug
- **Sprint:** plot-runs-what-is-installed
- **Issue:** #4230
- **Assignee:** jwloka
- **Review:** pr
- **Impl:** own branches
- **Approved:** 2026-12-14, jwloka, plan-PR #4232 merged
- **Started:** 2026-12-14, Jan Wloka, `bug/sprints-read-the-plan-source`
- **Delivered:** 2026-12-14
- **Released:** 2026-12-15, v3.0.0

## Changelog

- The board's `sprints`, the fleet's `sprints` and the Delivery tab's sprint scope list a sprint's members as `origin/<default branch>` holds them, the ref that `planSource` names. A sprint write that lands through `plot-push-main.sh` from any worktree shows on the next build, with no pull of the main checkout.
- One domain reader resolves the `active/` symlinks at a ref and returns each active sprint's text. The board build, the fleet scan, `sprintMembership`, `activeSprints` and `sprintScopeRef` read through it.

<!-- Board impact: none on the plan format, the template, the helper scripts or the `docs/plans` layout. The `sprints` arrays of `/api/board` and `/api/fleet` keep their shape; their members follow the ref. A sprint that only the working tree holds keeps its card. -->

## Motivation

Issue #4230 measured on 2026-12-14 at 09:57: plan `a-gone-desk-does-not-stop-the-restart` joined sprint `plot-runs-what-is-installed` as Should through `b823f49df`, pushed from a disposable worktree to `origin/main`. The main checkout stayed at `4b6343d22`, two commits behind. `/api/board` and `/api/fleet` reported `planSource: {"ref":"origin/main","resolved":true,"behind":2}` and listed the sprint with 7 members; `origin/main` holds 8. After `git pull --ff-only` both listed 8, with no board restart.

Verified on `origin/main` at `dd2ec89af` on 2026-12-14. The issue's observation holds, and the cause lies one layer below the issue's guess that the sprint reader opens the working tree by design. Every ref reader of sprints already exists and reads nothing:

- **The ref arm of the board build reads an empty listing.** `readOwnEstate` (`packages/board/src/server/board.ts:2818`) and `collectSprints` (`:1986`) call `readPlansFromRef(refs, ref, '<sprintDir>/active')`. `readRefFiles` (`:967-991`) keeps only blobs of mode `100644` or `100755`, and the comment at `:967-973` says why for plans: `planPathsInTree` drops the 120000 entries so each plan is named once.
- **`active/` holds only symlinks.** `git ls-tree origin/main docs/sprints/active/` lists one entry, mode `120000`, `plot-runs-what-is-installed.md`, with the target `../2026-W50-plot-runs-what-is-installed.md`. The 47 real sprint files sit in `docs/sprints/`, outside the directory the ref arm lists. The ref arm therefore returns no sprint on any repository that follows `plot-sprint-state.sh`'s layout.
- **The fleet scan has the same defect.** `readSprints` (`packages/domain/src/workflows/board-card-reads.ts:159`) lists `<sprintDir>/active` through `readMarkdown`, whose filter `isPlanBlob` (`packages/domain/src/rules/branch-plans.ts:33`) drops mode 120000. The reading it records as `sprints` (`packages/fleet/src/shared/fleet-scan.ts:808`) is empty, and the board's served path (`board.ts:3068`, `served.sprints`) maps that empty list.
- **The working tree supplies every sprint.** `mergeSprints` (`board.ts:2005`) takes the ref's sprints first and adds the working-tree sprints the ref lacks; with an empty ref arm, the working tree is the only source. `sprintMembership` (`packages/board/src/server/fleet.ts:8658`) and `activeSprints` (`:8715`) call `workingTreeSprints` (`board.ts:2091`) alone, so `/api/fleet`'s `.sprints` and each fleet row's `sprint` never see the ref.
- **One reader already resolves the symlinks.** `sprintScopeRef` (`packages/domain/src/adapters/sprint-scope-ref.ts:81`) lists the sprint directory, takes the `active/` entries of either mode, reads a symlink's target and resolves it against `active/`. `plot-ask.mjs merge`'s scope, the ticket pass and the release world use it. The board and the fleet scan do not.

The 2026-08-27 plan `the-board-reads-the-ref-not-the-checkout` set the rule that the board reads plans and sprints from `origin/<default>` ("a stale sprint is a wrong release decision"). Its sprint half never took effect, and its tests built `active/` from regular files, which a tree listing keeps.

Readers of `docs/sprints/` audited on 2026-12-14:

| Reader | Reads now | Verdict |
|---|---|---|
| Board build, ref arm (`readOwnEstate`, `collectSprints`) | `active/` at the ref; lists nothing | **Must read the plan source.** Moves to the shared reader. |
| Board build, working-tree arm (`mergeSprints` over `workingTreeSprints`) | the checkout | Stays as the add-only arm: it adds a sprint the ref lacks, such as one a person created and has not pushed. The ref wins by slug. |
| Fleet scan `readSprints` (`fleet-scan.ts:808`) and the served path (`board.ts:3068`) | `active/` at the ref; lists nothing | **Must read the plan source.** Moves to the shared reader. |
| `sprintMembership`, `activeSprints` (`fleet.ts:8658`, `:8715`), the `/api/fleet` `.sprints` and each row's `sprint` | the checkout alone | **Must read the plan source.** |
| Delivery tab placement and sprint scope | the `sprints` array of the board payload | Follows the board build; no reader of its own. |
| `sprintScopeRef` (merge, ticket pass, release world) | `active/` at the ref, links resolved | Already reads the plan source. Keeps its behaviour and shares the resolver. |
| `release-finish`, `deliver`'s `tickSprint`, `plot-sprint-state.sh`, `plot-sprint-member.mjs` | a booking worktree cut from `origin/<default>`, or the sprint file they edit | Deliberate. A command that edits the sprint file reads the tree it writes. |
| The sprint-member gate (`gate.ts:538`, `sprint-member-check.ts`) | the commit's own diff | Deliberate. It judges what the commit adds. |
| `plot-reconcile-scan.sh` §21-§22 (`:1704`) and `plot-review-status.sh:14` | the checkout of the command's cwd | Deliberate. A hygiene sweep reports the checkout it runs in, and the review status runs in a slice's desk. |
| `plot-sprint-release.sh` (`:173-196`) | the checkout, `ls` and `readlink` | Open: `[question-sprint-release]`. |

## Design

### Approach

- **`[decision-one-resolver]` One domain function resolves the active sprints at a ref.** `activeSprintFiles(refs, ref, sprintDir)` in `packages/domain/src/workflows/active-sprints.ts` lists `<sprintDir>` once, takes the `active/*.md` entries of mode 120000, 100644 or 100755, reads each symlink's target through `refs.showFile`, resolves it against `active/`, and reads the target's blob. It returns `PortResult<readonly { path, entry, text }[]>`, where `entry` is the `active/` name. The function moves the body of `resolveEntry` out of `sprint-scope-ref.ts`, which keeps its refusals `sprint-link-escapes` and `sprint-link-missing`. A link that escapes the sprint directory or whose target is no regular file at the ref drops that one sprint and does not fail the listing. The domain keeps taking readings as values: the function reads through the `Refs` port and holds no `fs` or `git` call.
- **`[decision-readers-share-it]` Three readers call it and none lists `active/` itself.** `readSprints` in `board-card-reads.ts` becomes `activeSprintFiles` plus `sprintRecordOf`. `readOwnEstate` and `collectSprints` in `board.ts` replace their `readPlansFromRef(... 'active')` call with `activeSprintFiles` plus `parseSprintContent`. `sprintScopeRef` takes its entries and text from the same function and keeps its own count rule through `sprintScope`.
- **`[decision-fleet-reads-the-ref]` `sprintMembership` and `activeSprints` read the ref.** Both become readers of `activeSprintFiles` at `origin/<default branch>` through `refsFor(opts)`, and fall back to `workingTreeSprints` only where the ref does not resolve (a repository with no remote), which is what `collectPlanSources` reports as `resolved: false`. Both functions are already `async`, so no caller changes shape.
- **`[decision-working-tree-adds]` The working tree still only adds.** `mergeSprints` keeps its one-directional merge. A sprint file that exists only in the checkout shows, and a sprint at the ref wins by slug, so a checkout that lags can no longer hide a member the ref holds. The plan does not mark such a card as unpushed (`[question-local-only-card]`).
- **`[decision-no-new-process]` No new spawn.** `listBlobs`, `showFile` and `readBlobs` are the calls `readOwnEstate` already makes for plans and stories. The sprint read adds one `showFile` per active sprint link, and the board build keeps its one batch read for the blobs.
- **`[decision-fixture-mode]` The fixtures carry the real mode.** The test estate builds `docs/sprints/active/<slug>.md` as a symlink entry (mode 120000, blob content the target) and the sprint file as a regular blob, as git stores them. A fixture that builds `active/` from regular files hides the defect, as the 2026-08-27 plan's did.

### Open Questions

- [ ] `[question-sprint-release]` `plot-sprint-release.sh` reads the checkout's `docs/sprints/` through `ls` and `readlink`, and `/plot-release` runs it before a release. Does the slice move it onto the plan source through a bundle that calls `activeSprintFiles`, or does it stay a checkout reader because the release flow already pulls first? Recommendation: leave it in this slice, because `scripts/check-shell-lines.sh` ratchets shell lines and the script asks the domain once per operator command; file a follow-up plan once the board payload is proven.
- [ ] `[question-local-only-card]` Does a sprint that only the checkout holds show a `notPushed` marker as a plan card does (`localOnlyPaths`)? Recommendation: no marker in this slice, because the sprint payload has no field for it and no reader asks.
- [ ] `[question-phase-vs-link]` The ref reader takes a sprint as active from its `active/` link, as `sprintMembership` does today, and `sprintMembership` also tests `phase === 'Active'`. Does a Closed sprint left linked by drift show in `sprints`? Recommendation: yes, as today; `plot-reconcile-scan.sh` reports the drift, and the fleet row's `sprint` keeps its `Active` test.

## Slices

### The sprint reads share one reader

- `bug/sprints-read-the-plan-source` — `activeSprintFiles` resolves `active/` links at a ref; the board build, the fleet scan, `sprintMembership`, `activeSprints` and `sprintScopeRef` read through it; a sprint change written only to `origin/main` shows in `/api/board` and `/api/fleet` without a pull <!-- builds: activeSprintFiles in packages/domain/src/workflows/active-sprints.ts with the symlink resolution moved out of sprint-scope-ref.ts, readSprints in board-card-reads.ts, readOwnEstate and collectSprints in board.ts, sprintMembership and activeSprints in fleet.ts, the symlink-mode entries in the refs fixture --> <!-- tests: tests that fail before the change. packages/domain/test: activeSprintFiles over a fixture whose docs/sprints/active/<slug>.md is a mode-120000 entry targeting ../<dated>.md returns the sprint's text and its entry name (fails before: the export is missing); a link whose target leaves the sprint directory, and a link to a path the ref lacks, each drop that sprint and keep the others; readSprints over the same fixture lists the sprint (fails before: it lists none); sprintScopeRef returns the same scope as before over the same fixture. packages/board/test: a board build over a fixture whose checkout holds the sprint with 7 members and whose origin/main holds it with 8 lists 8 members in sprints, and a sprint only the checkout holds still lists (fails before: 7); sprintMembership maps the 8th plan's slug to the sprint, and activeSprints counts it, over the same fixture, with the checkout unpulled (fails before: neither sees it); /api/fleet's sprints lists the member while the checkout lags, the scenario of #4230 with planSource.behind of 2 (fails before: 7) --> → TBD → #4235

## Notes

Created on 2026-12-14 from issue #4230. The sprint file is unchanged and `Sprint:` stays empty until a person assigns the plan; the issue was found while working in sprint `plot-runs-what-is-installed`.

The slice stays one branch. The resolver, its three readers and the fixture mode change together: the resolver without the fixture change has no failing test, and a reader left on the old listing keeps one payload contradicting the other.

The issue expects a reader that opens `docs/sprints/` through the working tree. The audit shows the ref reader exists in four places and returns nothing, so the plan repairs the reader and does not add a ref path.

**Docs to update:** the TSDoc of `workingTreeSprints` (it says `collectSprints` reads the ref, which holds once this lands), `sprintMembership` and `activeSprints` (their "same source and clock" text); `skills/plot/scripts/README.md` if a row names the sprint source.

**Proposed MoSCoW tier:** Should. A sprint member missing from the Delivery tab misleads a person and stalls a hand check until a pull; it loses no work and merges nothing wrongly, because the merge and release paths already read the ref through `sprintScopeRef`.
