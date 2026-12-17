import { hostFixture, planRecord, planStoreFixture, refsFixture } from '@plot-pm/domain/adapters';
import { DEFAULT_PHASE_MAP, cardControls, phaseColumns } from '@plot-pm/domain';
import type { PlanRecord, PlanStatus } from '@plot-pm/domain';
import { planFactsOf, type CardFields } from './plan-facts.ts';
import type { Card, Column } from '../contract/schema.ts';
import type { Estate } from './estate.ts';
import type { EstateSource } from './controllers/board-state.ts';

/**
 * The phase columns of the mock estate: three plans in Development, one
 * startable, and one plan in Testing with a green, an unconfigured and an
 * unread PR.
 *
 * @returns the mock board's columns, with each card's controls answered by `cardControls`.
 */
export const mockCards = (): Column[] => {
  const card = (
    plan: { state: string; status: PlanStatus },
    over: Partial<Card> & Pick<Card, 'slug' | 'title' | 'path'>,
  ): Card => {
    const controls = cardControls({ ...plan, started: over.started ?? false });
    const fields = { type: 'feature', phase: 'Development', prs: [], issues: [], status: plan.status, controls, ...over } as CardFields;
    return { ...fields, facts: planFactsOf(fields, { state: plan.state }) };
  };
  const approved = { state: 'approved', status: 'approved' } as const;
  const column = (name: string, cards: Card[]): Column => {
    const { name: phase, ...drawing } = phaseColumns(DEFAULT_PHASE_MAP).find((entry) => entry.name === name)!;
    return { phase, ...drawing, cards };
  };
  return [
    column('Development', [
      card(approved, {
        slug: 'fleet-scan-asks-the-host',
        title: 'The fleet scan asks the host once, not once per branch',
        path: 'docs/plans/2026-08-20-fleet-scan-asks-the-host.md',
        story: 'plot-board',
        started: false,
      }),
      card(approved, {
        slug: 'every-section-has-one-subject',
        title: 'Every section has one subject',
        path: 'docs/plans/2026-08-20-every-section-has-one-subject.md',
        story: 'plot-board', started: true,
      }),
      card(approved, {
        slug: 'a-row-is-a-tuple',
        title: 'A row is a tuple',
        path: 'docs/plans/2026-08-20-a-row-is-a-tuple.md',
        story: 'plot-board', started: true,
      }),
    ]),
    column('Testing', [
      card({ state: 'delivered', status: 'delivered' }, {
        slug: 'opus5-longhorizon-hardening',
        title: 'Opus 5 long-horizon hardening',
        path: 'docs/plans/2026-07-25-opus5-longhorizon-hardening.md',
        started: true,
        prs: [
          { number: 57, url: 'https://example.invalid/pull/57', checksUrl: '', checks: 'green', mergeable: 'mergeable', author: '' },
          { number: 58, url: 'https://example.invalid/pull/58', checksUrl: '', checks: 'none', mergeable: 'mergeable', author: '' },
          { number: 59, url: 'https://example.invalid/pull/59', checksUrl: '', checks: 'unknown', mergeable: 'unknown', author: '' },
        ],
      }),
    ]),
  ];
};

/**
 * The mock estate as the `PlanStore` port sees it, derived from {@link mockCards}.
 *
 * @returns one `PlanRecord` per mock card.
 */
export const mockPlans = (): PlanRecord[] =>
  mockCards().flatMap((column) => column.cards).map((card) => planRecord({
    file: card.path,
    phase: card.phase.toLowerCase(),
    phaseRaw: card.phase,
    type: card.type,
    title: card.title,
    story: card.story ?? '',
    branches: [],
    prs: card.prs.map((pr) => pr.number),
    slices: [],
  }));

const mockSource: EstateSource = { columns: () => mockCards() };

/**
 * The estate the mock board serves: fixtures behind the same ports as `realEstate`.
 * It reads no environment and no repository.
 *
 * @returns adapters backed by fixtures.
 */
export const mockEstate = (): Estate => {
  const plans = mockPlans();
  return {
    planStore: planStoreFixture({ plans }),
    refs: refsFixture({ defaultBranch: 'main', branches: [] }),
    host: hostFixture({ merged: [] }),
    prIndex: {
      location: async () => ({ ok: true, value: '' }),
      read: async () => ({ ok: true, value: null }),
      write: async () => ({ ok: true, value: undefined }),
    },
    defaultBranch: {
      read: async () => ({ ok: true, value: null }),
      write: async () => ({ ok: true, value: undefined }),
    },
    mainRunBlocking: {
      read: async () => ({ ok: true, value: null }),
      write: async () => ({ ok: true, value: undefined }),
      remove: async () => ({ ok: true, value: undefined }),
    },
    source: mockSource,
  };
};
