import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import { stateReceiptsFile } from '../src/adapters/state-receipts/state-receipts-file.ts';
import {
  ADMITTED_BY_CYCLE,
  admissionLinesOf,
  admissionTransitionOf,
  admittedReceiptKey,
  effectivePaths,
  issueReceiptKey,
  issueTransitionOf,
  issuesOf,
  receiptOf,
  lifecycleKindOf,
  normalizedPath,
  owningCommand,
  pickedClears,
  pickedTransitionOf,
  slugOf,
  sprintVerb,
  squashOfStateTip,
  renamedFromOf,
  SPIKE_APPROVED_FIELD,
  stateTransitionOf,
  stateTransitionRefusal,
  stateTransitionsOf,
  statusStateOf,
  takesModifiedOf,
} from '../src/rules/state-transition.ts';

const doc = (state: string): string => `# P\n\n## Status\n\n- **State:** ${state}\n- **Type:** feature\n`;

describe('statusStateOf', () => {
  it('reads the State value in the Status section', () => {
    expect(statusStateOf(doc('Approved'))).toBe('Approved');
  });

  it('reads the legacy Phase key', () => {
    expect(statusStateOf('## Status\n\nPhase: Draft  \n')).toBe('Draft');
  });

  it('reads a bare, unbolded line', () => {
    expect(statusStateOf('## Status\nstate: Active\n')).toBe('Active');
  });

  it('ignores a State line quoted in another section', () => {
    expect(statusStateOf('## Notes\n\n- **State:** Delivered\n\n## Status\n\n- **State:** Draft\n')).toBe('Draft');
  });

  it('returns the empty string when the Status section holds no State line', () => {
    expect(statusStateOf('## Notes\n\n- **State:** Delivered\n\n## Status\n\n- **Type:** feature\n')).toBe('');
    expect(statusStateOf('')).toBe('');
  });

  it('takes the first match', () => {
    expect(statusStateOf('## Status\n- State: A\n- State: B\n')).toBe('A');
  });

  it('skips fenced lines, a fenced heading included', () => {
    expect(statusStateOf('```\n## Status\n- State: Draft\n```\n\n## Status\n\n- State: Approved\n')).toBe('Approved');
    expect(statusStateOf('## Status\n\n~~~\n- State: Draft\n~~~\n- State: Approved\n')).toBe('Approved');
  });

  it('reads State over an earlier Phase line, and Phase where State holds no value', () => {
    expect(statusStateOf('## Status\n- Phase: Draft\n- State: Approved\n')).toBe('Approved');
    expect(statusStateOf('## Status\n- State:\n- Phase: Draft\n')).toBe('Draft');
  });
});

/** A plan that reads `state` today, with a `Phase:` line before `State:` and a fenced example after it. */
const decorated = (state: string, issue = ''): string =>
  `# P\n\n## Status\n\n- **Phase:** ${state}\n- **State:** ${state}\n${issue === '' ? '' : `- **Issue:** ${issue}\n`}- **Type:** feature\n\n\`\`\`\n- **State:** Draft\n\`\`\`\n`;

describe('statusStateOf callers, for a plan that reads right today', () => {
  it('leaves the transition guard unchanged', () => {
    const path = 'docs/plans/2026-01-01-x.md';
    expect(stateTransitionOf(path, 'plan', decorated('Approved'), decorated('Delivered'))).toEqual({
      path, kind: 'plan', before: 'Approved', after: 'Delivered',
    });
    expect(stateTransitionOf(path, 'plan', decorated('Approved'), decorated('Approved'))).toBeNull();
  });

  it('leaves the issue-owing check unchanged', () => {
    const path = 'docs/plans/2026-01-01-x.md';
    expect(issueTransitionOf(path, 'plan', decorated('Released', '#1'), decorated('Released', '#1, #2')).map((t) => t.after)).toEqual(['2']);
    expect(issueTransitionOf(path, 'plan', decorated('Draft', '#1'), decorated('Draft', '#1, #2'))).toEqual([]);
  });
});

describe('lifecycleKindOf', () => {
  it('names a plan and a sprint by directory, tolerating a trailing slash in the config', () => {
    expect(lifecycleKindOf('docs/plans/2026-01-01-x.md', 'docs/plans/', 'docs/sprints/')).toBe('plan');
    expect(lifecycleKindOf('docs/plans/active/x.md', 'docs/plans', 'docs/sprints')).toBe('plan');
    expect(lifecycleKindOf('docs/sprints/2026-W01-s.md', 'docs/plans/', 'docs/sprints/')).toBe('sprint');
  });

  it('names no kind for any other path', () => {
    expect(lifecycleKindOf('docs/plans-extra/x.md', 'docs/plans/', 'docs/sprints/')).toBeNull();
    expect(lifecycleKindOf('README.md', 'docs/plans/', 'docs/sprints/')).toBeNull();
  });
});

describe('slugOf', () => {
  it('cuts a plan at three dashes and a sprint at two', () => {
    expect(slugOf('plan', 'docs/plans/2026-01-01-the-x-y.md')).toBe('the-x-y');
    expect(slugOf('sprint', 'docs/sprints/2026-W01-s.md')).toBe('s');
  });

  it('returns what is left when the name has fewer dashes than the cut', () => {
    expect(slugOf('plan', 'docs/plans/odd.md')).toBe('odd');
    expect(slugOf('sprint', 'docs/sprints/2026-W01.md')).toBe('W01');
  });
});

describe('sprintVerb and owningCommand', () => {
  it('maps a sprint state to its verb, committing for any other', () => {
    expect(sprintVerb('Active')).toBe('start');
    expect(sprintVerb('closed')).toBe('close');
    expect(sprintVerb('Committed')).toBe('commit');
    expect(sprintVerb('Planned')).toBe('commit');
  });

  it('names /plot-approve for Approved and /plot-deliver for Delivered', () => {
    expect(owningCommand('plan', 'x', 'Approved')).toBe('/plot-approve x  (or: bash skills/plot/scripts/plot-approve.sh x)');
    expect(owningCommand('plan', 'x', 'delivered')).toBe('/plot-deliver x  (or: bash skills/plot/scripts/plot-deliver.sh x)');
  });

  it('names /plot-reject for Delivered -> Approved and /plot-approve for an earlier from-state', () => {
    expect(owningCommand('plan', 'x', 'Approved', 'Delivered')).toBe(
      '/plot-reject x  (or: bash skills/plot/scripts/plot-undeliver.sh x --why <reason>)',
    );
    for (const from of ['Draft', 'Design', '']) {
      expect(owningCommand('plan', 'x', 'Approved', from)).toContain('/plot-approve x');
    }
  });

  it('names the needs-design bundle for Design', () => {
    expect(owningCommand('plan', 'x', 'Design')).toBe(
      'needs-design x  (or: node skills/plot/scripts/board/plot-needs-design.mjs x --who <handle>)',
    );
  });

  it('names the supersede bundle for Superseded', () => {
    expect(owningCommand('plan', 'x', 'Superseded')).toBe(
      'node skills/plot/scripts/board/plot-supersede.mjs --by <successor-slug> x --who <handle>',
    );
  });

  it('names the sprint command with its verb', () => {
    expect(owningCommand('sprint', 's', 'Active')).toBe(
      '/plot-sprint s start  (or: bash skills/plot/scripts/plot-sprint-state.sh s Active)',
    );
  });

  it('names the lifecycle for a state no command writes', () => {
    const text = owningCommand('plan', 'x', 'Planned');
    expect(text).toContain('Draft > Design > Approved > Delivered > Released');
    expect(text).toContain("no command writes 'Planned'");
  });
});

describe('stateTransitionOf', () => {
  const at = (head: string | null, working: string | null) =>
    stateTransitionOf('docs/plans/2026-01-01-x.md', 'plan', head, working);

  it('finds a changed value', () => {
    expect(at(doc('Draft'), doc('Approved'))).toEqual({
      path: 'docs/plans/2026-01-01-x.md',
      kind: 'plan',
      before: 'Draft',
      after: 'Approved',
    });
  });

  it('passes a creation: no HEAD version', () => {
    expect(at(null, doc('Draft'))).toBeNull();
  });

  it('passes a working copy that cannot be read', () => {
    expect(at(doc('Draft'), null)).toBeNull();
  });

  it('finds an added State line: a transition from none', () => {
    expect(at('# P\n', doc('Draft'))).toMatchObject({ before: '', after: 'Draft' });
  });

  it('finds a removed State line: a transition to none', () => {
    expect(at(doc('Draft'), '# P\n\n## Status\n')).toMatchObject({ before: 'Draft', after: '' });
  });

  it('passes a HEAD version and a working copy that both hold no State value', () => {
    expect(at('# P\n', '# P\n\nmore\n')).toBeNull();
  });

  it('reads a deleted same-slug file as the before of a creation', () => {
    const renamed = { path: 'docs/plans/2025-12-01-x.md', head: doc('Design') };
    expect(stateTransitionOf('docs/plans/2026-01-01-x.md', 'plan', null, doc('Approved'), renamed)).toEqual({
      path: 'docs/plans/2026-01-01-x.md',
      kind: 'plan',
      before: 'Design',
      after: 'Approved',
      renamedFrom: 'docs/plans/2025-12-01-x.md',
    });
  });

  it('passes a rename that keeps the value', () => {
    const renamed = { path: 'docs/plans/2025-12-01-x.md', head: doc('Design') };
    expect(stateTransitionOf('docs/plans/2026-01-01-x.md', 'plan', null, doc('Design'), renamed)).toBeNull();
  });

  it('passes an unchanged value while the rest of the file changes', () => {
    expect(at(doc('Draft'), `${doc('Draft')}\n## Notes\n\nmore\n`)).toBeNull();
  });

  it('finds a value no lifecycle admits', () => {
    expect(at(doc('Draft'), doc('Planned'))?.after).toBe('Planned');
  });

  const P = 'docs/plans/2026-01-01-x.md';
  const parent = (text: string | null, base: string | null, contained = true) => ({ text, base, contained });

  it('passes a merge whose staged text equals a contained parent and whose merge base holds HEAD\'s value', () => {
    expect(stateTransitionOf(P, 'plan', doc('Approved'), doc('Delivered'), null, [parent(doc('Delivered'), doc('Approved'))])).toBeNull();
  });

  it('refuses checkout --theirs of a backward move: HEAD Delivered, other parent Approved, merge base Approved', () => {
    expect(
      stateTransitionOf(P, 'plan', doc('Delivered'), doc('Approved'), null, [parent(doc('Approved'), doc('Approved'))]),
    ).toMatchObject({ before: 'Delivered', after: 'Approved' });
  });

  it('refuses a matching parent that origin/main does not contain', () => {
    expect(
      stateTransitionOf(P, 'plan', doc('Approved'), doc('Delivered'), null, [parent(doc('Delivered'), doc('Approved'), false)]),
    ).toMatchObject({ before: 'Approved', after: 'Delivered' });
  });

  it('refuses a matching parent whose merge base cannot be read', () => {
    expect(
      stateTransitionOf(P, 'plan', doc('Approved'), doc('Delivered'), null, [parent(doc('Delivered'), null)]),
    ).toMatchObject({ before: 'Approved', after: 'Delivered' });
  });

  it('matches any one of several other parents, not only the first', () => {
    expect(
      stateTransitionOf(P, 'plan', doc('Approved'), doc('Delivered'), null, [
        parent(doc('Approved'), doc('Approved')),
        parent(doc('Delivered'), doc('Approved')),
      ]),
    ).toBeNull();
  });

  it('keeps requiring a receipt when the staged text matches no other parent', () => {
    expect(
      stateTransitionOf(P, 'plan', doc('Approved'), doc('Delivered'), null, [parent(doc('Approved'), doc('Approved'))]),
    ).toMatchObject({ before: 'Approved', after: 'Delivered' });
  });

  it('still refuses a merge whose staged text differs from the other parent by a non-State line, with the State value also changed', () => {
    const otherParent = `${doc('Delivered')}\n## Notes\n\noriginal\n`;
    const staged = `${doc('Delivered')}\n## Notes\n\nhand-edited\n`;
    expect(stateTransitionOf(P, 'plan', doc('Approved'), staged, null, [parent(otherParent, doc('Approved'))])).toMatchObject({
      before: 'Approved',
      after: 'Delivered',
    });
  });

  it('never clears a removal via the merge-equality bypass', () => {
    const noState = '# P\n\n## Status\n';
    expect(stateTransitionOf(P, 'plan', doc('Draft'), noState, null, [parent(noState, doc('Draft'))])).toMatchObject({
      before: 'Draft',
      after: '',
    });
  });

  it('reads the merge base against the rename source for a renamed plan', () => {
    const renamed = { path: P, head: doc('Delivered') };
    expect(
      stateTransitionOf('docs/plans/2026-02-02-x.md', 'plan', null, doc('Approved'), renamed, [parent(doc('Approved'), doc('Approved'))]),
    ).toMatchObject({ before: 'Delivered', after: 'Approved', renamedFrom: P });
    expect(
      stateTransitionOf('docs/plans/2026-02-02-x.md', 'plan', null, doc('Approved'), renamed, [parent(doc('Approved'), doc('Delivered'))]),
    ).toBeNull();
  });

  it('reads HEAD-only equality as no transition, spending no receipt', () => {
    expect(stateTransitionOf('docs/plans/2026-01-01-x.md', 'plan', doc('Approved'), doc('Approved'), null, [])).toBeNull();
  });
});

describe('renamedFromOf', () => {
  const old = (path: string) => ({ path, head: doc('Design') });
  const find = (path: string, deleted: ReturnType<typeof old>[]) =>
    renamedFromOf(path, 'plan', deleted, 'docs/plans/', 'docs/sprints/');

  it('finds the deleted file with the same slug under another date', () => {
    expect(find('docs/plans/2026-02-02-x.md', [old('docs/plans/2026-01-01-x.md')])?.path).toBe(
      'docs/plans/2026-01-01-x.md',
    );
  });

  it('ignores a deletion with another slug', () => {
    expect(find('docs/plans/2026-02-02-x.md', [old('docs/plans/2026-01-01-y.md')])).toBeNull();
  });

  it('ignores a deletion of another kind', () => {
    expect(find('docs/plans/2026-02-02-x.md', [old('docs/sprints/2026-W01-x.md')])).toBeNull();
  });
});

describe('stateTransitionsOf', () => {
  const file = (text: string) => ({ text, link: false });
  const link = (target: string) => ({ text: target, link: true });
  const read = (
    path: string,
    head: { text: string; link: boolean } | null,
    committed: { text: string; link: boolean } | null,
    otherParents?: { version: { text: string; link: boolean } | null; base: { text: string; link: boolean } | null; contained: boolean }[],
  ) => ({ path, kind: 'plan' as const, head, committed, otherParents });
  const of = (...readings: ReturnType<typeof read>[]) => stateTransitionsOf(readings, 'docs/plans/', 'docs/sprints/');

  it('finds a changed value', () => {
    expect(of(read('docs/plans/2026-01-01-x.md', file(doc('Draft')), file(doc('Approved'))))).toEqual([
      { path: 'docs/plans/2026-01-01-x.md', kind: 'plan', before: 'Draft', after: 'Approved' },
    ]);
  });

  it('reads a deleted same-slug plan as the before of an added one', () => {
    expect(
      of(
        read('docs/plans/2026-01-01-x.md', file(doc('Design')), null),
        read('docs/plans/2026-02-02-x.md', null, file(doc('Draft'))),
      ),
    ).toEqual([
      {
        path: 'docs/plans/2026-02-02-x.md',
        kind: 'plan',
        before: 'Design',
        after: 'Draft',
        renamedFrom: 'docs/plans/2026-01-01-x.md',
      },
    ]);
  });

  it('passes a symlink added, removed or moved between index directories', () => {
    expect(of(read('docs/plans/active/x.md', null, link('../2026-01-01-x.md')))).toEqual([]);
    expect(of(read('docs/plans/active/x.md', link('../2026-01-01-x.md'), null))).toEqual([]);
    expect(
      of(
        read('docs/plans/delivered/x.md', link('../2026-01-01-x.md'), null),
        read('docs/plans/active/x.md', null, link('../2026-01-01-x.md')),
      ),
    ).toEqual([]);
  });

  it('never reads a deleted symlink as the before of an added plan', () => {
    expect(
      of(read('docs/plans/active/x.md', link('../2026-01-01-x.md'), null), read('docs/plans/2026-02-02-x.md', null, file(doc('Draft')))),
    ).toEqual([]);
  });

  it('never reads an added symlink as a rename of a deleted plan', () => {
    expect(
      of(read('docs/plans/2026-01-01-x.md', file(doc('Design')), null), read('docs/plans/active/x.md', null, link('../2026-01-01-x.md'))),
    ).toEqual([]);
  });

  it('reads a plan that replaces a symlink as a creation', () => {
    expect(of(read('docs/plans/2026-01-01-x.md', link('elsewhere.md'), file(doc('Draft'))))).toEqual([]);
  });

  it('reads a symlink that replaces a plan as a deletion', () => {
    expect(of(read('docs/plans/2026-01-01-x.md', file(doc('Draft')), link('elsewhere.md')))).toEqual([]);
  });

  const mp = (
    version: { text: string; link: boolean } | null,
    base: { text: string; link: boolean } | null,
    contained = true,
  ) => ({ version, base, contained });
  const P = 'docs/plans/2026-01-01-x.md';
  const refused = [{ path: P, kind: 'plan', before: 'Approved', after: 'Delivered' }];

  it('passes a merge commit whose staged text equals a contained parent whose merge base holds HEAD\'s value', () => {
    expect(of(read(P, file(doc('Approved')), file(doc('Delivered')), [mp(file(doc('Delivered')), file(doc('Approved')))]))).toEqual([]);
  });

  it('refuses checkout --theirs of a backward move', () => {
    expect(of(read(P, file(doc('Delivered')), file(doc('Approved')), [mp(file(doc('Approved')), file(doc('Approved')))]))).toEqual([
      { path: P, kind: 'plan', before: 'Delivered', after: 'Approved' },
    ]);
  });

  it('matches the second of several other parents in an octopus merge, each read against its own merge base', () => {
    expect(
      of(
        read(P, file(doc('Approved')), file(doc('Delivered')), [
          mp(file(doc('Approved')), file(doc('Approved'))),
          mp(file(doc('Delivered')), file(doc('Approved'))),
        ]),
      ),
    ).toEqual([]);
  });

  it('refuses an octopus merge whose matching parent is not contained, though another parent is', () => {
    expect(
      of(
        read(P, file(doc('Approved')), file(doc('Delivered')), [
          mp(file(doc('Approved')), file(doc('Approved'))),
          mp(file(doc('Delivered')), file(doc('Approved')), false),
        ]),
      ),
    ).toEqual(refused);
  });

  it('keeps requiring a receipt when no other parent is readable or matching', () => {
    expect(of(read(P, file(doc('Approved')), file(doc('Delivered')), [mp(null, file(doc('Approved')))]))).toEqual(refused);
  });

  it('reads a symlink among the other parents or at a merge base as no text, same as head and committed', () => {
    expect(of(read(P, file(doc('Approved')), file(doc('Delivered')), [mp(link(doc('Delivered')), file(doc('Approved')))]))).toEqual(refused);
    expect(of(read(P, file(doc('Approved')), file(doc('Delivered')), [mp(file(doc('Delivered')), link(doc('Approved')))]))).toEqual(refused);
  });

  it('reads a rename\'s merge base at the rename source', () => {
    const NEW = 'docs/plans/2026-02-02-x.md';
    const renameMerge = (sourceBase: string) =>
      of(
        read(P, file(doc('Delivered')), null, [mp(null, file(sourceBase))]),
        read(NEW, null, file(doc('Approved')), [mp(file(doc('Approved')), null)]),
      );
    expect(renameMerge(doc('Approved'))).toEqual([
      { path: NEW, kind: 'plan', before: 'Delivered', after: 'Approved', renamedFrom: P },
    ]);
    expect(renameMerge(doc('Delivered'))).toEqual([]);
  });
});

describe('takesModifiedOf', () => {
  it('reads -a, -am and --all as taking the modified tracked files', () => {
    expect(takesModifiedOf('git commit -a -m x')).toBe(true);
    expect(takesModifiedOf('git commit -am x')).toBe(true);
    expect(takesModifiedOf('git commit -m x -a')).toBe(true);
    expect(takesModifiedOf('git commit -m x -am')).toBe(true);
    expect(takesModifiedOf('git commit --all -m x')).toBe(true);
  });

  it('reads -am with the message quoted against it', () => {
    expect(takesModifiedOf('git commit -am"msg"')).toBe(true);
    expect(takesModifiedOf("git commit -am'msg'")).toBe(true);
    expect(takesModifiedOf('git commit -a"msg"')).toBe(true);
  });

  it('reads -a before a newline, and at the start of the text', () => {
    expect(takesModifiedOf('git commit -a\n')).toBe(true);
    expect(takesModifiedOf('-a')).toBe(true);
  });

  it('reads a plain commit, and a flag that only starts with -a, as the index only', () => {
    expect(takesModifiedOf('git commit -m x')).toBe(false);
    expect(takesModifiedOf('git commit --amend -m x')).toBe(false);
    expect(takesModifiedOf('git commit -m x-am')).toBe(false);
  });
});

describe('normalizedPath', () => {
  it('drops . and empty segments and resolves ..', () => {
    expect(normalizedPath('./docs//plans/./p.md')).toBe('docs/plans/p.md');
    expect(normalizedPath('sub/../docs/plans/p.md')).toBe('docs/plans/p.md');
  });

  it('normalises the root, and a .. above it, to the empty string', () => {
    expect(normalizedPath('.')).toBe('');
    expect(normalizedPath('sub/..')).toBe('');
    expect(normalizedPath('../..')).toBe('');
  });
});

describe('effectivePaths', () => {
  const readings = {
    staged: ['docs/plans/s.md', 'b.md'],
    workingChanges: ['docs/plans/w.md', 'docs/plans/s.md', 'a.md'],
    showPrefix: '',
  };
  const at = (showPrefix: string) => ({ ...readings, showPrefix });

  it('carries the staged text of each staged path for a plain commit, sorted', () => {
    expect(effectivePaths(readings, 'git commit -m x')).toEqual([
      { path: 'b.md', carries: 'index' },
      { path: 'docs/plans/s.md', carries: 'index' },
    ]);
  });

  it('carries every working copy for -a, and the staged text of a path with no working change', () => {
    expect(effectivePaths(readings, 'git commit -am"msg"')).toEqual([
      { path: 'a.md', carries: 'working' },
      { path: 'b.md', carries: 'index' },
      { path: 'docs/plans/s.md', carries: 'working' },
      { path: 'docs/plans/w.md', carries: 'working' },
    ]);
  });

  it('carries every working copy for a chained tree flag', () => {
    for (const flag of ['-A', '--all', '.', '-u', '--update']) {
      const carried = effectivePaths(readings, `git add ${flag} && git commit -m x`);
      expect(carried.filter((entry) => entry.carries === 'working').map((entry) => entry.path)).toEqual([
        'a.md',
        'docs/plans/s.md',
        'docs/plans/w.md',
      ]);
    }
  });

  it('carries every working copy for a glob pathspec', () => {
    for (const spec of ['docs/plans/*.md', 'docs/plans/?.md', 'docs/plans/[sw].md']) {
      const carried = effectivePaths(readings, `git add ${spec} && git commit -m x`);
      expect(carried.map((entry) => entry.path)).toContain('docs/plans/w.md');
    }
  });

  it('carries every working copy for an absolute pathspec, quoted or not', () => {
    for (const spec of ['/repo/docs/plans/w.md', '"/repo/docs/plans/w.md"']) {
      expect(effectivePaths(readings, `git add ${spec} && git commit -m x`)).toContainEqual({
        path: 'docs/plans/w.md',
        carries: 'working',
      });
    }
  });

  it('carries what a directory pathspec holds, and nothing beside it', () => {
    expect(effectivePaths(readings, 'git add docs/plans && git commit -m x')).toEqual([
      { path: 'b.md', carries: 'index' },
      { path: 'docs/plans', carries: 'working' },
      { path: 'docs/plans/s.md', carries: 'working' },
      { path: 'docs/plans/w.md', carries: 'working' },
    ]);
  });

  it('carries a literal pathspec under the show-prefix, normalised and unquoted', () => {
    // The shared walker blanks a quoted span to its bare delimiters before
    // this reads it ({@link withoutQuotes}), so a quoted spec never survives
    // as its own text — './x.md' joins the show-prefix as the empty string.
    expect(effectivePaths(at('sub/'), "git add ../docs/plans/w.md './x.md' && git commit -m x")).toEqual([
      { path: 'b.md', carries: 'index' },
      { path: 'docs/plans/s.md', carries: 'index' },
      { path: 'docs/plans/w.md', carries: 'working' },
      { path: 'sub', carries: 'working' },
    ]);
  });

  it('carries every working copy for a pathspec that normalises to the root', () => {
    expect(
      effectivePaths(at('sub/'), 'git add .. && git commit -m x').filter((entry) => entry.carries === 'working'),
    ).toHaveLength(3);
  });

  it('keeps every chained add in scope when commitArgs is given and inRoot is left at its default', () => {
    expect(effectivePaths(readings, 'git add b.md && git commit -m x', ['-m', 'x'])).toEqual([
      { path: 'b.md', carries: 'working' },
      { path: 'docs/plans/s.md', carries: 'index' },
    ]);
  });
});

describe('stateTransitionRefusal', () => {
  it('allows when no transition is uncleared', () => {
    expect(stateTransitionRefusal([])).toBeNull();
  });

  it('names each file, its transition and the owning command', () => {
    const text = stateTransitionRefusal([
      { path: 'docs/plans/2026-01-01-x.md', kind: 'plan', before: 'Approved', after: 'Delivered' },
      { path: 'docs/sprints/2026-W01-s.md', kind: 'sprint', before: 'Committed', after: 'Active' },
    ]);
    expect(text).toContain('a lifecycle field has one writer');
    expect(text).toContain('Approved -> Delivered, written by hand.');
    expect(text).toContain('/plot-deliver x');
    expect(text).not.toContain('/plot-approve x');
    expect(text).toContain('/plot-sprint s start');
    expect(text).toContain('a missing transition is the gap');
  });

  it('names a removal, an addition and a rename', () => {
    const text = stateTransitionRefusal([
      { path: 'docs/plans/2026-01-01-x.md', kind: 'plan', before: 'Design', after: '' },
      { path: 'docs/plans/2026-01-01-y.md', kind: 'plan', before: '', after: 'Approved' },
      { path: 'docs/plans/2026-02-02-z.md', kind: 'plan', before: 'Design', after: 'Approved', renamedFrom: 'docs/plans/2026-01-01-z.md' },
    ]);
    expect(text).toContain('Design -> (line removed), written by hand.');
    expect(text).toContain("No command removes a 'State:' line");
    expect(text).toContain('(no State line) -> Approved, written by hand.');
    expect(text).toContain('Design -> Approved, written by hand (renamed from docs/plans/2026-01-01-z.md).');
  });
});

describe('pickedTransitionOf', () => {
  it('reads the State line when no field is given', () => {
    expect(pickedTransitionOf(undefined, doc('Draft'), doc('Design'))).toEqual({ before: 'Draft', after: 'Design' });
  });

  it('reads the Spike approved record when the field is given', () => {
    const before = '# P\n\n## Status\n\n- **State:** Design\n';
    const after = '# P\n\n## Status\n\n- **State:** Design\n- **Spike approved:** 2026-10-10, J\n';
    expect(pickedTransitionOf(SPIKE_APPROVED_FIELD, before, after)).toEqual({ before: '', after: '2026-10-10, J' });
  });

  it('reads an absent side as empty', () => {
    expect(pickedTransitionOf(undefined, null, doc('Approved'))).toEqual({ before: '', after: 'Approved' });
    expect(pickedTransitionOf(undefined, doc('Approved'), null)).toEqual({ before: 'Approved', after: '' });
  });
});

describe('pickedClears', () => {
  const transition = { path: 'docs/plans/2026-01-01-x.md', kind: 'plan' as const, before: 'Draft', after: 'Design' };

  it('clears when the picked commit made the identical change', () => {
    expect(pickedClears(transition, 'Draft', 'Design')).toBe(true);
  });

  it('does not clear a different before or after', () => {
    expect(pickedClears(transition, 'Design', 'Draft')).toBe(false);
    expect(pickedClears(transition, 'Draft', 'Approved')).toBe(false);
  });
});

const planWith = (state: string, issue: string): string =>
  `# P\n\n## Status\n\n- **State:** ${state}\n${issue === '' ? '' : `- **Issue:** ${issue}\n`}- **Type:** feature\n`;
const PLAN = 'docs/plans/2026-01-01-x.md';

describe('issuesOf', () => {
  it('reads #N and PROJ-N keys from the Status section only', () => {
    expect(issuesOf(planWith('Released', '#2757, #2697, PROJ-12, #2757'))).toEqual(['2757', '2697', 'PROJ-12']);
    expect(issuesOf('# P\n\n- **Issue:** #1\n\n## Status\n\n- **State:** Draft\n')).toEqual([]);
    expect(issuesOf(planWith('Draft', ''))).toEqual([]);
  });
});

describe('issueTransitionOf', () => {
  it('answers the issue a Released plan gains, keyed per issue (commit 0e8c71e28)', () => {
    const transitions = issueTransitionOf(PLAN, 'plan', planWith('Released', '#2757'), planWith('Released', '#2757, #2697'));
    expect(transitions).toHaveLength(1);
    expect(transitions[0]).toMatchObject({ path: PLAN, field: 'Issue 2697', after: '2697' });
    expect(receiptOf(transitions[0]!)).toEqual({ key: issueReceiptKey(PLAN, '2697'), value: '2697' });
    expect(issueReceiptKey(PLAN, '2697')).toBe(`${PLAN}#Issue 2697`);
  });

  it('answers one transition per gained issue', () => {
    const transitions = issueTransitionOf(PLAN, 'plan', planWith('Approved', '#1'), planWith('Approved', '#1, #2, #3'));
    expect(transitions.map((t) => t.after)).toEqual(['2', '3']);
  });

  it('owes nothing on a Draft or Design plan', () => {
    expect(issueTransitionOf(PLAN, 'plan', planWith('Draft', '#1'), planWith('Draft', '#1, #2'))).toEqual([]);
    expect(issueTransitionOf(PLAN, 'plan', planWith('Design', ''), planWith('Design', '#2'))).toEqual([]);
  });

  it('owes nothing for a removed key, an unchanged line, a sprint, a creation or an unreadable copy', () => {
    expect(issueTransitionOf(PLAN, 'plan', planWith('Released', '#1, #2'), planWith('Released', '#1'))).toEqual([]);
    expect(issueTransitionOf(PLAN, 'plan', planWith('Released', '#1'), planWith('Released', '#1'))).toEqual([]);
    expect(issueTransitionOf(PLAN, 'sprint', planWith('Active', '#1'), planWith('Active', '#1, #2'))).toEqual([]);
    expect(issueTransitionOf(PLAN, 'plan', null, planWith('Released', '#1'))).toEqual([]);
    expect(issueTransitionOf(PLAN, 'plan', planWith('Released', '#1'), null)).toEqual([]);
  });

  it('judges the state after the commit: a plan approved in the same commit owes the gained issue', () => {
    expect(issueTransitionOf(PLAN, 'plan', planWith('Draft', '#1'), planWith('Approved', '#1, #2'))).toHaveLength(1);
  });

  it('passes a merge whose text equals another parent, and reads a rename source as HEAD', () => {
    const working = planWith('Released', '#1, #2');
    const head = planWith('Released', '#1');
    expect(issueTransitionOf(PLAN, 'plan', head, working, null, [{ text: working, base: head, contained: true }])).toEqual([]);
    expect(issueTransitionOf(PLAN, 'plan', head, working, null, [{ text: working, base: head, contained: false }])).toHaveLength(1);
    expect(issueTransitionOf(PLAN, 'plan', head, working, null, [{ text: working, base: working, contained: true }])).toHaveLength(1);
    const renamed = issueTransitionOf('docs/plans/2026-02-02-x.md', 'plan', null, working, { path: PLAN, head: planWith('Released', '#1') });
    expect(renamed).toHaveLength(1);
    expect(renamed[0]?.renamedFrom).toBe(PLAN);
  });

  it('joins stateTransitionsOf and refuses by naming --only-issue', () => {
    const readings = [
      {
        path: PLAN,
        kind: 'plan' as const,
        head: { text: planWith('Released', '#1'), link: false },
        committed: { text: planWith('Released', '#1, #2'), link: false },
      },
    ];
    const found = stateTransitionsOf(readings, 'docs/plans', 'docs/sprints');
    expect(found.map((t) => t.field)).toEqual(['Issue 2']);
    const refusal = stateTransitionRefusal(found) ?? '';
    expect(refusal).toContain('plot-plan-state.sh');
    expect(refusal).toContain('--only-issue 2');
  });

  it('reads a picked commit per issue', () => {
    expect(pickedTransitionOf('Issue 2', planWith('Released', '#1'), planWith('Released', '#1, #2'))).toEqual({ before: '', after: '2' });
  });

  it('names a rename source in the refusal', () => {
    const [transition] = issueTransitionOf('docs/plans/2026-02-02-x.md', 'plan', null, planWith('Released', '#1, #2'), {
      path: PLAN,
      head: planWith('Released', '#1'),
    });
    const refusal = stateTransitionRefusal([transition!]) ?? '';
    expect(refusal).toContain(`(renamed from ${PLAN})`);
    expect(refusal).toContain('joined the Issue: line of a plan past Draft');
  });
});

describe('squashOfStateTip', () => {
  it('clears a commit whose tree equals the tip tree', () => {
    expect(squashOfStateTip('abc', 'abc', [])).toBe(true);
  });
  it('refuses a different tree', () => {
    expect(squashOfStateTip('abc', 'def', [])).toBe(false);
  });
  it('refuses a merge commit even when the trees match', () => {
    expect(squashOfStateTip('abc', 'abc', ['f00'])).toBe(false);
  });
  it('refuses when either tree is unreadable', () => {
    expect(squashOfStateTip('', '', [])).toBe(false);
    expect(squashOfStateTip('abc', '', [])).toBe(false);
  });
});

const SPRINT = 'docs/sprints/2026-W50-cycle.md';
const sprintWith = (...changes: string[]): string =>
  `# Sprint\n\n## Status\n\n- **State:** Active\n\n### Should\n\n- [ ] [x]\n\n### Scope changes\n\n${changes.map((c) => `- ${c}`).join('\n')}\n`;
const admissionReason = (pr: number, item: string): string => `${ADMITTED_BY_CYCLE}: finding on #${pr} of [${item}]`;
const ADMITTED = `2026-12-09: Added [foo] to Should — ${admissionReason(12, 'bar')}`;

const oidOf = (content: string): string => {
  const bytes = Buffer.from(content, 'utf8');
  return createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex');
};

/** Judges one sprint commit as the state gate does: each transition spends its receipt or stays uncleared. */
const gateOver = async (receipts: readonly { key: string; value: string }[], head: string, committed: string): Promise<string | null> => {
  const root = mkdtempSync(join(tmpdir(), 'admission-gate-'));
  try {
    const dir = join(root, '.plot', 'state', 'state-receipts');
    mkdirSync(dir, { recursive: true });
    for (const { key, value } of receipts) writeFileSync(join(dir, oidOf(key)), `${key}\t${value}\n`);
    const store = stateReceiptsFile(root, oidOf);
    const readings = [{ path: SPRINT, kind: 'sprint' as const, head: { text: head, link: false }, committed: { text: committed, link: false } }];
    const uncleared = [];
    for (const transition of stateTransitionsOf(readings, 'docs/plans', 'docs/sprints')) {
      const { key, value } = receiptOf(transition);
      const spent = await store.spend(key, value);
      if (!(spent.ok && spent.value)) uncleared.push(transition);
    }
    return stateTransitionRefusal(uncleared);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
};

describe('admissionTransitionOf', () => {
  it('reads the phrase an admission line carries', () => {
    expect(admissionReason(12, 'bar').startsWith(ADMITTED_BY_CYCLE)).toBe(true);
    expect(admissionLinesOf(sprintWith(ADMITTED))).toEqual([{ line: `- ${ADMITTED}`, slug: 'foo' }]);
    expect(admittedReceiptKey(SPRINT, 'foo')).toBe(`${SPRINT}#admitted foo`);
  });

  it('refuses a gained admission line with no receipt, naming admit (fails before: the gate read State: lines only)', async () => {
    const refusal = await gateOver([], sprintWith(), sprintWith(ADMITTED));
    expect(refusal).toContain('admit');
    expect(refusal).toContain('plot-sprint-member.mjs admit cycle foo');
  });

  it('passes the same line with a receipt under <sprint path>#admitted <slug>', async () => {
    expect(await gateOver([{ key: admittedReceiptKey(SPRINT, 'foo'), value: 'admitted foo' }], sprintWith(), sprintWith(ADMITTED))).toBeNull();
  });

  it('does not clear the line with a receipt under the bare sprint path', async () => {
    const refusal = await gateOver([{ key: SPRINT, value: 'admitted foo' }], sprintWith(), sprintWith(ADMITTED));
    expect(refusal).toContain('admit');
  });

  it('passes a scope-change line approved by a person', async () => {
    expect(await gateOver([], sprintWith(), sprintWith('2026-12-09: Added [foo] to Should — approved by jwloka'))).toBeNull();
  });

  it('answers one transition per gained line, and none for a kept or removed line, a plan or an unreadable copy', () => {
    const second = `2026-12-09: Added [baz] to Should — ${admissionReason(13, 'bar')}`;
    expect(admissionTransitionOf(SPRINT, 'sprint', sprintWith(ADMITTED), sprintWith(ADMITTED, second)).map((t) => t.after)).toEqual(['admitted baz']);
    expect(admissionTransitionOf(SPRINT, 'sprint', sprintWith(ADMITTED), sprintWith(ADMITTED, ADMITTED))).toHaveLength(1);
    expect(admissionTransitionOf(SPRINT, 'sprint', sprintWith(ADMITTED), sprintWith(ADMITTED))).toEqual([]);
    expect(admissionTransitionOf(SPRINT, 'sprint', sprintWith(ADMITTED), sprintWith())).toEqual([]);
    expect(admissionTransitionOf(PLAN, 'plan', sprintWith(), sprintWith(ADMITTED))).toEqual([]);
    expect(admissionTransitionOf(SPRINT, 'sprint', sprintWith(), null)).toEqual([]);
    expect(admissionTransitionOf(SPRINT, 'sprint', null, sprintWith(ADMITTED))).toHaveLength(1);
  });

  it('passes a merge that carries an admitted line from a contained parent, and names a rename source', () => {
    const head = sprintWith();
    const working = sprintWith(ADMITTED);
    expect(admissionTransitionOf(SPRINT, 'sprint', head, working, null, [{ text: working, base: head, contained: true }])).toEqual([]);
    expect(admissionTransitionOf(SPRINT, 'sprint', head, working, null, [{ text: working, base: head, contained: false }])).toHaveLength(1);
    const renamed = admissionTransitionOf('docs/sprints/2026-W51-cycle.md', 'sprint', null, working, { path: SPRINT, head });
    expect(renamed[0]?.renamedFrom).toBe(SPRINT);
    expect(stateTransitionRefusal(renamed)).toContain(`(renamed from ${SPRINT})`);
  });

  it('reads a picked commit per admitted slug', () => {
    expect(pickedTransitionOf('admitted foo', sprintWith(), sprintWith(ADMITTED))).toEqual({ before: '', after: 'admitted foo' });
    expect(pickedTransitionOf('admitted foo', null, null)).toEqual({ before: '', after: '' });
  });

  it('names <slug> in the refusal for a line with no bracket', () => {
    const [transition] = admissionTransitionOf(SPRINT, 'sprint', sprintWith(), sprintWith(`note — ${ADMITTED_BY_CYCLE}`));
    expect(transition?.after).toBe('admitted ');
    expect(stateTransitionRefusal([transition!])).toContain('admit cycle <slug> --pr <n>');
  });
});
