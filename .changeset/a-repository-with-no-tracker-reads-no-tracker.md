---
'plot': patch
'@plot-pm/board': patch
---

A repository that declares `Tracker: plot` on a git host with no issue list reads "no tracker" on the Delivery tab, where it read as an unread tracker. `issueSource` names the absence `no-tracker`; every other absence, an undeclared tracker included, stays `not-listed`. The fleet payload carries it as `issueAbsenceKind` beside `issueAbsence`, and `trackerReading` turns an `unsupported` answer with that kind into `no-tracker`. The You header reads `no tracker` over a triage count of 0 with no triage link, the Tickets section shows `No tracker.` with the neutral mark `–`, and the scope groups count the keys the plans name instead of printing `?`. A declared tracker whose read fails still reads as unread, and a bare `unsupported` answer still reads as `The tracker cannot be read here.`
