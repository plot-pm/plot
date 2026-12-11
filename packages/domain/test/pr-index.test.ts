import { describe, it, expect } from 'vitest';

import {
  decodePrIndex,
  encodePrIndex,
  PR_INDEX_VERSION,
  type PrIndex,
  type PrIndexRow,
} from '../src/entities/pr-index.js';
import {
  answerKind, boundShasFor, carriedChecks, foldPrIndex, fullReadLimited, pendingOpenPrNumbers, prWindowFor,
  mergeabilityOwedOf, needsReviewJudgment, reviewReaskPrNumbers, trustedReview, watermarkOf,
} from '../src/rules/pr-index.js';
import {
  MERGEABILITY_REASK_PASSES, mergeabilityAskNumbers, nextMergeabilityOwed, withOwedMergeable,
  type MergeabilityAnswer,
} from '../src/rules/mergeability-reask.js';

/**
 * A row carrying only what every host answers, so a test adding an optional
 * field is visibly adding it.
 */
const row = (number: number, over: Partial<PrIndexRow> = {}): PrIndexRow => ({
  number,
  head: `feature/b${number}`,
  state: 'OPEN',
  draft: false,
  checks: 'green',
  review: '',
  url: `https://example.invalid/${number}`,
  ...over,
});

const store = (rows: readonly PrIndexRow[], over: Partial<PrIndex> = {}): PrIndex => ({
  v: PR_INDEX_VERSION,
  connector: 'github',
  watermark: null,
  complete: true,
  at: '2026-09-21T10:00:00Z',
  wholeAt: '2026-09-21T10:00:00Z',
  rows: [...rows],
  ...over,
});

describe('the watermark is the host\'s newest stamp', () => {
  // THE DONE-WHEN THIS FILE EXISTS FOR. The skew bug the design names: a PR
  // updated at 18:42:10 host-time, read by a client whose clock says 18:42:12,
  // is excluded by every later `updated:>18:42:12` — forever, silently, because
  // the window never reopens. The fixture clock is deliberately AHEAD of the
  // fixture data, which is what makes a `Date.now()` implementation fail here.
  it('takes the newest updatedAt in the rows, never the local clock', () => {
    const aheadOfTheData = '2026-09-21T18:42:12Z';
    const folded = foldPrIndex(null, {
      connector: 'github',
      kind: 'whole',
      at: aheadOfTheData,
      rows: [
        row(1, { updatedAt: '2026-09-21T18:42:10Z' }),
        row(2, { updatedAt: '2026-09-21T17:00:00Z' }),
      ],
    });
    expect(folded.watermark).toBe('2026-09-21T18:42:10Z');
    expect(folded.watermark).not.toBe(aheadOfTheData);
  });

  it('is null where no row carries a stamp, rather than an epoch', () => {
    // A zero would reopen a window back to 1970 on every refresh — the whole
    // history, every minute, which is the cost this plan exists to remove.
    expect(watermarkOf([row(1), row(2)])).toBeNull();
    expect(foldPrIndex(null, {
      connector: 'github', kind: 'whole', at: '2026-09-21T10:00:00Z', rows: [row(1)],
    }).watermark).toBeNull();
  });

  it('ignores a row whose stamp is empty', () => {
    expect(watermarkOf([row(1, { updatedAt: '' }), row(2, { updatedAt: '2026-01-01T00:00:00Z' })]))
      .toBe('2026-01-01T00:00:00Z');
  });

  it('is recomputed from the merged rows, so a merge can advance it', () => {
    const held = store([row(1, { updatedAt: '2026-09-01T00:00:00Z' })], {
      watermark: '2026-09-01T00:00:00Z',
    });
    const folded = foldPrIndex(held, {
      connector: 'github',
      kind: 'partial',
      at: '2026-09-21T10:00:00Z',
      rows: [row(2, { updatedAt: '2026-09-20T00:00:00Z' })],
    });
    expect(folded.watermark).toBe('2026-09-20T00:00:00Z');
  });
});

describe('a partial answer merges and a whole one replaces', () => {
  // THE DONE-WHEN: catches a whole-store write that deletes every PR belonging
  // to a state that did not answer. Bitbucket has no `all` state, so its arm
  // asks once per state and may reach some and not others.
  it('keeps rows the partial answer did not mention', () => {
    const held = store([row(1), row(2)]);
    const folded = foldPrIndex(held, {
      connector: 'bitbucket',
      kind: 'partial',
      at: '2026-09-21T11:00:00Z',
      rows: [row(2, { state: 'MERGED' })],
    });
    expect(folded.rows.map((r) => r.number)).toEqual([1, 2]);
    expect(folded.rows.find((r) => r.number === 2)?.state).toBe('MERGED');
  });

  it('drops a row a WHOLE answer no longer lists', () => {
    // The other direction, and it is the one a merge-always implementation
    // fails: a complete read saw every PR the host has, so a row missing from
    // it no longer exists and must not outlive the host's own record.
    const held = store([row(1), row(2)]);
    const folded = foldPrIndex(held, {
      connector: 'github',
      kind: 'whole',
      at: '2026-09-21T11:00:00Z',
      rows: [row(2)],
    });
    expect(folded.rows.map((r) => r.number)).toEqual([2]);
  });

  it('keeps a whole store whole after a delta, and advances the watermark', () => {
    // THE SLICE'S SUBJECT. A window over a whole store answers about every PR
    // that changed, so every PR it did not mention is still as stored — the
    // store is still whole. Writing `complete: false` here is what made the
    // next refresh refuse to narrow, so the board asked for the whole history
    // on every second refresh: 43 s, measured 2026-10-01.
    const held = store([row(1, { updatedAt: '2026-09-20T10:00:00Z' })], {
      watermark: '2026-09-20T10:00:00Z',
      wholeAt: '2026-09-21T10:00:00Z',
    });
    const folded = foldPrIndex(held, {
      connector: 'github',
      kind: 'delta',
      at: '2026-09-21T11:00:00Z',
      rows: [row(2, { updatedAt: '2026-09-20T18:00:00Z' })],
    });
    expect(folded.complete).toBe(true);
    // It MERGED rather than replacing, so the row outside the window survived.
    expect(folded.rows.map((r) => r.number)).toEqual([1, 2]);
    // And the watermark moved, so the next window starts where this one ended.
    expect(folded.watermark).toBe('2026-09-20T18:00:00Z');
    // The full read's clock did NOT move: a delta is not a full read, and
    // advancing it here would stand the daily read down forever.
    expect(folded.wholeAt).toBe('2026-09-21T10:00:00Z');
    expect(folded.at).toBe('2026-09-21T11:00:00Z');
  });

  it('leaves a partial store partial after a delta', () => {
    // A window over a partial store cannot see the rows the unreached state
    // holds, because they did not change. `prWindowFor` refuses to narrow
    // against such a store, so this is the fold refusing to be the second place
    // the gap could close itself.
    const held = store([row(1)], { complete: false });
    expect(foldPrIndex(held, {
      connector: 'bitbucket', kind: 'delta', at: '2026-09-21T11:00:00Z', rows: [row(2)],
    }).complete).toBe(false);
  });

  it('leaves a cold store not whole after a delta', () => {
    // WHOLENESS IS INHERITED AND NEVER MANUFACTURED. A delta over no store at
    // all has nothing proving its rows are every PR the host has, so the fold
    // may not claim it. `prWindowFor` never asks for this window; the fold
    // still may not be the place that invents the claim.
    expect(foldPrIndex(null, {
      connector: 'github', kind: 'delta', at: '2026-09-21T11:00:00Z', rows: [row(1)],
    }).complete).toBe(false);
  });

  it('stamps the full read\'s clock on a whole answer and carries it otherwise', () => {
    // `at` MOVES ON EVERY FOLD AND `wholeAt` ON ONE KIND. That is the whole
    // reason the second stamp exists: measuring the daily full read against a
    // clock every delta rewrites means it never falls due.
    const whole = foldPrIndex(null, {
      connector: 'github', kind: 'whole', at: '2026-09-21T10:00:00Z', rows: [row(1)],
    });
    expect(whole.wholeAt).toBe('2026-09-21T10:00:00Z');

    const afterDelta = foldPrIndex(whole, {
      connector: 'github', kind: 'delta', at: '2026-09-21T11:00:00Z', rows: [],
    });
    expect(afterDelta.wholeAt).toBe('2026-09-21T10:00:00Z');

    const afterPartial = foldPrIndex(afterDelta, {
      connector: 'github', kind: 'partial', at: '2026-09-21T12:00:00Z', rows: [],
    });
    expect(afterPartial.wholeAt).toBe('2026-09-21T10:00:00Z');

    // And the next full read moves it.
    expect(foldPrIndex(afterPartial, {
      connector: 'github', kind: 'whole', at: '2026-09-21T13:00:00Z', rows: [row(1)],
    }).wholeAt).toBe('2026-09-21T13:00:00Z');
  });

  it('writes no full-read clock where no full read has happened', () => {
    // ABSENT RATHER THAN EMPTY, so `prWindowFor` can tell *never read in full*
    // from *read in full at some unparseable moment*. Both answer a full read;
    // only one of them is a store this code wrote.
    const folded = foldPrIndex(null, {
      connector: 'bitbucket', kind: 'partial', at: '2026-09-21T10:00:00Z', rows: [row(1)],
    });
    expect(folded).not.toHaveProperty('wholeAt');
    // And it survives the round trip as an absence rather than as a null.
    expect(decodePrIndex(encodePrIndex(folded))).not.toHaveProperty('wholeAt');
  });

  it('records completeness rather than letting a reader infer it', () => {
    const whole = foldPrIndex(null, {
      connector: 'github', kind: 'whole', at: '2026-09-21T11:00:00Z', rows: [row(1)],
    });
    expect(whole.complete).toBe(true);
    // A partial answer leaves the store partial WHATEVER it merged into: the
    // rows belonging to the state that did not answer are exactly the ones
    // nobody re-read, and a store once proven whole says nothing about them now.
    // Proving it whole is what licenses "asked, and there is no PR".
    const afterPartial = foldPrIndex(whole, {
      connector: 'github', kind: 'partial', at: '2026-09-21T12:00:00Z', rows: [row(2)],
    });
    expect(afterPartial.complete).toBe(false);
    // And a whole answer clears it again.
    expect(foldPrIndex(afterPartial, {
      connector: 'github', kind: 'whole', at: '2026-09-21T13:00:00Z', rows: [row(3)],
    }).complete).toBe(true);
  });
});

describe('the two shapes an answer can have at the edges', () => {
  it('a partial answer at a COLD store keeps its rows and says it is not whole', () => {
    // Bitbucket's first refresh may reach some states and not others. The rows
    // that arrived are real and are kept; what must not happen is the store
    // claiming to be whole, which would license "asked, and there is no PR"
    // for every state that never answered.
    const folded = foldPrIndex(null, {
      connector: 'bitbucket', kind: 'partial', at: '2026-09-21T10:00:00Z', rows: [row(1)],
    });
    expect(folded.rows.map((r) => r.number)).toEqual([1]);
    expect(folded.complete).toBe(false);
  });

  it('an EMPTY whole answer empties the store', () => {
    // A repository whose last PR was deleted must end with an empty store, not
    // one frozen at its last non-empty state. `refreshPrs` reaches this path
    // deliberately: its outage guard is `allPrs.length > 0`, because an empty
    // map is not evidence of an outage — it means no PRs exist.
    const held = store([row(1), row(2)], { watermark: '2026-09-01T00:00:00Z' });
    const folded = foldPrIndex(held, {
      connector: 'github', kind: 'whole', at: '2026-09-21T10:00:00Z', rows: [],
    });
    expect(folded.rows).toEqual([]);
    // And the watermark goes with them: it is derived from the rows, so a store
    // holding none can say nothing about freshness rather than keeping a stamp
    // no row backs.
    expect(folded.watermark).toBeNull();
  });

  it('an EMPTY partial answer changes nothing', () => {
    // The mirror of the case above, and the one a naive implementation gets
    // wrong: a state that failed to answer returns no rows, and emptying the
    // store on that would delete every PR in it.
    const held = store([row(1), row(2)]);
    const folded = foldPrIndex(held, {
      connector: 'bitbucket', kind: 'partial', at: '2026-09-21T10:00:00Z', rows: [],
    });
    expect(folded.rows.map((r) => r.number)).toEqual([1, 2]);
  });
});

describe('the store is keyed by number, never by branch', () => {
  // THE DONE-WHEN: catches branch-keying, which loses the older PR and is the
  // `--limit 1` defect by another route — `plot-pr-merged.sh` measured three
  // branches reported unlanded whose work was on main.
  it('round-trips both PRs of one branch', () => {
    const head = 'feature/reopened';
    const folded = foldPrIndex(null, {
      connector: 'github',
      kind: 'whole',
      at: '2026-09-21T10:00:00Z',
      rows: [
        row(10, { head, state: 'CLOSED' }),
        row(11, { head, state: 'OPEN' }),
      ],
    });
    expect(folded.rows).toHaveLength(2);
    expect(folded.rows.map((r) => r.number)).toEqual([10, 11]);
    expect(folded.rows.every((r) => r.head === head)).toBe(true);
  });

  it('survives the file round trip with both intact', () => {
    const head = 'feature/reopened';
    const written = encodePrIndex(foldPrIndex(null, {
      connector: 'github',
      kind: 'whole',
      at: '2026-09-21T10:00:00Z',
      rows: [row(10, { head, state: 'CLOSED' }), row(11, { head, state: 'OPEN' })],
    }));
    const read = decodePrIndex(written);
    expect(read?.rows.map((r) => [r.number, r.state])).toEqual([[10, 'CLOSED'], [11, 'OPEN']]);
  });
});

describe('an unasked field is absent, not false', () => {
  // THE DONE-WHEN behind "a cold store produces byte-identical board output".
  // `refreshPrs` normalizes three fields to three DIFFERENT absent values —
  // `url` to "", `mergeable` to "unknown", `failing_checks` to [] — and each
  // says something the others do not. Inventing a fourth manufactures the
  // verdict `an-unasked-host-is-not-an-absent-pr` exists to remove.
  it('round-trips an absent field as absent', () => {
    const sparse = row(1);
    const read = decodePrIndex(encodePrIndex(store([sparse])));
    const back = read?.rows[0];
    expect(back).toBeDefined();
    expect('mergeable' in (back as object)).toBe(false);
    expect('failing_checks' in (back as object)).toBe(false);
    expect('updatedAt' in (back as object)).toBe(false);
  });

  it('round-trips each of the three absent-value shapes unchanged', () => {
    const explicit = row(1, { url: '', mergeable: 'unknown', failing_checks: [] });
    const back = decodePrIndex(encodePrIndex(store([explicit])))?.rows[0];
    expect(back?.url).toBe('');
    expect(back?.mergeable).toBe('unknown');
    expect(back?.failing_checks).toEqual([]);
  });
});

describe('an unreadable store is nothing to start from', () => {
  // THE DONE-WHEN: an unrecognised `v` falls back to a full read and does not
  // throw. A reader that only tolerated the version it was written against
  // would make the NEXT schema change take the board down rather than cost it
  // one read.
  it('reads an unrecognised version as null', () => {
    const future = JSON.stringify({ ...store([row(1)]), v: PR_INDEX_VERSION + 1 });
    expect(() => decodePrIndex(future)).not.toThrow();
    expect(decodePrIndex(future)).toBeNull();
  });

  it('reads an older store, written before the full read had its own clock, as null', () => {
    // One full read re-asks every PR, so a quiet PR the incremental window
    // would never re-ask still gains the fields the newer format needs.
    //
    // VERSION 5 ADDS `checksLookup`; a v4 file fails the literal parse and
    // reads as *ask the host* — the same `.strict()` consequence version 4's
    // own addition (`headSha`, `headSince`, `checksSha`, `mergedAt`) had on a
    // v3 file. Version 3 was what made the `wholeAt` rule safe: A version-2
    // store carries no `wholeAt`, and a reader accepting it would have to
    // guess whether its full read was due — against `at`, the clock this
    // slice removed. Refusing it costs exactly one full read per machine, and
    // `prWindowFor` would have answered a full read for a store with no
    // `wholeAt` in any case.
    //
    // VERSION 6 ADDS `plotReview`, `plotReviewSha`, `plotReviewAt` and
    // `ciChecks`; a v5 file fails the same literal parse for the same reason.
    //
    // VERSION 7 ADDS `base`; a v6 file fails the same literal parse, so every
    // consumer asks the host and the next PR beat writes a v7 store.
    //
    // VERSION 8 ADDS `personComment`; a v7 file fails the same literal parse.
    //
    // VERSION 9 ADDS NO FIELD: Bitbucket rows start to carry `base`. A v8
    // file, whose Bitbucket rows carry none, fails the literal parse, so the
    // next PR beat makes a full read instead of waiting 24 h for one.
    //
    // VERSION 10 ADDS `truncated`; a v9 file fails the literal parse, so a
    // reader built before it never reads a truncated store as whole.
    expect(PR_INDEX_VERSION).toBe(10);
    expect(decodePrIndex(JSON.stringify({ ...store([row(1)]), v: 10 }))).not.toBeNull();
    expect(decodePrIndex(JSON.stringify({ ...store([row(1)]), v: 9 }))).toBeNull();
    expect(decodePrIndex(JSON.stringify({ ...store([row(1)]), v: 7 }))).toBeNull();
    expect(decodePrIndex(JSON.stringify({ ...store([row(1)]), v: 5 }))).toBeNull();
    expect(decodePrIndex(JSON.stringify({ ...store([row(1)]), v: 6 }))).toBeNull();
    expect(decodePrIndex(JSON.stringify({ ...store([row(1)]), v: 8 }))).toBeNull();
    expect(decodePrIndex(JSON.stringify({ ...store([row(1)]), v: 4 }))).toBeNull();
    expect(decodePrIndex(JSON.stringify({ ...store([row(1)]), v: 1 }))).toBeNull();
    expect(decodePrIndex(JSON.stringify({ ...store([row(1)]), v: 2 }))).toBeNull();
    expect(decodePrIndex(JSON.stringify({ ...store([row(1)]), v: 3 }))).toBeNull();
  });

  it('round-trips a row with a personComment', () => {
    const held = store([row(1, { personComment: { head: 'abc', at: '2026-11-18T10:00:00Z' } })]);
    expect(decodePrIndex(encodePrIndex(held))).toEqual(held);
  });

  it('round-trips a row with a base', () => {
    const decoded = decodePrIndex(JSON.stringify(store([row(1, { base: 'sprint/x' })])));
    expect(decoded?.rows[0]?.base).toBe('sprint/x');
  });

  it('keeps a row with no author without the key, and a row with one with it', () => {
    const back = decodePrIndex(encodePrIndex(store([row(1), row(2, { author: 'jwloka' })])))?.rows;
    expect(back?.[0]).not.toHaveProperty('author');
    expect(back?.[1]?.author).toBe('jwloka');
  });

  it('reads unparseable JSON, an empty file and a foreign shape as null', () => {
    expect(decodePrIndex('{not json')).toBeNull();
    expect(decodePrIndex('')).toBeNull();
    expect(decodePrIndex('   ')).toBeNull();
    expect(decodePrIndex('{"hello":"world"}')).toBeNull();
    // A row whose shape changed takes the whole file down to null, deliberately:
    // a store half this Plot understands is one whose completeness flag it
    // cannot trust, and a full read costs time where a half-read costs answers.
    expect(decodePrIndex(JSON.stringify(store([{ number: 1 } as unknown as PrIndexRow])))).toBeNull();
  });

  it('refuses a field the schema does not name', () => {
    // `.strict()` rather than a passthrough: a field this Plot does not know is
    // one a future Plot wrote, and reading around it would let two versions
    // disagree about what a row means while both parsed it.
    const extra = JSON.stringify(store([{ ...row(1), invented: true } as unknown as PrIndexRow]));
    expect(decodePrIndex(extra)).toBeNull();
  });
});

describe('the encoding', () => {
  it('sorts rows by number, so two runs over one answer produce one file', () => {
    const folded = foldPrIndex(null, {
      connector: 'github',
      kind: 'whole',
      at: '2026-09-21T10:00:00Z',
      rows: [row(3), row(1), row(2)],
    });
    expect(folded.rows.map((r) => r.number)).toEqual([1, 2, 3]);
  });

  it('round-trips a whole store unchanged', () => {
    const original = foldPrIndex(null, {
      connector: 'github',
      kind: 'whole',
      at: '2026-09-21T10:00:00Z',
      rows: [row(1, { updatedAt: '2026-09-20T00:00:00Z', mergeable: 'mergeable' })],
    });
    expect(decodePrIndex(encodePrIndex(original))).toEqual(original);
  });
});

describe('the numbers a delta re-asks about', () => {
  // `pending` and `failing` are the non-terminal answers — nothing but asking
  // again replaces them, because a completed check run does not move
  // `updatedAt` (#1277). `green`, `none` and `unknown` are asked again by the
  // next `updatedAt` change, as today.

  it('returns an open PR whose stored checks are pending', () => {
    const held = store([row(1, { state: 'OPEN', checks: 'pending' })]);
    expect(pendingOpenPrNumbers(held)).toEqual([1]);
  });

  it('does not return a stored green open PR', () => {
    // THE DONE-WHEN: a rule that re-asks everything non-terminal would catch
    // this too. Only `pending` qualifies.
    const held = store([row(1, { state: 'OPEN', checks: 'green' })]);
    expect(pendingOpenPrNumbers(held)).toEqual([]);
  });

  it('returns an open PR whose stored checks are failing — a re-run can turn it green', () => {
    expect(pendingOpenPrNumbers(store([row(1, { state: 'OPEN', checks: 'failing' })]))).toEqual([1]);
  });

  it('returns an open PR whose stored checks are none — CI had not reported when the row was read (#3562)', () => {
    // THE #3562 SHAPE: the release PR's row was read at 18:54Z, before any check reported on
    // 57855bf14. `validate` posted success at 19:09Z, which moves no `updatedAt`, so a delta
    // never saw it and the row read `none` until the next full read.
    const held = store([row(3562, {
      head: 'changeset-release/main', checks: 'none', ciChecks: 'none',
      headSha: '57855bf14323f08f217996d328f6ada10d82d54b', checksSha: '57855bf14323f08f217996d328f6ada10d82d54b',
    })]);
    expect(pendingOpenPrNumbers(held)).toEqual([3562]);
  });

  it('does not return a stored none MERGED PR', () => {
    expect(pendingOpenPrNumbers(store([row(1, { state: 'MERGED', checks: 'none' })]))).toEqual([]);
  });

  it('returns a draft PR whose stored checks are pending — the #2310 shape', () => {
    expect(pendingOpenPrNumbers(store([row(1, { state: 'OPEN', draft: true, checks: 'pending' })]))).toEqual([1]);
  });

  it('does not return a stored green draft PR', () => {
    expect(pendingOpenPrNumbers(store([row(1, { state: 'OPEN', draft: true, checks: 'green' })]))).toEqual([]);
  });

  it('does not return a stored pending MERGED PR', () => {
    // THE DONE-WHEN: a rule that re-asks everything pending, regardless of
    // state, would catch this too. A MERGED row is terminal — see `A Decision
    // Reads The Index`: "a MERGED row cannot revert".
    const held = store([row(1, { state: 'MERGED', checks: 'pending' })]);
    expect(pendingOpenPrNumbers(held)).toEqual([]);
  });

  it('returns nothing where there is no store', () => {
    expect(pendingOpenPrNumbers(null)).toEqual([]);
  });

  it('returns every pending open PR, in row order', () => {
    const held = store([
      row(1, { state: 'OPEN', checks: 'pending' }),
      row(2, { state: 'OPEN', checks: 'green' }),
      row(3, { state: 'OPEN', checks: 'pending' }),
    ]);
    expect(pendingOpenPrNumbers(held)).toEqual([1, 3]);
  });
});

describe('the numbers whose review a delta re-asks about', () => {
  // MODELED ON `pendingOpenPrNumbers` ABOVE, SAME SHAPE: a completed status
  // write does not move `updatedAt` either, so nothing but asking this number
  // again replaces it. Unlike `pendingOpenPrNumbers`, this rule only fires
  // once `ciChecks` already reads green on the row's own `headSha` — a row CI
  // has not finished with is `pendingOpenPrNumbers`'s to re-ask instead.
  const sha = 'a'.repeat(40);
  // A success or failure on the head carries its judgment unless the test names `plotReviewJudged`.
  const greenRow = (number: number, over: Partial<PrIndexRow> = {}): PrIndexRow => {
    const r = row(number, { state: 'OPEN', checks: 'green', headSha: sha, checksSha: sha, ciChecks: 'green', ...over });
    return 'plotReviewJudged' in over || (r.plotReview !== 'success' && r.plotReview !== 'failure') || r.plotReviewSha !== sha
      ? r
      : { ...r, plotReviewJudged: r.plotReview, plotReviewCheckedSha: sha };
  };

  it('returns an open PR whose review is absent on an otherwise-green row', () => {
    const held = store([greenRow(1, { plotReview: 'absent' })]);
    expect(reviewReaskPrNumbers(held, ['feature/b1'])).toEqual([1]);
  });

  it('returns an open PR whose review is still pending', () => {
    const held = store([greenRow(1, { plotReview: 'pending', plotReviewSha: sha })]);
    expect(reviewReaskPrNumbers(held, ['feature/b1'])).toEqual([1]);
  });

  it('returns an open PR whose stored review is bound to a sha older than checksSha', () => {
    // THE DONE-WHEN: a review on file for a commit CI has since moved past is
    // stale, not settled — the PR may have pushed a new commit since review.
    const held = store([greenRow(1, { plotReview: 'success', plotReviewSha: 'b'.repeat(40) })]);
    expect(reviewReaskPrNumbers(held, ['feature/b1'])).toEqual([1]);
  });

  it('does not return a row whose review is success on the current checksSha', () => {
    const held = store([greenRow(1, { plotReview: 'success', plotReviewSha: sha })]);
    expect(reviewReaskPrNumbers(held, ['feature/b1'])).toEqual([]);
  });

  it('does not return a row whose review is failure on the current checksSha', () => {
    // A settled failure is still settled — nothing here predicts a re-review;
    // the next push moves `checksSha` and reopens the question on its own.
    const held = store([greenRow(1, { plotReview: 'failure', plotReviewSha: sha })]);
    expect(reviewReaskPrNumbers(held, ['feature/b1'])).toEqual([]);
  });

  it('does not return a row whose ciChecks is not yet green', () => {
    // THE DONE-WHEN: `pendingOpenPrNumbers` already covers a row CI has not
    // finished with (via `checks`); re-asking it here too would spend the
    // bound twice for one wait.
    const held = store([greenRow(1, { ciChecks: 'pending', plotReview: 'absent' })]);
    expect(reviewReaskPrNumbers(held, ['feature/b1'])).toEqual([]);
  });

  it('does not return a draft PR, a closed PR, or one outside the given branches', () => {
    const held = store([
      greenRow(1, { draft: true, plotReview: 'absent' }),
      greenRow(2, { state: 'MERGED', plotReview: 'absent' }),
      greenRow(3, { head: 'feature/b3', plotReview: 'absent' }),
    ]);
    expect(reviewReaskPrNumbers(held, ['feature/b1', 'feature/b2'])).toEqual([]);
  });

  it('does not return a row with no checksSha, or one whose checksSha trails headSha', () => {
    // Neither Jenkins nor Bitbucket binds `ciChecks` to a commit; a row with no
    // `checksSha` has nothing this rule can call "the current head's verdict."
    const held = store([
      row(1, { state: 'OPEN', checks: 'green', ciChecks: 'green', plotReview: 'absent' }),
      row(2, {
        state: 'OPEN', checks: 'green', headSha: sha, checksSha: 'b'.repeat(40),
        ciChecks: 'green', plotReview: 'absent',
      }),
    ]);
    expect(reviewReaskPrNumbers(held, ['feature/b1', 'feature/b2'])).toEqual([]);
  });

  it('returns nothing where there is no store', () => {
    expect(reviewReaskPrNumbers(null, ['feature/b1'])).toEqual([]);
  });

  it('returns every qualifying row, in row order', () => {
    const held = store([
      greenRow(1, { plotReview: 'absent' }),
      greenRow(2, { plotReview: 'success', plotReviewSha: sha }),
      greenRow(3, { head: 'feature/b3', plotReview: 'pending', plotReviewSha: sha }),
    ]);
    expect(reviewReaskPrNumbers(held, ['feature/b1', 'feature/b2', 'feature/b3'])).toEqual([1, 3]);
  });
});

describe('the commit fields a row carries', () => {
  it('round-trips headSha, headSince, checksSha and mergedAt through the schema', () => {
    const full = row(1, {
      headSha: 'a'.repeat(40), headSince: '2026-10-10T10:00:00.000Z',
      checksSha: 'a'.repeat(40), mergedAt: '2026-10-10T11:00:00Z',
    });
    const decoded = decodePrIndex(JSON.stringify(store([full])));
    expect(decoded?.rows[0]).toEqual(full);
  });

  it('accepts a row that carries none of them', () => {
    expect(decodePrIndex(JSON.stringify(store([row(1)])))?.rows[0]).toEqual(row(1));
  });
});

describe('the window one refresh asks for', () => {
  const DAY = 24 * 60 * 60 * 1000;
  const HOUR = 60 * 60 * 1000;
  const now = Date.parse('2026-09-21T12:00:00Z');

  /** A store as a healthy refresh leaves it: whole, watermarked, just written. */
  const held = (over: Partial<PrIndex> = {}): PrIndex => ({
    v: PR_INDEX_VERSION,
    connector: 'github',
    watermark: '2026-09-20T18:42:10Z',
    complete: true,
    at: '2026-09-21T11:30:00Z',
    wholeAt: '2026-09-21T11:30:00Z',
    rows: [row(1)],
    ...over,
  });

  it('asks for everything where there is no store', () => {
    // THE DONE-WHEN: a cold store issues the unchanged full call. `--since`
    // with an empty value would reach GitHub as `updated:>`, a syntax error the
    // host may answer with everything or with nothing — so the absence must be
    // `null` rather than a blank string.
    expect(prWindowFor(null, now, DAY)).toEqual({ since: null, kind: 'whole' });
  });

  it('asks for everything where the store carries no watermark', () => {
    // An adapter that does not answer `updatedAt` leaves the store unable to
    // advance. That costs one full read, which is exactly today's behaviour.
    expect(prWindowFor(held({ watermark: null }), now, DAY).since).toBeNull();
  });

  it('asks for everything where the store was never proven whole', () => {
    // A partial store has rows it has NEVER seen — belonging to a state that
    // did not answer — and a window over `updated:>` would never see them
    // either, because they did not change. Narrowing against it makes the gap
    // permanent.
    expect(prWindowFor(held({ complete: false }), now, DAY).since).toBeNull();
  });

  it('sends the watermark byte-for-byte, never a re-rendering of it', () => {
    // THE DONE-WHEN, and the fixture is deliberately a stamp `Date` would
    // re-spell: parsing and re-rendering sends this machine's spelling of the
    // host's value, and a client two seconds fast excludes the PRs updated in
    // that gap from every later window — forever, because it never reopens.
    const watermark = '2026-09-20T18:42:10Z';
    const window = prWindowFor(held({ watermark }), now, DAY);
    expect(window.since).toBe(watermark);
    expect(window.kind).toBe('delta');
  });

  it('a delta is a delta and never a whole read', () => {
    // A `whole` kind on a delta would make `foldPrIndex` REPLACE, deleting
    // every PR outside the window on the first refresh — #912 reproduced on
    // disk, where the next process inherits it.
    //
    // THIS IS THE TEST THAT PINNED THE DEFECT, rewritten to the new rule. It
    // read *a delta is never complete* and asserted `complete: false`, which
    // the fold then wrote to the store — marking a whole store partial, so the
    // next refresh refused to narrow. The window still says *this is not a
    // full read*; what changed is that saying so no longer unproves the store.
    expect(prWindowFor(held(), now, DAY).kind).toBe('delta');
  });

  it('asks for everything once the full read is due', () => {
    // A delta cannot see a DELETION: a PR the host no longer has changes
    // nothing, it simply stops being listed. Only a whole answer replaces the
    // store, and only a replacement drops it.
    const stale = held({ wholeAt: '2026-09-20T11:00:00Z' });
    expect(prWindowFor(stale, now, DAY).since).toBeNull();
  });

  it('measures the full read against `wholeAt`, never against `at`', () => {
    // THE SLICE'S OWN RULE, and the test that pinned the old clock. `at` moves
    // on EVERY fold, delta included, so once a delta keeps a store whole a
    // healthy board's `at` is never more than one refresh old — and the daily
    // full read would never fall due again. The fixture is the shape that
    // catches it: a store whose last full read is a day and a half old and
    // whose `at` is one minute old.
    const aged = held({ wholeAt: '2026-09-20T00:00:00Z', at: '2026-09-21T11:59:00Z' });
    expect(prWindowFor(aged, now, DAY).since).toBeNull();
    // And the mirror: a store read in full an hour ago still narrows, however
    // old its `at` is allowed to look.
    const fresh = held({ wholeAt: '2026-09-21T11:00:00Z', at: '2026-09-21T11:00:00Z' });
    expect(prWindowFor(fresh, now, DAY).kind).toBe('delta');
  });

  it('measures the full read against this machine, never against the watermark', () => {
    // A QUIET ESTATE IS NOT A STALE STORE. The watermark is the HOST's clock
    // and answers how far we have asked; on a repository whose newest PR is a
    // month old it is a month old too. Reading it as the store's age would make
    // that board do a full read every single refresh — the cost this whole
    // plan exists to remove.
    const quiet = held({ watermark: '2026-08-01T00:00:00Z', wholeAt: '2026-09-21T11:59:00Z' });
    expect(prWindowFor(quiet, now, DAY).since).toBe('2026-08-01T00:00:00Z');
  });

  it('asks for everything where no full read is on record', () => {
    // A store with no `wholeAt` has no evidence a full read ever happened, and
    // the safe direction is the expensive one. A reader that treated the
    // absence as *recently read* would stand the daily full read down forever
    // on a store nobody ever replaced.
    const { wholeAt: _dropped, ...noRecord } = held();
    expect(prWindowFor(noRecord as PrIndex, now, DAY).since).toBeNull();
    expect(prWindowFor(held({ wholeAt: '' }), now, DAY).since).toBeNull();
  });

  it('asks for everything where `wholeAt` cannot be read', () => {
    // A stamp that does not parse is not evidence the store is fresh, and the
    // safe direction is the expensive one.
    expect(prWindowFor(held({ wholeAt: 'not a date' }), now, DAY).since).toBeNull();
  });

  it('asks for everything where the full read claims to be from the future', () => {
    // A clock that moved back makes `now - wholeAt` negative, and a negative
    // age reads as freshly read FOREVER — the store would never do another full
    // read. Bounded in both directions by one rule.
    expect(prWindowFor(held({ wholeAt: '2026-09-25T00:00:00Z' }), now, DAY).since).toBeNull();
  });

  describe('a full read that just failed falls back to a delta', () => {
    // A 504 IS NO RATE LIMIT, so the board is told nothing to wait for: the
    // next refresh follows in 60 s with the full read still due, and the
    // heaviest query on the estate would repeat every minute.
    const due = (over: Partial<PrIndex> = {}): PrIndex =>
      held({ wholeAt: '2026-09-20T00:00:00Z', ...over });

    it('answers a delta where the full read failed inside the hour', () => {
      const failed = { at: now - 30 * 60 * 1000 };
      const window = prWindowFor(due(), now, DAY, failed, HOUR);
      expect(window.kind).toBe('delta');
      expect(window.since).toBe('2026-09-20T18:42:10Z');
    });

    it('answers the full read again once the hour is up', () => {
      // THE HALF THAT MATTERS AS MUCH AS THE FALLBACK. A fallback with no
      // expiry would never see a deleted PR again — it would have replaced one
      // permanent cost with one permanent blind spot.
      expect(prWindowFor(due(), now, DAY, { at: now - HOUR }, HOUR).since).toBeNull();
      expect(prWindowFor(due(), now, DAY, { at: now - 2 * HOUR }, HOUR).since).toBeNull();
    });

    it('ignores a failure recorded in the future', () => {
      // Bounded in both directions, like every other clock reading here: a
      // negative age would stand the full read down forever.
      expect(prWindowFor(due(), now, DAY, { at: now + 2 * HOUR }, HOUR).since).toBeNull();
    });

    it('does not reach a store with nothing to narrow against', () => {
      // THE FALLBACK IS NOT A LICENCE TO NARROW. A cold store and a store with
      // no watermark have no delta to fall back to, so they keep their cadence
      // whatever failed — the refusals above all return before the fallback is
      // consulted. A partial store is covered separately below: it DOES have a
      // watermark to fall back to.
      const failed = { at: now };
      expect(prWindowFor(null, now, DAY, failed, HOUR).since).toBeNull();
      expect(prWindowFor(due({ watermark: null }), now, DAY, failed, HOUR).since).toBeNull();
      // And a store with no full read on record: nothing says its rows are whole.
      const { wholeAt: _dropped, ...noRecord } = due();
      expect(prWindowFor(noRecord as PrIndex, now, DAY, failed, HOUR).since).toBeNull();
    });

    it('answers a delta for a partial store whose failure is inside its grace', () => {
      // A PARTIAL READ IS ITSELF A FAILURE READING. `complete: false` means some
      // state did not answer on the pass that produced this store — paging a
      // full read on Bitbucket costs one request per 50 rows, so repeating it
      // every ordinary tick to re-ask a state that just failed spends a budget
      // `PR_REQUESTS_PER_REFRESH.bitbucket` counts as 1. Inside the grace the
      // next refresh asks a delta instead; once the grace expires, a full read.
      const failed = { at: now - 30 * 60 * 1000 };
      const partial = due({ complete: false });
      const window = prWindowFor(partial, now, DAY, failed, HOUR);
      expect(window.kind).toBe('delta');
      expect(window.since).toBe('2026-09-20T18:42:10Z');
      expect(prWindowFor(partial, now, DAY, { at: now - 2 * HOUR }, HOUR).since).toBeNull();
      expect(prWindowFor(partial, now, DAY, null, HOUR).since).toBeNull();
    });

    it('leaves a store that is not yet due exactly as it was', () => {
      // A failure must not CHANGE a window that was already a delta, and must
      // not shorten one either. The fallback applies to the due case alone.
      const fresh = held({ wholeAt: '2026-09-21T11:00:00Z' });
      expect(prWindowFor(fresh, now, DAY, { at: now }, HOUR))
        .toEqual(prWindowFor(fresh, now, DAY));
    });

    it('keeps today\'s cadence where nothing failed', () => {
      // The default reading is *no failure observed*, so a board that has never
      // seen one behaves exactly as it did before this slice.
      expect(prWindowFor(due(), now, DAY, null, HOUR).since).toBeNull();
      expect(prWindowFor(due(), now, DAY).since).toBeNull();
    });
  });
});

describe('what kind of answer a refresh received', () => {
  // THE RULE THE CONTROLLER USED TO HOLD AS AN EXPRESSION.
  // `window.complete && partialSaid === null` could not express a healthy
  // delta as anything but not-whole, which is the defect this slice removes.
  const whole = { since: null, kind: 'whole' } as const;
  const delta = { since: '2026-09-20T18:42:10Z', kind: 'delta' } as const;

  it('reads a full read that every state answered as whole', () => {
    expect(answerKind(whole, null)).toBe('whole');
  });

  it('reads a window that every state answered as a delta', () => {
    // THE CASE THE OLD EXPRESSION GOT WRONG. A successful delta exits 0 and
    // carries no partial sentence, and it is still not a full read — two facts,
    // and the old boolean could hold only one of them.
    expect(answerKind(delta, null)).toBe('delta');
  });

  it('reads any answer with a state missing as partial', () => {
    // A PARTIAL SENTENCE OUTRANKS THE WINDOW. A state that did not answer means
    // rows exist the store has never seen, which is true of a full read as much
    // as of a window — so a partial FULL read is `partial`, never `whole`.
    const missing = 'answered 2 of 3 states; missing: CLOSED';
    expect(answerKind(whole, missing)).toBe('partial');
    expect(answerKind(delta, missing)).toBe('partial');
  });
});

describe('a terminal row takes the verdicts the store already holds', () => {
  // WHY THIS RULE EXISTS, measured 2026-10-01 on this repository: the full read
  // asked `--rich --state all --limit 1000` and took 43.0 s, where the same call
  // without the rich fields took 7.3 s. All 1000 rows were terminal — 964
  // `MERGED`, 36 `CLOSED`, 0 `OPEN` — so 36 s bought four verdicts about heads
  // nobody can act on. The adapter now asks them of open PRs only, and a
  // terminal row arrives carrying the absent values.
  //
  // THE FOLD IS WHERE THIS CAN LIVE AND NOWHERE ELSE. The adapter holds no
  // store, so it cannot tell a verdict it never asked for from one the board
  // already has; only the fold sees `held` and the incoming row together.
  // Without this half the adapter alone passes every adapter test and erases
  // every held verdict on the next whole fold.

  /** A row as the plain GitHub call now produces it: terminal, verdicts absent. */
  const plainTerminal = (number: number, state: string): PrIndexRow => row(number, {
    state,
    checks: 'unknown',
    mergeable: 'unknown',
    review: '',
    failing_checks: [],
    updatedAt: '2026-10-01T12:00:00Z',
  });

  /** The same PR as a full rich read once stored it. */
  const richHeld = (number: number, state: string): PrIndexRow => row(number, {
    state,
    checks: 'green',
    mergeable: 'mergeable',
    review: 'APPROVED',
    failing_checks: [],
    updatedAt: '2026-09-30T09:00:00Z',
  });

  it('keeps a held MERGED row\'s verdicts across a full read', () => {
    // THE ASSERTION THE ADAPTER HALF ALONE WOULD FAIL. A `whole` fold starts
    // from an empty map, so the incoming row replaces the held one outright —
    // and with the rich fields no longer asked, every one of the 964 merged rows
    // would land carrying `unknown`.
    const held = store([richHeld(7, 'MERGED')]);
    const folded = foldPrIndex(held, {
      connector: 'github',
      kind: 'whole',
      at: '2026-10-01T12:00:00Z',
      rows: [plainTerminal(7, 'MERGED')],
    });
    expect(folded.rows).toHaveLength(1);
    expect(folded.rows[0]).toMatchObject({
      number: 7,
      state: 'MERGED',
      checks: 'green',
      mergeable: 'mergeable',
      review: 'APPROVED',
      failing_checks: [],
      // THE INCOMING ROW STILL OWNS EVERY OTHER FIELD. Only the four verdicts
      // are held; the state, the stamp and the rest are what the host just said.
      updatedAt: '2026-10-01T12:00:00Z',
    });
  });

  it('keeps a held CLOSED row\'s verdicts too', () => {
    // CLOSED IS TERMINAL FOR THE SAME REASON MERGED IS: no check can run against
    // a head nobody will merge, so the verdicts cannot change either.
    const held = store([richHeld(8, 'CLOSED')]);
    const folded = foldPrIndex(held, {
      connector: 'github',
      kind: 'whole',
      at: '2026-10-01T12:00:00Z',
      rows: [plainTerminal(8, 'CLOSED')],
    });
    expect(folded.rows[0]).toMatchObject({
      state: 'CLOSED', checks: 'green', mergeable: 'mergeable', review: 'APPROVED',
    });
  });

  it('keeps the absent values on a terminal row with no held row', () => {
    // ABSENT IS NOT FALSE. A PR this store has never seen has no verdict to
    // carry, and `unknown` is the honest answer — never `green`, which would be
    // a measurement nobody made.
    const folded = foldPrIndex(store([richHeld(7, 'MERGED')]), {
      connector: 'github',
      kind: 'whole',
      at: '2026-10-01T12:00:00Z',
      rows: [plainTerminal(99, 'MERGED')],
    });
    const fresh = folded.rows.find((r) => r.number === 99);
    expect(fresh).toMatchObject({
      checks: 'unknown', mergeable: 'unknown', review: '', failing_checks: [],
    });
  });

  it('keeps the absent values where there is no held store at all', () => {
    const folded = foldPrIndex(null, {
      connector: 'github',
      kind: 'whole',
      at: '2026-10-01T12:00:00Z',
      rows: [plainTerminal(7, 'MERGED')],
    });
    expect(folded.rows[0]).toMatchObject({ checks: 'unknown', mergeable: 'unknown' });
  });

  it('never gives an OPEN row the held verdicts', () => {
    // THE OPEN CALL IS THE RICH ONE, so a plain `OPEN` row means the two calls
    // disagreed about the same PR — the open call did not list it and the all
    // call did. Carrying a held `green` onto it would show a passing check on a
    // PR whose head has moved since, which is the one direction a stale verdict
    // is actively misleading in.
    const held = store([richHeld(7, 'OPEN')]);
    const folded = foldPrIndex(held, {
      connector: 'github',
      kind: 'whole',
      at: '2026-10-01T12:00:00Z',
      rows: [plainTerminal(7, 'OPEN')],
    });
    expect(folded.rows[0]).toMatchObject({
      state: 'OPEN', checks: 'unknown', mergeable: 'unknown', review: '',
    });
  });

  it('lets a terminal row that DID carry verdicts overwrite the held ones', () => {
    // THE RULE IS ABOUT ABSENCE, NOT ABOUT THE STATE. A delta asks `--rich` and
    // answers real verdicts for a terminal row, and those are newer than the
    // held ones — so a row that answered wins, exactly as every other field
    // does. Only the absent values reach back into the store.
    const held = store([richHeld(7, 'MERGED')]);
    const folded = foldPrIndex(held, {
      connector: 'github',
      kind: 'delta',
      at: '2026-10-01T12:00:00Z',
      rows: [row(7, {
        state: 'MERGED', checks: 'failing', mergeable: 'mergeable',
        review: 'CHANGES_REQUESTED', failing_checks: ['build'],
      })],
    });
    expect(folded.rows[0]).toMatchObject({
      checks: 'failing', review: 'CHANGES_REQUESTED', failing_checks: ['build'],
    });
  });

  it('carries held verdicts on a delta as well as a whole read', () => {
    // A DELTA KEEPS WHAT IT DID NOT SEE by holding the row whole, so this case
    // only arises where the delta DID mention the row — and a mentioned row
    // whose verdicts are absent is in exactly the position a full read's is.
    // Asserted so the rule cannot quietly become whole-only.
    const held = store([richHeld(7, 'MERGED')]);
    const folded = foldPrIndex(held, {
      connector: 'github',
      kind: 'delta',
      at: '2026-10-01T12:00:00Z',
      rows: [plainTerminal(7, 'MERGED')],
    });
    expect(folded.rows[0]).toMatchObject({ checks: 'green', mergeable: 'mergeable' });
  });

  it('takes each verdict independently, so a partly-answered row keeps the rest', () => {
    // FOUR FIELDS, FOUR DECISIONS — the rule `storeRow` already follows: *"Each
    // guarded separately and each on its own absent value, so a row the host
    // answered partially round-trips as partially answered."*
    const held = store([richHeld(7, 'MERGED')]);
    const folded = foldPrIndex(held, {
      connector: 'github',
      kind: 'whole',
      at: '2026-10-01T12:00:00Z',
      rows: [row(7, {
        state: 'MERGED',
        checks: 'failing',
        mergeable: 'unknown',
        review: '',
        failing_checks: [],
      })],
    });
    expect(folded.rows[0]).toMatchObject({
      // Answered, so it wins.
      checks: 'failing',
      // Absent, so the held value is kept.
      mergeable: 'mergeable',
      review: 'APPROVED',
    });
  });

  it('leaves a held row untouched where the answer never mentions it', () => {
    // A `whole` answer that drops a PR is how a deletion reaches the store, and
    // this rule must not resurrect one: it reads `held` for a row the update
    // MENTIONED, never for one it did not.
    const folded = foldPrIndex(store([richHeld(7, 'MERGED')]), {
      connector: 'github',
      kind: 'whole',
      at: '2026-10-01T12:00:00Z',
      rows: [plainTerminal(8, 'MERGED')],
    });
    expect(folded.rows.map((r) => r.number)).toEqual([8]);
  });
});

describe('a stored checks colour carries only for the same head', () => {
  const HEAD = 'a1'.repeat(20);
  const MOVED = 'b2'.repeat(20);
  const held = row(1, { checks: 'green', headSha: HEAD, checksSha: HEAD });

  it('carries the stored colour for a skipped lookup on an unmoved head', () => {
    expect(carriedChecks({ checks: 'unknown', checksLookup: 'skipped', headSha: HEAD }, held))
      .toEqual({ checks: 'green', checksSha: HEAD });
  });

  it('carries the stored colour for a broken lookup on an unmoved head', () => {
    expect(carriedChecks({ checks: 'unknown', checksLookup: 'broken', headSha: HEAD }, held))
      .toEqual({ checks: 'green', checksSha: HEAD });
  });

  it('reads unknown for a skipped lookup on a moved head', () => {
    expect(carriedChecks({ checks: 'unknown', checksLookup: 'skipped', headSha: MOVED }, held))
      .toEqual({ checks: 'unknown' });
  });

  it('reads unknown for a broken lookup on a moved head', () => {
    expect(carriedChecks({ checks: 'unknown', checksLookup: 'broken', headSha: MOVED }, held))
      .toEqual({ checks: 'unknown' });
  });

  it('reads unknown where the answer names no head', () => {
    expect(carriedChecks({ checks: 'unknown', checksLookup: 'skipped' }, held))
      .toEqual({ checks: 'unknown' });
  });

  it('keeps a stored failing off a moved head', () => {
    const failing = row(1, { checks: 'failing', headSha: HEAD, checksSha: HEAD });
    expect(carriedChecks({ checks: 'unknown', checksLookup: 'broken', headSha: MOVED }, failing))
      .toEqual({ checks: 'unknown' });
  });

  it('reads the host answer where the lookup reached the row', () => {
    expect(carriedChecks({ checks: 'pending', checksSha: MOVED, headSha: MOVED }, held))
      .toEqual({ checks: 'pending', checksSha: MOVED });
  });

  it('carries the stored failing jobs with a carried failing', () => {
    const failing = row(1, { checks: 'failing', headSha: HEAD, checksSha: HEAD, failing_checks: ['build'] });
    expect(carriedChecks({ checks: 'unknown', checksLookup: 'skipped', headSha: HEAD }, failing))
      .toEqual({ checks: 'failing', checksSha: HEAD, failing_checks: ['build'] });
  });

  it('carries no failing jobs where the colour does not carry', () => {
    const failing = row(1, { checks: 'failing', headSha: HEAD, checksSha: HEAD, failing_checks: ['build'] });
    expect(carriedChecks({ checks: 'unknown', checksLookup: 'skipped', headSha: MOVED }, failing))
      .toEqual({ checks: 'unknown' });
  });

  it('reads the host answer where no predecessor or no stored checksSha exists', () => {
    const answer = { checks: 'unknown', checksLookup: 'skipped', headSha: HEAD };
    expect(carriedChecks(answer, undefined)).toEqual({ checks: 'unknown' });
    expect(carriedChecks(answer, row(1, { headSha: HEAD }))).toEqual({ checks: 'unknown' });
  });
});

describe('the bound map leaves out a carried colour a lookup can still change', () => {
  const HEAD = 'a1'.repeat(20);
  const OTHER = 'c3'.repeat(20);

  it('lists read rows and a carried green, and leaves out a carried pending or failing', () => {
    const held = store([
      row(1, { headSha: HEAD, checksSha: HEAD, checks: 'pending' }),
      row(2, { headSha: HEAD, checksSha: HEAD, checksLookup: 'skipped' }),
      row(3, { headSha: HEAD, checksSha: HEAD, checks: 'pending', checksLookup: 'skipped' }),
      row(4, { headSha: HEAD, checksSha: HEAD, checks: 'failing', checksLookup: 'broken' }),
      row(5, { headSha: HEAD }),
      row(6, { headSha: HEAD, checksSha: HEAD, state: 'MERGED' }),
      row(7, { head: '', headSha: HEAD, checksSha: HEAD }),
    ]);
    expect(boundShasFor(held)).toEqual({ 'feature/b1': HEAD, 'feature/b2': HEAD });
  });

  it('answers an empty map with no store', () => {
    expect(boundShasFor(null)).toEqual({});
  });

  it('binds every row outside the asked set to its head, so the asked rows rank first', () => {
    const held = store([
      row(1, { headSha: HEAD, checksSha: HEAD, checks: 'pending' }),
      row(2, { headSha: HEAD, checksSha: HEAD, checks: 'pending', checksLookup: 'skipped' }),
      row(3, { headSha: OTHER }),
      row(4, { headSha: HEAD, checksSha: HEAD, checks: 'failing', checksLookup: 'skipped' }),
      row(5),
    ]);
    expect(boundShasFor(held, new Set([1, 2]))).toEqual({
      'feature/b1': HEAD, 'feature/b3': OTHER, 'feature/b4': HEAD,
    });
  });
});

describe('the writer check on a row', () => {
  const sha = 'a'.repeat(40);
  const open = (over: Partial<PrIndexRow> = {}): PrIndexRow =>
    row(1, { state: 'OPEN', headSha: sha, plotReviewSha: sha, ...over });

  it.each([
    ['success', true],
    ['failure', true],
    ['pending', false],
    ['absent', false],
    ['error', false],
  ] as const)('a %s rollup on the head with no judgment needs one: %s', (plotReview, needs) => {
    expect(needsReviewJudgment(open({ plotReview }))).toBe(needs);
  });

  it('needs no judgment once one names the head, and needs one again on a new head', () => {
    const judged = open({ plotReview: 'success', plotReviewJudged: 'success', plotReviewCheckedSha: sha });
    expect(needsReviewJudgment(judged)).toBe(false);
    expect(needsReviewJudgment({ ...judged, headSha: 'b'.repeat(40), plotReviewSha: 'b'.repeat(40) })).toBe(true);
  });

  it('needs no judgment for a rollup naming another commit', () => {
    expect(needsReviewJudgment(open({ plotReview: 'success', plotReviewSha: 'b'.repeat(40) }))).toBe(false);
  });

  it('trusts the judgment over the rollup where one names the head', () => {
    const r = open({ plotReview: 'success', plotReviewJudged: 'absent', plotReviewCheckedSha: sha });
    expect(trustedReview(r)).toBe('absent');
  });

  it('reads unchecked for a success or failure no judgment covers, and the rollup for any other state', () => {
    expect(trustedReview(open({ plotReview: 'success' }))).toBe('unchecked');
    expect(trustedReview(open({ plotReview: 'failure' }))).toBe('unchecked');
    expect(trustedReview(open({ plotReview: 'pending' }))).toBe('pending');
    expect(trustedReview(open({ plotReview: undefined, plotReviewSha: undefined }))).toBeUndefined();
  });

  it('ignores a judgment made for an older head', () => {
    const r = open({ plotReview: 'success', plotReviewJudged: 'success', plotReviewCheckedSha: 'b'.repeat(40) });
    expect(trustedReview(r)).toBe('unchecked');
  });

  it('re-asks a success with no judgment whatever CI reads, and leaves a judged one alone', () => {
    const unjudged = open({ plotReview: 'success', checks: 'pending', ciChecks: 'pending', checksSha: sha });
    const judged = open({ plotReview: 'success', plotReviewJudged: 'success', plotReviewCheckedSha: sha });
    const held = { v: PR_INDEX_VERSION, rows: [unjudged, { ...judged, number: 2, head: 'feature/b2' }] } as unknown as PrIndex;
    expect(reviewReaskPrNumbers(held, [unjudged.head, 'feature/b2'])).toEqual([1]);
  });
});

describe('a merge into a base owes its open rows a mergeability re-ask', () => {
  const open10 = row(10, { base: 'main', mergeable: 'mergeable' });
  const open11 = row(11, { base: 'main' });
  const merged11 = row(11, { base: 'main', state: 'MERGED' });

  it('names main as moved and owes PR 10 where PR 11 merged into main', () => {
    const held = store([open10, open11]);
    const moved = mergeabilityOwedOf(held, [merged11]);
    expect([...moved]).toEqual(['main']);
    const due = mergeabilityAskNumbers(new Map(), moved, [open10, merged11]);
    expect([...due]).toEqual([[10, MERGEABILITY_REASK_PASSES]]);
  });

  it('names no base for a MERGED row the store already held as MERGED', () => {
    const held = store([open10, merged11]);
    expect([...mergeabilityOwedOf(held, [merged11])]).toEqual([]);
  });

  it('names the base of a new MERGED row where no store was read', () => {
    expect([...mergeabilityOwedOf(null, [merged11])]).toEqual(['main']);
  });

  it('names no base for a MERGED row with no base or an empty one', () => {
    const answered = [row(15, { state: 'MERGED' }), row(16, { base: '', state: 'MERGED' })];
    expect([...mergeabilityOwedOf(store([]), answered)]).toEqual([]);
  });

  it('owes only the rows into the base the merge went into', () => {
    const sprintRow = row(12, { base: 'sprint/x' });
    const held = store([open10, sprintRow, row(13, { base: 'sprint/x' })]);
    const moved = mergeabilityOwedOf(held, [row(13, { base: 'sprint/x', state: 'MERGED' })]);
    expect([...moved]).toEqual(['sprint/x']);
    expect([...mergeabilityAskNumbers(new Map(), moved, [open10, sprintRow]).keys()]).toEqual([12]);
  });

  it('owes no draft row', () => {
    const draft = row(14, { base: 'main', draft: true });
    expect(mergeabilityAskNumbers(new Map(), new Set(['main']), [draft]).size).toBe(0);
  });

  const answer = (mergeable: string, state = 'OPEN'): ReadonlyMap<number, MergeabilityAnswer> =>
    new Map([[10, { state, mergeable }]]);

  it('reaches 0 after three passes', () => {
    let owed = nextMergeabilityOwed(new Map(), new Set(['main']), [open10], answer('unknown'));
    expect(owed.get(10)).toBe(2);
    owed = nextMergeabilityOwed(owed, new Set(), [open10], answer('mergeable'));
    expect(owed.get(10)).toBe(1);
    owed = nextMergeabilityOwed(owed, new Set(), [open10], null);
    expect(owed.has(10)).toBe(false);
  });

  it('ends at a conflicting answer', () => {
    const owed = nextMergeabilityOwed(new Map(), new Set(['main']), [open10], answer('conflicting'));
    expect(owed.has(10)).toBe(false);
  });

  it('ends where the row is no longer OPEN', () => {
    const owed = new Map([[10, 2]]);
    expect(nextMergeabilityOwed(owed, new Set(), [row(10, { base: 'main', state: 'CLOSED' })], null).has(10)).toBe(false);
    expect(nextMergeabilityOwed(owed, new Set(), [open10], new Map()).has(10)).toBe(false);
  });

  it('resets to 3 on a new merge into the base', () => {
    const owed = nextMergeabilityOwed(new Map([[10, 1]]), new Set(['main']), [open10], answer('unknown'));
    expect(owed.get(10)).toBe(MERGEABILITY_REASK_PASSES - 1);
  });

  it('keeps a stored conflicting and a stored mergeable over an unknown answer', () => {
    expect(withOwedMergeable(row(10, { mergeable: 'conflicting' }), 'unknown').mergeable).toBe('conflicting');
    expect(withOwedMergeable(row(10, { mergeable: 'mergeable' }), 'unknown').mergeable).toBe('mergeable');
    expect(withOwedMergeable(row(10, { mergeable: 'mergeable' }), 'conflicting').mergeable).toBe('conflicting');
    expect(withOwedMergeable(row(10, { mergeable: 'conflicting' }), 'mergeable').mergeable).toBe('mergeable');
  });

  it('stores an unknown answer where the row holds no word', () => {
    expect(withOwedMergeable(row(10), 'unknown').mergeable).toBe('unknown');
  });
});

describe('a whole read cut at its row limit', () => {
  const DAY = 24 * 60 * 60 * 1000;
  const at = '2026-09-21T11:00:00Z';
  const held = store([row(1, { state: 'MERGED' }), row(2, { state: 'MERGED' }), row(3)]);

  it('keeps the held rows past the cut and stores complete: false, truncated: true', () => {
    const folded = foldPrIndex(held, { connector: 'bitbucket', kind: 'whole', limited: true, at, rows: [row(3, { state: 'MERGED' })] });
    expect(folded.rows.map((r) => r.number)).toEqual([1, 2, 3]);
    expect(folded.rows.find((r) => r.number === 3)?.state).toBe('MERGED');
    expect(folded.complete).toBe(false);
    expect(folded.truncated).toBe(true);
    expect(folded.wholeAt).toBe(at);
  });

  it('stores complete: false over no held store', () => {
    const folded = foldPrIndex(null, { connector: 'bitbucket', kind: 'whole', limited: true, at, rows: [row(3)] });
    expect(folded.complete).toBe(false);
    expect(folded.truncated).toBe(true);
  });

  it('writes no truncated key for a whole read that saw every row, also over a truncated store', () => {
    const folded = foldPrIndex(store(held.rows, { complete: false, truncated: true }), { connector: 'bitbucket', kind: 'whole', at, rows: [row(3)] });
    expect(folded.rows.map((r) => r.number)).toEqual([3]);
    expect(folded.complete).toBe(true);
    expect('truncated' in folded).toBe(false);
  });

  it('keeps truncated and complete: false through a delta', () => {
    const folded = foldPrIndex(store(held.rows, { complete: false, truncated: true }), { connector: 'bitbucket', kind: 'delta', at, rows: [row(4)] });
    expect(folded.rows.map((r) => r.number)).toEqual([1, 2, 3, 4]);
    expect(folded.complete).toBe(false);
    expect(folded.truncated).toBe(true);
  });

  it('drops truncated through a partial answer', () => {
    const folded = foldPrIndex(store(held.rows, { complete: false, truncated: true }), { connector: 'bitbucket', kind: 'partial', at, rows: [row(4)] });
    expect(folded.complete).toBe(false);
    expect('truncated' in folded).toBe(false);
  });

  it('round-trips through the encoding', () => {
    const folded = foldPrIndex(held, { connector: 'bitbucket', kind: 'whole', limited: true, at, rows: [row(3)] });
    expect(decodePrIndex(encodePrIndex(folded))).toEqual(folded);
  });

  it('is narrowed against while its whole read is fresh, and read whole once that read is due', () => {
    const truncated = store(held.rows, { complete: false, truncated: true, watermark: '2026-09-21T10:30:00Z', at, wholeAt: at });
    const now = Date.parse('2026-09-21T12:00:00Z');
    expect(prWindowFor(truncated, now, DAY)).toEqual({ since: '2026-09-21T10:30:00Z', kind: 'delta' });
    expect(prWindowFor(truncated, now + DAY, DAY)).toEqual({ since: null, kind: 'whole' });
  });

  it('reads whole where the store is incomplete and not truncated', () => {
    const partial = store(held.rows, { complete: false, watermark: '2026-09-21T10:30:00Z', at, wholeAt: at });
    expect(prWindowFor(partial, Date.parse('2026-09-21T12:00:00Z'), DAY).kind).toBe('whole');
  });

  it('counts as limited where the adapter doubts its answer and returned rows', () => {
    expect(fullReadLimited('possibly-truncated', 50)).toBe(true);
    expect(fullReadLimited(undefined, 50)).toBe(true);
    expect(fullReadLimited('whole', 50)).toBe(false);
    expect(fullReadLimited('possibly-truncated', 0)).toBe(false);
  });
});
