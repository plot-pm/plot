import { describe, expect, it } from 'vitest';
import type { Refs } from '@plot-pm/domain/ports/refs';
import { shapeGatesOf } from '@plot-pm/domain/rules/shape-gates';
import { planCardFacts, type PlanCardFactsReadings } from '@plot-pm/domain';
import { cardControls } from '@plot-pm/domain/rules/card-controls';
import { cardShapeOf, readBranchPlans } from '../../src/server/board.js';

const PLAN_DIR = 'docs/plans';
const PLAN = `${PLAN_DIR}/2026-12-09-x.md`;
const PANEL = '.plot/panels/2026-12-09-x';
const TIP = '0123456789abcdef0123456789abcdef01234567';
const PLAN_TEXT = ['# X', '', '## Status', '', '- **State:** Draft', '- **Shape:** V', '- **Review:** pr', '', '## Slices', '', '- `feature/one`', ''].join('\n');
const JUROR = (letter: string): string => `# Shape\n\nShape: ${letter}\n\nThe reasons.\n`;

/** A `Refs` double answering each revision's files; a revision in `failList` refuses its listing of the panel directory. */
const refsWith = (trees: Record<string, Record<string, string>>, failList: readonly string[] = []): Refs =>
  ({
    contains: async () => ({ ok: true, value: 'no' }),
    branchPlanAuthors: async () => ({ ok: true, value: new Map() }),
    listBlobs: async (ref: string, dir: string) => {
      if (dir === PANEL && failList.includes(ref)) return { ok: false, reason: 'unreadable' };
      const tree = trees[ref] ?? {};
      return {
        ok: true,
        value: Object.keys(tree).filter((p) => p.startsWith(`${dir}/`)).map((p, i) => ({ path: p, mode: '100644', sha: String(i) })),
      };
    },
    showFile: async (ref: string, file: string) => {
      const text = trees[ref]?.[file];
      return text === undefined ? { ok: false, reason: 'missing' } : { ok: true, value: text };
    },
  }) as unknown as Refs;

const branches = [{ branch: 'idea/x', sha: TIP }];
const ideaTree = (withJuror: boolean): Record<string, string> => ({
  [PLAN]: PLAN_TEXT,
  ...(withJuror ? { [`${PANEL}/shape-r1-shape-and-slices.md`]: JUROR('O') } : {}),
});

/** The card's Approve action for the plan's shape under `disagree`. */
const approveOf = (panel: Parameters<typeof cardShapeOf>[2]) => {
  const shape = cardShapeOf(shapeGatesOf('disagree'), PLAN_TEXT, panel);
  const readings: PlanCardFactsReadings = {
    slug: 'x', title: 'X', path: PLAN, type: 'feature', assignee: '', state: 'draft', issues: [],
    records: { designRaw: '', approvedRaw: '', startedRaw: '', deliveredRaw: '', releasedRaw: '', supersededRaw: '' },
    status: 'draft', controls: cardControls({ state: 'draft', status: 'draft', started: false }), deliverable: false,
    rounds: null, slices: null, spike: null, prs: { value: [] }, verification: null, cost: null, story: null, sprint: null,
    notPushed: false,
    shapeGate: shape === undefined ? null : { shape, review: 'pr', branches: ['feature/one'] },
  };
  return planCardFacts(readings).next.primary;
};

describe('a branch plan reads its shape at the branch tip', () => {
  it('a juror file only at the idea branch tip gives the card the juror letter', async () => {
    const refs = refsWith({ 'origin/main': {}, 'origin/idea/x': ideaTree(false), [TIP]: ideaTree(true) });
    const [plan] = await readBranchPlans(refs, PLAN_DIR, branches, 'main');
    expect(plan?.panel?.map((f) => f.name)).toEqual(['shape-r1-shape-and-slices.md']);
    expect(approveOf(plan?.panel ?? null)?.reason).toEqual({
      kind: 'shape-person', cause: 'shape-disagree', author: 'V', juror: 'O', slug: 'x',
    });
  });

  it('a juror file only on the default branch reads juror absent from the idea tip', async () => {
    const refs = refsWith({
      'origin/main': { [`${PANEL}/shape-r1-shape-and-slices.md`]: JUROR('O') },
      'origin/idea/x': ideaTree(false),
      [TIP]: ideaTree(false),
    });
    const [plan] = await readBranchPlans(refs, PLAN_DIR, branches, 'main');
    expect(plan?.panel).toEqual([]);
    expect(approveOf(plan?.panel ?? null)).toEqual({ action: 'approve', enabled: true, reason: null });
  });

  it('a failed panel listing gives no shape reading and no refusal', async () => {
    const refs = refsWith({ 'origin/main': {}, 'origin/idea/x': ideaTree(true), [TIP]: ideaTree(true) }, [TIP]);
    const [plan] = await readBranchPlans(refs, PLAN_DIR, branches, 'main');
    expect(plan?.panel).toBeNull();
    expect(cardShapeOf(shapeGatesOf('disagree'), PLAN_TEXT, null)).toBeUndefined();
    expect(approveOf(null)).toEqual({ action: 'approve', enabled: true, reason: null });
  });
});
