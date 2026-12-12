import { describe, expect, it } from 'vitest';

import { StoryStatusSchema } from '../src/entities/story.ts';
import { BOARD_PHASES, PHASE_LEADERSHIP, PHASE_WORKFLOWS } from '../src/entities/workflow.ts';
import {
  DEFAULT_PHASE_MAP,
  parsePhaseMap,
  phaseColumns,
  planningColumns,
  phaseOfPlan,
  TRACER_DESIGN_STATES,
  revealsReleased,
  phaseOfStory,
  phaseWorkflows,
  planPhases,
  type PhaseMap,
} from '../src/rules/workflow-phases.ts';

const parsed = (value: string): PhaseMap => {
  const result = parsePhaseMap(value);
  if (!result.ok) throw new Error(`refused: ${result.refusal.reason}`);
  return result.map;
};

const refusal = (value: string) => {
  const result = parsePhaseMap(value);
  if (result.ok) throw new Error('expected a refusal');
  return result.refusal;
};

describe('DEFAULT_PHASE_MAP', () => {
  it('names the five default phases in BOARD_PHASES order', () => {
    expect(DEFAULT_PHASE_MAP.map((entry) => entry.name)).toEqual([...BOARD_PHASES]);
  });

  it('equals what its own grammar parses to', () => {
    const text =
      'Discovery = story:*; Design = plan:draft, plan:design; Development = plan:approved; ' +
      'Testing = plan:delivered; Released = plan:released';
    expect(parsed(text)).toEqual(DEFAULT_PHASE_MAP);
  });
});

describe('parsePhaseMap', () => {
  it('keeps the declared order and expands story:* to every status', () => {
    const map = parsed('B = plan:approved; A = story:*, plan:draft');
    expect(map.map((entry) => entry.name)).toEqual(['B', 'A']);
    expect(map[1]!.story).toEqual([...StoryStatusSchema.options]);
  });

  it('accepts a phase name outside the five defaults', () => {
    expect(parsed('Triage = plan:draft').map((entry) => entry.name)).toEqual(['Triage']);
  });

  it('ignores a blank entry such as a trailing semicolon', () => {
    expect(parsed('A = plan:draft;  ;')).toHaveLength(1);
  });

  it.each([
    ['no "="', 'Design plan:draft', 'missing "="'],
    ['an empty name', ' = plan:draft', 'name is empty'],
    ['an empty member list', 'Design = ', 'no member'],
    ['an empty member', 'Design = plan:draft,, plan:design', 'member is empty'],
    ['a member without a prefix', 'Design = draft', 'lacks a "plan:" or "story:" prefix'],
    ['a wrong-case prefix', 'Design = Plan:draft', 'member "Plan:draft" has the prefix "Plan", which is case-sensitive; use "plan:" or "story:"'],
    ['a wrong-case story prefix', 'Design = STORY:done', 'has the prefix "STORY", which is case-sensitive'],
    ['a prefix naming nothing', 'Design = plan:', 'names nothing'],
    ['an unknown plan state', 'Design = plan:bogus', 'not a plan state'],
    ['an unknown story status', 'Design = story:bogus', 'not a story status'],
    ['a repeated phase name', 'A = plan:draft; A = plan:approved', 'declared twice'],
    ['a comma in the phase name', 'Build, Test = plan:approved', 'comma'],
  ])('refuses %s, naming the entry', (_label, value, reason) => {
    const found = refusal(value);
    expect(found.reason).toContain(reason);
    expect(value).toContain(found.entry);
    expect(found.entry).not.toBe('');
  });

  it('refuses a phase name holding a comma, naming the entry rather than splitting it', () => {
    const found = refusal('Build, Test = plan:approved');
    expect(found.entry).toBe('Build, Test = plan:approved');
    expect(found.reason).toContain('comma');
    expect(found.reason).toContain('Build, Test');
  });

  it('refuses an empty value', () => {
    expect(refusal('  ').reason).toContain('no phase');
  });

  it.each(['rejected', 'superseded'])('refuses plan:%s, which no phase can hold', (state) => {
    const found = refusal(`Design = plan:draft, plan:${state}`);
    expect(found.reason).toContain(`plan:${state} cannot be declared`);
  });

  it('refuses a plan state declared in two phases', () => {
    const found = refusal('A = plan:draft; B = plan:draft');
    expect(found.entry).toBe('B = plan:draft');
    expect(found.reason).toContain('held by both "A" and "B"');
  });

  it('refuses a story status declared in two phases, including through story:*', () => {
    expect(refusal('A = story:draft; B = story:draft').reason).toBe('story:draft is held by both "A" and "B"');
    expect(refusal('A = story:*; B = story:done').reason).toBe('story:done is held by both "A" and "B"');
  });
});

describe('phaseOfPlan — a tracer plan', () => {
  it.each(['draft', 'design', 'approved', 'delivered'])('holds a %s tracer plan in the phase holding plan:design', (state) => {
    expect(phaseOfPlan(DEFAULT_PHASE_MAP, { state, tracer: true })).toBe('Design');
  });

  it('keeps a deliverable tracer plan in Design', () => {
    expect(phaseOfPlan(DEFAULT_PHASE_MAP, { state: 'approved', deliverable: true, tracer: true })).toBe('Design');
  });

  it.each(['rejected', 'superseded', 'unknown'])('reads a %s tracer plan in no phase, as a plain plan reads', (state) => {
    expect(phaseOfPlan(DEFAULT_PHASE_MAP, { state, tracer: true })).toBeNull();
    expect(phaseOfPlan(DEFAULT_PHASE_MAP, { state, tracer: true })).toBe(phaseOfPlan(DEFAULT_PHASE_MAP, { state }));
  });

  it('lists the four states a tracer plan reads in Design', () => {
    expect(TRACER_DESIGN_STATES).toEqual(['draft', 'design', 'approved', 'delivered']);
  });

  it('leaves a released tracer plan in Released', () => {
    expect(phaseOfPlan(DEFAULT_PHASE_MAP, { state: 'released', tracer: true })).toBe('Released');
  });

  it('reads a tracer plan in its state\'s own phase when no phase holds plan:design', () => {
    const map = parsed('Build = plan:draft, plan:approved; Done = plan:delivered, plan:released');
    expect(phaseOfPlan(map, { state: 'approved', tracer: true })).toBe('Build');
  });

  it('reads a non-tracer plan as before', () => {
    expect(phaseOfPlan(DEFAULT_PHASE_MAP, { state: 'approved', deliverable: true, tracer: false })).toBe('Testing');
    expect(phaseOfPlan(DEFAULT_PHASE_MAP, { state: 'approved' })).toBe('Development');
  });
});

describe('phaseOfPlan', () => {
  it('places each state in the phase holding it', () => {
    expect(phaseOfPlan(DEFAULT_PHASE_MAP, { state: 'draft' })).toBe('Design');
    expect(phaseOfPlan(DEFAULT_PHASE_MAP, { state: 'design' })).toBe('Design');
    expect(phaseOfPlan(DEFAULT_PHASE_MAP, { state: 'approved' })).toBe('Development');
    expect(phaseOfPlan(DEFAULT_PHASE_MAP, { state: 'delivered' })).toBe('Testing');
    expect(phaseOfPlan(DEFAULT_PHASE_MAP, { state: 'released' })).toBe('Released');
  });

  it('answers null for a state no phase holds', () => {
    for (const state of ['rejected', 'superseded', 'none', 'bogus']) {
      expect(phaseOfPlan(DEFAULT_PHASE_MAP, { state })).toBeNull();
    }
    expect(phaseOfPlan(parsed('A = plan:draft'), { state: 'approved' })).toBeNull();
  });

  it('reads a deliverable plan in the phase holding plan:delivered', () => {
    expect(phaseOfPlan(DEFAULT_PHASE_MAP, { state: 'approved', deliverable: true })).toBe('Testing');
    expect(phaseOfPlan(DEFAULT_PHASE_MAP, { state: 'approved', deliverable: false })).toBe('Development');
  });

  it('falls back to the state\'s own phase when no phase holds plan:delivered', () => {
    const map = parsed('A = plan:draft; B = plan:approved');
    expect(phaseOfPlan(map, { state: 'approved', deliverable: true })).toBe('B');
    expect(phaseOfPlan(map, { state: 'rejected', deliverable: true })).toBeNull();
  });
});

describe('phaseOfStory', () => {
  it('places every status in Discovery under the default map', () => {
    for (const status of StoryStatusSchema.options) {
      expect(phaseOfStory(DEFAULT_PHASE_MAP, status)).toBe('Discovery');
    }
  });

  it('answers null for a status no phase holds', () => {
    expect(phaseOfStory(parsed('A = story:draft'), 'done')).toBeNull();
  });
});

describe('planPhases', () => {
  it('lists the phases holding a plan state, in declared order', () => {
    expect(planPhases(DEFAULT_PHASE_MAP)).toEqual(['Design', 'Development', 'Testing', 'Released']);
    expect(planPhases(parsed('Z = story:*, plan:released; Y = plan:draft'))).toEqual(['Z', 'Y']);
  });
});

describe('phaseWorkflows', () => {
  it('equals the hand-written placement the default map replaced', () => {
    expect(phaseWorkflows(DEFAULT_PHASE_MAP)).toEqual({
      Discovery: [],
      Design: ['approve'],
      Development: ['dispatch', 'implement', 'deliver'],
      Testing: ['release'],
      Released: [],
    });
    expect(PHASE_WORKFLOWS).toEqual(phaseWorkflows(DEFAULT_PHASE_MAP));
  });

  it('gives a workflow to the first declared phase holding a state it acts on', () => {
    const map = parsed('Late = plan:design; Early = plan:draft; Build = plan:approved');
    expect(phaseWorkflows(map)).toEqual({
      Late: ['approve'],
      Early: [],
      Build: ['dispatch', 'implement', 'deliver'],
    });
  });

  it('gives a workflow to no phase when none holds its states', () => {
    expect(phaseWorkflows(parsed('A = plan:draft'))).toEqual({ A: ['approve'] });
  });
});

describe('phaseColumns', () => {
  it('draws the four plan phases of the default map, with leadership and accent each', () => {
    const columns = phaseColumns(DEFAULT_PHASE_MAP);
    expect(columns.map((column) => column.name)).toEqual(['Design', 'Development', 'Testing', 'Released']);
    for (const column of columns) {
      expect(column.accent).toBe(column.name);
      expect(column.leadership).toEqual(PHASE_LEADERSHIP[column.name as keyof typeof PHASE_LEADERSHIP]);
    }
    expect(columns.find((column) => column.name === 'Development')?.leadership?.who).toBe('agent-led');
  });

  it('flags the checklist on exactly the phase holding plan:delivered', () => {
    expect(phaseColumns(DEFAULT_PHASE_MAP).filter((column) => column.checklist).map((column) => column.name))
      .toEqual(['Testing']);
    const custom = parsed('Idea = plan:draft, plan:design; Build = plan:approved; Done = plan:delivered, plan:released');
    expect(phaseColumns(custom).filter((column) => column.checklist).map((column) => column.name))
      .toEqual(['Done']);
  });

  it('answers null leadership and the neutral accent for a name outside the five', () => {
    const custom = parsed('Idea = plan:draft, plan:design; Build = plan:approved; Done = plan:delivered, plan:released');
    expect(phaseColumns(custom)).toEqual([
      { name: 'Idea', leadership: null, accent: 'neutral', checklist: false, releasedOnly: false },
      { name: 'Build', leadership: null, accent: 'neutral', checklist: false, releasedOnly: false },
      { name: 'Done', leadership: null, accent: 'neutral', checklist: true, releasedOnly: false },
    ]);
  });

  it('draws no column for a phase holding only stories', () => {
    expect(phaseColumns(parsed('Ideas = story:*; Work = plan:draft')).map((column) => column.name))
      .toEqual(['Work']);
  });

  it('answers no leadership for a name that is an Object.prototype key', () => {
    expect(phaseColumns(parsed('constructor = plan:draft'))[0]).toMatchObject({ leadership: null, accent: 'neutral' });
  });
});

describe('planningColumns', () => {
  it('flags releasedOnly on the Released phase of the default map alone', () => {
    expect(phaseColumns(DEFAULT_PHASE_MAP).filter((column) => column.releasedOnly).map((column) => column.name))
      .toEqual(['Released']);
  });

  it('hides Released by default and shows it with showReleased', () => {
    const columns = phaseColumns(DEFAULT_PHASE_MAP);
    expect(planningColumns(columns, false).map((column) => column.name)).toEqual(['Design', 'Development', 'Testing']);
    expect(planningColumns(columns, true).map((column) => column.name))
      .toEqual(['Design', 'Development', 'Testing', 'Released']);
  });

  it('keeps a custom map column that mixes released with another state', () => {
    const custom = parsed('Idea = plan:draft, plan:design; Build = plan:approved; Done = plan:delivered, plan:released');
    expect(planningColumns(phaseColumns(custom), false).map((column) => column.name)).toEqual(['Idea', 'Build', 'Done']);
  });

  it('keeps a column with no releasedOnly key', () => {
    expect(planningColumns([{ phase: 'A' }, { phase: 'B', releasedOnly: true }], false)).toEqual([{ phase: 'A' }]);
  });
});

describe('revealsReleased', () => {
  const columns = [
    { phase: 'Design', cards: [{ slug: 'a-draft' }] },
    { phase: 'Released', releasedOnly: true, cards: [{ slug: 'an-old-one' }] },
  ];

  it('answers true for a plan whose card sits in a released-only column', () => {
    expect(revealsReleased(columns, 'an-old-one')).toBe(true);
  });

  it('answers false for a plan in a shown column', () => {
    expect(revealsReleased(columns, 'a-draft')).toBe(false);
  });

  it('answers false for an unknown slug and for no slug', () => {
    expect(revealsReleased(columns, 'gone')).toBe(false);
    expect(revealsReleased([{ phase: 'Released', releasedOnly: true, cards: [{ slug: '' }] }], '')).toBe(false);
  });
});
