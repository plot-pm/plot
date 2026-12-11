import { describe, expect, it } from 'vitest';
import { isArchivedStoryPath, isLiveStoryPath } from '../src/index.js';
import { storyRecordOf, unquoteProse, unquoteScalar } from '../src/rules/story-record.js';

const objectiveOf = (objective: string): string =>
  storyRecordOf(['---', 'title: T', '---', '', '## Objective', '', objective, ''].join('\n'), 's', 'docs/stories/s/STORY-s.md', [], 'jira').objective;

describe('unquoteScalar follows the YAML rule', () => {
  it('returns a value with an unescaped inner quote unchanged', () => {
    expect(unquoteScalar('"Fast" beats "perfect"')).toBe('"Fast" beats "perfect"');
    expect(unquoteScalar("'a' and 'b'")).toBe("'a' and 'b'");
  });

  it("decodes '' inside a single-quoted value", () => {
    expect(unquoteScalar("'It''s done'")).toBe("It's done");
  });

  it('decodes \\" and \\\\ inside a double-quoted value', () => {
    expect(unquoteScalar('"a \\"b\\""')).toBe('a "b"');
    expect(unquoteScalar('"C:\\\\dir"')).toBe('C:\\dir');
  });

  it('keeps a value whose closing quote is escaped whole', () => {
    expect(unquoteScalar('"abc\\"')).toBe('"abc\\"');
  });

  it('strips a plain quoted pair and leaves an unquoted or unmatched value', () => {
    expect(unquoteScalar('"a b"')).toBe('a b');
    expect(unquoteScalar("'a b'")).toBe('a b');
    expect(unquoteScalar('plain')).toBe('plain');
    expect(unquoteScalar('"open')).toBe('"open');
    expect(unquoteScalar('"')).toBe('"');
  });
});

describe('unquoteProse strips one whole quoted run and decodes nothing', () => {
  it('strips one pair from a single quoted run', () => {
    expect(unquoteProse('"Fast beats perfect"')).toBe('Fast beats perfect');
  });

  it('keeps a text with a same-kind quote inside whole', () => {
    expect(unquoteProse('"Fast" beats "perfect"')).toBe('"Fast" beats "perfect"');
    expect(unquoteProse('"Done." She said "stop."')).toBe('"Done." She said "stop."');
  });

  it('decodes no escape', () => {
    expect(unquoteProse('"match \\\\d+ in C:\\\\x"')).toBe('match \\\\d+ in C:\\\\x');
  });
});

describe('storyRecordOf reads the objective as prose', () => {
  it('keeps the objective "Fast" beats "perfect" whole', () => {
    expect(objectiveOf('"Fast" beats "perfect"')).toBe('"Fast" beats "perfect"');
  });

  it('strips one pair from "Fast beats perfect"', () => {
    expect(objectiveOf('"Fast beats perfect"')).toBe('Fast beats perfect');
  });

  it('decodes the title as a scalar', () => {
    const story = storyRecordOf(['---', "title: 'It''s done'", '---', ''].join('\n'), 's', 'p', [], 'jira');
    expect(story.title).toBe("It's done");
  });
});

describe('isArchivedStoryPath', () => {
  it('accepts a file one directory below <storyDir>/archived/', () => {
    expect(isArchivedStoryPath('docs/stories/archived/x/STORY-x.md', 'docs/stories')).toBe(true);
    expect(isArchivedStoryPath('work/stories/archived/old/STORY-old.md', 'work/stories/')).toBe(true);
  });

  it('refuses an archived directory below a story', () => {
    expect(isArchivedStoryPath('docs/stories/x/archived/STORY-x.md', 'docs/stories')).toBe(false);
  });

  it('refuses another depth, another directory and a live story', () => {
    expect(isArchivedStoryPath('docs/stories/archived/STORY-x.md', 'docs/stories')).toBe(false);
    expect(isArchivedStoryPath('docs/stories/archived/x/y/STORY-x.md', 'docs/stories')).toBe(false);
    expect(isArchivedStoryPath('other/stories/archived/x/STORY-x.md', 'docs/stories')).toBe(false);
    expect(isArchivedStoryPath('docs/stories/x/STORY-x.md', 'docs/stories')).toBe(false);
  });

  it('reads the story directory literally', () => {
    expect(isArchivedStoryPath('docsXstories/archived/x/STORY-x.md', 'docs.stories')).toBe(false);
  });
});

describe('isLiveStoryPath', () => {
  it('accepts a file one directory below <storyDir>/', () => {
    expect(isLiveStoryPath('docs/stories/x/STORY-x.md', 'docs/stories')).toBe(true);
  });

  it('refuses an archived file, another depth and the archived directory itself', () => {
    expect(isLiveStoryPath('docs/stories/archived/x/STORY-x.md', 'docs/stories')).toBe(false);
    expect(isLiveStoryPath('docs/stories/archived/STORY-x.md', 'docs/stories')).toBe(false);
    expect(isLiveStoryPath('docs/stories/x/archived/STORY-x.md', 'docs/stories')).toBe(false);
    expect(isLiveStoryPath('docs/stories/STORY-x.md', 'docs/stories')).toBe(false);
    expect(isLiveStoryPath('other/stories/x/STORY-x.md', 'docs/stories')).toBe(false);
  });
});
