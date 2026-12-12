import { describe, it, expect } from 'vitest';
import {
  endingAction,
  endingAsksFreshStart,
  endingReleaseBranch,
  claimOnlyOnLocalEvidence,
  holdingWorkAnswer,
  boundAnswer,
  needsPersonMarker,
  secondFreshSessionMarker,
  NEEDS_PERSON_ENDINGS,
  BOUND_ENDINGS,
  isBoundEnding,
  boundWorkDecides,
  killedWorkerEnding,
  type DeadDeskReadings,
  type EndingActionReadings,
  type KilledWorkerReadings,
} from '../src/rules/ending-action.ts';
import { EndingReasonSchema, type EndingReading, type EndingReason } from '../src/entities/ending.ts';

const readings = (over: Partial<EndingActionReadings> = {}): EndingActionReadings => ({
  ending: 'nothing-done',
  branch: 'infra/x',
  refusedAssignment: '',
  hasManifest: false,
  priorFreshSessions: 0,
  commitBeyondClaim: 'no',
  prOpen: false,
  dirtyTree: 'no',
  unpushedCommits: 'none',
  prMerged: 'not-merged',
  endingAsked: false,
  blockedMarker: false,
  freeWait: false,
  editedAfterEnding: false,
  ...over,
});

describe('endingAction', () => {
  it('releases the claim on nothing-done with no manifest, no commit beyond the claim, no PR', () => {
    expect(endingAction(readings())).toBe('release-claim');
  });

  it.each([
    ['an open PR', { prOpen: true }],
    ['an unpushed commit', { unpushedCommits: 'some' as const, commitBeyondClaim: 'yes' as const }],
    ['a dirty tree', { dirtyTree: 'yes' as const }],
    ['a commit beyond the claim and no merge', { commitBeyondClaim: 'yes' as const, prMerged: 'not-merged' as const }],
    ['a freeWait reading of false', { freeWait: false }],
  ])('leaves a free-wait-expired desk holding %s — the work is the prior slice\'s (#1917)', (_name, over) => {
    const desk = readings({ ending: 'free-wait-expired', branch: '', ...over });
    expect(endingAction(desk)).toBe('leave');
    expect(isBoundEnding('free-wait-expired')).toBe(false);
    expect(boundWorkDecides(desk)).toBe(false);
  });

  it('leaves a manifest-named desk alone, whatever the ending says', () => {
    expect(endingAction(readings({ hasManifest: true }))).toBe('leave');
  });

  it('leaves a nothing-done ending alone when the host could not say whether a PR is open — absent is not false', () => {
    expect(endingAction(readings({ prOpen: 'unanswerable' }))).toBe('leave');
  });

  it('releases the nothing-done ending\'s own branch', () => {
    expect(endingReleaseBranch(readings())).toBe('infra/x');
  });

  it('releases the refused assignment, never the desk\'s branch, for a take-up holding-work (#1281)', () => {
    const takeUp = readings({ ending: 'holding-work', branch: 'infra/prior', refusedAssignment: 'infra/x', commitBeyondClaim: 'yes', prOpen: true });
    expect(endingAction(takeUp)).toBe('release-claim');
    expect(endingReleaseBranch(takeUp)).toBe('infra/x');
  });

  it('starts a fresh session for an after-prompt holding-work ending that refused no assignment', () => {
    expect(endingAction(readings({ ending: 'holding-work', branch: 'infra/prior' }))).toBe('start-fresh');
  });

  it('starts a fresh session for a holding-work ending whose refused assignment is the desk\'s own branch', () => {
    expect(endingAction(readings({ ending: 'holding-work', branch: 'infra/x', refusedAssignment: 'infra/x' }))).toBe('start-fresh');
  });

  it('asserts both arms of holding-work in one test — an empty refusedAssignment is never mistaken for a take-up', () => {
    const takeUp = readings({ ending: 'holding-work', branch: 'infra/prior', refusedAssignment: 'infra/x', commitBeyondClaim: 'yes', prOpen: true });
    const afterPrompt = readings({ ending: 'holding-work', branch: 'infra/prior', refusedAssignment: '' });
    expect(endingAction(takeUp)).toBe('release-claim');
    expect(endingReleaseBranch(takeUp)).toBe('infra/x');
    expect(endingAction(afterPrompt)).toBe('start-fresh');
  });

  it('answers leave for a holding-work ending only where the PR merged, the tree is clean and no commit is unpushed, at either fresh-session count', () => {
    for (const prMerged of ['merged', 'not-merged', 'unanswerable'] as const) {
      for (const dirtyTree of ['no', 'yes'] as const) {
        for (const unpushedCommits of ['none', 'some', 'unanswerable'] as const) {
          for (const priorFreshSessions of [0, 1]) {
            const answer = endingAction(
              readings({ ending: 'holding-work', prMerged, dirtyTree, unpushedCommits, priorFreshSessions }),
            );
            const merged = prMerged === 'merged' && dirtyTree === 'no';
            const expected = merged
              ? unpushedCommits === 'none'
                ? 'leave'
                : 'needs-a-person'
              : priorFreshSessions > 0
                ? 'needs-a-person'
                : 'start-fresh';
            expect(answer, `${prMerged}/${dirtyTree}/${unpushedCommits}/${priorFreshSessions}`).toBe(expected);
          }
        }
      }
    }
  });

  it('asks a person, never starts a session, for a merged clean holding-work desk with an unpushed commit', () => {
    for (const unpushedCommits of ['some', 'unanswerable'] as const) {
      const answer = endingAction(readings({ ending: 'holding-work', prMerged: 'merged', unpushedCommits }));
      expect(answer).toBe('needs-a-person');
    }
  });

  it('answers a dirtyTree the held-files read could not answer as dirty, so a merged holding-work desk keeps its answer', () => {
    expect(endingAction(readings({ ending: 'holding-work', prMerged: 'merged', dirtyTree: 'unanswerable' }))).toBe('start-fresh');
  });

  it('releases a take-up holding-work whatever the merge and tree readings say', () => {
    for (const prMerged of ['merged', 'not-merged', 'unanswerable'] as const) {
      for (const dirtyTree of ['no', 'yes'] as const) {
        const takeUp = readings({ ending: 'holding-work', branch: 'infra/prior', refusedAssignment: 'infra/x', prMerged, dirtyTree });
        expect(endingAction(takeUp), `${prMerged}/${dirtyTree}`).toBe('release-claim');
      }
    }
  });

  it('changes only #2591 among the ten measured second endings once the holding-work arm reads the merge', () => {
    // 2026-10-09..28 second endings, all ten PRs merged later. #2591's held
    // files at the merge are not recorded: the row assumes a clean tree.
    const measured: [number, EndingReason][] = [
      [1959, 'blocked'], [2356, 'blocked'], [2358, 'blocked'], [2367, 'unreadable'], [2464, 'blocked'],
      [2468, 'blocked'], [2591, 'holding-work'], [2711, 'checks-unanswered'], [2737, 'blocked'], [2752, 'blocked'],
    ];
    const asRead = (ending: EndingReason, over: Partial<EndingActionReadings>) =>
      readings({ ending, branch: 'feature/x', priorFreshSessions: 1, commitBeyondClaim: 'yes', prOpen: true, ...over });
    const changed = measured
      .filter(([, ending]) => {
        const before = endingAction(asRead(ending, { prMerged: 'unanswerable', dirtyTree: 'yes' }));
        const after = endingAction(asRead(ending, { prMerged: 'merged', dirtyTree: 'no' }));
        const withDirty = endingAction(asRead(ending, { prMerged: 'merged', dirtyTree: 'yes' }));
        // a dirty tree never changes an arm that predates this slice
        return before !== after && (ending === 'holding-work' || withDirty !== after);
      })
      .map(([pr]) => pr);
    expect(changed).toEqual([2591]);
  });

  it('asks a person on a second after-prompt holding-work ending for the same slice', () => {
    expect(endingAction(readings({ ending: 'holding-work', branch: 'infra/prior', priorFreshSessions: 1 }))).toBe('needs-a-person');
  });

  it('starts one fresh session the first time a slice reaches corrections-spent', () => {
    expect(endingAction(readings({ ending: 'corrections-spent' }))).toBe('start-fresh');
  });

  it('asks a person outright on permission-denied — never the leave fall-through', () => {
    expect(endingAction(readings({ ending: 'permission-denied' }))).toBe('needs-a-person');
  });

  it('asks a person on a second corrections-spent ending for the same slice', () => {
    expect(endingAction(readings({ ending: 'corrections-spent', priorFreshSessions: 1 }))).toBe('needs-a-person');
  });

  it('starts one fresh session the first time a slice reaches turn-limit', () => {
    expect(endingAction(readings({ ending: 'turn-limit' }))).toBe('start-fresh');
  });

  it('asks a person on a second turn-limit ending for the same slice', () => {
    expect(endingAction(readings({ ending: 'turn-limit', priorFreshSessions: 1 }))).toBe('needs-a-person');
  });

  it('asks a person after corrections-spent then holding-work — the count is shared across endings, not kept per-ending', () => {
    // CATCHES A PER-ENDING COUNTER: a rule that gave corrections-spent and
    // holding-work separate allowances would answer start-fresh here, having
    // never seen a second holding-work ending for this slice.
    expect(endingAction(readings({ ending: 'holding-work', branch: 'infra/prior', priorFreshSessions: 1 }))).toBe('needs-a-person');
  });

  const NEEDS_PERSON_OUTRIGHT = ['blocked', 'spend-limit', 'unstarted', 'run-limit', 'checks-unanswered', 'permission-denied'];

  it('leaves every ending but nothing-done, corrections-spent, turn-limit, holding-work, bound, unreadable, quiet and the six outright needs-a-person reasons alone', () => {
    const handled = new Set([
      'nothing-done',
      'corrections-spent',
      'turn-limit',
      'holding-work',
      'bound',
      'unreadable',
      'quiet',
      ...NEEDS_PERSON_OUTRIGHT,
    ]);
    for (const ending of EndingReasonSchema.options.filter((r) => !handled.has(r))) {
      expect(endingAction(readings({ ending }))).toBe('leave');
    }
  });

  for (const reason of ['bound', 'unreadable', 'quiet'] as const) {
    describe(`${reason}`, () => {
      it(`releases the claim on a first ${reason} ending whose branch holds nothing beyond its claim`, () => {
        expect(endingAction(readings({ ending: reason }))).toBe('release-claim');
      });

      it(`starts a fresh session on a first ${reason} ending whose branch holds a commit beyond its claim`, () => {
        expect(endingAction(readings({ ending: reason, commitBeyondClaim: 'yes' }))).toBe('start-fresh');
      });

      it(`starts a fresh session on a first ${reason} ending whose branch holds an open PR`, () => {
        expect(endingAction(readings({ ending: reason, prOpen: true }))).toBe('start-fresh');
      });

      it(`starts a fresh session on a first ${reason} ending whose branch holds a dirty tree and no commit — a row that reads only commitBeyondClaim/prOpen wrongly releases here`, () => {
        expect(endingAction(readings({ ending: reason, commitBeyondClaim: 'no', prOpen: false, dirtyTree: 'yes' }))).toBe('start-fresh');
      });

      it(`takes the protective arm on an unanswerable reading rather than releasing — absent is not false`, () => {
        expect(endingAction(readings({ ending: reason, commitBeyondClaim: 'unanswerable' }))).toBe('start-fresh');
        expect(endingAction(readings({ ending: reason, prOpen: 'unanswerable' }))).toBe('start-fresh');
        expect(endingAction(readings({ ending: reason, dirtyTree: 'unanswerable' }))).toBe('start-fresh');
      });

      it(`asks a person on a second ${reason} ending for the same slice`, () => {
        expect(endingAction(readings({ ending: reason, commitBeyondClaim: 'yes', priorFreshSessions: 1 }))).toBe('needs-a-person');
      });

      it(`leaves a ${reason} ending whose branch's PR merged — no fresh session, no marker, no release`, () => {
        expect(endingAction(readings({ ending: reason, commitBeyondClaim: 'yes', prMerged: 'merged' }))).toBe('leave');
        expect(endingAction(readings({ ending: reason, commitBeyondClaim: 'yes', priorFreshSessions: 1, prMerged: 'merged' }))).toBe('leave');
        expect(endingAction(readings({ ending: reason, prMerged: 'merged' }))).toBe('leave');
      });

      it(`reads an unanswerable merge as not merged on a ${reason} ending`, () => {
        expect(endingAction(readings({ ending: reason, commitBeyondClaim: 'yes', prMerged: 'unanswerable' }))).toBe('start-fresh');
      });

      it(`leaves a ${reason} desk that carries a PLOT-BLOCKED marker — no fresh session answers the person's question, no release`, () => {
        expect(endingAction(readings({ ending: reason, commitBeyondClaim: 'yes', blockedMarker: true }))).toBe('leave');
        expect(endingAction(readings({ ending: reason, blockedMarker: true }))).toBe('leave');
        expect(endingAction(readings({ ending: reason, commitBeyondClaim: 'yes', priorFreshSessions: 1, blockedMarker: true }))).toBe('leave');
      });
    });
  }

  it('reads one fresh-session count for bound and the three other fresh-session endings alike — no allowance per ending', () => {
    for (const ending of ['bound', 'corrections-spent', 'turn-limit', 'holding-work'] as const) {
      expect(endingAction(readings({ ending, commitBeyondClaim: 'yes', priorFreshSessions: 0 })), ending).toBe('start-fresh');
      expect(endingAction(readings({ ending, commitBeyondClaim: 'yes', priorFreshSessions: 1 })), ending).toBe('needs-a-person');
    }
  });

  it('asks a person outright for blocked, spend-limit, unstarted, run-limit and checks-unanswered, with no fresh session first', () => {
    for (const ending of NEEDS_PERSON_OUTRIGHT) {
      expect(endingAction(readings({ ending: ending as EndingReason }))).toBe('needs-a-person');
      // NO priorFreshSessions BRANCH: a slice's first time at one of these five
      // still goes straight to a person, unlike corrections-spent/turn-limit/holding-work.
      expect(endingAction(readings({ ending: ending as EndingReason, priorFreshSessions: 0 }))).toBe('needs-a-person');
    }
  });

  it('leaves an outright needs-a-person ending alone once its PR merged — nobody sees a merged row, and a marker would refuse the reap', () => {
    for (const ending of NEEDS_PERSON_OUTRIGHT) {
      expect(endingAction(readings({ ending: ending as EndingReason, prMerged: 'merged' }))).toBe('leave');
    }
  });

  it('still asks a person where the host could not say whether the PR merged — absent is not false', () => {
    for (const ending of NEEDS_PERSON_OUTRIGHT) {
      expect(endingAction(readings({ ending: ending as EndingReason, prMerged: 'unanswerable' }))).toBe('needs-a-person');
    }
  });

  it('leaves an ending a person was already asked about — the answer removes the marker, not the ending', () => {
    for (const ending of [...NEEDS_PERSON_OUTRIGHT, 'corrections-spent', 'turn-limit', 'holding-work', 'bound', 'unreadable', 'quiet']) {
      const asked = readings({ ending: ending as EndingReason, commitBeyondClaim: 'yes', priorFreshSessions: 1, endingAsked: true });
      expect(endingAction(asked)).toBe('leave');
      expect(endingAction({ ...asked, endingAsked: false })).toBe('needs-a-person');
    }
  });

  it('an asked ending never stops a release or a first fresh session — the reading only answers for a person', () => {
    expect(endingAction(readings({ endingAsked: true }))).toBe('release-claim');
    expect(endingAction(readings({ ending: 'corrections-spent', endingAsked: true }))).toBe('start-fresh');
  });

  it('leaves a nothing-done ending with a commit beyond the claim alone', () => {
    expect(endingAction(readings({ commitBeyondClaim: 'yes' }))).toBe('leave');
  });

  it('leaves a nothing-done ending with an unanswerable commit read alone — absent is not false', () => {
    expect(endingAction(readings({ commitBeyondClaim: 'unanswerable' }))).toBe('leave');
  });

  it('leaves a nothing-done ending with an open PR alone', () => {
    expect(endingAction(readings({ prOpen: true }))).toBe('leave');
  });

  it('leaves a missing ending alone', () => {
    expect(endingAction(readings({ ending: null }))).toBe('leave');
  });

  it('leaves a stopped ending alone — the person who stopped the worker decides', () => {
    expect(endingAction(readings({ ending: 'stopped', commitBeyondClaim: 'no', prOpen: false }))).toBe('leave');
    expect(endingAction(readings({ ending: 'stopped', commitBeyondClaim: 'yes' }))).toBe('leave');
  });

  it('reads the marker on the bound row only — a marker does not change a corrections-spent or nothing-done answer', () => {
    expect(endingAction(readings({ ending: 'corrections-spent', blockedMarker: true }))).toBe('start-fresh');
    expect(endingAction(readings({ blockedMarker: true }))).toBe('release-claim');
  });

  it('a manifest-named desk answers leave for every ending', () => {
    for (const ending of EndingReasonSchema.options) {
      expect(endingAction(readings({ ending, hasManifest: true, branch: 'infra/prior', refusedAssignment: 'infra/x' }))).toBe('leave');
    }
  });
});

describe('endingAction — a desk edited after its ending', () => {
  const holding = (over: Partial<EndingActionReadings>) =>
    readings({ ending: 'holding-work', branch: 'infra/x', dirtyTree: 'yes', priorFreshSessions: 0, ...over });
  const bound = (over: Partial<EndingActionReadings>) =>
    readings({ ending: 'bound', branch: 'infra/x', commitBeyondClaim: 'yes', dirtyTree: 'yes', priorFreshSessions: 0, ...over });

  it.each([
    ['an after-prompt holding-work', holding],
    ['a bound ending whose branch holds work', bound],
  ])('leaves %s desk edited after its ending, at no prior fresh session', (_name, desk) => {
    expect(endingAction(desk({ editedAfterEnding: true }))).toBe('leave');
  });

  it.each([
    ['an after-prompt holding-work', holding],
    ['a bound ending whose branch holds work', bound],
  ])('leaves %s desk whose edit time could not be read — absent is not false', (_name, desk) => {
    expect(endingAction(desk({ editedAfterEnding: 'unanswerable' }))).toBe('leave');
  });

  it.each([
    ['an after-prompt holding-work', holding],
    ['a bound ending whose branch holds work', bound],
  ])('starts a fresh session for %s desk with no edit after its ending', (_name, desk) => {
    expect(endingAction(desk({ editedAfterEnding: false }))).toBe('start-fresh');
  });

  it('leaves an edited desk at the second-session count rather than asking a person', () => {
    expect(endingAction(holding({ editedAfterEnding: true, priorFreshSessions: 1 }))).toBe('leave');
    expect(endingAction(bound({ editedAfterEnding: true, priorFreshSessions: 1 }))).toBe('leave');
  });

  it('still releases the refused assignment of a take-up holding-work edited after its ending', () => {
    const takeUp = readings({ ending: 'holding-work', branch: 'infra/prior', refusedAssignment: 'infra/x', editedAfterEnding: true });
    expect(endingAction(takeUp)).toBe('release-claim');
  });

  it('keeps leave for a merged, clean holding-work desk and asks a person for its unpushed commit, whatever the edit reading', () => {
    expect(endingAction(holding({ dirtyTree: 'no', prMerged: 'merged', editedAfterEnding: true }))).toBe('leave');
    expect(endingAction(holding({ dirtyTree: 'no', prMerged: 'merged', unpushedCommits: 'some', editedAfterEnding: true }))).toBe('needs-a-person');
  });

  it('still releases a bound desk whose branch holds nothing only when no edit came after the ending', () => {
    const empty = { commitBeyondClaim: 'no' as const, prOpen: false, dirtyTree: 'no' as const };
    expect(endingAction(bound({ ...empty, editedAfterEnding: false }))).toBe('release-claim');
    expect(endingAction(bound({ ...empty, editedAfterEnding: true }))).toBe('leave');
  });
});

describe('needsPersonMarker', () => {
  it('names a broken invocation and a prompt or command fix for unstarted', () => {
    const text = needsPersonMarker('unstarted', 'infra/x', 'exit 1: Session ID is already in use');
    expect(text).toContain('infra/x');
    expect(text).toContain('never ran a slice');
    expect(text).toContain('fix the prompt or command');
    expect(text).toContain('exit 1: Session ID is already in use');
  });

  it('names refused tool calls and the permissions for permission-denied, never "every write"', () => {
    const text = needsPersonMarker('permission-denied', 'infra/x', 'tool calls were refused');
    expect(text).toContain('was refused tool calls it tried');
    expect(text).toContain("fix the worker command's permissions");
    expect(text).not.toMatch(/every write/);
  });

  it('names a spent spend-limit and asks whether to continue', () => {
    const text = needsPersonMarker('spend-limit', 'infra/x', 'Agent max spend reached: $12.00');
    expect(text).toContain('spend limit');
    expect(text).toContain('$12.00');
    expect(text).toContain('raise the spend limit');
  });

  it('names a spent run-limit and asks whether to continue', () => {
    const text = needsPersonMarker('run-limit', 'infra/x', 'Slice max runs reached: 5');
    expect(text).toContain('run limit');
    expect(text).toContain('5');
    expect(text).toContain('used every run');
  });

  it('names a no-answer checks-unanswered as an unwatched build', () => {
    const text = needsPersonMarker('checks-unanswered', 'infra/x', 'no-answer: Checks wait expired after 1800s');
    expect(text).toContain('No build ever answered');
    expect(text).toContain('nothing from the build connector');
    expect(text).not.toContain('remote tip moved');
  });

  it('names a no-answer with mergeable=unknown the same as no mergeability at all', () => {
    const text = needsPersonMarker('checks-unanswered', 'infra/x', 'no-answer: mergeable=unknown');
    expect(text).toContain('No build ever answered');
    expect(text).toContain('nothing from the build connector');
    expect(text).not.toContain('starts no build for a PR that cannot merge');
  });

  it('names a no-answer with mergeable=conflicting as the cause, not a silent build connector', () => {
    const text = needsPersonMarker('checks-unanswered', 'infra/x', 'no-answer: mergeable=conflicting');
    expect(text).toContain('No build ever answered');
    expect(text).toContain('mergeable=conflicting');
    expect(text).toContain('the host starts no build for a PR that cannot merge');
    expect(text).toContain('merge the default branch into `infra/x`');
    expect(text).not.toContain('nothing from the build connector');
  });

  it('names a tip-moved checks-unanswered as another commit shadowing this one', () => {
    const text = needsPersonMarker('checks-unanswered', 'infra/x', 'tip-moved: remote tip is 0e64fafd, agent pushed f743e573');
    expect(text).toContain('remote tip moved');
    expect(text).toContain('0e64fafd');
    expect(text).not.toContain('nothing from the build connector');
  });

  it('names a timed-out checks-unanswered as a build that hit its own cap, not a silent connector', () => {
    const text = needsPersonMarker('checks-unanswered', 'infra/x', 'timed-out: the run for the pushed commit hit its own timeout-minutes');
    expect(text).toContain('hit its own timeout-minutes');
    expect(text).toContain('re-run the build');
    expect(text).not.toContain('nothing from the build connector');
  });

  it('names a blocked worker and asks how it should proceed, without claiming the agent always self-reported', () => {
    const text = needsPersonMarker('blocked', 'infra/x', 'the agent asked whether to drop the migration');
    expect(text).toContain('stopped and cannot proceed on its own');
    expect(text).toContain('whether to drop the migration');
    expect(text).toContain('how it should proceed');
  });

  it('a blocked worker\'s marker also covers dropped background work, not only a self-report — finding 4 of #1843', () => {
    const text = needsPersonMarker('blocked', 'infra/x', 'the turn ended with its background work dropped, twice');
    expect(text).not.toContain('reported it could not proceed');
    expect(text).toContain('background work was dropped twice');
  });

  it('gives every reason meaningfully distinct wording — no two share a sentence', () => {
    const reasons: EndingReason[] = ['unstarted', 'spend-limit', 'run-limit', 'checks-unanswered', 'blocked'];
    const texts = reasons.map((reason) => needsPersonMarker(reason, 'infra/x', 'the same detail'));
    expect(new Set(texts).size).toBe(texts.length);
  });

  it('composes non-empty text naming the branch for every reason in NEEDS_PERSON_ENDINGS', () => {
    expect(NEEDS_PERSON_ENDINGS.size).toBe(6);
    for (const reason of NEEDS_PERSON_ENDINGS) {
      const text = needsPersonMarker(reason, 'infra/x', 'd');
      expect(text).toContain('infra/x');
      expect(text).toContain('Decide');
    }
  });

  it('composes the second-fresh-session question for corrections-spent, turn-limit, holding-work, bound, unreadable and quiet', () => {
    for (const reason of ['corrections-spent', 'turn-limit', 'holding-work', 'bound', 'unreadable', 'quiet'] as const) {
      const text = needsPersonMarker(reason, 'infra/x', 'ignored');
      expect(text).toBe(secondFreshSessionMarker(reason, 'infra/x'));
      expect(text).toContain('already had its one fresh session');
      expect(text).toContain(`(${reason})`);
    }
  });

  it('composes for every ending endingAction can answer needs-a-person for', () => {
    for (const ending of EndingReasonSchema.options) {
      const asks = [0, 1].some(
        (priorFreshSessions) => endingAction(readings({ ending, commitBeyondClaim: 'yes', priorFreshSessions })) === 'needs-a-person',
      );
      if (asks) expect(() => needsPersonMarker(ending, 'infra/x', ''), ending).not.toThrow();
    }
  });

  it('refuses to compose for an ending outside its twelve', () => {
    expect(() => needsPersonMarker('nothing-done', 'infra/x', '')).toThrow();
  });

  it('says no detail was recorded when the ending carried none, for every reason that can fall back', () => {
    for (const ending of ['unstarted', 'spend-limit', 'run-limit', 'blocked'] as const) {
      expect(needsPersonMarker(ending, 'infra/x', '')).toContain('no detail was recorded');
    }
    expect(needsPersonMarker('checks-unanswered', 'infra/x', '')).toContain('no detail was recorded');
  });
});

describe('holdingWorkAnswer', () => {
  it('names the branch and every held file', () => {
    const answer = holdingWorkAnswer('infra/prior', ['a.ts', 'b/c.ts']);
    expect(answer).toContain('`infra/prior`');
    expect(answer).toContain('- a.ts');
    expect(answer).toContain('- b/c.ts');
  });

  it('says the files could not be listed rather than giving an empty list — absent is not false', () => {
    const answer = holdingWorkAnswer('infra/prior', null);
    expect(answer).toContain('could not be listed');
    expect(answer).not.toContain('- ');
  });

  it('says so when the ending reported held work but no file was listed', () => {
    const answer = holdingWorkAnswer('infra/prior', []);
    expect(answer).toContain('No file was listed as held');
  });
});

describe('boundAnswer', () => {
  it('names the branch, the time-out, and every held file', () => {
    const answer = boundAnswer('infra/prior', ['a.ts', 'b/c.ts']);
    expect(answer).toContain('`infra/prior`');
    expect(answer).toContain('ended mid-session');
    expect(answer).toContain('- a.ts');
    expect(answer).toContain('- b/c.ts');
  });

  it('says the files could not be listed rather than giving an empty list — absent is not false', () => {
    const answer = boundAnswer('infra/prior', null);
    expect(answer).toContain('could not be listed');
    expect(answer).not.toContain('- ');
  });

  it('says so when no file was listed as held', () => {
    const answer = boundAnswer('infra/prior', []);
    expect(answer).toContain('No file was listed as held');
  });
});

describe('endingAsksFreshStart', () => {
  const ended = (reason: string, branch = 'infra/x', refusedAssignment = ''): EndingReading => ({
    read: 'ended',
    ending: { reason, actor: 'agent', branch, detail: '', refusedAssignment } as never,
  });

  it('answers true for exactly the endings endingAction starts a first fresh session for, outside bound/unreadable/quiet', () => {
    // bound, unreadable and quiet are excluded here because their start-fresh
    // answer is conditional on readings this function never sees
    // (commitBeyondClaim, prOpen, dirtyTree) — see the dedicated assertions below.
    for (const reason of EndingReasonSchema.options.filter((r) => !BOUND_ENDINGS.has(r))) {
      const expected = endingAction(readings({ ending: reason })) === 'start-fresh';
      expect(endingAsksFreshStart(ended(reason), 'infra/x'), reason).toBe(expected);
    }
  });

  it('answers true for an after-prompt holding-work, turn-limit and corrections-spent', () => {
    for (const reason of ['holding-work', 'turn-limit', 'corrections-spent']) {
      expect(endingAsksFreshStart(ended(reason), 'infra/x'), reason).toBe(true);
    }
  });

  it('answers true for bound, unreadable and quiet on the ending\'s own branch and false for another branch', () => {
    for (const reason of ['bound', 'unreadable', 'quiet']) {
      expect(endingAsksFreshStart(ended(reason, 'infra/x'), 'infra/x'), reason).toBe(true);
      expect(endingAsksFreshStart(ended(reason, 'infra/other'), 'infra/x'), reason).toBe(false);
    }
  });

  it('answers true for a holding-work whose refused assignment is its own branch', () => {
    expect(endingAsksFreshStart(ended('holding-work', 'infra/x', 'infra/x'), 'infra/x')).toBe(true);
  });

  it('answers false for a take-up holding-work', () => {
    expect(endingAsksFreshStart(ended('holding-work', 'infra/x', 'infra/other'), 'infra/x')).toBe(false);
  });

  it('answers false for an ending written for another branch', () => {
    expect(endingAsksFreshStart(ended('holding-work', 'infra/other'), 'infra/x')).toBe(false);
  });

  it('answers false for an absent or unreadable ending', () => {
    expect(endingAsksFreshStart({ read: 'absent' }, 'infra/x')).toBe(false);
    expect(endingAsksFreshStart({ read: 'unreadable', why: 'not JSON' }, 'infra/x')).toBe(false);
  });
});

describe('isBoundEnding', () => {
  it('answers true for bound, unreadable and quiet only, and false for null', () => {
    const bound = EndingReasonSchema.options.filter((r) => isBoundEnding(r));
    expect(bound).toEqual(['bound', 'quiet', 'unreadable']);
    expect(isBoundEnding(null)).toBe(false);
  });
});

describe('killedWorkerEnding', () => {
  const desk = (over: Partial<KilledWorkerReadings> = {}): KilledWorkerReadings => ({
    ending: { read: 'absent' },
    exit: '143',
    loopAlive: false,
    branch: 'infra/x',
    ...over,
  });

  it('writes an unreadable ending as the supervisor for a non-zero exit with no ending and no live loop', () => {
    expect(killedWorkerEnding(desk())).toEqual({
      reason: 'unreadable',
      actor: 'supervisor',
      branch: 'infra/x',
      detail: 'the worker exited 143 and wrote no ending',
      refusedAssignment: '',
      resumeId: '',
    });
    expect(killedWorkerEnding(desk({ exit: '137\n' }))?.detail).toBe('the worker exited 137 and wrote no ending');
  });

  it('writes nothing for a desk no worker ran — a desk cut by hand has no exit record', () => {
    expect(killedWorkerEnding(desk({ exit: null }))).toBeNull();
  });

  it('writes nothing for a worker that exited 0, or an exit record that holds no code', () => {
    for (const exit of ['0', '', 'x', '-1', '1.5']) expect(killedWorkerEnding(desk({ exit })), exit).toBeNull();
  });

  it('writes nothing while a loop is alive on the desk', () => {
    expect(killedWorkerEnding(desk({ loopAlive: true }))).toBeNull();
  });

  it('writes nothing over an ending that exists — a person\'s stopped ending among them — or one that does not parse', () => {
    const stopped: EndingReading = {
      read: 'ended',
      ending: { reason: 'stopped', actor: 'operator', branch: 'infra/x', detail: '', refusedAssignment: '', resumeId: '' },
    };
    expect(killedWorkerEnding(desk({ ending: stopped }))).toBeNull();
    expect(killedWorkerEnding(desk({ ending: { read: 'unreadable', why: 'not JSON' } }))).toBeNull();
  });

  it('writes nothing for a detached desk, which names no branch to start', () => {
    expect(killedWorkerEnding(desk({ branch: '' }))).toBeNull();
  });

  describe('a dead desk the fleet launched — exit 0, or no exit record', () => {
    const composing: DeadDeskReadings = {
      launchPid: '4242\n',
      dead: { dead: true },
      commitBeyondClaim: 'yes',
      pr: 'none',
    };
    const dead = (over: Partial<DeadDeskReadings> = {}, rest: Partial<KilledWorkerReadings> = {}) =>
      desk({ exit: '0', deadDesk: { ...composing, ...over }, ...rest });

    it('writes an unreadable supervisor ending naming what was read, for an exit of 0', () => {
      expect(killedWorkerEnding(dead())).toEqual({
        reason: 'unreadable',
        actor: 'supervisor',
        branch: 'infra/x',
        detail: 'the worker exited 0 and wrote no ending; its branch holds work and no pull request',
        refusedAssignment: '',
        resumeId: '',
      });
    });

    it('writes the no-record wording where there is no exit record, and prints no exit code', () => {
      const ending = killedWorkerEnding(dead({}, { exit: null }));
      expect(ending?.detail).toBe('the worker left no exit record and no ending; its branch holds work and no pull request');
    });

    it('writes nothing with every other reading set to compose and no launch record', () => {
      expect(killedWorkerEnding(dead({ launchPid: null }))).toBeNull();
      for (const launchPid of ['', 'abc', '0', '-3', '1.5']) expect(killedWorkerEnding(dead({ launchPid })), launchPid).toBeNull();
    });

    it('writes nothing when any one reading does not hold', () => {
      const flips: Partial<DeadDeskReadings>[] = [
        { dead: { dead: false, why: 'live' } },
        { dead: { dead: false, why: 'waiting' } },
        { dead: { dead: false, why: 'elsewhere' } },
        { dead: { dead: false, why: 'unread' } },
        { commitBeyondClaim: 'no' },
        { commitBeyondClaim: 'unanswerable' },
        { pr: 'some' },
        { pr: 'unanswerable' },
      ];
      for (const flip of flips) expect(killedWorkerEnding(dead(flip)), JSON.stringify(flip)).toBeNull();
      expect(killedWorkerEnding(dead({}, { loopAlive: true }))).toBeNull();
      expect(killedWorkerEnding(dead({}, { branch: '' }))).toBeNull();
    });

    it('writes nothing without dead-desk readings, and for an exit record that holds no code', () => {
      expect(killedWorkerEnding(desk({ exit: '0' }))).toBeNull();
      for (const exit of ['', 'x']) expect(killedWorkerEnding(dead({}, { exit })), exit).toBeNull();
    });

    it("never overwrites a person's stopped ending or an unparseable one", () => {
      const stopped: EndingReading = {
        read: 'ended',
        ending: { reason: 'stopped', actor: 'operator', branch: 'infra/x', detail: '', refusedAssignment: '', resumeId: '' },
      };
      expect(killedWorkerEnding(dead({}, { ending: stopped }))).toBeNull();
      expect(killedWorkerEnding(dead({}, { ending: { read: 'unreadable', why: 'not JSON' } }))).toBeNull();
    });
  });
});

describe('claimOnlyOnLocalEvidence', () => {
  const unaskedHost = (over: Partial<EndingActionReadings> = {}) => readings({ prOpen: 'unanswerable', ...over });

  it('holds for a nothing-done desk with no commit beyond its claim and an unanswered PR reading', () => {
    expect(claimOnlyOnLocalEvidence(unaskedHost())).toBe(true);
  });

  it('does not hold when the host answered, whatever it said', () => {
    expect(claimOnlyOnLocalEvidence(readings({ prOpen: false }))).toBe(false);
    expect(claimOnlyOnLocalEvidence(readings({ prOpen: true }))).toBe(false);
  });

  it('does not hold with a commit beyond the claim, or when that reading failed', () => {
    expect(claimOnlyOnLocalEvidence(unaskedHost({ commitBeyondClaim: 'yes' }))).toBe(false);
    expect(claimOnlyOnLocalEvidence(unaskedHost({ commitBeyondClaim: 'unanswerable' }))).toBe(false);
  });

  it('does not hold for a manifest-named desk or another ending, permission-denied included', () => {
    expect(claimOnlyOnLocalEvidence(unaskedHost({ hasManifest: true }))).toBe(false);
    expect(claimOnlyOnLocalEvidence(unaskedHost({ ending: 'permission-denied' }))).toBe(false);
    expect(claimOnlyOnLocalEvidence(unaskedHost({ ending: 'bound' }))).toBe(false);
  });

  it('leaves endingAction itself answering leave for the unanswered reading', () => {
    expect(endingAction(unaskedHost())).toBe('leave');
  });
});

describe('boundWorkDecides', () => {
  const works = [
    { commitBeyondClaim: 'no', prOpen: false, dirtyTree: 'no' },
    { commitBeyondClaim: 'yes', prOpen: true, dirtyTree: 'yes' },
    { commitBeyondClaim: 'unanswerable', prOpen: 'unanswerable', dirtyTree: 'unanswerable' },
  ] as const;
  const gates = [
    { ending: 'unreadable', freeWait: false, prMerged: 'not-merged', blockedMarker: false },
    { ending: 'unreadable', freeWait: false, prMerged: 'merged', blockedMarker: false },
    { ending: 'bound', freeWait: true, prMerged: 'not-merged', blockedMarker: false },
    { ending: 'quiet', freeWait: 'unanswerable', prMerged: 'unanswerable', blockedMarker: false },
    { ending: 'bound', freeWait: false, prMerged: 'unanswerable', blockedMarker: true },
    { ending: 'turn-limit', freeWait: false, prMerged: 'not-merged', blockedMarker: false },
  ] as const;

  it('answers false wherever the work readings cannot change a bound or fresh-session verdict', () => {
    for (const gate of gates) {
      for (const priorFreshSessions of [0, 1]) {
        const verdicts = new Set(works.map((work) => endingAction(readings({ ...gate, ...work, priorFreshSessions }))));
        if (!boundWorkDecides(gate)) expect(verdicts.size, JSON.stringify(gate)).toBe(1);
      }
    }
  });

  it('answers false for a bound ending whose PR merged, so no open-PR read is spent on it', () => {
    expect(boundWorkDecides({ ending: 'unreadable', freeWait: false, prMerged: 'merged', blockedMarker: false })).toBe(false);
  });

  it('answers false for a free wait and for a marked desk', () => {
    expect(boundWorkDecides({ ending: 'bound', freeWait: true, prMerged: 'not-merged', blockedMarker: false })).toBe(false);
    expect(boundWorkDecides({ ending: 'bound', freeWait: 'unanswerable', prMerged: 'not-merged', blockedMarker: false })).toBe(false);
    expect(boundWorkDecides({ ending: 'bound', freeWait: false, prMerged: 'not-merged', blockedMarker: true })).toBe(false);
  });

  it('answers true for an unmerged, unmarked bound ending, and for one the host could not answer', () => {
    expect(boundWorkDecides({ ending: 'unreadable', freeWait: false, prMerged: 'not-merged', blockedMarker: false })).toBe(true);
    expect(boundWorkDecides({ ending: 'quiet', freeWait: false, prMerged: 'unanswerable', blockedMarker: false })).toBe(true);
  });

  it('answers false for every ending outside the bound set', () => {
    expect(boundWorkDecides({ ending: 'nothing-done', freeWait: false, prMerged: 'not-merged', blockedMarker: false })).toBe(false);
    expect(boundWorkDecides({ ending: null, freeWait: false, prMerged: 'not-merged', blockedMarker: false })).toBe(false);
  });
});
