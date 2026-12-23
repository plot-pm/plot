import { describe, expect, it } from 'vitest';
import {
  MARKER_ONLY_NOTICE,
  isSlicePrRefusal,
  PR_ANSWER_MAX,
  openSlicePr,
  type SlicePrReadings,
} from '../src/rules/slice-pr.ts';

const readings = (over: Partial<SlicePrReadings> = {}): SlicePrReadings => ({
  branch: 'feature/a-pr-is-opened-by-a-controller',
  base: 'main',
  planSlug: 'the-master-agent-uses-the-controllers',
  planFile: 'docs/plans/2026-09-08-the-master-agent-uses-the-controllers.md',
  planTitle: 'The master agent uses the controllers',
  sliceName: "A slice's PR is opened by the fleet, not by hand",
  briefFile: '.plot/briefs/a-pr-is-opened-by-a-controller.md',
  prs: [],
  commits: 3,
  carriedWork: true,
  ...over,
});

describe('openSlicePr', () => {
  it('takes its title from the plan title and the wave the plan names the branch under', () => {
    const result = openSlicePr(readings(), { draft: false });

    expect(result.outcome).toBe('decided');
    if (isSlicePrRefusal(result)) return;
    expect(result.title).toBe("The master agent uses the controllers: A slice's PR is opened by the fleet, not by hand");
    expect(result.head).toBe('feature/a-pr-is-opened-by-a-controller');
    expect(result.base).toBe('main');
    expect(result.draft).toBe(false);
  });

  describe('the title', () => {
    const title = (over: Partial<SlicePrReadings>): string => {
      const result = openSlicePr(readings(over), { draft: false });
      if (isSlicePrRefusal(result)) throw new Error('expected a decision');
      return result.title;
    };

    it('names the plan before a numbered wave heading, which names no change', () => {
      // Sprint `triggers-and-connectors`, 2026-11-11 to 2026-11-14: five PRs of
      // two plans opened as `Wave 1` — #3395, #3396 and #3399 of one, #3397 and
      // #3398 of the other.
      expect(
        title({ planTitle: 'Triggers replace the tick', sliceName: 'Wave 1' }),
      ).toBe('Triggers replace the tick: Wave 1');
    });

    it('takes the wave heading alone where the plan has no title', () => {
      expect(title({ planTitle: '', sliceName: 'Wave 1' })).toBe('Wave 1');
    });

    it('takes the wave heading alone where it repeats the plan title', () => {
      expect(title({ planTitle: 'Loose ends', sliceName: 'Loose ends' })).toBe('Loose ends');
    });

    it('trims the surrounding whitespace of both parts', () => {
      expect(title({ planTitle: '  Triggers replace the tick \n', sliceName: ' Tick ' })).toBe(
        'Triggers replace the tick: Tick',
      );
    });

    it('is the same answer for the same readings', () => {
      expect(title({})).toBe(title({}));
    });
  });

  it('opens as a draft where the caller asked for one', () => {
    const result = openSlicePr(readings(), { draft: true });

    if (isSlicePrRefusal(result)) throw new Error('expected a decision');
    expect(result.draft).toBe(true);
  });

  it('states the plan and the brief in the body', () => {
    const result = openSlicePr(readings(), { draft: false });

    if (isSlicePrRefusal(result)) throw new Error('expected a decision');
    expect(result.body).toContain('the-master-agent-uses-the-controllers');
    expect(result.body).toContain('docs/plans/2026-09-08-the-master-agent-uses-the-controllers.md');
    expect(result.body).toContain(".plot/briefs/a-pr-is-opened-by-a-controller.md");
    expect(result.body).toContain("A slice's PR is opened by the fleet, not by hand");
  });

  it('names the plan and the brief by owner/repo:path where the plan lives in a planning repository', () => {
    const result = openSlicePr(readings({ planRepo: 'acme/plans' }), { draft: false });

    if (isSlicePrRefusal(result)) throw new Error('expected a decision');
    expect(result.body).toContain('`acme/plans:docs/plans/2026-09-08-the-master-agent-uses-the-controllers.md`');
    expect(result.body).toContain('Brief: `acme/plans:.plot/briefs/a-pr-is-opened-by-a-controller.md`');
  });

  it('names the plan by its bare path where no planning repository is given', () => {
    const result = openSlicePr(readings({ planRepo: '' }), { draft: false });

    if (isSlicePrRefusal(result)) throw new Error('expected a decision');
    expect(result.body).toBe((openSlicePr(readings(), { draft: false }) as { body: string }).body);
    expect(result.body).not.toContain('acme/plans:');
  });

  it('omits the brief line where the slice has none', () => {
    const result = openSlicePr(readings({ briefFile: '' }), { draft: false });

    if (isSlicePrRefusal(result)) throw new Error('expected a decision');
    expect(result.body).not.toContain('Brief:');
    expect(result.body).toContain('the-master-agent-uses-the-controllers');
  });

  describe('the work the branch carries', () => {
    it('says nothing where the branch carries work', () => {
      const result = openSlicePr(readings({ carriedWork: true }), { draft: false });

      if (isSlicePrRefusal(result)) throw new Error('expected a decision');
      expect(result.notice).toBe('carries-work');
      expect(result.body).not.toContain(MARKER_ONLY_NOTICE);
    });

    it('names a branch carrying nothing but a marker, and opens anyway', () => {
      const result = openSlicePr(readings({ carriedWork: false }), { draft: false });

      expect(result.outcome).toBe('decided');
      if (isSlicePrRefusal(result)) return;
      expect(result.notice).toBe('marker-only');
      expect(result.body).toContain(MARKER_ONLY_NOTICE);
    });

    it('claims nothing where the diff could not be read', () => {
      const result = openSlicePr(readings({ carriedWork: 'unknown' }), { draft: false });

      if (isSlicePrRefusal(result)) throw new Error('expected a decision');
      expect(result.notice).toBe('unknown');
      expect(result.body).not.toContain(MARKER_ONLY_NOTICE);
    });
  });

  describe('the four refusals', () => {
    it('refuses a branch no plan names', () => {
      const result = openSlicePr(readings({ planSlug: '', planFile: '' }), { draft: false });

      if (!isSlicePrRefusal(result)) throw new Error('expected a refusal');
      expect(result.reason).toBe('plan-unknown');
      expect(result.detail).toContain('feature/a-pr-is-opened-by-a-controller');
    });

    it('refuses a plan that names the branch but no wave', () => {
      const result = openSlicePr(readings({ planFile: '' }), { draft: false });

      if (!isSlicePrRefusal(result)) throw new Error('expected a refusal');
      expect(result.reason).toBe('plan-unknown');
    });

    it('refuses a branch listed under no wave heading', () => {
      const result = openSlicePr(readings({ sliceName: '' }), { draft: false });

      if (!isSlicePrRefusal(result)) throw new Error('expected a refusal');
      expect(result.reason).toBe('slice-unnamed');
      expect(result.detail).toContain('the-master-agent-uses-the-controllers');
    });

    it('refuses a branch a PR already carries, naming it', () => {
      const result = openSlicePr(
        readings({ prs: [{ number: 840, state: 'OPEN' }] }),
        { draft: false },
      );

      if (!isSlicePrRefusal(result)) throw new Error('expected a refusal');
      expect(result.reason).toBe('pr-exists');
      expect(result.detail).toContain('#840');
    });

    it('refuses a MERGED row the same way, naming it', () => {
      const result = openSlicePr(
        readings({ prs: [{ number: 12, state: 'MERGED' }] }),
        { draft: false },
      );

      if (!isSlicePrRefusal(result)) throw new Error('expected a refusal');
      expect(result.reason).toBe('pr-exists');
      expect(result.detail).toContain('#12');
    });

    it('refuses a branch holding no commit its base does not', () => {
      const result = openSlicePr(readings({ commits: 0 }), { draft: false });

      if (!isSlicePrRefusal(result)) throw new Error('expected a refusal');
      expect(result.reason).toBe('branch-empty');
      expect(result.detail).toContain('main');
    });

    it('refuses a negative commit count the same way', () => {
      const result = openSlicePr(readings({ commits: -1 }), { draft: false });

      if (!isSlicePrRefusal(result)) throw new Error('expected a refusal');
      expect(result.reason).toBe('branch-empty');
    });

    it('checks the plan before the wave and the PR before the commits', () => {
      const noPlanNoWave = openSlicePr(
        readings({
          planSlug: '',
          sliceName: '',
          prs: [{ number: 12, state: 'OPEN' }],
          commits: 0,
        }),
        { draft: false },
      );
      const prAndEmpty = openSlicePr(
        readings({ prs: [{ number: 12, state: 'OPEN' }], commits: 0 }),
        { draft: false },
      );

      if (!isSlicePrRefusal(noPlanNoWave)) throw new Error('expected a refusal');
      if (!isSlicePrRefusal(prAndEmpty)) throw new Error('expected a refusal');
      expect(noPlanNoWave.reason).toBe('plan-unknown');
      expect(prAndEmpty.reason).toBe('pr-exists');
    });
  });

  describe('a plan-less infra/ branch with a stated reason', () => {
    const planless = (over: Partial<SlicePrReadings> = {}): SlicePrReadings =>
      readings({
        branch: 'infra/raise-the-ci-timeout',
        planSlug: '',
        planFile: '',
        planTitle: '',
        sliceName: '',
        briefFile: '',
        branchPrefixes: ['idea', 'feature', 'bug', 'docs', 'infra'],
        ...over,
      });
    const reason = 'Raise the CI timeout to 30 minutes';

    it('opens with the reason as the title and in the body', () => {
      const result = openSlicePr(planless(), { draft: false, reason });

      if (isSlicePrRefusal(result)) throw new Error(`expected a decision, got ${result.reason}`);
      expect(result.title).toBe(reason);
      expect(result.body).toContain(reason);
      expect(result.body).toContain('infra/raise-the-ci-timeout');
      expect(result.head).toBe('infra/raise-the-ci-timeout');
    });

    it('refuses plan-unknown where no reason is given', () => {
      const result = openSlicePr(planless(), { draft: false });

      if (!isSlicePrRefusal(result)) throw new Error('expected a refusal');
      expect(result.reason).toBe('plan-unknown');
      expect(result.detail).toContain('--reason');
    });

    it('refuses plan-unknown where the reason is blank', () => {
      const result = openSlicePr(planless(), { draft: false, reason: '  \n ' });

      if (!isSlicePrRefusal(result)) throw new Error('expected a refusal');
      expect(result.reason).toBe('plan-unknown');
    });

    it('refuses plan-unknown for a plan-less feature/ branch with a reason', () => {
      const result = openSlicePr(planless({ branch: 'feature/x' }), { draft: false, reason });

      if (!isSlicePrRefusal(result)) throw new Error('expected a refusal');
      expect(result.reason).toBe('plan-unknown');
      expect(result.detail).not.toContain('--reason');
    });

    it('refuses plan-unknown where the configured Branch prefixes hold no infra/', () => {
      const result = openSlicePr(planless({ branchPrefixes: ['idea', 'feature', 'bug', 'docs'] }), { draft: false, reason });

      if (!isSlicePrRefusal(result)) throw new Error('expected a refusal');
      expect(result.reason).toBe('plan-unknown');
    });

    it('refuses plan-unknown where no Branch prefixes were read', () => {
      const result = openSlicePr(planless({ branchPrefixes: undefined }), { draft: false, reason });

      if (!isSlicePrRefusal(result)) throw new Error('expected a refusal');
      expect(result.reason).toBe('plan-unknown');
    });

    it('still refuses pr-exists and branch-empty after the reason is accepted', () => {
      const carried = openSlicePr(planless({ prs: [{ number: 7, state: 'OPEN' }] }), { draft: false, reason });
      const empty = openSlicePr(planless({ commits: 0 }), { draft: false, reason });

      if (!isSlicePrRefusal(carried) || !isSlicePrRefusal(empty)) throw new Error('expected refusals');
      expect(carried.reason).toBe('pr-exists');
      expect(empty.reason).toBe('branch-empty');
    });

    it('takes the first line of a multi-line reason as the title, and names a closed PR and a marker-only branch in the body', () => {
      const result = openSlicePr(planless({ carriedWork: false, prs: [{ number: 1089, state: 'CLOSED' }] }), {
        draft: false,
        reason: `${reason}\nThe nightly run takes 24 minutes.`,
      });

      if (isSlicePrRefusal(result)) throw new Error(`expected a decision, got ${result.reason}`);
      expect(result.title).toBe(reason);
      expect(result.notice).toBe('marker-only');
      expect(result.closedPrs).toEqual([1089]);
      expect(result.body).toContain('#1089');
      expect(result.body).toContain(MARKER_ONLY_NOTICE);
    });

    it('ignores the reason for a branch a plan names', () => {
      const result = openSlicePr(readings({ branch: 'infra/x', branchPrefixes: ['infra'] }), { draft: false, reason });

      if (isSlicePrRefusal(result)) throw new Error('expected a decision');
      expect(result.title).toBe("The master agent uses the controllers: A slice's PR is opened by the fleet, not by hand");
      expect(result.body).not.toContain(reason);
    });
  });

  describe('which PR row carries the branch', () => {
    // #1093, measured 2026-09-30 on `bug/a-state-sweep-is-one-request`: PR
    // #1089 was opened, closed 38 s later, and the branch force-pushed, so
    // GitHub refuses to reopen it. A closed PR delivered nothing, so it carries
    // no branch — and the state was in the row the whole time.

    it('opens where the only row is CLOSED, and names it', () => {
      const result = openSlicePr(
        readings({ prs: [{ number: 1089, state: 'CLOSED' }] }),
        { draft: false },
      );

      expect(result.outcome).toBe('decided');
      if (isSlicePrRefusal(result)) throw new Error('expected a decision');
      expect(result.closedPrs).toEqual([1089]);
      expect(result.body).toContain('#1089');
      expect(result.body).toContain('closed unmerged');
    });

    it('names every closed row, in the order the host gave them', () => {
      const result = openSlicePr(
        readings({
          prs: [
            { number: 1089, state: 'CLOSED' },
            { number: 1104, state: 'CLOSED' },
          ],
        }),
        { draft: false },
      );

      if (isSlicePrRefusal(result)) throw new Error('expected a decision');
      expect(result.closedPrs).toEqual([1089, 1104]);
      expect(result.body).toContain('#1089');
      expect(result.body).toContain('#1104');
    });

    it('carries no closed numbers where no row is closed', () => {
      const result = openSlicePr(readings(), { draft: false });

      if (isSlicePrRefusal(result)) throw new Error('expected a decision');
      expect(result.closedPrs).toEqual([]);
    });

    it('leaves the body byte-identical where no row is closed', () => {
      // THE ORDINARY CASE IS UNCHANGED. A closed row is rare; every other PR
      // this estate opens must read exactly as it did.
      const withNoRows = openSlicePr(readings(), { draft: false });
      const withAClosedRowRemoved = openSlicePr(readings({ prs: [] }), { draft: false });

      if (isSlicePrRefusal(withNoRows)) throw new Error('expected a decision');
      if (isSlicePrRefusal(withAClosedRowRemoved)) throw new Error('expected a decision');
      expect(withNoRows.body).toBe(withAClosedRowRemoved.body);
      expect(withNoRows.body).not.toContain('closed unmerged');
    });

    it('refuses an OPEN row whatever its position, so position cannot decide', () => {
      // POSITION DOES NOT MATTER, STATE DOES. The script kept the FIRST
      // matching row, so `[CLOSED, OPEN]` and `[OPEN, CLOSED]` gave different
      // answers for one branch depending on how the host ordered its rows.
      const closedFirst = openSlicePr(
        readings({
          prs: [
            { number: 1089, state: 'CLOSED' },
            { number: 1102, state: 'OPEN' },
          ],
        }),
        { draft: false },
      );
      const openFirst = openSlicePr(
        readings({
          prs: [
            { number: 1102, state: 'OPEN' },
            { number: 1089, state: 'CLOSED' },
          ],
        }),
        { draft: false },
      );

      if (!isSlicePrRefusal(closedFirst)) throw new Error('expected a refusal');
      if (!isSlicePrRefusal(openFirst)) throw new Error('expected a refusal');
      expect(closedFirst.reason).toBe('pr-exists');
      expect(openFirst.reason).toBe('pr-exists');
      expect(closedFirst.detail).toContain('#1102');
      expect(openFirst.detail).toContain('#1102');
    });

    it('refuses a MERGED row sitting behind a CLOSED one, naming the merged number', () => {
      // A fix that searches only for `OPEN` opens a duplicate PR here.
      const result = openSlicePr(
        readings({
          prs: [
            { number: 1089, state: 'CLOSED' },
            { number: 1049, state: 'MERGED' },
          ],
        }),
        { draft: false },
      );

      if (!isSlicePrRefusal(result)) throw new Error('expected a refusal');
      expect(result.reason).toBe('pr-exists');
      expect(result.detail).toContain('#1049');
    });

    it('names the first carrying row where several carry', () => {
      const result = openSlicePr(
        readings({
          prs: [
            { number: 1102, state: 'OPEN' },
            { number: 1049, state: 'MERGED' },
          ],
        }),
        { draft: false },
      );

      if (!isSlicePrRefusal(result)) throw new Error('expected a refusal');
      expect(result.detail).toContain('#1102');
    });

    it('refuses a closed-only branch holding no commits on the commits rule', () => {
      // THE REFUSAL ORDER IS FIXED: plan, wave, PR, commits. A closed row is
      // not a PR refusal, so the next rule down is the one that fires.
      const result = openSlicePr(
        readings({ prs: [{ number: 1089, state: 'CLOSED' }], commits: 0 }),
        { draft: false },
      );

      if (!isSlicePrRefusal(result)) throw new Error('expected a refusal');
      expect(result.reason).toBe('branch-empty');
    });
  });

  describe('the day this comes from — 2026-09-08', () => {
    it('a marker-only branch is named at open time rather than at delivery', () => {
      // `the-ci-connector-is-jenkins` merged as #821 carrying a PLOT-BLOCKED.md
      // and nothing else, and its plan read Delivered. The reading existed; no
      // rule asked it while the PR was still being opened.
      const result = openSlicePr(
        readings({
          branch: 'feature/the-ci-connector-is-jenkins',
          planSlug: 'the-build-pipeline-is-its-own-connector',
          planFile: 'docs/plans/2026-09-07-the-build-pipeline-is-its-own-connector.md',
          sliceName: 'The CI connector is Jenkins',
          briefFile: '',
          carriedWork: false,
        }),
        { draft: false },
      );

      if (isSlicePrRefusal(result)) throw new Error('expected a decision');
      expect(result.notice).toBe('marker-only');
      expect(result.body).toContain('deferred:');
    });
  });

  describe('answers given to the desk', () => {
    const body = (over: Partial<SlicePrReadings>): string => {
      const result = openSlicePr(readings(over), { draft: false });
      if (isSlicePrRefusal(result)) throw new Error('expected a decision');
      return result.body;
    };

    it('adds no section where there are none', () => {
      expect(body({})).not.toContain('Answers given');
      expect(body({ answers: [] })).not.toContain('Answers given');
    });

    it('lists each answer with its question and author', () => {
      const text = body({
        answers: [{ question: 'which adapter?', answer: 'use the shell\nadapter', author: 'unblocker' }],
      });
      expect(text).toContain('## Answers given while this slice was built');
      expect(text).toContain('**which adapter?** — unblocker');
      expect(text).toContain('> use the shell\n> adapter');
    });

    it('cuts an answer longer than the bound', () => {
      const text = body({
        answers: [{ question: 'q', answer: 'x'.repeat(PR_ANSWER_MAX + 50), author: 'jwloka' }],
      });
      expect(text).toContain(`${'x'.repeat(PR_ANSWER_MAX)}…`);
      expect(text).not.toContain('x'.repeat(PR_ANSWER_MAX + 1));
    });
  });
});
