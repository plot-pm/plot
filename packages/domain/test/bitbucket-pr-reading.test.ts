import { describe, expect, it } from 'vitest';

import { checkedReview, reviewPasses } from '../src/rules/checked-review.js';
import {
  BITBUCKET_OPERATOR_MARKER,
  BITBUCKET_OPERATOR_WRITER,
  BITBUCKET_REVIEW_ACCOUNT_WRITER,
  bitbucketConversation,
  bitbucketPrState,
  bitbucketReview,
} from '../src/rules/bitbucket-pr-reading.js';

const pr = (over: Record<string, unknown> = {}) => ({
  id: 7,
  state: 'OPEN',
  links: { html: { href: 'https://bb/pr/7' } },
  destination: { branch: { name: 'main' } },
  source: { branch: { name: 'feature/a' }, commit: { hash: 'sha-head' } },
  ...over,
});

describe('bitbucketPrState', () => {
  it('reads a missing pull request as NONE with no check', () => {
    expect(bitbucketPrState(null, {}, null)).toEqual({ number: 0, state: 'NONE', draft: false, url: '', mergeCommit: '' });
  });

  it('names the head branch from source.branch.name', () => {
    expect(bitbucketPrState(pr(), null, null).head).toBe('feature/a');
  });

  it('names the head and reads the check unknown where no Jenkins reading exists', () => {
    expect(bitbucketPrState(pr(), null, null)).toMatchObject({ headSha: 'sha-head', checks: 'unknown', checksSha: '' });
  });

  it('reads none where Jenkins answered and has no job for the branch', () => {
    expect(bitbucketPrState(pr(), {}, null)).toMatchObject({ checks: 'none', checksSha: '' });
  });

  it('leaves the branch colour unbound when no sha reading exists', () => {
    expect(bitbucketPrState(pr(), { 'feature/a': { checks: 'green', job: 'j' } }, null)).toMatchObject({
      checks: 'green',
      checksSha: '',
    });
  });

  it('prefers the reading bound to the head over the branch colour', () => {
    const bound = { 'feature/a': { checks: 'pending' as const, job: 'j', checksSha: '' } };
    expect(bitbucketPrState(pr(), { 'feature/a': { checks: 'green', job: 'j' } }, bound).checks).toBe('pending');
    const built = { 'feature/a': { checks: 'failing' as const, job: 'j', checksSha: 'sha-head' } };
    expect(bitbucketPrState(pr(), { 'feature/a': { checks: 'green', job: 'j' } }, built)).toMatchObject({
      checks: 'failing',
      checksSha: 'sha-head',
    });
  });

  it('reads a payload with no source or destination as empty head, base and branch', () => {
    const sparse = { id: 4, state: 'OPEN', links: { html: { href: 'https://bb/pr/4' } } };
    expect(bitbucketPrState(sparse, { '': { checks: 'green' } }, null)).toMatchObject({
      head: '',
      headSha: '',
      base: '',
      checks: 'green',
      checksSha: '',
    });
    expect(bitbucketPrState(pr({ source: { branch: { name: 'feature/a' } } }), {}, null).headSha).toBe('');
  });

  it('maps DECLINED to CLOSED and carries the merge commit', () => {
    expect(bitbucketPrState(pr({ state: 'DECLINED', merge_commit: { hash: 'm1' } }), null, null)).toMatchObject({
      state: 'CLOSED',
      mergeCommit: 'm1',
    });
  });

  it('reads unknown with checksLookup set where a named row has no bound entry', () => {
    const colours = { 'feature/a': { checks: 'green', job: 'j' } };
    expect(bitbucketPrState(pr(), colours, null, true)).toMatchObject({
      checks: 'unknown',
      checksSha: '',
      checksLookup: 'broken',
    });
  });

  it('is unaffected by wasNamed once a bound entry exists', () => {
    const colours = { 'feature/a': { checks: 'green', job: 'j' } };
    const bound = { 'feature/a': { checks: 'failing' as const, job: 'j', checksSha: 'sha-head' } };
    const row = bitbucketPrState(pr(), colours, bound, true);
    expect(row.checks).toBe('failing');
    expect(row.checksSha).toBe('sha-head');
    expect(row.checksLookup).toBeUndefined();
  });

  it('is unaffected by wasNamed where the colour is not ambiguous', () => {
    const colours = { 'feature/a': { checks: 'none', job: 'j' } };
    const row = bitbucketPrState(pr(), colours, null, true);
    expect(row.checks).toBe('none');
    expect(row.checksLookup).toBeUndefined();
  });

  it('defaults wasNamed to false, so an unbound ambiguous colour still stands', () => {
    const colours = { 'feature/a': { checks: 'green', job: 'j' } };
    const row = bitbucketPrState(pr(), colours, null);
    expect(row.checks).toBe('green');
    expect(row.checksLookup).toBeUndefined();
  });

  it('#2238: reads mergedAt from updated_on for a MERGED pull request, the same stand-in pr-list already uses', () => {
    const row = bitbucketPrState(pr({ state: 'MERGED', updated_on: '2026-10-01T00:00:00.123456+00:00' }), null, null);
    expect(row.mergedAt).toBe('2026-10-01T00:00:00.123456+00:00');
  });

  it('#2238: reads mergedAt as empty for anything other than MERGED, however recently updated_on moved', () => {
    const row = bitbucketPrState(pr({ state: 'OPEN', updated_on: '2026-10-01T00:00:00Z' }), null, null);
    expect(row.mergedAt).toBe('');
  });

  it('#2238: reads mergedAt as empty for a MERGED pull request with no updated_on at all', () => {
    const row = bitbucketPrState(pr({ state: 'MERGED' }), null, null);
    expect(row.mergedAt).toBe('');
  });
});

describe('bitbucketReview', () => {
  it('reads the newest plot/review status, not the CI status beside it', () => {
    const statuses = [
      { key: 'ci/build', state: 'SUCCESSFUL' },
      { key: 'plot/review', state: 'FAILED' },
      { key: 'plot/review', state: 'SUCCESSFUL' },
    ];
    expect(bitbucketReview('s', statuses, [])).toEqual({ sha: 's', state: 'failure', description: '', time: '', bypass: false,
      statuses: [{ state: 'failure', description: '', time: '', writer: BITBUCKET_REVIEW_ACCOUNT_WRITER }] });
  });

  it.each([
    ['SUCCESSFUL', 'success'],
    ['INPROGRESS', 'pending'],
    ['STOPPED', 'error'],
  ])('words %s as %s', (word, expected) => {
    expect(bitbucketReview('s', [{ key: 'plot/review', state: word }], []).state).toBe(expected);
  });

  it('carries the newest plot/review status\'s description and updated_on, so a run reads back its own run id', () => {
    const statuses = [
      { key: 'plot/review', state: 'INPROGRESS', description: 'run r-2', updated_on: '2026-10-30T10:00:05Z', created_on: '2026-10-30T09:00:00Z' },
      { key: 'plot/review', state: 'FAILED', description: 'run r-1', updated_on: '2026-10-30T09:00:00Z' },
    ];
    expect(bitbucketReview('s', statuses, [])).toEqual({
      sha: 's', state: 'pending', description: 'run r-2', time: '2026-10-30T10:00:05Z', bypass: false,
      statuses: [{ state: 'pending', description: 'run r-2', time: '2026-10-30T10:00:05Z', writer: BITBUCKET_REVIEW_ACCOUNT_WRITER }],
    });
  });

  it('reads created_on as the time where updated_on is missing', () => {
    expect(bitbucketReview('s', [{ key: 'plot/review', state: 'SUCCESSFUL', created_on: '2026-10-30T09:00:00Z' }], []).time)
      .toBe('2026-10-30T09:00:00Z');
  });

  it('answers no description and no time for a plot/review status whose word has no mapping', () => {
    const reading = bitbucketReview('s', [{ key: 'plot/review', state: 'UNKNOWN', description: 'run r-1', updated_on: 't' }], []);
    expect(reading).toEqual({ sha: 's', state: 'absent', description: '', time: '', bypass: false, statuses: [] });
  });

  it('answers absent where no plot/review status exists', () => {
    expect(bitbucketReview('s', [{ key: 'ci/build', state: 'SUCCESSFUL' }], []).state).toBe('absent');
  });

  it('reads a comment with no content as no bypass', () => {
    expect(bitbucketReview('s', [], [{}, { content: {} }]).bypass).toBe(false);
  });

  it('reports a comment starting review-bypass:', () => {
    expect(bitbucketReview('s', [], [{ content: { raw: 'ok' } }, { content: { raw: 'review-bypass: stuck' } }]).bypass).toBe(true);
  });
});

describe('bitbucketReview — the operator marker', () => {
  const marked = (description: string, state = 'SUCCESSFUL') =>
    [{ key: 'plot/review', state, description: `${description}${BITBUCKET_OPERATOR_MARKER}`, updated_on: 't' }];

  it('strips the marker from the description and reports the operator as the writer', () => {
    expect(bitbucketReview('s', marked('run r-1', 'INPROGRESS'), [])).toEqual({
      sha: 's', state: 'pending', description: 'run r-1', time: 't', bypass: false,
      statuses: [{ state: 'pending', description: 'run r-1', time: 't', writer: BITBUCKET_OPERATOR_WRITER }],
    });
  });

  it('reads the marker only at the end of the description', () => {
    const reading = bitbucketReview('s', [{ key: 'plot/review', state: 'SUCCESSFUL', description: `x${BITBUCKET_OPERATOR_MARKER} y` }], []);
    expect(reading.statuses[0]?.writer).toBe(BITBUCKET_REVIEW_ACCOUNT_WRITER);
    expect(reading.description).toBe(`x${BITBUCKET_OPERATOR_MARKER} y`);
  });

  it('counts a status written as the operator where no Review identity is declared (reviewWriter answers "")', () => {
    const judged = checkedReview(bitbucketReview('s', marked('no HIGH findings'), []), '');
    expect(judged).toMatchObject({ state: 'success', writer: 'unchecked', foreign: null });
    expect(reviewPasses(judged, 's', { plain: 'review-not-passed' })).toEqual({ pass: true });
  });

  it('refuses a status written as the operator under Review identity: separate', () => {
    const judged = checkedReview(bitbucketReview('s', marked('no HIGH findings'), []), BITBUCKET_REVIEW_ACCOUNT_WRITER);
    expect(judged).toMatchObject({ state: 'absent', writer: 'checked', foreign: { login: BITBUCKET_OPERATOR_WRITER, state: 'success' } });
    expect(reviewPasses(judged, 's', { plain: 'review-not-passed' })).toMatchObject({ pass: false, reason: 'review-foreign-writer' });
  });

  it('passes a status written as the review account under Review identity: separate', () => {
    const statuses = [{ key: 'plot/review', state: 'SUCCESSFUL', description: 'no HIGH findings', updated_on: 't' }];
    const judged = checkedReview(bitbucketReview('s', statuses, []), BITBUCKET_REVIEW_ACCOUNT_WRITER);
    expect(judged).toMatchObject({ state: 'success', writer: 'checked', foreign: null });
    expect(reviewPasses(judged, 's', { plain: 'review-not-passed' })).toEqual({ pass: true });
  });
});

describe('bitbucketConversation', () => {
  it('reads a missing field as an empty value, never a refusal', () => {
    expect(bitbucketConversation({}, [{}])).toEqual({
      prAuthor: '',
      rows: [{ kind: 'issue', id: 0, login: '', type: '', time: '', body: '' }],
    });
    expect(bitbucketConversation({ participants: [{ approved: true }] }, []).rows).toEqual([
      { kind: 'review', id: 0, login: '', type: '', time: '', body: '', state: 'APPROVED' },
    ]);
  });

  const pr = { author: { nickname: 'andreas' }, participants: [
    { user: { nickname: 'markus', type: 'user' }, approved: true, participated_on: 't-approve' },
    { user: { nickname: 'lena', type: 'user' }, approved: false },
  ] };

  it('reads an inline comment, a plain comment and an approval, filtering none', () => {
    expect(bitbucketConversation(pr, [
      { id: 1, user: { nickname: 'markus', type: 'user' }, created_on: 't1', content: { raw: 'why?' }, inline: { path: 'a' } },
      { id: 2, user: { nickname: 'ci', type: 'app_user' }, created_on: 't2', content: { raw: '' } },
    ])).toEqual({ prAuthor: 'andreas', rows: [
      { kind: 'inline', id: 1, login: 'markus', type: 'User', time: 't1', body: 'why?' },
      { kind: 'issue', id: 2, login: 'ci', type: 'Bot', time: 't2', body: '' },
      { kind: 'review', id: 0, login: 'markus', type: 'User', time: 't-approve', body: '', state: 'APPROVED' },
    ] });
  });

  it('reads a missing user and an unknown type as empty strings', () => {
    expect(bitbucketConversation({}, [{ id: 3, user: null, created_on: 't' }])).toEqual({
      prAuthor: '', rows: [{ kind: 'issue', id: 3, login: '', type: '', time: 't', body: '' }],
    });
  });
});
