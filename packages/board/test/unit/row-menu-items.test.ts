import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import { CardSchema, IssueRowSchema, type DispatchInfo } from '../../src/contract/schema.ts';
import {
  rowMenuOf,
  type BranchMenuFacts,
  type FleetAgentMenuFacts,
  type PlanMenuFacts,
  type RowMenuItem,
  type RowMenuView,
  type SliceLineMenuFacts,
  type SliceMenuFacts,
  type ScopeTicketMenuFacts,
  type TicketMenuFacts,
} from '../../src/app/lib/agent-rows/delivery-view.ts';
import { SOME_FACTS } from '../fixtures/card-facts.ts';
import { NO_ADDRESS_REASON, NO_TICKET_ROW_REASON, PLAN_NAMED_REASON } from '@plot-pm/domain/rules/scope-tickets';

/**
 * Each plan, slice, branch and Tickets row lists a fixed item set in its `⋯`. An item that cannot run stays listed,
 * disabled with its reason, and the trigger never shows disabled while the list holds an item.
 */

const ON: DispatchInfo = { available: true, reason: '' };
const OFF: DispatchInfo = { available: false, reason: 'the board runs read-only' };

const card = CardSchema.parse({
  slug: 'menus', title: 'Menus', type: 'feature', phase: 'Development', path: 'docs/plans/menus.md', facts: SOME_FACTS,
  controls: { approve: true, needsDesign: true, interrogate: false, roundsBadge: false, dispatch: true, readyToStart: true },
  sliceSummary: { slices: 1, branches: 1, claimed: 0, eligible: 1, deferred: 0 },
});

const itemsOf = (view: RowMenuView): RowMenuItem[] => {
  if (view.kind !== 'items') throw new Error(`expected an item list, got ${view.kind}`);
  return view.items;
};
const actions = (view: RowMenuView): string[] => itemsOf(view).map((i) => i.action);
const find = (view: RowMenuView, action: string): RowMenuItem => {
  const hit = itemsOf(view).find((i) => i.action === action);
  if (hit === undefined) throw new Error(`no ${action} item`);
  return hit;
};

const planOn: PlanMenuFacts = {
  kind: 'plan', plan: 'menus', card, isDraft: true, needsDesign: true, deliverable: true, hasEligible: true,
  soleSlice: 'feature/one', approve: ON, deliver: ON, implement: ON, dispatch: ON,
};
const planOff: PlanMenuFacts = {
  kind: 'plan', plan: 'menus', card: null, isDraft: false, needsDesign: false, deliverable: false, hasEligible: false,
  soleSlice: null, approve: OFF, deliver: OFF, implement: OFF, dispatch: OFF,
};

const branchOn: BranchMenuFacts = {
  kind: 'branch', branch: 'feature/one', card, openUrl: 'https://host/pull/7', openLabel: 'Review', releaseClaim: true,
  startable: true, conflict: true, needsBrief: true, runUrl: 'https://host/runs/1', runLabel: 'Open the failing run',
  hasLog: true, hasStatus: true, changedFiles: 3, dispatch: ON, implement: ON,
};
const branchOff: BranchMenuFacts = {
  kind: 'branch', branch: 'feature/one', card: null, openUrl: '', openLabel: 'Open', releaseClaim: false,
  startable: false, conflict: false, needsBrief: false, runUrl: '', runLabel: '', hasLog: false, hasStatus: false,
  changedFiles: null, dispatch: OFF, implement: OFF,
};

const { kind: _k, card: _c, dispatch: _d, startable: _s, ...branchPart } = branchOn;
const sliceOn: SliceMenuFacts = {
  kind: 'slice', wave: 'One', slug: 'menus', card, eligible: true, unsliced: true, dispatch: ON, reslice: ON, branch: branchPart,
};
const sliceOff: SliceMenuFacts = {
  kind: 'slice', wave: 'One', slug: 'menus', card: null, eligible: false, unsliced: false, dispatch: OFF, reslice: OFF, branch: null,
};

const issue = IssueRowSchema.parse({ number: 228, title: 'Scan asks once', url: 'https://host/issues/228', ageMinutes: 5 });
const ticketOn: TicketMenuFacts = { kind: 'ticket', issue, idea: ON, story: ON, issueAnswer: 'answered' };
const ticketOff: TicketMenuFacts = {
  kind: 'ticket', issue: IssueRowSchema.parse({ number: 229, title: 'No address', ageMinutes: 5 }), idea: OFF, story: OFF, issueAnswer: 'failed',
};

const PLAN = ['approve', 'needs-design', 'deliver', 'implement', 'dispatch', 'start-work'];
const BRANCH = ['open', 'release-claim', 'start-work', 'resolve-conflict', 'write-brief', 'open-run', 'worker-log', 'status', 'changed-files'];
const SLICE = ['start-work', 'reslice', 'open', 'release-claim', 'resolve-conflict', 'write-brief', 'open-run', 'worker-log', 'status', 'changed-files'];
const TICKET = ['create-plan', 'create-story', 'open-issue'];

const CASES = [
  ['plan', planOn, planOff, PLAN],
  ['branch', branchOn, branchOff, BRANCH],
  ['slice', sliceOn, sliceOff, SLICE],
  ['ticket', ticketOn, ticketOff, TICKET],
] as const;

describe('each kind lists one fixed item set', () => {
  for (const [kind, on, off, expected] of CASES) {
    it(`a ${kind} row with every criterion met lists ${expected.length} items, all enabled`, () => {
      const view = rowMenuOf(on);
      expect(actions(view)).toEqual(expected);
      // `resolve-conflict` is never enabled: it names what the fleet does about the conflict.
      const acting = itemsOf(view).filter((i) => i.action !== 'resolve-conflict');
      expect(acting.filter((i) => !i.enabled)).toEqual([]);
      expect(acting.every((i) => i.reason === null)).toBe(true);
    });

    it(`a ${kind} row with no criterion met lists the same ${expected.length} items, each disabled with a reason`, () => {
      const view = rowMenuOf(off);
      expect(actions(view)).toEqual(expected);
      for (const i of itemsOf(view)) {
        expect(i.enabled, i.action).toBe(false);
        expect(i.reason, i.action).toMatch(/\S/);
      }
    });
  }
});

describe('the trigger is never disabled while its list holds an item', () => {
  for (const [kind, on, off] of CASES) {
    it(`a ${kind} row's trigger reads enabled with every item enabled and with every item disabled`, () => {
      for (const view of [rowMenuOf(on), rowMenuOf(off)]) {
        if (view.kind !== 'items') throw new Error('expected an item list');
        expect(view.items.length).toBeGreaterThan(0);
        expect(view.trigger).toBe('enabled');
      }
    });
  }
});

describe('the plan row\'s items', () => {
  it('approve confirms with the approve sentence and refuses a plan that is not a Draft', () => {
    expect(find(rowMenuOf(planOn), 'approve')).toEqual({ action: 'approve', label: 'Approve', enabled: true, reason: null, confirm: 'Approve — approves menus?' });
    expect(find(rowMenuOf({ ...planOn, isDraft: false }), 'approve')).toMatchObject({ enabled: false, reason: 'the plan is not a Draft' });
  });

  it('needs-design confirms and refuses a plan that is not offered to design', () => {
    expect(find(rowMenuOf(planOn), 'needs-design')).toMatchObject({ enabled: true, confirm: 'Needs design — moves menus to Design?' });
    expect(find(rowMenuOf({ ...planOn, needsDesign: false }), 'needs-design')).toMatchObject({ enabled: false, reason: 'only a Draft plan goes to design' });
  });

  it('deliver confirms and refuses a plan that is not deliverable', () => {
    expect(find(rowMenuOf(planOn), 'deliver')).toMatchObject({ enabled: true, confirm: 'Deliver — spawns /plot-deliver for menus?' });
    expect(find(rowMenuOf({ ...planOn, deliverable: false }), 'deliver')).toMatchObject({ enabled: false, reason: 'not every slice has merged' });
  });

  it('implement and dispatch act on one click and refuse a plan with nothing eligible', () => {
    for (const action of ['implement', 'dispatch']) {
      expect(find(rowMenuOf(planOn), action)).toMatchObject({ enabled: true, reason: null, confirm: null });
      expect(find(rowMenuOf({ ...planOn, hasEligible: false }), action)).toMatchObject({ enabled: false, reason: 'no branch is eligible to start' });
    }
  });

  it('start-work names the sole slice and refuses a plan with none', () => {
    expect(find(rowMenuOf(planOn), 'start-work')).toMatchObject({ label: 'Start work on feature/one', enabled: true, confirm: null });
    expect(find(rowMenuOf({ ...planOn, soleSlice: null }), 'start-work')).toMatchObject({ enabled: false, reason: 'the plan has no single slice to start' });
  });

  it('a binding that will not act gives its own reason, and a missing binding says the board has not answered', () => {
    expect(find(rowMenuOf({ ...planOn, deliver: OFF }), 'deliver').reason).toBe('the board runs read-only');
    expect(find(rowMenuOf({ ...planOn, implement: undefined }), 'implement').reason).toBe('this board has not said whether it can implement');
    expect(find(rowMenuOf({ ...planOn, dispatch: { available: false, reason: '' } }), 'dispatch').reason).toBe('this board will not dispatch');
  });
});

describe('the branch row\'s items', () => {
  it('open carries the row\'s own label and refuses a row with no address', () => {
    expect(find(rowMenuOf(branchOn), 'open')).toMatchObject({ label: 'Review', enabled: true, confirm: null });
    expect(find(rowMenuOf({ ...branchOn, openUrl: '' }), 'open')).toMatchObject({ enabled: false, reason: 'no address' });
  });

  it('release-claim confirms with the release sentence and refuses a branch with no orphaned claim', () => {
    const item = find(rowMenuOf(branchOn), 'release-claim');
    expect(item.enabled).toBe(true);
    expect(item.confirm).toMatch(/feature\/one/);
    expect(find(rowMenuOf({ ...branchOn, releaseClaim: false }), 'release-claim')).toMatchObject({ enabled: false, reason: 'the branch holds no orphaned claim' });
  });

  it('start-work refuses a branch that is not startable', () => {
    expect(find(rowMenuOf(branchOn), 'start-work')).toMatchObject({ enabled: true, confirm: null });
    expect(find(rowMenuOf({ ...branchOn, startable: false }), 'start-work')).toMatchObject({ enabled: false, reason: 'the branch is not startable' });
  });

  it('resolve-conflict and write-brief refuse a branch that does not need them', () => {
    expect(find(rowMenuOf({ ...branchOn, conflict: false }), 'resolve-conflict')).toMatchObject({ enabled: false, reason: 'the branch has no merge conflict' });
    expect(find(rowMenuOf({ ...branchOn, needsBrief: false }), 'write-brief')).toMatchObject({ enabled: false, reason: 'the branch needs no brief' });
  });

  it('resolve-conflict is disabled with what the fleet does, and never starts a desk', () => {
    const fixer = { does: 'fixer running', reason: 'a fleet fixer merges the default branch in now' };
    expect(find(rowMenuOf({ ...branchOn, conflictAction: fixer }), 'resolve-conflict')).toMatchObject({ enabled: false, reason: fixer.reason });
    expect(find(rowMenuOf({ ...sliceOn, branch: { ...branchPart, conflictAction: fixer } }), 'resolve-conflict')).toMatchObject({ enabled: false, reason: fixer.reason });
    // ABSENT IS NOT FALSE: no reading names the unread fixer, never a binding or a start.
    expect(find(rowMenuOf(branchOn), 'resolve-conflict')).toMatchObject({ enabled: false, reason: "the board has not read the fixer's verdict for this PR" });
    // A disabled item renders as text with its reason and no control; the render case holds no `StartWorkButton` either.
    const source = readFileSync(fileURLToPath(new URL('../../src/app/lib/agent-rows/menus.tsx', import.meta.url)), 'utf8');
    const resolveCase = source.slice(source.indexOf("case 'resolve-conflict':"), source.indexOf("case 'write-brief':"));
    expect(resolveCase).toMatch(/return null;/);
    expect(resolveCase).not.toMatch(/<StartWorkButton/);
  });

  it('the reads refuse a row with nothing to read, and the changed-files label counts the files', () => {
    expect(find(rowMenuOf(branchOn), 'open-run')).toMatchObject({ label: 'Open the failing run', enabled: true });
    expect(find(rowMenuOf({ ...branchOn, runUrl: '' }), 'open-run')).toMatchObject({ enabled: false, reason: 'no run to open' });
    expect(find(rowMenuOf({ ...branchOn, hasLog: false }), 'worker-log')).toMatchObject({ enabled: false, reason: 'no agent works on this branch' });
    expect(find(rowMenuOf({ ...branchOn, hasStatus: false }), 'status')).toMatchObject({ enabled: false, reason: 'no dispatcher log for this plan' });
    expect(find(rowMenuOf(branchOn), 'changed-files').label).toMatch(/3/);
    expect(find(rowMenuOf({ ...branchOn, changedFiles: null }), 'changed-files')).toMatchObject({ enabled: false, reason: 'no failing check lists changed files' });
  });

  it('a read stays enabled where the board will not dispatch', () => {
    const view = rowMenuOf({ ...branchOn, dispatch: OFF, implement: OFF });
    for (const action of ['open', 'open-run', 'worker-log', 'status', 'changed-files']) expect(find(view, action).enabled, action).toBe(true);
  });
});

describe('the slice row\'s items', () => {
  it('start-work stays enabled where the dispatch binding acts, and refuses with the binding\'s reason where it does not', () => {
    expect(find(rowMenuOf(sliceOn), 'start-work')).toMatchObject({ enabled: true, reason: null });
    expect(find(rowMenuOf({ ...sliceOn, dispatch: OFF }), 'start-work')).toMatchObject({ enabled: false, reason: 'the board runs read-only' });
    expect(find(rowMenuOf({ ...sliceOn, eligible: false }), 'start-work')).toMatchObject({ enabled: false, reason: 'the slice is not eligible to start' });
  });

  it('reslice confirms with the reslice sentence and refuses a slice that holds one branch', () => {
    expect(find(rowMenuOf(sliceOn), 'reslice')).toMatchObject({ label: 'Slice this plan', enabled: true, confirm: 'Slice this plan — spawns /plot-reslice for menus?' });
    expect(find(rowMenuOf({ ...sliceOn, unsliced: false }), 'reslice')).toMatchObject({ enabled: false, reason: 'the slice holds one branch' });
  });

  it('the branch items refuse a slice with no single branch', () => {
    const view = rowMenuOf({ ...sliceOn, branch: null });
    for (const action of SLICE.slice(2)) expect(find(view, action)).toMatchObject({ enabled: false, reason: 'the slice has no single branch' });
  });
});

describe('the Tickets row\'s items', () => {
  it('create-plan and create-story confirm with their sentences', () => {
    expect(find(rowMenuOf(ticketOn), 'create-plan')).toMatchObject({ enabled: true, confirm: 'Create plan — Draft for #228?' });
    expect(find(rowMenuOf(ticketOn), 'create-story')).toMatchObject({ enabled: true, confirm: 'Create story — track #228?' });
  });

  it('an unread tracker refuses both creates as pending, and a failing one names the failure', () => {
    expect(find(rowMenuOf({ ...ticketOn, issueAnswer: null }), 'create-plan').reason).toBe('the tracker has not been read yet');
    expect(find(rowMenuOf({ ...ticketOn, issueAnswer: null }), 'create-story').reason).toBe('the tracker has not been read yet');
    expect(find(rowMenuOf({ ...ticketOn, issueAnswer: 'failed' }), 'create-plan').reason).toMatch(/failing/);
  });

  it('a binding that will not create gives its own reason', () => {
    expect(find(rowMenuOf({ ...ticketOn, idea: OFF }), 'create-plan').reason).toBe('the board runs read-only');
    expect(find(rowMenuOf({ ...ticketOn, story: OFF }), 'create-story').reason).toBe('the board runs read-only');
  });

  it('open-issue acts on one click and refuses a ticket with no address', () => {
    expect(find(rowMenuOf(ticketOn), 'open-issue')).toEqual({ action: 'open-issue', label: 'Open on host', enabled: true, reason: null, confirm: null });
    expect(find(rowMenuOf(ticketOff), 'open-issue')).toMatchObject({ enabled: false, reason: 'no address' });
  });
});

describe('the scope group row\'s items', () => {
  const TICKETS = { kind: 'tickets' } as const;
  const scopeRow = (over: Partial<ScopeTicketMenuFacts>): ScopeTicketMenuFacts => ({
    kind: 'scope-ticket', issue, idea: ON, story: ON, issueAnswer: 'answered',
    menu: { openOnHost: { href: 'https://host/issues/228', reason: null }, createPlan: TICKETS, createStory: TICKETS },
    ...over,
  });

  it('lists Create plan, Create story and Open on host, in that order', () => {
    expect(actions(rowMenuOf(scopeRow({})))).toEqual(['create-plan', 'create-story', 'open-issue']);
  });

  it('a tickets arm takes the Tickets row\'s item', () => {
    expect(find(rowMenuOf(scopeRow({})), 'create-plan')).toEqual(find(rowMenuOf(ticketOn), 'create-plan'));
    expect(find(rowMenuOf(scopeRow({})), 'create-story')).toEqual(find(rowMenuOf(ticketOn), 'create-story'));
  });

  it('a disabled arm shows its reason', () => {
    const named = scopeRow({ menu: { openOnHost: { href: 'u', reason: null }, createPlan: { kind: 'disabled', reason: PLAN_NAMED_REASON, code: 'plan-named' }, createStory: TICKETS } });
    expect(find(rowMenuOf(named), 'create-plan')).toMatchObject({ enabled: false, reason: PLAN_NAMED_REASON });
    expect(find(rowMenuOf(named), 'create-story').enabled).toBe(true);
  });

  it('a key-only row disables both create items and keeps Open on host where an address exists', () => {
    const keyOnly = scopeRow({ issue: null });
    expect(find(rowMenuOf(keyOnly), 'create-plan')).toMatchObject({ enabled: false, reason: NO_TICKET_ROW_REASON });
    expect(find(rowMenuOf(keyOnly), 'create-story')).toMatchObject({ enabled: false, reason: NO_TICKET_ROW_REASON });
    expect(find(rowMenuOf(keyOnly), 'open-issue').enabled).toBe(true);
  });

  it('Open on host refuses a row with no address', () => {
    const noAddress = scopeRow({ menu: { openOnHost: { href: '', reason: NO_ADDRESS_REASON }, createPlan: TICKETS, createStory: TICKETS } });
    expect(find(rowMenuOf(noAddress), 'open-issue')).toMatchObject({ enabled: false, reason: NO_ADDRESS_REASON });
  });
});

describe('the ⋯ of an opened Release plan line', () => {
  const line: SliceLineMenuFacts = {
    kind: 'slice-line', state: 'not-started', start: true, waitsFor: '', branch: 'feature/one', card, dispatch: ON,
  };
  const startOf = (f: SliceLineMenuFacts) => find(rowMenuOf(f), 'start-work');

  it('lists Start work alone, enabled, on a startable slice with one branch', () => {
    expect(actions(rowMenuOf(line))).toEqual(['start-work']);
    expect(startOf(line)).toMatchObject({ enabled: true, reason: null });
    expect(rowMenuOf(line)).toMatchObject({ trigger: 'enabled' });
  });

  it('lists Start work disabled with the prerequisite on a slice that waits', () => {
    expect(startOf({ ...line, start: false, waitsFor: 'Base' })).toMatchObject({ enabled: false, reason: 'the slice waits for Base' });
    expect(startOf({ ...line, start: false })).toMatchObject({ enabled: false, reason: 'the slice is not eligible to start' });
  });

  it('lists Start work disabled on a slice with no plan card', () => {
    expect(startOf({ ...line, card: null })).toMatchObject({ enabled: false, reason: 'no plan card for this row' });
  });

  it('lists Start work disabled with the refusal of a dispatch the server refuses', () => {
    expect(startOf({ ...line, dispatch: OFF })).toMatchObject({ enabled: false, reason: 'the board runs read-only' });
  });

  it('lists Start work disabled where the line names no single branch, so it never starts another one', () => {
    expect(startOf({ ...line, branch: null })).toMatchObject({ enabled: false, reason: 'the slice has no single branch' });
  });

  it('lists Start work disabled on a slice under way and on one not read', () => {
    expect(startOf({ ...line, state: 'being-built', start: false })).toMatchObject({ enabled: false, reason: 'the slice is already under way' });
    expect(startOf({ ...line, state: 'unread', start: false })).toMatchObject({ enabled: false, reason: 'the slice\'s state is not read' });
  });

  it('lists no item on a merged slice, so its trigger is absent', () => {
    expect(rowMenuOf({ ...line, state: 'delivered', start: false })).toEqual({ kind: 'items', items: [], trigger: 'none' });
  });
});

describe('a Fleet agent row', () => {
  const working: FleetAgentMenuFacts = {
    kind: 'fleet-agent', state: 'waiting', broken: false, branch: 'feature/one', session: 'abc123def456ghi',
    openUrl: 'https://host/pull/7', openLabel: 'Review', planFile: 'docs/plans/menus.md', canOpenPlan: true, canReveal: true,
    continueWith: ON, restartWith: ON, drop: ON, mergedPr: null,
  };
  const broken: FleetAgentMenuFacts = { ...working, state: 'failed', broken: true };

  it('lists Restart and Drop agent on a broken agent, and Drop agent asks for confirmation', () => {
    const view = rowMenuOf(broken);
    expect(actions(view)).toEqual(['restart', 'drop-agent']);
    expect(find(view, 'restart')).toMatchObject({ enabled: true, reason: null, confirm: null });
    expect(find(view, 'drop-agent')).toMatchObject({ enabled: true, reason: null, confirm: 'Drop abc123def456…?' });
  });

  it('lists Drop agent disabled where the agent has no manifest, and where the board refuses the drop', () => {
    expect(find(rowMenuOf({ ...broken, session: '' }), 'drop-agent'))
      .toMatchObject({ enabled: false, reason: 'the agent has no manifest to drop', confirm: null });
    expect(find(rowMenuOf({ ...broken, drop: OFF }), 'drop-agent')).toMatchObject({ enabled: false, reason: 'the board runs read-only' });
  });

  it('lists Restart disabled on a broken agent that holds no branch', () => {
    expect(find(rowMenuOf({ ...broken, branch: '' }), 'restart')).toMatchObject({ enabled: false, reason: 'the agent holds no branch' });
  });

  it('lists the eight agent items on any other agent with a branch', () => {
    expect(actions(rowMenuOf(working))).toEqual(['worker-log', 'open', 'continue', 'restart', 'amend', 'edit-hold', 'open-plan', 'reveal-branch']);
    expect(itemsOf(rowMenuOf(working)).every((i) => i.confirm === null)).toBe(true);
  });

  it('lists Continue enabled only while the agent asks a question', () => {
    expect(find(rowMenuOf(working), 'continue')).toMatchObject({ enabled: true, reason: null });
    expect(find(rowMenuOf({ ...working, state: 'running' }), 'continue')).toMatchObject({ enabled: false, reason: 'the agent asks no question' });
    expect(find(rowMenuOf({ ...working, continueWith: OFF }), 'continue')).toMatchObject({ enabled: false, reason: 'the board runs read-only' });
  });

  it('lists Restart disabled while the worker runs, and enabled where restartOffered holds', () => {
    expect(find(rowMenuOf({ ...working, state: 'running' }), 'restart')).toMatchObject({ enabled: false, reason: 'the worker still runs' });
    expect(find(rowMenuOf({ ...working, state: 'finished' }), 'restart')).toMatchObject({ enabled: false, reason: 'a worker in state finished is not restarted' });
    expect(find(rowMenuOf({ ...working, state: 'ended' }), 'restart')).toMatchObject({ enabled: true, reason: null });
    expect(find(rowMenuOf({ ...working, state: 'ended', mergedPr: 77 }), 'restart')).toMatchObject({ enabled: false, reason: 'the branch merged as PR #77' });
    expect(find(rowMenuOf({ ...working, state: 'ended', restartWith: undefined }), 'restart'))
      .toMatchObject({ enabled: false, reason: 'this board has not said whether it can restart a worker' });
  });

  it('lists Amend and Hold for edit with the reasons the domain gives, and disabled where no amend facts were read', () => {
    expect(find(rowMenuOf(working), 'amend')).toMatchObject({ enabled: false, reason: 'this board has not read the amend facts' });
    expect(find(rowMenuOf(working), 'edit-hold')).toMatchObject({ label: 'Hold for edit', enabled: false, reason: 'this board has not read the amend facts' });
    const read = { ...working, amendReason: 'worker running', editHold: { label: 'Lift edit hold', reason: null } };
    expect(find(rowMenuOf(read), 'amend')).toMatchObject({ enabled: false, reason: 'worker running' });
    expect(find(rowMenuOf(read), 'edit-hold')).toMatchObject({ label: 'Lift edit hold', enabled: true, reason: null });
    expect(find(rowMenuOf({ ...read, amendReason: null }), 'amend')).toMatchObject({ enabled: true, reason: null });
  });

  it('lists Open, Open plan and Reveal branch disabled with their reasons', () => {
    const view = rowMenuOf({ ...working, openUrl: '', planFile: '', canReveal: false });
    expect(find(view, 'open')).toMatchObject({ enabled: false, reason: 'no address' });
    expect(find(view, 'open-plan')).toMatchObject({ enabled: false, reason: 'the agent acts on no plan' });
    expect(find(view, 'reveal-branch')).toMatchObject({ enabled: false, reason: 'this view reveals no branch' });
    expect(find(rowMenuOf({ ...working, canOpenPlan: false }), 'open-plan')).toMatchObject({ enabled: false, reason: 'this view opens no plan' });
  });

  it('lists no item on an agent that is not broken and holds no branch, so its trigger is absent', () => {
    expect(rowMenuOf({ ...working, branch: '' })).toEqual({ kind: 'items', items: [], trigger: 'none' });
  });
});

describe('Start work on a branch of another repository', () => {
  const REASON = 'not startable here: it lives in acme/tools';

  it('a foreign branch lists Start work disabled with the domain reason', () => {
    const item = find(rowMenuOf({ ...branchOn, startable: false, foreignReason: REASON }), 'start-work');
    expect(item.reason).toBe(REASON);
  });

  it('a branch of this repository stays startable', () => {
    const item = find(rowMenuOf({ ...branchOn, foreignReason: null }), 'start-work');
    expect(item.reason).toBeNull();
  });

  it('a foreign slice lists Start work disabled with the domain reason', () => {
    const item = find(rowMenuOf({ ...sliceOn, eligible: false, foreignReason: REASON }), 'start-work');
    expect(item.reason).toBe(REASON);
  });

  it('a slice whose base does not read lists Start work disabled with the hold\'s note', () => {
    const note = 'base-unreadable — edit or remove Base:';
    const item = find(rowMenuOf({ ...sliceOn, eligible: false, baseHold: note }), 'start-work');
    expect(item.reason).toBe(note);
  });
});
