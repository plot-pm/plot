# The board sorts and tiers its rows

> The board orders plans and stories by last change, while it orders tickets by age (#4251), and a sprint filter shows no tier, so a Must row reads like a Could row (#4295)..

## Status

- **State:** Released
- **Type:** feature
- **Sprint:** one-person-one-agent-path
- **Issue:** #4251, #4295
- **Review:** pr
- **Impl:** own branches
- **Shape:** I — two small changes to how the board orders and labels rows; little complexity in any layer
- **Approved:** 2026-12-20, jwloka, plan-PR #4342 merged
- **Started:** 2026-12-20, Jan Wloka, `feature/the-board-orders-plans-by-age`
- **Started:** 2026-12-20, Jan Wloka, `feature/the-board-shows-the-moscow-tier`
- **Delivered:** 2026-12-20
- **Released:** 2026-12-21, v3.2.0

## Changelog

- The board orders plans and stories by age, as it orders tickets.
- Under a sprint filter, each row shows its MoSCoW tier as a one-letter prefix, and rows sort by tier.

<!-- Board impact: none. No plan format, template, helper script or docs/plans layout changes. -->

## Motivation

The board orders plans and stories by last change, while it orders tickets by age (#4251), and a sprint filter shows no tier, so a Must row reads like a Could row (#4295).

These slices were part of `one-person-one-agent-path` (3.2.0 sprint). They touch none of the five path steps, and slices of one plan run one after another, so jwloka moved them on 2026-12-20 into small plans that run in parallel.

## Design

### Approach

Each slice is as the path plan's panel and review left it; the slice lines below carry their builds and tests.

## Slices

### Board order by age

- `feature/the-board-orders-plans-by-age` — the board orders plans and stories by age, as it orders tickets (#4251) <!-- builds: the order rule in the domain --> <!-- tests: fails first. Two plans changed in the opposite order of their creation sort by creation --> → #4345

### MoSCoW tier on the board

- `feature/the-board-shows-the-moscow-tier` — under a sprint filter, a row shows its MoSCoW tier as a one-letter prefix and rows sort by tier (#4295) <!-- builds: the tier property and its prefix --> <!-- tests: fails first. Under a sprint filter, a Must plan sorts before a Should plan and shows `M`; without a filter no prefix shows --> → #4348

## Notes

- 2026-12-20: split from `one-person-one-agent-path` at jwloka's request.
