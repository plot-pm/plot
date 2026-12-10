# Mine shows only the reader's own tickets

> On a `tracker-account` source, a ticket assigned to anyone but the reader reads as somebody else's once the reader's own tracker spelling is declared, and «Mine» in the Discovery tab hides rows with no known owner unless the reader stored the lenient choice. The hide/show-unknown control always shows, disabled with its reason where it cannot act.

## Status

- **State:** Released
- **Type:** bug
- **Sprint:** plot-runs-axsy-unattended
- **Issue:** #3932
- **Review:** pr
- **Impl:** own branches
- **Approved:** 2026-12-05, jwloka, plan-PR #3933 merged
- **Started:** 2026-12-05, Jan Wloka, `bug/an-undeclared-assignee-is-somebody-elses`
- **Started:** 2026-12-05, Jan Wloka, `bug/discovery-mine-defaults-to-strict`
- **Started:** 2026-12-06, Jan Wloka, `bug/the-strict-control-always-shows`
- **Delivered:** 2026-12-06
- **Released:** 2026-12-07, v2.42.0

## Changelog

- On a Jira or other `tracker-account` source, «Mine» hides a ticket assigned to a colleague whom `People` does not declare, once `People` declares the reader's own tracker spelling. Such a ticket counts as somebody else's, not as unknown, on the Discovery and Delivery tabs.
- With «Mine» on, the Discovery tab shows only the rows the reader owns. A reader who stored the lenient choice by pressing «show N unknown» keeps it. Planning and Delivery keep the lenient default.
- The «hide N unknown» control beside «Mine» always shows. Where it cannot act, it is disabled and names the reason.

<!-- Board impact: the Discovery tab's lanes, the Delivery tab's Tickets section and scope groups, and the Mine chip and strict-control counts change; the Planning and Discovery header and the Delivery chip row always render the strict control. Rules change in packages/domain (ownership, mine-mode, chip-row); packages/board changes in mine-filter.ts, App.tsx, AgentList.tsx and MineStrictToggle.tsx. No change to the plan format, the template, the helper scripts or the docs/plans layout. The board artifact is rebuilt on main after each merge. -->

## Motivation

Reported by a person on 2026-12-05 on a board over a Jira source (QUAINTERN), with «Mine» on in the Discovery tab. Checked against `origin/main` at `5cf191730`.

- **Unassigned tickets show under «Mine».** The default mode is `mine-and-unknown` (`packages/domain/src/rules/mine-mode.ts:40-43`): `mineMode` answers `mine` only where the strict key reads `'1'`. `filterByReader` (`packages/domain/src/rules/lanes-for-reader.ts:78`) keeps every row that does not answer `theirs`, and `ticketOwnership` (`packages/domain/src/rules/ownership.ts:206-224`) answers `unknown` for an empty assignee list. `lanesForReader` (`lanes-for-reader.ts:132`) applies that filter to every story and ticket lane.
- **Tickets assigned to other people show under «Mine».** QUAINTERN-2722 is assigned to AB, QUAINTERN-2721 and QUAINTERN-2719 to NL. `accountTicketOwnership` (`ownership.ts:186-193`) answers `theirs` only where `People` declares a `<prefix><account>` spelling for an assignee. An assignee nobody declared reads `unknown`, and the lenient mode keeps it. In a Jira project with many people and a `People` key that names only the team, «Mine» hides almost no ticket.
- **The strict control hides itself.** `mineStrictControl` (`mine-mode.ts:118-122`) returns `null` in the `all` mode and where the unknown count is 0, and `MineStrictToggle` (`packages/board/src/app/components/MineStrictToggle.tsx`) then renders nothing. The board's rule is that a control always shows and is disabled with its reason.

## Design

### Approach

**An assignee who is not the reader is somebody else's, where the reader's spelling is declared.** `accountTicketOwnership` gains one arm. Where `People` declares at least one `<prefix><account>` spelling that resolves to the reader, and no assignee names the reader, a ticket with any non-blank assignee answers `theirs`, whether or not `People` declares that assignee. The reader's declared spelling is what finds `mine`, so an assignee that does not match it names another account. Where the reader declares no `<prefix>` spelling, the rule keeps today's answers: a declared other person is `theirs`, and an undeclared assignee is `unknown`, because the board cannot tell whether that account is the reader's. Blank assignees are skipped, and a list of only blanks stays `unknown`. `host-login` sources are unchanged: they already answer `theirs` for any non-matching login (`ownership.ts:214-222`).

**The same answer reaches every ticket surface, through `ownership`:**

| Surface | Reads | Change |
|---|---|---|
| Discovery lanes | `lanesForReader` → `filterByReader` | A colleague's ticket hides in `mine-and-unknown` and counts in `hiddenCount`, not in `unknownCount`. |
| Delivery Tickets section | `ticketsForReader` → `ticketMineOwnership` (`packages/board/src/app/lib/agent-rows/mine-filter.ts:203,372`) | Same. A plan of the reader's that names the ticket still makes it `mine` (`mineOwnership`, `ownership.ts:140`). |
| Delivery scope groups | `ticketIsMine` (`packages/domain/src/rules/scope-tickets.ts:181`) | Same rule, same plan exception. |
| Mine chip counts | `delivery-readings.ts:371` | The ticket moves from the unknown count to the hidden count. |
| *Waiting on you* | `waitingTickets` (`packages/domain/src/rules/waiting-tickets.ts:151`) | No change. It selects rows that answer `mine` (`:204`, `:249`), which this arm does not alter. It splits `hidden` by whether a row has assignees (`:173-174`), not by ownership. Its unmatched-reader notice reads `accountNamesReader` (`:224`), not `accountTicketOwnership`. A test pins the unchanged result. |
| Ticket owner label | `ownerOf` (`packages/domain/src/rules/ticket-lanes.ts:92`) | No change: it reads `accountNamesReader`. |

**Discovery defaults to strict; Planning and Delivery do not.** `mineMode` takes the surface it filters (`discovery`, `planning` or `delivery`). The two stored keys keep their names and values: `plot-board:agents:mine-only` and `plot-board:agents:mine-strict`. A strict key of `'1'` is `mine` on every surface, and `'0'` is `mine-and-unknown` on every surface. Only an absent strict key differs: it reads `mine` on `discovery` and `mine-and-unknown` elsewhere. `writeMineStrict` (`mine-filter.ts:110`) is the only writer, and only a click on the control calls it, so `'0'` is always a reader's explicit choice and an absent key never is.

**The board passes the stored string, not a boolean.** `readMineStrict` (`mine-filter.ts:101`) returns `true` or `false` today, so `App.tsx:329-335` and `AgentList.tsx:644,734` cannot tell `'0'` from an absent key. It returns the stored string or `undefined`, which is the shape `MineModeStorage.strict` already declares. The control writes the opposite of the effective mode (`mode === 'mine' ? '0' : '1'`), not the negation of a stored flag: on Discovery with no stored key the mode is `mine`, and a negated `false` would write `'1'` and change nothing.

**The strict control always shows.** `mineStrictControl` returns a control in every mode, with a `disabled` reason that is `null` where the control can act. The reasons are, in order: the reader has no comparable login (`mineDisabledReason`, `packages/domain/src/rules/chip-row.ts:158`); «Mine» is off; no row has an unknown owner. The label and `pressed` follow the effective mode as today, including `hide 0 unknown` and `show 0 unknown`. `MineStrictToggle` renders a disabled button with the reason as its title, and decides nothing. `ChipRow.mineStrict` (`chip-row.ts:31`) loses its `| null`.

### Decisions

- [x] `[decision-discovery-alone]` **Strict by default on Discovery alone.** Discovery holds only tickets and stories, and an unknown ticket there is almost always an unassigned one, which nobody owns. On Planning and Delivery, `unknown` also covers rows that are the reader's own: plan cards with undeclared free-text owners (51 of 113 plans on 2026-10-28, `2026-10-28-mine-hides-rows-with-no-known.md`), agents whose desk is elsewhere, and builds. A strict default there hides the reader's work without a click. The per-surface reading needs no new key: a surface argument to `mineMode` decides only what an absent strict key means.
- [x] `[decision-explicit-choice-wins]` **A stored strict key is respected on every surface.** `'0'` and `'1'` are only written by a click, so they are choices, and one choice covers all three tabs as it does today. A per-tab strict key was rejected: a reader who presses «hide N unknown» on Delivery expects Discovery to follow. The reader who filed #3932 may hold `'0'` from an earlier click, and then sees no change on Discovery until they press «hide N unknown» once. The plan accepts that: overwriting a stored choice is what the requirement forbids.
- [x] `[decision-stories-follow]` **Stories follow the same default.** A story's owner is its author (`ownership.ts:319`), and an undeclared author spelling reads `unknown`. The Discovery tab has one mode and one control that names one unknown count over stories and tickets (`LanesForReader.unknownCount`). A separate mode for stories needs a second control and a second count for the same tab. A story the reader wrote under an undeclared spelling counts in «show N unknown», and one click shows it; a `People` entry fixes it for good.
- [x] `[decision-ownership-first]` **The ownership fix lands first.** Under a strict default, a wrongly `unknown` colleague ticket hides anyway, and the fix would not be seen. Landing it first makes the lenient mode correct on its own and shrinks the unknown count that the strict default hides.
- [x] `[decision-control-shows]` **The strict control is disabled, never hidden.** This applies to the Delivery chip row and to the Planning and Discovery header. The reasons are domain properties, so each is asserted in a unit test.

### Contract Change

- `packages/domain/test/ownership.test.ts:302` asserts that an undeclared Jira assignee reads `unknown` for a reader whose `jira:` spelling is declared. Slice 1 changes its first expectation to `theirs`. The second expectation (no directory) stays `unknown`.
- `packages/domain/test/lanes-for-reader.test.ts:70` and `:78` keep passing: their directory declares no `jira:` spelling for the reader, so they become the guard for the unchanged arm.
- `packages/domain/test/mine-mode.test.ts:24` (`is mine-and-unknown where mineOnly is on and strict is absent`) holds for `planning` and `delivery` and is reversed for `discovery` in slice 2.
- `packages/domain/test/mine-mode.test.ts:108` and `:112` assert `null`; slice 3 replaces both with a disabled control and its reason.

### Risks

- `[risk-second-account]` A reader with two accounts on one tracker, only one of them declared in `People`, sees tickets on the undeclared account read `theirs` and hide in both modes. Declaring the second spelling fixes it. The *Waiting on you* notice (`waiting-tickets.ts:226-245`) already names an undeclared assignee where none of the reader's spellings matches.

### Open Questions

- [ ] `[question-planning-later]` Should Planning get the strict default once plan owners resolve through `People` more often? Not in this plan.

## Slices

### Undeclared assignee

- `bug/an-undeclared-assignee-is-somebody-elses` — Domain: `accountTicketOwnership` answers `theirs` for a non-blank assignee where the reader's own `<prefix>` spelling is declared and names no assignee. TSDoc of `TicketSource`, `accountTicketOwnership` and `ticketOwnership` updated; `App.tsx:1379-1382` comment updated; changeset for `@plot-pm/board`. <!-- tests: failing first, packages/domain/test/ownership.test.ts: "reads an undeclared Jira assignee as theirs where the reader's jira: spelling is declared"; then packages/domain/test/lanes-for-reader.test.ts: hides it in mine-and-unknown and counts it in hiddenCount, not unknownCount; packages/board/test/unit/mine-filter.test.ts: ticketsForReader hides it; packages/domain/test/waiting-tickets.test.ts: shown, hidden, unassigned and assignedToOthers are unchanged for the same rows --> <!-- builds: undeclared tracker-account assignee answers theirs --> → #3934

### Discovery strict default

- `bug/discovery-mine-defaults-to-strict` — Domain: `mineMode` takes the surface, and an absent strict key reads `mine` on `discovery`. Board: `readMineStrict` returns the stored string; `App.tsx` and `AgentList.tsx` pass the surface and write the opposite of the effective mode. TSDoc of `MineModeStorage`, `mineMode`, `MINE_STRICT_KEY` and `readMineStrict` updated; changeset for `@plot-pm/board`. <!-- tests: failing first, packages/domain/test/mine-mode.test.ts: "is mine on discovery where mineOnly is on and strict is absent", "is mine-and-unknown on discovery where strict is '0'", "is mine-and-unknown on planning and delivery where strict is absent"; packages/board/test/unit/mine-filter.test.ts: readMineStrict answers undefined for an absent key and '0' for a stored off; packages/board/test/integration/discovery-mine-filter.browser.test.ts: with Mine on and no strict key, an unassigned ticket is hidden and the control reads show N unknown --> <!-- builds: per-surface default in mineMode --> → #3941

### Strict control shows

- `bug/the-strict-control-always-shows` — Domain: `mineStrictControl` returns a control in every mode with a `disabled` reason; `ChipRow.mineStrict` is never `null`. Board: `MineStrictToggle` renders a disabled button with the reason as its title. Changeset for `@plot-pm/board`. <!-- tests: failing first, packages/domain/test/mine-mode.test.ts: "is a disabled control naming why in all mode", "is a disabled control naming why with no unknown row", "names the missing login before Mine is off"; packages/domain/test/chip-row.test.ts: the chip row carries the disabled control; packages/board/test/integration/mine-filter.browser.test.ts: the control renders disabled with its reason while Mine is off --> <!-- builds: disabled strict control with reason --> → #3942

## Notes

- Created from issue #3932 and its comment of 2026-12-05.
- Slice order: each slice leaves `main` green alone. Slice 2 reads correct without slice 3; slice 3 reads correct without slice 2.
- Earlier plans on «Mine»: `2026-10-28-mine-hides-rows-with-no-known.md` (the strict mode and its key), `2026-10-28-a-jira-ticket-with-several-assignees.md` (`[other, me]` reads `mine`), `2026-12-05-mine-filters-release-delivery.md` (Release delivery under «Mine»).
- No user doc describes «Mine»; `docs/` and `skills/` were searched for `mine-and-unknown`, `Only my work` and `hide N unknown` on 2026-12-05. The TSDoc named in each slice is the documentation that changes.
