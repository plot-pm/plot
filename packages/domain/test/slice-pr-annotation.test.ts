import { describe, expect, it } from 'vitest';

import { annotateSlicePr } from '../src/rules/slice-pr-annotation.ts';

describe('annotateSlicePr', () => {
  it('appends the PR number to the branch\'s bulleted line', () => {
    const content = ['## Slices', '', '### Fix', '', '- `bug/foo` — do the thing'].join('\n');
    const result = annotateSlicePr(content, 'bug/foo', '42');
    expect(result).toEqual({ outcome: 'annotated', content: ['## Slices', '', '### Fix', '', '- `bug/foo` — do the thing → #42'].join('\n') });
  });

  it('matches only the line carrying the exact branch name in backticks', () => {
    const content = ['## Slices', '', '- `bug/foo` — one thing', '- `bug/foo-v2` — another'].join('\n');
    const result = annotateSlicePr(content, 'bug/foo', '42');
    expect(result).toEqual({ outcome: 'annotated', content: ['## Slices', '', '- `bug/foo` — one thing → #42', '- `bug/foo-v2` — another'].join('\n') });
  });

  it('matches the Slices bullet, not an earlier Started: line carrying the same branch in backticks', () => {
    const content = [
      '## Status',
      '',
      '- **Started:** 2026-10-23, Claude, `bug/foo`',
      '',
      '## Slices',
      '',
      '- `bug/foo` — do the thing',
    ].join('\n');
    const result = annotateSlicePr(content, 'bug/foo', '42');
    expect(result).toEqual({
      outcome: 'annotated',
      content: [
        '## Status',
        '',
        '- **Started:** 2026-10-23, Claude, `bug/foo`',
        '',
        '## Slices',
        '',
        '- `bug/foo` — do the thing → #42',
      ].join('\n'),
    });
  });

  it('refuses when no line carries the branch name', () => {
    const content = ['## Slices', '', '- `bug/other` — do the thing'].join('\n');
    const result = annotateSlicePr(content, 'bug/foo', '42');
    expect(result).toEqual({ outcome: 'refused', reason: 'branch-unaddressed' });
  });

  it('refuses a same-repo annotation already present, rather than doubling it', () => {
    const content = ['## Slices', '', '- `bug/foo` — do the thing → #42'].join('\n');
    const result = annotateSlicePr(content, 'bug/foo', '43');
    expect(result).toEqual({ outcome: 'refused', reason: 'already-annotated' });
  });

  it('annotates a line whose comment and code span only quote an arrow', () => {
    const line = '- `bug/foo` — reads `→ #7` <!-- tests: a line that quotes → owner/other#1 -->';
    const result = annotateSlicePr(['## Slices', '', line].join('\n'), 'bug/foo', '43');
    expect(result).toEqual({ outcome: 'annotated', content: ['## Slices', '', `${line} → #43`].join('\n') });
  });

  it('refuses a cross-repo annotation already present', () => {
    const content = ['## Slices', '', '- `bug/foo` — do the thing → owner/repo#42'].join('\n');
    const result = annotateSlicePr(content, 'bug/foo', '43');
    expect(result).toEqual({ outcome: 'refused', reason: 'already-annotated' });
  });

  it('annotates the slice line and leaves an earlier prose line byte-identical', () => {
    const prose = '- `bug/x` — described under design → #1';
    const content = ['## Design', '', prose, '', '## Slices', '', '- `bug/x` — the slice'].join('\n');
    expect(annotateSlicePr(content, 'bug/x', '2')).toEqual({
      outcome: 'annotated',
      content: ['## Design', '', prose, '', '## Slices', '', '- `bug/x` — the slice → #2'].join('\n'),
    });
  });

  it('does not refuse on a PR annotation carried by a prose line outside the section', () => {
    const content = ['## Design', '- `bug/x` → #9', '## Slices', '- `bug/x` — slice'].join('\n');
    expect(annotateSlicePr(content, 'bug/x', '2').outcome).toBe('annotated');
  });

  it('refuses a branch on two slice lines, naming both and writing nothing', () => {
    const content = ['## Slices', '', '- `bug/x` — one', '### Next', '- `bug/x` — two'].join('\n');
    expect(annotateSlicePr(content, 'bug/x', '2')).toEqual({ outcome: 'refused', reason: 'branch-claimed-twice', lines: [3, 5] });
  });

  it('reads no claim inside a code fence', () => {
    const content = ['## Slices', '', '```', '- `bug/x` — in a fence', '```', '', '- `bug/x` — real'].join('\n');
    expect(annotateSlicePr(content, 'bug/x', '2')).toEqual({
      outcome: 'annotated',
      content: ['## Slices', '', '```', '- `bug/x` — in a fence', '```', '', '- `bug/x` — real → #2'].join('\n'),
    });
  });

  it('appends the long reference where a repository is given, and no bare number', () => {
    const content = ['## Slices', '', '- `bug/foo` — acme/code: do the thing'].join('\n');
    const result = annotateSlicePr(content, 'bug/foo', '42', 'acme/code');
    expect(result).toEqual({ outcome: 'annotated', content: ['## Slices', '', '- `bug/foo` — acme/code: do the thing → acme/code#42'].join('\n') });
    expect(result.outcome === 'annotated' ? result.content : '').not.toContain('→ #42');
  });

  it('refuses a long reference already present when a repository is given', () => {
    const content = ['## Slices', '', '- `bug/foo` — do the thing → acme/code#42'].join('\n');
    expect(annotateSlicePr(content, 'bug/foo', '43', 'acme/code')).toEqual({ outcome: 'refused', reason: 'already-annotated' });
  });

  it('refuses a branch named only outside a slice section', () => {
    const content = ['## Design', '- `bug/x` — prose'].join('\n');
    expect(annotateSlicePr(content, 'bug/x', '2')).toEqual({ outcome: 'refused', reason: 'branch-unaddressed' });
  });

  describe('a heading claim', () => {
    it('writes PR: #N into the (Branch: …) group of the heading that names the branch', () => {
      const content = ['## Slices', '', '### Stub (Branch: bug/x)', '', 'Prose about the slice.'].join('\n');
      expect(annotateSlicePr(content, 'bug/x', '12')).toEqual({
        outcome: 'annotated',
        content: ['## Slices', '', '### Stub (Branch: bug/x, PR: #12)', '', 'Prose about the slice.'].join('\n'),
      });
    });

    it('keeps the text after the closing parenthesis', () => {
      const content = ['## Slices', '', '### Stub (Branch: bug/x) <!-- tests: none -->'].join('\n');
      expect(annotateSlicePr(content, 'bug/x', '12')).toEqual({
        outcome: 'annotated',
        content: ['## Slices', '', '### Stub (Branch: bug/x, PR: #12) <!-- tests: none -->'].join('\n'),
      });
    });

    it('refuses a heading whose (Branch: …) group is not closed, and writes nothing', () => {
      const content = ['## Slices', '', '### Stub (Branch: bug/x'].join('\n');
      expect(annotateSlicePr(content, 'bug/x', '12')).toEqual({ outcome: 'refused', reason: 'branch-unaddressed' });
    });

    it('refuses a heading that already carries a PR', () => {
      const content = ['## Slices', '', '### Stub (Branch: bug/x, PR: #9)'].join('\n');
      expect(annotateSlicePr(content, 'bug/x', '12')).toEqual({ outcome: 'refused', reason: 'already-annotated' });
    });

    it('refuses a bullet whose slice heading already carries a PR', () => {
      const content = ['## Slices', '', '### Stub (Branch: bug/y, PR: #9)', '', '- `bug/x` — do the thing'].join('\n');
      expect(annotateSlicePr(content, 'bug/x', '12')).toEqual({ outcome: 'refused', reason: 'already-annotated' });
    });

    it('refuses a repository, because a heading reads PR: #N only, and writes nothing', () => {
      const content = ['## Slices', '', '### Stub (Branch: bug/x)'].join('\n');
      expect(annotateSlicePr(content, 'bug/x', '12', 'o/r')).toEqual({ outcome: 'refused', reason: 'heading-takes-no-repo' });
    });

    it('reads a heading and a bullet directly under it that name the branch as one claim, and writes into the heading', () => {
      const content = ['## Slices', '', '### Stub (Branch: bug/x)', '', '- `bug/x` — do the thing'].join('\n');
      expect(annotateSlicePr(content, 'bug/x', '12')).toEqual({
        outcome: 'annotated',
        content: ['## Slices', '', '### Stub (Branch: bug/x, PR: #12)', '', '- `bug/x` — do the thing'].join('\n'),
      });
    });

    it('refuses a heading with a PR and a bullet under it that name the branch', () => {
      const content = ['## Slices', '', '### Stub (Branch: bug/x, PR: #9)', '', '- `bug/x` — do the thing'].join('\n');
      expect(annotateSlicePr(content, 'bug/x', '12')).toEqual({ outcome: 'refused', reason: 'already-annotated' });
    });

    it('refuses a heading whose bullet under it already carries a PR', () => {
      const content = ['## Slices', '', '### Stub (Branch: bug/x)', '', '- `bug/x` — do the thing → #9'].join('\n');
      expect(annotateSlicePr(content, 'bug/x', '12')).toEqual({ outcome: 'refused', reason: 'already-annotated' });
    });

    it('refuses a branch named by a heading and by a bullet under another heading, with both line numbers', () => {
      const content = ['## Slices', '', '### Stub (Branch: bug/x)', '', '### Other', '', '- `bug/x` — do the thing'].join('\n');
      expect(annotateSlicePr(content, 'bug/x', '12')).toEqual({ outcome: 'refused', reason: 'branch-claimed-twice', lines: [3, 7] });
    });

    it('refuses a branch named by two headings', () => {
      const content = ['## Slices', '', '### A (Branch: bug/x)', '', '### B (Branch: bug/x)'].join('\n');
      expect(annotateSlicePr(content, 'bug/x', '12')).toEqual({ outcome: 'refused', reason: 'branch-claimed-twice', lines: [3, 5] });
    });

    it('refuses a heading with two bullets under it that name the branch', () => {
      const content = ['## Slices', '', '### Stub (Branch: bug/x)', '- `bug/x` — one', '- `bug/x` — two'].join('\n');
      expect(annotateSlicePr(content, 'bug/x', '12')).toEqual({ outcome: 'refused', reason: 'branch-claimed-twice', lines: [3, 4, 5] });
    });

    it('does not match a heading inside a code fence', () => {
      const content = ['## Slices', '', '```', '### Stub (Branch: bug/x)', '```'].join('\n');
      expect(annotateSlicePr(content, 'bug/x', '12')).toEqual({ outcome: 'refused', reason: 'branch-unaddressed' });
    });

    it('does not match a heading outside a slice section', () => {
      const content = ['## Design', '', '### Stub (Branch: bug/x)'].join('\n');
      expect(annotateSlicePr(content, 'bug/x', '12')).toEqual({ outcome: 'refused', reason: 'branch-unaddressed' });
    });

    it('does not match a heading that names a longer branch', () => {
      const content = ['## Slices', '', '### Stub (Branch: bug/x-v2)'].join('\n');
      expect(annotateSlicePr(content, 'bug/x', '12')).toEqual({ outcome: 'refused', reason: 'branch-unaddressed' });
    });
  });
});
