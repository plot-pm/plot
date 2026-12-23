# The board refuses what it cannot prove

> A lost passkey cannot be replaced without editing the credential store (#4305).

## Status

- **State:** Released
- **Type:** bug
- **Sprint:** one-person-one-agent-path
- **Issue:** #4305, #4340
- **Review:** pr
- **Impl:** own branches
- **Shape:** I — two small refusals in the board's server: a passkey that cannot be replaced, and session routes that start with stale settings
- **Approved:** 2026-12-20, jwloka, plan-PR #4343 merged
- **Started:** 2026-12-20, Jan Wloka, `bug/a-lost-passkey-can-be-replaced`
- **Started:** 2026-12-20, Jan Wloka, `bug/the-session-routes-refuse-stale-settings`
- **Delivered:** 2026-12-20
- **Released:** 2026-12-21, v3.2.0

## Changelog

- A lost passkey can be replaced on a declared origin with the enrolment code that localhost issues.
- The board's session routes refuse by name when the agent settings point to an install that no longer exists.

<!-- Board impact: none. No plan format, template, helper script or docs/plans layout changes. -->

## Motivation

A lost passkey cannot be replaced without editing the credential store (#4305). The board disables its four session buttons when the agent settings point to a removed install, but the four HTTP routes behind them still start a session (#4340, review finding F6 on PR #4338).

These slices were part of `one-person-one-agent-path` (3.2.0 sprint). They touch none of the five path steps, and slices of one plan run one after another, so jwloka moved them on 2026-12-20 into small plans that run in parallel.

## Design

### Approach

Each slice is as the path plan's panel and review left it; the slice lines below carry their builds and tests.

## Slices

### Replace a lost passkey

- `bug/a-lost-passkey-can-be-replaced` — Replace on a declared origin accepts the enrolment code that `POST /api/passkey/enrol` issues to localhost, and the localhost settings offer Remove for each declared origin's credential (#4305) <!-- builds: Replace by enrolment code; Remove on localhost --> <!-- tests: fails first. With a stored credential no browser holds, an enrolment code replaces it; Replace without a valid code refuses; Remove deletes only the named origin's credential --> → #4346

### Session routes refuse stale settings

- `bug/the-session-routes-refuse-stale-settings` — `POST /api/idea`, `/api/story`, `/api/interrogate` and `/api/implement` refuse by name, before they start a session, when the agent settings point to an install that no longer exists; the refusal comes from the same domain property that disables the four buttons (#4340) <!-- builds: the refusal in the four route handlers, read from the board's agent-session property --> <!-- tests: fails first. Each of the four routes answers a named refusal and starts no session when the recorded install path is gone; each starts its session when the path exists --> → #4350

## Notes

- 2026-12-20: split from `one-person-one-agent-path` at jwloka's request.
