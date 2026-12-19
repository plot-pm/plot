# A rerun finishes what a crash left

> `release-finish` and the sprint state command finish their later steps when they run again after a crash, and the docs say what a person's hold of a PR promises.

## Status

- **State:** Draft
- **Type:** bug
- **Review:** pr
- **Impl:** own branches
- **Issue:** #4303
- **Shape:** I — small fixes in two rerun paths and one sentence of docs; the caller is a person who runs a command again

## Changelog

- `release-finish` tells the tracker when it runs again after a crash that came after its push, and the sprint state command writes a missing receipt and `active/` link when the sprint file already reads the new state.

<!-- Board impact: none. No plan format, template, helper script or docs/plans layout changes. -->

## Motivation

The formal models of PR #4304 (`docs/domain/model/`, issue #4303) found two rerun gaps by reading: a `release-finish` that dies after its push does not tell the tracker when it runs again, and a sprint transition that dies after its write leaves no receipt and no link when it runs again. They also found that a hold written while a merge run is between its read and its merge call does not stop that run, which no rule that reads a record and then calls the host can prevent. These were split out of `adopt-formal-models` on 2026-12-19 by jwloka, because they do not touch the single-agent path the 3.2.0 sprint serves.

## Design

### Approach

- **`[decision-rerun-continues]` A rerun that finds its booking made runs the later steps.** This is what the delivery does today (`packages/board/src/server/entry/deliver.ts:585`). `release-finish` reaches its tracker step on `already-released`; the sprint state command writes a missing receipt and link when the file already reads the new state.
- **`[decision-hold-promise-in-words]` The docs state the hold's promise as the model shows it:** a hold stops every merge run that starts after it is written. The Bitbucket head limit is named beside the merge command.

### Kept behaviour

- `release-finish` answers `already-released` and books nothing twice — `packages/board/src/server/entry/release-finish.ts:461`.
- The sprint state command refuses a transition the sprint rules do not allow — `packages/domain/src/transitions/sprint.ts`.

## Slices

### A rerun finishes what a crash left

- `bug/a-rerun-finishes-what-a-crash-left` — `release-finish` reaches its tracker step on `already-released`, and the sprint state command writes a missing receipt and link when the file already reads the new state <!-- builds: the rerun path of entry/release-finish.ts and plot-sprint-state.sh -->

### The docs say what a hold promises

- `docs/the-docs-say-what-a-hold-promises` — one sentence where the hold is described: a hold stops every merge run that starts after it; and the Bitbucket head limit named beside the merge command


## Notes

- 2026-12-19: split from `adopt-formal-models` (PR #4304) after its first round with jwloka. Not in the 3.2.0 sprint.
