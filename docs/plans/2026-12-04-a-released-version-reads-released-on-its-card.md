# A released version reads released on its card

> Once the tag `v<version>` exists, the release card for that version reads released and points to Book as Released, instead of offering an Approve release that no release PR can carry.

## Status

- **State:** Released
- **Type:** bug
- **Sprint:** plot-builds-axsy
- **Issue:** #3729
- **Review:** pr
- **Impl:** own branches
- **Approved:** 2026-12-04, jwloka, plan-PR #3881 merged
- **Started:** 2026-12-04, Jan Wloka, `bug/a-released-version-reads-released-on-its-card`
- **Delivered:** 2026-12-04
- **Released:** 2026-12-05, v2.41.0

## Changelog

- A release card whose version already has a `v<version>` tag reads "released <date>" and offers Book as Released for plans still Delivered, instead of a disabled Approve release reading "no release PR carries <version>". This covers a repository whose own CI job tags and publishes the release.

<!-- Board impact: the Delivery tab's release card gains a released state. No plan-format, template or docs/plans change. -->

## Motivation

Verified on `origin/main` at `98b6b50bd` on 2026-12-04.

- **The booking half of #3729 is fixed.** `plot-ask.mjs release-finish <version>` and `POST /api/release-finish` run `finishReleaseVersion` (`packages/board/src/server/entry/release-finish.ts:280-308`): no host call, no PR, no passkey, and it resolves `<tag>^{commit}`. It shipped in v2.36.1 (`063f5b0b3`); since v2.38.0 it also books Delivered plans whose slices shipped in the tag (`d5ea3a7b6`). The board offers Book as Released from `releaseUnbooked`, which reads the newest `vN.N.N` tag (`packages/domain/src/rules/release-unbooked.ts:18`, `:60`; `delivery-row-form.ts:298`). The reporter's comment of 2026-11-26 describes 2.36.1, where the hand booking happened before this path was known.
- **The card half still holds.** `releaseCards` (`packages/domain/src/rules/release-card.ts`) binds a card only to a release PR row (`:143`) and reads no tag; its Approve button is disabled with `no release PR carries <version>` (`:161`, `:217-221`). Nothing reads `-rc.N` tags for the card, and no Plot Config key names an external release process.

## Design

### Approach

- `releaseCards` takes the repository's release tags as a reading (the same `v<semver>` tag read `releaseUnbooked` already uses). A card whose version has a `v<version>` tag and no bound release PR reads `released`, with the tag's date, and its action is Book as Released where `releaseUnbooked` names Delivered plans for that tag, else none. Approve release is not offered for it.
- A card with no tag and no release PR keeps today's disabled Approve with its reason.

### Open Questions

- [ ] `[question-candidate-tags]` Should the card also read release-candidate tags (`v<version>-rc.N`) and show "candidate rc.N cut" (#3729 option a), or should a Plot Config key such as `Release process: external` name a repository whose CI job releases (option b), under which the card shows tag state and never Approve? A person decides. This plan builds only the released state, which both options need and which needs no configuration.

## Slices

### Released card

- `bug/a-released-version-reads-released-on-its-card` — `releaseCards` reads the `v<version>` tag and gives a released card with no Approve action, pointing to Book as Released where plans are still Delivered <!-- tests: release-card.test.ts cases: a sprint names 1.2.0, no row binds it, tag v1.2.0 exists — the card reads released with the tag date and no approve action (fails before the fix); the same with Delivered plans owed offers Book as Released; no tag and no row keeps the disabled approve with its reason; a bound release PR still wins over a tag --> → #3888

## Notes

Created on 2026-12-04 from the Could items of sprint `plot-builds-axsy` (ends 2026-12-12). Intended sprint: `plot-builds-axsy`; the sprint file is unchanged.

**Proposed MoSCoW tier:** Could, the tier of #3729 in the sprint. One slice; it fits before 2026-12-12. A slice for `[question-candidate-tags]` is planned only after a person decides.
