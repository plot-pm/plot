# Sprint: The fleet reads what it delivered

> A slice, a brief, a verification and a release each read the state the fleet already wrote, so no finished work stalls or ships under the wrong name.

## Status

- **State:** Closed
- **Actual End:** 2026-12-12
- **Start:** 2026-12-11
- **End:** 2026-12-18
- **Owner:** jwloka
- **Release:** 2.47.0

## Sprint Goal

On 2026-12-11 seven tickets showed the fleet misreading state it had already written: a squash-merged slice offered again (#4142), a brief on the state branch read as missing (#4143), verification that cannot run in an adopting repository (#4147), a quoted PR arrow that blocked delivery (#4148), a delivery that hides the sync it hands to fleetd (#4151), a corpus pin that reddens every PR on a sprint change (#4152), and a changeset check that let 2.46.0 compute as 2.45.1 (#4153). The sprint also takes the still-holding Should findings of the October review tickets. It ends when each Must is delivered and every fix carries a test that fails on main before it.

### Must Have
- [x] [verify-runs-the-installed-plot-in-an-adopting-repository] Verify runs the installed Plot in an adopting repository (#4147) <!-- pr: #4156, branch: bug/verify-runs-the-installed-plot-in-an-adopting-repository -->
- [x] [a-refless-slice-asks-its-named-pr] A refless slice asks its named PR (#4142) <!-- pr: #4160, branch: bug/a-refless-slice-asks-its-named-pr -->
- [x] [a-changeset-floors-its-plot-level] A changeset floors its plot level (#4153) <!-- pr: #4155, branch: bug/a-changeset-floors-its-plot-level -->
- [x] [the-queue-reads-a-brief-from-the-state-branch] The queue reads a brief from the state branch (#4143) <!-- pr: #4157, branch: bug/the-queue-reads-a-brief-from-the-state-branch -->

### Should Have
- [x] [a-quoted-pr-arrow-names-no-pr] A quoted PR arrow names no PR (#4148) <!-- pr: #4158, branch: bug/a-quoted-pr-arrow-names-no-pr -->
- [x] [the-struck-population-test-pins-no-live-count] The struck-population test pins no live count (#4152) <!-- pr: #4154, branch: bug/the-struck-population-test-pins-no-live-count -->
- [x] [a-poll-hook-refusal-counts-as-no-denial] A poll-hook refusal counts as no denial (#2547) <!-- pr: #4165, branch: bug/a-poll-hook-refusal-counts-as-no-denial -->
- [x] [the-board-says-when-its-index-or-stream-fails] The board says when its index or stream fails (#1832) <!-- pr: #4161, branch: bug/the-board-says-when-its-index-or-stream-fails -->
- [x] [the-brief-indicator-ends-when-the-brief-lands] The brief indicator ends when the brief lands (#1832) <!-- pr: #4166, branch: bug/the-brief-indicator-ends-when-the-brief-lands -->
- [x] [a-tracer-plans-phase-and-deliverable-live-in-the-domain] A tracer plan's phase and deliverable live in the domain (#1831) <!-- pr: #4164, branch: bug/a-tracer-plans-phase-and-deliverable-live-in-the-domain -->
- [x] [discovery-ticket-lanes-agree-with-their-readings] Discovery ticket lanes agree with their readings (#1829) <!-- pr: #4162, branch: bug/discovery-ticket-lanes-agree-with-their-readings -->
- [x] [the-tracker-read-cannot-lose-the-list] The tracker read cannot lose the list (#1829) <!-- pr: #4167, branch: bug/the-tracker-read-cannot-lose-the-list -->
- [x] [the-topic-set-is-a-domain-rule] The topic set is a domain rule (#1829) <!-- pr: #4169, branch: feature/the-topic-set-is-a-domain-rule -->
- [x] [story-text-reads-as-written] Story text reads as written (#1829) <!-- pr: #4168, branch: bug/story-text-reads-as-written -->
- [x] [the-phase-parser-and-double-claim-sweep-have-corpus-pairs] The phase parser and the double-claim sweep have corpus pairs (#1854) <!-- pr: #4163, branch: bug/the-phase-parser-and-double-claim-sweep-have-corpus-pairs -->
- [x] [the-sprint-member-gate-reads-plans-and-not-their-links] The sprint-member gate reads plans and not their links (#4187) <!-- pr: #4188, branch: bug/the-sprint-member-gate-reads-plans-and-not-their-links -->
- [x] [bitbucket-review-writer-falls-back-to-operator] The Bitbucket review status falls back to the operator account <!-- pr: #4192, branch: feature/bitbucket-review-writer-falls-back-to-operator -->
- [ ] [every-plot-entry-runs-the-installed-plugin] Every Plot entry runs the installed plugin <!-- pr: #4193, branch: bug/a-gate-refuses-marketplace-paths -->

### Could Have
- [x] [a-delivery-names-the-sync-it-hands-to-fleetd] A delivery names the sync it hands to fleetd (#4151) <!-- pr: #4159, branch: bug/a-delivery-names-the-sync-it-hands-to-fleetd -->

### Deferred

## Retrospective

## Notes

### Scope Changes
- 2026-12-11: Added [the-queue-reads-a-brief-from-the-state-branch] to Must — triaged 2026-12-11; approved by jwloka (plan PR #4157)
- 2026-12-11: Added [a-poll-hook-refusal-counts-as-no-denial] to Should — older review findings, triaged 2026-12-11; approved by jwloka, no panel
- 2026-12-11: Added [the-board-says-when-its-index-or-stream-fails] to Should — older review findings, triaged 2026-12-11; approved by jwloka, no panel
- 2026-12-11: Added [the-brief-indicator-ends-when-the-brief-lands] to Should — older review findings, triaged 2026-12-11; approved by jwloka, no panel
- 2026-12-11: Added [a-tracer-plans-phase-and-deliverable-live-in-the-domain] to Should — older review findings, triaged 2026-12-11; approved by jwloka, no panel
- 2026-12-11: Added [discovery-ticket-lanes-agree-with-their-readings] to Should — older review findings, triaged 2026-12-11; approved by jwloka, no panel
- 2026-12-11: Added [the-tracker-read-cannot-lose-the-list] to Should — older review findings, triaged 2026-12-11; approved by jwloka, no panel
- 2026-12-11: Added [the-topic-set-is-a-domain-rule] to Should — older review findings, triaged 2026-12-11; approved by jwloka, no panel
- 2026-12-11: Added [story-text-reads-as-written] to Should — older review findings, triaged 2026-12-11; approved by jwloka, no panel
- 2026-12-11: Added [the-phase-parser-and-double-claim-sweep-have-corpus-pairs] to Should — older review findings, corrected after its review; approved by jwloka 2026-12-11
- 2026-12-12: Added [the-sprint-member-gate-reads-plans-and-not-their-links] to Should — the gate refused every merge of new sprint plans (#4187); approved by jwloka 2026-12-12
- 2026-12-12: Added [bitbucket-review-writer-falls-back-to-operator] to Should — Bitbucket review writer, taken over from another session; approved by jwloka 2026-12-12
- 2026-12-12: Added [every-plot-entry-runs-the-installed-plugin] to Should — every plugin use runs the installed version, asked by jwloka 2026-12-12

