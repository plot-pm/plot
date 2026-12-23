# Delivery and the bundle leave no residue

> Delivery leaves a dated `active/` link behind, so a released plan is linked in both indexes (#4253).

## Status

- **State:** Released
- **Type:** bug
- **Sprint:** one-person-one-agent-path
- **Issue:** #4253, #4267
- **Review:** pr
- **Impl:** own branches
- **Shape:** I — two small fixes: one link rule in delivery, and two dependency updates in the board bundle
- **Approved:** 2026-12-20, jwloka, plan-PR #4344 merged
- **Started:** 2026-12-20, Jan Wloka, `bug/delivery-moves-the-dated-active-link`
- **Started:** 2026-12-20, Jan Wloka, `infra/bundled-dependencies-without-advisories`
- **Delivered:** 2026-12-20
- **Released:** 2026-12-21, v3.2.0

## Changelog

- Delivery moves an `active/` link whose name carries a date prefix, so a delivered plan is linked in one index only.
- The board bundle carries `fast-uri` and `zod` versions with no published advisory.

<!-- Board impact: none. No plan format, template, helper script or docs/plans layout changes. -->

## Motivation

Delivery leaves a dated `active/` link behind, so a released plan is linked in both indexes (#4253). The board bundle carries `fast-uri` and `zod` copies covered by published advisories (#4267).

These slices were part of `one-person-one-agent-path` (3.2.0 sprint). They touch none of the five path steps, and slices of one plan run one after another, so jwloka moved them on 2026-12-20 into small plans that run in parallel.

## Design

### Approach

Each slice is as the path plan's panel and review left it; the slice lines below carry their builds and tests.

## Slices

### Delivery moves the dated link

- `bug/delivery-moves-the-dated-active-link` — delivery moves an `active/` link whose name carries a date prefix, so a delivered plan is linked in one index only (#4253) <!-- builds: the link rule reading dated names --> <!-- tests: fails first. Delivering a plan whose active link is dated leaves no link in active/ and one in delivered/ --> → #4347

### Bundled dependencies without advisories

- `infra/bundled-dependencies-without-advisories` — the board bundle carries `fast-uri` and `zod` versions with no published advisory (#4267) <!-- builds: updated dependencies; main rebuilds the bundles --> <!-- tests: the audit step reports no advisory for the bundled copies --> → #4349

## Notes

- 2026-12-20: split from `one-person-one-agent-path` at jwloka's request.
