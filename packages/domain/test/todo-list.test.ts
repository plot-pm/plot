import { describe, expect, it } from 'vitest';
import { youCaseOf, type ItemPlacement, type YouReason } from '../src/rules/delivery-placement.ts';
import { TICKETS_ANCHOR } from '../src/rules/tickets-section.ts';
import { reasonVerb, todoList, type TodoItem } from '../src/rules/todo-list.ts';

const you = (id: string, reason: YouReason): TodoItem => {
  const c = youCaseOf(reason);
  const placement: ItemPlacement = { id, kind: 'plan', section: 'you', group: c.group, marker: c.marker, reason, agents: [] };
  return { placement, label: id, anchor: `delivery-item-${id}` };
};
const work = (id: string): TodoItem => ({
  placement: { id, kind: 'plan', section: 'work-items', group: 'queued', reason: null, agents: [] },
  label: id, anchor: `delivery-item-${id}`,
});
const items = [you('b', 'loose'), you('a', 'plan-approval'), you('c', 'draft-plan'), you('d', 'plan-approval'), work('w')];
const ask = (over = {}) => todoList({ items, ticketAnswer: 'answered', tickets: [], ...over });

describe('todoList', () => {
  it('carries the placement marker of each reason, one line per You item', () => {
    const t = ask();
    expect(t.lines.map((l) => [l.id, l.marker])).toEqual([
      ['a', 'blocks-delivery'], ['d', 'blocks-delivery'], ['c', 'input'], ['b', 'clean-up'],
    ]);
    expect(t.lines.map((l) => l.markerWords)).toEqual(['blocks delivery', 'blocks delivery', 'input', 'clean up']);
    for (const l of t.lines) expect(l.marker).toBe(youCaseOf(items.find((i) => i.placement.id === l.id)!.placement.reason as YouReason).marker);
  });

  it('counts the markers apart and the counts add up to the lines', () => {
    const t = ask();
    expect(t.header).toBe('You block 2 deliveries · the fleet waits for 1 input · 1 to clean up');
    expect(t.counts['blocks-delivery'] + t.counts.input + t.counts['clean-up']).toBe(t.lines.length);
  });

  it('prints only non-zero parts and says "You block nothing" for none', () => {
    expect(ask({ items: [you('x', 'loose')] }).header).toBe('1 to clean up');
    expect(ask({ items: [you('x', 'plan-approval')] }).header).toBe('You block 1 delivery');
    expect(ask({ items: [work('w')] }).header).toBe('You block nothing');
    expect(ask({ items: [] }).lines).toEqual([]);
  });

  it('words each line verb first with the row DO verb', () => {
    const t = ask({ items: [you('p', 'spike-approval')] });
    expect(t.lines[0]!.text).toBe('Approve spike p');
    expect(t.lines[0]!.text.startsWith(reasonVerb('spike-approval'))).toBe(true);
  });

  it('gives one order for any input order: marker, reason, id', () => {
    const mixed = [you('z', 'plan-approval'), you('m', 'release-approval'), you('a', 'plan-approval'), you('q', 'loose'), you('r', 'draft-plan')];
    const order = (xs: TodoItem[]) => ask({ items: xs }).lines.map((l) => l.id);
    expect(order(mixed)).toEqual(['m', 'a', 'z', 'r', 'q']);
    expect(order([...mixed].reverse())).toEqual(order(mixed));
    expect(order([mixed[3]!, mixed[0]!, mixed[4]!, mixed[2]!, mixed[1]!])).toEqual(order(mixed));
  });

  it('counts tickets as the Tickets section does and reads an absent answer as not read', () => {
    const tickets = [{ ownership: 'mine' }, { ownership: 'unknown' }, { ownership: 'theirs' }, { ownership: 'mine' }];
    const t = ask({ tickets });
    expect(t.tickets).toBe(2);
    expect(t.triageText).toBe('2 tickets assigned to you with no plan');
    expect(t.triageAnchor).toBe(TICKETS_ANCHOR);
    const n = ask({ tickets, ticketAnswer: null });
    expect(n.tickets).toBeNull();
    expect(n.triageText).toContain('not read');
    expect(n.triageText).not.toMatch(/\b0\b/);
    expect(ask({ tickets, ticketAnswer: 'failed' }).tickets).toBeNull();
  });

  it('reads a repository with no tracker as "no tracker", and a bare unsupported answer as not read', () => {
    const none = ask({ tickets: [], ticketAnswer: 'no-tracker' });
    expect(none.tickets).toBeNull();
    expect(none.triageText).toBe('Tickets assigned to you with no plan: no tracker');
    expect(ask({ tickets: [], ticketAnswer: 'unsupported' }).triageText).toContain('not read');
  });
});

describe('a clean-up line', () => {
  const loose = (id: string, kind: ItemPlacement['kind']): TodoItem => {
    const item = you(id, 'loose');
    return { ...item, placement: { ...item.placement, kind } };
  };

  it('names the kind of the item, as the Kind cell of the You row does, and not a verb', () => {
    const t = ask({ items: [loose('feature/x', 'branch'), loose('pr:7', 'pr')] });
    expect(t.lines.map((l) => [l.id, l.verb])).toEqual([['feature/x', 'Branch'], ['pr:7', 'PR']]);
    expect(t.lines[0]!.text).toBe('Branch feature/x');
  });
});

describe('todoList verb and label', () => {
  it('rejoins to text for every line, releases included', () => {
    const t = ask({ releases: [{ id: 'release:2.0', label: '2.0', anchor: 'release-card', blocks: true, reason: '' }, { id: 'release:3.0', label: '3.0', anchor: 'release-card-3', blocks: false, reason: 'CI is failing on aaaaaaaaa' }] });
    expect(t.lines.some((l) => l.id === 'release:2.0')).toBe(true);
    for (const l of t.lines) {
      expect(l.verb).not.toBe('');
      expect(l.label).not.toBe('');
      expect(l.reason === '' ? `${l.verb} ${l.label}` : `${l.verb} ${l.label} · ${l.reason}`).toBe(l.text);
    }
    expect(t.lines.find((l) => l.id === 'release:3.0')!.text).toBe('Approve release 3.0 · CI is failing on aaaaaaaaa');
    expect(t.lines.find((l) => l.id === 'a')).toMatchObject({ verb: 'Approve', label: 'a' });
  });

  it('names the kind each line and the triage link lead to', () => {
    const kinds: TodoItem[] = [
      { placement: { ...you('p', 'plan-approval').placement, kind: 'plan' }, label: 'p', anchor: 'a-p' },
      { placement: { ...you('b', 'loose').placement, kind: 'branch' }, label: 'b', anchor: 'a-b' },
      { placement: { ...you('r', 'review-pr').placement, kind: 'pr' }, label: 'r', anchor: 'a-r' },
    ];
    const t = todoList({ items: kinds, ticketAnswer: 'answered', tickets: [], releases: [{ id: 'release:1.0.0', label: '1.0.0', anchor: 'rel', blocks: true, reason: '' }] });
    expect(Object.fromEntries(t.lines.map((l) => [l.id, l.icon]))).toEqual({ p: 'plan', b: 'branch', r: 'pr', 'release:1.0.0': 'release' });
    expect(t.triageIcon).toBe('ticket');
  });
});
