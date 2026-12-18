# Release Checklist

## Verification

- [ ] the-release-section-yields-to-an-extension — A board extension module can export `replaces: ["release"]`. Where an installed extension declares it, the Planning tab shows "Release: on the <label> tab" with a link to that tab in place of the Release section.; The Release section no longer shows a `plot-ask.mjs merge` command for the release PR, which that command refuses as `release-pr`.; The Release section says "nothing is owed" once, under Book as Released, and "no release PR is open" once, under Approve release, where it said each twice. — verified 3/3

## Automated Tests

- [ ] CI passes on RC tag

## Sign-off

- [ ] All items verified by: ___
- [ ] Final release approved by: ___
