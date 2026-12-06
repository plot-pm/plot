---
"plot": patch
---

A Jenkins build whose pipeline loads a shared library no longer hides the default branch's CI result. Such a build records the library's checkout beside the repository's own, and both records can name the same branch, for example `develop`. The sha lookup took the first record naming the branch, which is the library's, so `Default branch job` matched no build for the repository's head and the default branch read `unknown` while its build was green. Where a commit is asked, the record naming the branch that holds that commit now decides, in `plot-host.sh`'s `jenkins_sha_runs` and in the declared duplicate `ciRunsOf`; with no commit asked, the first record naming the branch still decides. A build whose records name the branch but hold a different commit still binds to none.

<!--
bumps:
  skills:
    plot: patch
-->
