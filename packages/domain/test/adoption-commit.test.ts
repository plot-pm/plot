import { execFileSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import {
  ADOPTION_SNAPSHOT_PATH,
  ADOPTION_SNAPSHOT_VERSION,
  decodeAdoptionSnapshot,
  encodeAdoptionSnapshot,
  type AdoptionSnapshot,
} from '../src/entities/adoption-snapshot.ts';
import {
  adoptionCommitRefusal,
  listDifference,
  porcelainPaths,
  sortAdoption,
  type AdoptionSort,
} from '../src/rules/adoption-commit.ts';
import { adoptionGit, adoptionSnapshotFile, adoptionSnapshotPath } from '../src/adapters/adoption-tree/adoption-tree-git.ts';
import type { StateHome } from '../src/entities/state-home.ts';

const snapshot = (hashes: Record<string, string | null>, head: string | null = 'abc'): AdoptionSnapshot => ({
  v: ADOPTION_SNAPSHOT_VERSION,
  head,
  status: '',
  hashes,
});

describe('porcelainPaths', () => {
  it('lists each path of a NUL-separated reading, both paths of a rename included', () => {
    const status = [' M CLAUDE.md', '?? docs/plans/active/.gitkeep', 'R  new name.md', 'old name.md', 'D  gone.txt', ''].join('\0');
    expect(porcelainPaths(status)).toEqual(['CLAUDE.md', 'docs/plans/active/.gitkeep', 'new name.md', 'old name.md', 'gone.txt']);
  });

  it('reads an empty reading as no paths', () => {
    expect(porcelainPaths('')).toEqual([]);
  });
});

describe('sortAdoption', () => {
  it('commits a path the snapshot did not list', () => {
    expect(sortAdoption(snapshot({}), ['.gitignore', 'b'], {})).toEqual({ committed: ['.gitignore', 'b'], left: [] });
  });

  it('leaves a listed path whose content changed, and a listed path now deleted', () => {
    const sort = sortAdoption(snapshot({ 'CLAUDE.md': 'h1', 'x.txt': 'h2' }), ['x.txt', 'CLAUDE.md'], { 'CLAUDE.md': 'h9', 'x.txt': null });
    expect(sort.left).toEqual([
      { path: 'CLAUDE.md', reason: 'dirty-before' },
      { path: 'x.txt', reason: 'dirty-before' },
    ]);
    expect(sort.committed).toEqual([]);
  });

  it('puts a listed path whose content is unchanged in neither list', () => {
    expect(sortAdoption(snapshot({ 'src/foo.ts': 'h1', gone: null }), ['src/foo.ts', 'gone'], { 'src/foo.ts': 'h1', gone: null })).toEqual({
      committed: [],
      left: [],
    });
  });

  it('puts the snapshot file itself in neither list', () => {
    expect(sortAdoption(snapshot({}), [ADOPTION_SNAPSHOT_PATH], {}).committed).toEqual([]);
  });
});

describe('adoptionCommitRefusal', () => {
  const sort: AdoptionSort = { committed: ['a'], left: [] };
  const readings = { recordedHead: 'abc', head: 'abc', sort, expect: null, listId: 'id' };

  it('lets a commit run where the head, the list and the expectation agree', () => {
    expect(adoptionCommitRefusal(readings)).toBeNull();
    expect(adoptionCommitRefusal({ ...readings, expect: 'id' })).toBeNull();
    expect(adoptionCommitRefusal({ ...readings, recordedHead: null, head: null })).toBeNull();
  });

  it('refuses head-moved where HEAD moved, also from no commit to one', () => {
    expect(adoptionCommitRefusal({ ...readings, head: 'def' })).toBe('head-moved');
    expect(adoptionCommitRefusal({ ...readings, recordedHead: null })).toBe('head-moved');
  });

  it('refuses nothing-to-commit wherever the list is empty', () => {
    expect(adoptionCommitRefusal({ ...readings, sort: { committed: [], left: [{ path: 'x', reason: 'dirty-before' }] } })).toBe(
      'nothing-to-commit',
    );
  });

  it('refuses list-changed where the expected id differs', () => {
    expect(adoptionCommitRefusal({ ...readings, expect: 'other' })).toBe('list-changed');
  });
});

describe('listDifference', () => {
  it('names each path in one list and not the other', () => {
    expect(listDifference(['a', 'b'], ['b', 'c'])).toEqual(['a', 'c']);
    expect(listDifference(['a'], ['a'])).toEqual([]);
  });
});

describe('the adoption snapshot', () => {
  it('round-trips through encode and decode', () => {
    const s = snapshot({ a: 'h', b: null }, null);
    expect(decodeAdoptionSnapshot(encodeAdoptionSnapshot(s))).toEqual(s);
  });

  it('reads empty text, text that is not JSON, and a foreign shape as no snapshot', () => {
    expect(decodeAdoptionSnapshot('')).toBeNull();
    expect(decodeAdoptionSnapshot('{')).toBeNull();
    expect(decodeAdoptionSnapshot('{"v":2}')).toBeNull();
  });
});

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});
const tmp = (): string => {
  const d = mkdtempSync(join(tmpdir(), 'plot-adoption-'));
  dirs.push(d);
  return d;
};
const git = (cwd: string, ...args: string[]): string => execFileSync('git', args, { cwd, encoding: 'utf8' });
const repo = (): string => {
  const r = tmp();
  git(r, 'init', '-q', '-b', 'main');
  git(r, 'config', 'user.email', 'test@example.invalid');
  git(r, 'config', 'user.name', 'Plot Test');
  git(r, 'config', 'commit.gpgsign', 'false');
  return r;
};

describe('adoptionSnapshotFile', () => {
  it('reads no file as no snapshot, and reads back what it wrote', async () => {
    const home = tmp() as StateHome;
    const store = adoptionSnapshotFile(home);
    expect(await store.read()).toEqual({ ok: true, value: null });
    const s = snapshot({ a: 'h' });
    expect((await store.write(s)).ok).toBe(true);
    expect(adoptionSnapshotPath(home)).toBe(join(home, '.plot', 'state', 'adoption.json'));
    expect(await store.read()).toEqual({ ok: true, value: s });
  });

  it('fails a read that breaks and a write that breaks', async () => {
    const home = tmp() as StateHome;
    mkdirSync(join(home, '.plot', 'state', 'adoption.json'), { recursive: true });
    const store = adoptionSnapshotFile(home);
    expect((await store.read()).ok).toBe(false);
    expect((await store.write(snapshot({}))).ok).toBe(false);
  });
});

describe('adoptionGit', () => {
  it('reads an unborn HEAD as null and its branch by name', async () => {
    const r = repo();
    const tree = adoptionGit(r);
    expect(await tree.head()).toEqual({ ok: true, value: null });
    expect(await tree.branch()).toEqual({ ok: true, value: 'main' });
  });

  it('hashes present paths, names a missing path null, and reads status', async () => {
    const r = repo();
    writeFileSync(join(r, 'a.txt'), 'a\n');
    mkdirSync(join(r, 'dir'));
    const tree = adoptionGit(r);
    const status = await tree.status();
    expect(status.ok && porcelainPaths(status.value)).toEqual(['a.txt']);
    const hashes = await tree.hashes(['a.txt', 'missing', 'dir']);
    expect(hashes.ok && hashes.value).toEqual({
      'a.txt': git(r, 'hash-object', 'a.txt').trim(),
      missing: null,
      dir: '',
    });
  });

  it('commits only the named paths and keeps another staged path staged', async () => {
    const r = repo();
    writeFileSync(join(r, 'mine.txt'), 'm\n');
    writeFileSync(join(r, 'staged.txt'), 's\n');
    git(r, 'add', 'staged.txt');
    const tree = adoptionGit(r);
    const sha = await tree.commit(['mine.txt'], 'Adopt Plot');
    expect(sha.ok).toBe(true);
    expect(git(r, 'show', '--name-only', '--format=%s', 'HEAD').trim().split('\n')).toEqual(['Adopt Plot', '', 'mine.txt']);
    expect(git(r, 'status', '--porcelain')).toBe('A  staged.txt\n');
    expect((await tree.head()).ok && (await tree.head())).toEqual({ ok: true, value: sha.ok ? sha.value : '' });
  });

  it('fails with the hook first line and unstages the paths where the commit fails', async () => {
    const r = repo();
    git(r, 'commit', '-q', '--allow-empty', '-m', 'init');
    const hook = join(r, '.git', 'hooks', 'pre-commit');
    writeFileSync(hook, '#!/bin/sh\necho "refused by the hook" >&2\nexit 1\n');
    chmodSync(hook, 0o755);
    writeFileSync(join(r, 'mine.txt'), 'm\n');
    const result = await adoptionGit(r).commit(['mine.txt'], 'Adopt Plot');
    expect(result).toEqual({ ok: false, why: 'failed', reason: 'refused by the hook' });
    expect(git(r, 'status', '--porcelain')).toBe('?? mine.txt\n');
  });

  it('refuses an empty path list and a directory outside any repository', async () => {
    expect((await adoptionGit(repo()).commit([], 'x')).ok).toBe(false);
    const none = adoptionGit(tmp());
    expect((await none.status()).ok).toBe(false);
    expect((await none.hashes(['a'])).ok).toBe(false);
    expect((await none.head()).ok).toBe(false);
    expect((await none.branch()).ok).toBe(false);
    expect((await none.commit(['a'], 'x')).ok).toBe(false);
  });
});
