---
'plot': patch
---

`plot-fleetd`'s hand-over queue never offers a slice that lives in another repository (`→ owner/repo#N` or an `owner/repo:` placement), whatever that repository's host says about it: `merged`, open or unread. The queue reads the walk's own foreign verdict (`sliceForeignRepo`), so a foreign slice cannot reach `no-free-agent`, and a booked brief no longer moves one into the queue. A foreign slice whose PR the foreign PR store holds merged still counts merged for its wave, so the next wave's local slices become claimable as on the board (#3805).

<!--
bumps:
  skills:
    plot: patch
-->
