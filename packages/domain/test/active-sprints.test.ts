import { describe, expect, it } from 'vitest';

import { sprintScopeRef } from '../src/adapters/sprint-scope-ref.ts';
import { answered, failed, type PortResult } from '../src/port-result.ts';
import type { Refs, TreeBlob } from '../src/ports/refs.ts';
import type { Scripts } from '../src/ports/scripts.ts';
import { activeSprintFiles } from '../src/workflows/active-sprints.ts';
import { readSprints } from '../src/workflows/board-card-reads.ts';

const blob = (path: string, sha: string, mode = '100644'): TreeBlob => ({ path, sha, mode });

const SPRINT = [
  '# Sprint: The sprint',
  '',
  '## Status',
  '',
  '- **State:** Active',
  '',
  '### Must Have',
  '',
  '- [ ] [a-plan](../plans/2026-12-01-a-plan.md) — in scope',
  '',
].join('\n');

const LINK_SHA = '1'.repeat(40);
const SPRINT_SHA = '2'.repeat(40);

/**
 * A ref reader over one tree, keyed `<ref> <dir>`. A mode-120000 blob's
 * content is its link target, as git stores it, and `showFile` answers it.
 */
const refsOver = (trees: Record<string, PortResult<readonly TreeBlob[]>>, blobs: Record<string, string>): Refs => {
  const bySha = new Map(Object.entries(blobs));
  const pathsOf = (ref: string): TreeBlob[] =>
    Object.entries(trees).flatMap(([key, read]) => (key.startsWith(`${ref} `) && read.ok ? [...read.value] : []));
  return {
    listBlobs: async (ref: string, dir: string) => trees[`${ref} ${dir}`] ?? failed(),
    showFile: async (ref: string, file: string) => {
      const found = pathsOf(ref).find((b) => b.path === file);
      const text = found === undefined ? undefined : bySha.get(found.sha);
      return text === undefined ? failed() : answered(text);
    },
    readBlobs: async (shas: readonly string[]) =>
      answered(new Map(shas.flatMap((sha) => (bySha.has(sha) ? [[sha, bySha.get(sha)!] as const] : [])))),
    pulse: async () => failed(),
  } as unknown as Refs;
};

/** The layout `plot-sprint-state.sh` writes: `active/<slug>.md -> ../<dated>.md`, mode 120000. */
const linked = (): Refs =>
  refsOver(
    {
      'origin/main docs/sprints': answered([
        blob('docs/sprints/2026-W50-the-sprint.md', SPRINT_SHA),
        blob('docs/sprints/active/the-sprint.md', LINK_SHA, '120000'),
      ]),
    },
    { [SPRINT_SHA]: SPRINT, [LINK_SHA]: '../2026-W50-the-sprint.md' },
  );

const config = (dir: string): Scripts => ({ config: async () => answered(dir) }) as unknown as Scripts;

describe('activeSprintFiles', () => {
  it('reads the sprint a mode-120000 active/ link targets, with its entry name', async () => {
    expect(await activeSprintFiles(linked(), 'origin/main', 'docs/sprints/')).toEqual(
      answered([{ path: 'docs/sprints/2026-W50-the-sprint.md', entry: 'docs/sprints/active/the-sprint.md', text: SPRINT }]),
    );
  });

  it('drops a link that leaves the sprint directory and a link to a missing path, and keeps the others', async () => {
    const refs = refsOver(
      {
        'origin/main docs/sprints': answered([
          blob('docs/sprints/2026-W50-the-sprint.md', SPRINT_SHA),
          blob('docs/sprints/active/escapes.md', '3'.repeat(40), '120000'),
          blob('docs/sprints/active/missing.md', '4'.repeat(40), '120000'),
          blob('docs/sprints/active/the-sprint.md', LINK_SHA, '120000'),
        ]),
      },
      {
        [SPRINT_SHA]: SPRINT,
        [LINK_SHA]: '../2026-W50-the-sprint.md',
        ['3'.repeat(40)]: '../../elsewhere.md',
        ['4'.repeat(40)]: '../2026-W49-gone.md',
      },
    );
    const read = await activeSprintFiles(refs, 'origin/main', 'docs/sprints');
    expect(read.ok && read.value.map(({ entry }) => entry)).toEqual(['docs/sprints/active/the-sprint.md']);
  });

  it('resolves `.` and empty segments, and drops a link above the root, an absolute link and an unreadable link blob', async () => {
    const refs = refsOver(
      {
        'origin/main docs/sprints': answered([
          blob('docs/sprints/2026-W50-the-sprint.md', SPRINT_SHA),
          blob('docs/sprints/active/absolute.md', '5'.repeat(40), '120000'),
          blob('docs/sprints/active/above-root.md', '6'.repeat(40), '120000'),
          blob('docs/sprints/active/dotted.md', LINK_SHA, '120000'),
          blob('docs/sprints/active/unreadable.md', '7'.repeat(40), '120000'),
        ]),
      },
      {
        [SPRINT_SHA]: SPRINT,
        [LINK_SHA]: './..//2026-W50-the-sprint.md\n',
        ['5'.repeat(40)]: '/docs/sprints/2026-W50-the-sprint.md',
        ['6'.repeat(40)]: '../../../../2026-W50-the-sprint.md',
      },
    );
    const read = await activeSprintFiles(refs, 'origin/main', 'docs/sprints');
    expect(read.ok && read.value.map(({ path, entry }) => [entry, path])).toEqual([
      ['docs/sprints/active/dotted.md', 'docs/sprints/2026-W50-the-sprint.md'],
    ]);
  });

  it('reads a regular file under active/ as itself', async () => {
    const refs = refsOver(
      { 'origin/main docs/sprints': answered([blob('docs/sprints/active/2026-W50-s.md', SPRINT_SHA)]) },
      { [SPRINT_SHA]: SPRINT },
    );
    expect(await activeSprintFiles(refs, 'origin/main', 'docs/sprints')).toEqual(
      answered([{ path: 'docs/sprints/active/2026-W50-s.md', entry: 'docs/sprints/active/2026-W50-s.md', text: SPRINT }]),
    );
  });

  it('fails where the blobs cannot be read, and drops a target the batch does not return', async () => {
    const unreadable = { ...linked(), readBlobs: async () => failed() } as Refs;
    expect((await activeSprintFiles(unreadable, 'origin/main', 'docs/sprints')).ok).toBe(false);
    const missing = { ...linked(), readBlobs: async () => answered(new Map<string, string>()) } as Refs;
    expect(await activeSprintFiles(missing, 'origin/main', 'docs/sprints')).toEqual(answered([]));
  });

  it('fails where the listing cannot be read, and answers none for a directory with no active entry', async () => {
    expect((await activeSprintFiles(refsOver({}, {}), 'origin/main', 'docs/sprints')).ok).toBe(false);
    const bare = refsOver({ 'origin/main docs/sprints': answered([blob('docs/sprints/2026-W50-s.md', SPRINT_SHA)]) }, {});
    expect(await activeSprintFiles(bare, 'origin/main', 'docs/sprints')).toEqual(answered([]));
  });
});

describe('readers over a mode-120000 active/ link', () => {
  it('readSprints lists the sprint the link targets', async () => {
    const read = await readSprints(linked(), 'origin/main', 'docs/sprints/');
    expect(read.ok && read.value.map(({ path, sprint }) => [path, sprint.slug, sprint.phase])).toEqual([
      ['docs/sprints/2026-W50-the-sprint.md', 'the-sprint', 'Active'],
    ]);
  });

  it('sprintScopeRef reads the same scope through the shared resolver', async () => {
    const scope = await sprintScopeRef(linked(), config('docs/sprints'), 'origin/main');
    expect(scope.read).toBe('scope');
    if (scope.read !== 'scope') return;
    expect(scope.sprint.slug).toBe('the-sprint');
    expect(scope.slugs).toEqual(['a-plan']);
  });
});
