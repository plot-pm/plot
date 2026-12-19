---
'plot': patch
---

`plot-approve` on Bitbucket names the plan PR of a merge that added the plan file again. The read of a commit's PRs now sends the listing's `fields` filter, because Bitbucket's default representation on `commit/<sha>/pullrequests` omits `state` and leaves `source` empty, so every row was refused or carried no head. The host's confirmation of a listed merged PR also accepts Bitbucket's 12-character merge commit hash.

<!--
bumps:
  skills:
    plot: patch
-->
