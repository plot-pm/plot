import { describe, expect, it } from 'vitest';

import { answered, failed, type PortResult } from '../src/port-result.ts';
import type { Refs, TreeBlob } from '../src/ports/refs.ts';
import { compareSprintOptions, sprintIsActive, sprintIsShown, sprintOptionLabel } from '../src/rules/sprint-shown.ts';
import { sprintRecordOf } from '../src/rules/sprint-record.ts';
import { shownSprintFiles } from '../src/workflows/shown-sprints.ts';

describe('sprintIsShown', () => {
  it('answers true for Planning, Committed and Active', () => {
    expect(['Planning', 'Committed', 'Active'].map(sprintIsShown)).toEqual([true, true, true]);
  });

  it('answers false for Closed and for a state that does not parse', () => {
    expect(['Closed', 'UNKNOWN', 'Planned', '', 'active'].map(sprintIsShown)).toEqual([false, false, false, false, false]);
  });
});

describe('sprintIsActive', () => {
  it('answers true for Active alone', () => {
    expect(['Planning', 'Committed', 'Active', 'Closed'].map(sprintIsActive)).toEqual([false, false, true, false]);
  });

  it('answers false for a state that does not parse', () => {
    expect(['UNKNOWN', '', 'active'].map(sprintIsActive)).toEqual([false, false, false]);
  });
});

describe('sprintOptionLabel', () => {
  it('answers the title alone for Active, also with surrounding whitespace', () => {
    expect([sprintOptionLabel('Running', 'Active'), sprintOptionLabel('Running', '  Active ')]).toEqual(['Running', 'Running']);
  });

  it('answers the title with the trimmed state for Planning and Committed', () => {
    expect([sprintOptionLabel('Next', 'Planning'), sprintOptionLabel('Next', ' Committed\t')]).toEqual([
      'Next (Planning)',
      'Next (Committed)',
    ]);
  });
});

describe('compareSprintOptions', () => {
  it('orders Active before Committed before Planning, then by slug, and a state outside the three last', () => {
    const sprints = [
      { slug: 'b-plan', state: 'Planning' },
      { slug: 'odd', state: 'UNKNOWN' },
      { slug: 'a-plan', state: ' Planning ' },
      { slug: 'commit', state: 'Committed' },
      { slug: 'z-run', state: 'Active' },
      { slug: 'a-run', state: 'Active ' },
    ];
    expect([...sprints].sort(compareSprintOptions).map(({ slug }) => slug)).toEqual([
      'a-run',
      'z-run',
      'commit',
      'a-plan',
      'b-plan',
      'odd',
    ]);
  });

  it('answers 0 for the same state and slug', () => {
    expect(compareSprintOptions({ slug: 's', state: 'Active' }, { slug: 's', state: ' Active' })).toBe(0);
  });
});

const sprintText = (state: string): string => ['# Sprint: S', '', '## Status', '', `- **State:** ${state}`, ''].join('\n');

const blob = (path: string, sha: string, mode = '100644'): TreeBlob => ({ path, sha, mode });

/** A ref reader over one listing of `docs/sprints` at `origin/main`. */
const refsOver = (
  listing: PortResult<readonly TreeBlob[]>,
  texts: Record<string, string>,
  blobsFail = false,
): Refs => ({
  listBlobs: async (ref: string, dir: string) => (ref === 'origin/main' && dir === 'docs/sprints' ? listing : failed()),
  readBlobs: async (shas: readonly string[]) =>
    blobsFail ? failed() : answered(new Map(shas.flatMap((sha) => (sha in texts ? [[sha, texts[sha]!] as const] : [])))),
}) as unknown as Refs;

const sha = (n: number): string => String(n).repeat(40);

describe('shownSprintFiles', () => {
  it('returns the Planning, Committed and Active files and not the Closed one, with no active/ entry present', async () => {
    const refs = refsOver(
      answered([
        blob('docs/sprints/2026-W51-planning.md', sha(1)),
        blob('docs/sprints/2026-W50-committed.md', sha(2)),
        blob('docs/sprints/2026-W49-active.md', sha(3)),
        blob('docs/sprints/2026-W40-closed.md', sha(4)),
      ]),
      { [sha(1)]: sprintText('Planning'), [sha(2)]: sprintText('Committed'), [sha(3)]: sprintText('Active'), [sha(4)]: sprintText('Closed') },
    );
    const read = await shownSprintFiles(refs, 'origin/main', 'docs/sprints/');
    expect(read.ok && read.value.map(({ path }) => path)).toEqual([
      'docs/sprints/2026-W51-planning.md',
      'docs/sprints/2026-W50-committed.md',
      'docs/sprints/2026-W49-active.md',
    ]);
  });

  it('reads no active/ entry, subdirectory, symlink, non-sprint or unparsed file', async () => {
    const refs = refsOver(
      answered([
        blob('docs/sprints/2026-W49-active.md', sha(3)),
        blob('docs/sprints/active/active.md', sha(5), '120000'),
        blob('docs/sprints/archive/2026-W30-old.md', sha(6)),
        blob('docs/sprints/link.md', sha(7), '120000'),
        blob('docs/sprints/README.md', sha(8)),
        blob('docs/sprints/2026-W48-odd.md', sha(9)),
        blob('docs/sprints/notes.txt', sha(1)),
      ]),
      {
        [sha(3)]: sprintText('Active'),
        [sha(5)]: '../2026-W49-active.md',
        [sha(6)]: sprintText('Active'),
        [sha(7)]: sprintText('Active'),
        [sha(8)]: '# Sprints\n',
        [sha(9)]: sprintText('Planned'),
      },
    );
    const read = await shownSprintFiles(refs, 'origin/main', 'docs/sprints');
    expect(read).toEqual(
      answered([
        {
          path: 'docs/sprints/2026-W49-active.md',
          text: sprintText('Active'),
          sprint: sprintRecordOf(sprintText('Active'), 'docs/sprints/2026-W49-active.md'),
        },
      ]),
    );
  });

  it('drops a file whose blob the batch lacks', async () => {
    const refs = refsOver(answered([blob('docs/sprints/2026-W49-a.md', sha(3)), blob('docs/sprints/2026-W49-b.md', sha(4))]), {
      [sha(3)]: sprintText('Committed'),
    });
    const read = await shownSprintFiles(refs, 'origin/main', 'docs/sprints');
    expect(read.ok && read.value.map(({ path }) => path)).toEqual(['docs/sprints/2026-W49-a.md']);
  });

  it('answers none for a directory with no sprint file, and fails where the listing or the blobs cannot be read', async () => {
    expect(await shownSprintFiles(refsOver(answered([]), {}), 'origin/main', 'docs/sprints')).toEqual(answered([]));
    expect((await shownSprintFiles(refsOver(failed(), {}), 'origin/main', 'docs/sprints')).ok).toBe(false);
    const listed = answered([blob('docs/sprints/2026-W49-a.md', sha(3))]);
    expect((await shownSprintFiles(refsOver(listed, {}, true), 'origin/main', 'docs/sprints')).ok).toBe(false);
  });
});
