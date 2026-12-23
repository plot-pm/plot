import { describe, expect, it } from 'vitest';

import { branchForeignReason, foreignStartReason, repoOfRemote, sliceForeignReference, sliceForeignRepo } from '../src/rules/slice-foreign-repo.ts';

const HERE = 'plot-pm/plot';

describe('sliceForeignRepo — where a slice line places its branch', () => {
  it('reads an <owner>/<repo>: prefix at the start of the description', () => {
    expect(sliceForeignRepo('- `feature/x` — quatico-solutions/agent-skills: ship it', HERE)).toBe('quatico-solutions/agent-skills');
    expect(sliceForeignRepo('- `feature/x`: quatico-solutions/agent-skills: ship it', HERE)).toBe('quatico-solutions/agent-skills');
  });

  it('reads the prefix past the comments before the separator', () => {
    expect(sliceForeignRepo('- `feature/x` <!-- waits: feature/y --> — other/repo: ship it', HERE)).toBe('other/repo');
  });

  it('reads no placement from a repository named later in prose', () => {
    expect(sliceForeignRepo('- `feature/x` — port the reader from other/repo: as is', HERE)).toBeNull();
  });

  it('reads a foreign arrow', () => {
    expect(sliceForeignRepo('- `feature/x` — ship it → other/repo#12', HERE)).toBe('other/repo');
    expect(sliceForeignReference('- `feature/x` — ship it → other/repo#12', HERE)).toEqual({ repo: 'other/repo', number: 12 });
    expect(sliceForeignReference('- `feature/x` — ship it → #12', HERE)).toBeNull();
    expect(sliceForeignReference('- `feature/x` — ship it', HERE)).toBeNull();
  });

  it('reads a heading claim by its arrow only, never by a prefix', () => {
    expect(sliceForeignRepo('### Port the reader (Branch: feature/x) → other/repo#12', HERE)).toBe('other/repo');
    expect(sliceForeignRepo('### other/repo: port the reader (Branch: feature/x)', HERE)).toBeNull();
  });

  it('reads a line naming this repository, by prefix or by arrow, as claimed here', () => {
    expect(sliceForeignRepo('- `feature/x` — plot-pm/plot: ship it', HERE)).toBeNull();
    expect(sliceForeignRepo('- `feature/x` — Plot-PM/Plot: ship it', HERE)).toBeNull();
    expect(sliceForeignRepo('- `feature/x` — other/repo: ship it → plot-pm/plot#4', HERE)).toBeNull();
    expect(sliceForeignRepo('- `feature/x` — other/repo: ship it → #4', HERE)).toBeNull();
    expect(sliceForeignRepo('- `feature/x` — ship it', HERE)).toBeNull();
  });

  it('reads every prefix and arrow foreign where this repository is unread', () => {
    expect(sliceForeignRepo('- `feature/x` — plot-pm/plot: ship it', null)).toBe('plot-pm/plot');
    expect(sliceForeignRepo('- `feature/x` — ship it → plot-pm/plot#4', null)).toBe('plot-pm/plot');
  });
});

describe('sliceForeignRepo — a quoted reference places no branch', () => {
  it('reads a reference quoted inside an HTML comment as no reference', () => {
    const line = '- `bug/x` — fix it <!-- tests: a line quoting → other/repo#7 reads native -->';
    expect(sliceForeignRepo(line, HERE)).toBeNull();
    expect(sliceForeignReference(line, HERE)).toBeNull();
  });

  it('reads a reference quoted inside a code span as no reference', () => {
    const line = '- `bug/x` — fix the reading of `→ other/repo#7` on a native line';
    expect(sliceForeignRepo(line, HERE)).toBeNull();
    expect(sliceForeignReference(line, HERE)).toBeNull();
    expect(sliceForeignRepo('- `bug/x` — fix ``a `→ other/repo#7` b`` here', HERE)).toBeNull();
  });

  it('reads a real arrow outside the quotes and ignores the quoted one', () => {
    const line = '- `feature/x` — ship it <!-- tests: `→ other/repo#7` --> → real/repo#12';
    expect(sliceForeignRepo(line, HERE)).toBe('real/repo');
    expect(sliceForeignReference(line, HERE)).toEqual({ repo: 'real/repo', number: 12 });
  });

  it('strips a comment holding an unterminated backtick as a comment only', () => {
    const line = '- `feature/x` — ship it <!-- see `→ other/repo#7 --> → real/repo#12';
    expect(sliceForeignRepo(line, HERE)).toBe('real/repo');
    expect(sliceForeignRepo('- `bug/x` — fix it <!-- see `→ other/repo#7 -->', HERE)).toBeNull();
  });

  it('keeps the line as it is where a backtick is unterminated', () => {
    expect(sliceForeignRepo('- `bug/x` — fix ` it → other/repo#7', HERE)).toBe('other/repo');
  });

  it('reads a short arrow outside the quotes as this repository, and a quoted one as nothing', () => {
    expect(sliceForeignRepo('- `bug/x` — fix it <!-- `→ other/repo#7` --> → #4', HERE)).toBeNull();
    expect(sliceForeignRepo('- `bug/x` — fix it <!-- → #4 --> → other/repo#7', HERE)).toBe('other/repo');
    expect(sliceForeignReference('- `bug/x` — fix it `→ #4` → other/repo#7', HERE)).toEqual({ repo: 'other/repo', number: 7 });
  });
});

describe('repoOfRemote — the repository a remote names', () => {
  it('reads the last two path segments of an ssh and an https remote', () => {
    expect(repoOfRemote('git@github.com:plot-pm/plot.git')).toBe('plot-pm/plot');
    expect(repoOfRemote('https://github.com/plot-pm/plot/')).toBe('plot-pm/plot');
  });

  it('reads no repository from an empty string or a local path', () => {
    expect(repoOfRemote('')).toBeNull();
    expect(repoOfRemote('/tmp/repo')).toBeNull();
    expect(repoOfRemote('https://github.com/plot-pm')).toBeNull();
  });
});

describe('foreignStartReason — why a foreign branch cannot start here', () => {
  it('names the repository the pulse reads', () => {
    expect(foreignStartReason('acme/tools')).toBe('not startable here: it lives in acme/tools');
  });

  it('names another repository where the pulse names none', () => {
    expect(foreignStartReason(undefined)).toBe('not startable here: it lives in another repository');
    expect(foreignStartReason('')).toBe('not startable here: it lives in another repository');
  });
});

describe('branchForeignReason — a pulse branch row read as foreign or native', () => {
  it('words a foreign branch with the repository it lives in', () => {
    expect(branchForeignReason({ state: 'foreign', foreign_repo: 'acme/tools' })).toBe('not startable here: it lives in acme/tools');
  });

  it('reads a branch carrying a foreign repository as foreign whatever its state', () => {
    expect(branchForeignReason({ state: 'open', foreign_repo: 'acme/tools' })).toBe('not startable here: it lives in acme/tools');
  });

  it('answers null for a branch of this repository', () => {
    expect(branchForeignReason({ state: 'open' })).toBeNull();
  });
});
