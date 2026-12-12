import { describe, it, expect } from 'vitest';

import { storyRecordOf } from '../src/rules/story-record.js';

describe('storyRecordOf objective', () => {
  it('holds the whole section in objectiveText and the card cut in objective', () => {
    const section = `${'word '.repeat(80)}tail`;
    const record = storyRecordOf(`## Objective\n\n${section}\n\n## Design\n\nd\n`, 's', 'p', [], 'jira');
    expect(record.objectiveText).toBe(section);
    expect(record.objective.length).toBeLessThanOrEqual(201);
    expect(record.objective.endsWith('…')).toBe(true);
    expect(section.startsWith(record.objective.slice(0, -1))).toBe(true);
  });

  it('holds the same text in both where the section is short', () => {
    const record = storyRecordOf('## Objective\n\nshort\n', 's', 'p', [], 'jira');
    expect(record.objectiveText).toBe('short');
    expect(record.objective).toBe('short');
  });
});
