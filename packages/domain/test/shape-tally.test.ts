import { describe, expect, it } from 'vitest';
import { formatKappa, shapeTally, type PanelFiles, type PlanText } from '../src/rules/shape-tally.js';

/** A plan with the given Status lines, slice lines and Design body. */
const plan = (opts: { shape?: string; type?: string; impl?: string; slices?: string[]; design?: string[] } = {}): string =>
  [
    '# A plan',
    '',
    '## Status',
    '',
    '- **State:** Draft',
    ...(opts.type ? [`- **Type:** ${opts.type}`] : []),
    ...(opts.impl ? [`- **Impl:** ${opts.impl}`] : []),
    ...(opts.shape ? [`- **Shape:** ${opts.shape}`] : []),
    '',
    '## Design',
    '',
    ...(opts.design ?? []),
    '',
    '## Slices',
    '',
    ...(opts.slices ?? ['- `feature/x-one`', '- `feature/x-two`']),
    '',
  ].join('\n');

const verdict = (letter: string): string => `# Shape and slices\n\nThe plan is fine.\n\nPosition: proceed\nShape: ${letter}\n`;

const one = (text: string, files: PanelFiles['files'] = []) =>
  shapeTally([{ slug: 'p', text }], files.length > 0 ? [{ subject: 'p', files }] : []);

describe('shapeTally rows', () => {
  it('reads the author letter, the juror letter of round 1 and their disagreement', () => {
    const { rows } = one(plan({ shape: 'A — data model; a technology expert' }), [
      { name: 'shape-r1-shape-and-slices.md', text: verdict('O') },
    ]);
    expect(rows).toEqual([
      expect.objectContaining({ slug: 'p', round: 1, author: 'A', juror: 'O', agreement: 'differ' }),
    ]);
  });

  it('gives one-side for a verdict and no Shape line, and one-side with both empty for neither', () => {
    expect(one(plan(), [{ name: 'shape-r1-shape-and-slices.md', text: verdict('V') }]).rows[0]).toMatchObject({
      author: '',
      juror: 'V',
      agreement: 'one-side',
    });
    expect(one(plan()).rows[0]).toMatchObject({ round: undefined, author: '', juror: '', agreement: 'one-side' });
  });

  it('reads Cited original and Cost from the moderation of the newest round, as written', () => {
    const { rows } = one(plan({ shape: 'O' }), [
      { name: 'shape-r1-shape-and-slices.md', text: `${verdict('O')}Cited original: no\nCost: 1 s, 1 tokens\n` },
      { name: 'shape-r1-panel.md', text: '# Moderation\n\nCited original: yes\nCost: 41 s, 18000 tokens\n' },
    ]);
    expect(rows[0]).toMatchObject({ cited: 'yes', cost: '41 s, 18000 tokens' });
  });

  it('gives empty Cited original and Cost where the moderation has no such lines', () => {
    const { rows } = one(plan({ shape: 'O' }), [{ name: 'shape-r1-shape-and-slices.md', text: verdict('O') }]);
    expect(rows[0]).toMatchObject({ cited: '', cost: '' });
  });

  it('never reads the moderation as a juror file', () => {
    const { rows } = one(plan({ shape: 'O' }), [
      { name: 'shape-r1-panel.md', text: '# Moderation\n\nThe juror wrote:\n\nShape: O\nPosition: proceed\n' },
    ]);
    expect(rows[0]).toMatchObject({ round: 1, juror: '', agreement: 'one-side' });
  });

  it('reads no file of the directory outside the shape rounds', () => {
    const { rows } = one(plan({ shape: 'O' }), [
      { name: 'correctness.md', text: verdict('O') },
      { name: 'panel.md', text: 'Shape: O\nCited original: yes\n' },
    ]);
    expect(rows[0]).toMatchObject({ round: undefined, juror: '', cited: '' });
  });

  it('reads the newest round', () => {
    const { rows } = one(plan({ shape: 'V' }), [
      { name: 'shape-r1-shape-and-slices.md', text: verdict('O') },
      { name: 'shape-r2-shape-and-slices.md', text: verdict('V') },
    ]);
    expect(rows[0]).toMatchObject({ round: 2, juror: 'V', agreement: 'same' });
  });

  it('orders rounds by number, so round 10 beats round 9', () => {
    const { rows } = one(plan({ shape: 'V' }), [
      { name: 'shape-r9-shape-and-slices.md', text: verdict('O') },
      { name: 'shape-r10-shape-and-slices.md', text: verdict('H') },
    ]);
    expect(rows[0]).toMatchObject({ round: 10, juror: 'H' });
  });

  it('gives no juror letter for a newest round that holds only a refused moderation, and does not fall back', () => {
    const { rows } = one(plan({ shape: 'O' }), [
      { name: 'shape-r1-shape-and-slices.md', text: verdict('O') },
      { name: 'shape-r1-panel.md', text: 'Cited original: no\n' },
      { name: 'shape-r2-panel.md', text: '# Moderation\n\nrefused: shape-and-slices wrote no Shape line\n' },
    ]);
    expect(rows[0]).toMatchObject({ round: 2, juror: '', agreement: 'one-side', cited: '' });
  });

  it('gives no juror letter for a verdict that fails the readJuror gate', () => {
    const hedged = '# Shape and slices\n\nShape: O\nShape: A\n';
    const outside = '# Shape and slices\n\nShape: X\n';
    expect(one(plan({ shape: 'O' }), [{ name: 'shape-r1-shape-and-slices.md', text: hedged }]).rows[0]!.juror).toBe('');
    expect(one(plan({ shape: 'O' }), [{ name: 'shape-r1-shape-and-slices.md', text: outside }]).rows[0]!.juror).toBe('');
    expect(one(plan({ shape: 'O' }), [{ name: 'shape-r1-shape-and-slices.md', text: '' }]).rows[0]!.juror).toBe('');
  });

  it('reads the kept list as items, None:, Not derived: and absent', () => {
    const kept = (lines: string[]) => one(plan({ design: ['### Kept behaviour', '', ...lines, '', '### Next', '', '- not kept'] })).rows[0]!.kept;
    expect(kept(['- `plot-plan-meta.sh` keeps its keys', '- the board keeps its tabs'])).toBe('items');
    expect(kept(['None: the plan adds a new verb only.'])).toBe('None:');
    expect(kept(['Not derived: the slices touch no code yet.'])).toBe('Not derived:');
    expect(kept([])).toBe('absent');
    expect(one(plan({ design: ['Some design.', '', '- a list item elsewhere'] })).rows[0]!.kept).toBe('absent');
    expect(kept(['Prose with no list.'])).toBe('absent');
    expect(kept(['#### A minor heading', '', '1. an item'])).toBe('items');
    expect(one('# A plan\r\n\r\n## Design\r\n\r\n### Kept behaviour\r\n\r\n- the last section').rows[0]!.kept).toBe('items');
  });

  it('reads the kept list only outside inline code and only under Design', () => {
    expect(one(plan({ design: ['`### Kept behaviour`', '', '- an item'] })).rows[0]!.kept).toBe('absent');
    expect(one(plan({ design: ['### Kept behaviour', '', '`None:` is a word this plan quotes'] })).rows[0]!.kept).toBe('absent');
    const outside = plan().replace('## Slices', '## Notes\n\n### Kept behaviour\n\n- an item\n\n## Slices');
    expect(one(outside).rows[0]!.kept).toBe('absent');
  });

  it('marks a Type docs plan light, and a plan with one slice and Impl: same branch light', () => {
    expect(one(plan({ type: 'docs' })).rows[0]!.light).toBe(true);
    expect(one(plan({ type: 'feature', impl: 'same branch', slices: ['- `feature/x-one`'] })).rows[0]!.light).toBe(true);
    expect(one(plan({ type: 'feature', impl: 'same branch' })).rows[0]!.light).toBe(false);
    expect(one(plan({ type: 'feature', impl: 'own branches', slices: ['- `feature/x-one`'] })).rows[0]!.light).toBe(false);
  });

  it('ignores a panel directory with no plan, and gives a plan with no directory empty juror columns', () => {
    const tally = shapeTally(
      [{ slug: 'p', text: plan({ shape: 'A' }) }],
      [{ subject: 'gone', files: [{ name: 'shape-r1-shape-and-slices.md', text: verdict('O') }] }],
    );
    expect(tally.rows).toEqual([
      { slug: 'p', round: undefined, author: 'A', juror: '', agreement: 'one-side', cited: '', cost: '', light: false, kept: 'absent' },
    ]);
  });
});

describe('shapeTally summary', () => {
  const pair = (slug: string, author: string, juror: string, cited?: string): [PlanText, PanelFiles] => [
    { slug, text: plan({ shape: author }) },
    {
      subject: slug,
      files: [
        { name: 'shape-r1-shape-and-slices.md', text: verdict(juror) },
        ...(cited ? [{ name: 'shape-r1-panel.md', text: `Cited original: ${cited}\n` }] : []),
      ],
    },
  ];
  const tally = (pairs: [PlanText, PanelFiles][]) => shapeTally(pairs.map((p) => p[0]), pairs.map((p) => p[1]));

  it('computes Cohen kappa over four plans', () => {
    // Pairs (author, juror): (A,A) (A,A) (A,O) (O,O).
    // Observed agreement po = 3/4 = 0.75.
    // Author margins: A 3, O 1. Juror margins: A 2, O 2.
    // Expected agreement pe = (3*2 + 1*2) / 16 = 8/16 = 0.5.
    // kappa = (0.75 - 0.5) / (1 - 0.5) = 0.5.
    const { summary } = tally([pair('a', 'A', 'A'), pair('b', 'A', 'A'), pair('c', 'A', 'O'), pair('d', 'O', 'O')]);
    expect(summary.pairs).toBe(4);
    expect(summary.kappa).toBeCloseTo(0.5, 10);
    expect(summary.counts).toEqual({ 'A/A': 2, 'A/O': 1, 'O/O': 1 });
  });

  it('leaves a Cited original: yes plan out of the counts and the kappa, keeps its row and counts the exclusion', () => {
    const { rows, summary } = tally([pair('a', 'A', 'A'), pair('b', 'O', 'O'), pair('c', 'A', 'O', 'yes'), pair('d', 'O', 'A', 'no')]);
    expect(rows.map((r) => r.slug)).toEqual(['a', 'b', 'c', 'd']);
    expect(summary).toMatchObject({ pairs: 3, excluded: 1, counts: { 'A/A': 1, 'O/O': 1, 'O/A': 1 } });
  });

  it('leaves a one-side plan out of the counts', () => {
    const { summary } = shapeTally([{ slug: 'a', text: plan({ shape: 'A' }) }], []);
    expect(summary).toMatchObject({ pairs: 0, counts: {}, excluded: 0 });
  });

  it('gives no kappa for zero pairs and for a sample where every letter is the same', () => {
    expect(shapeTally([], []).summary.kappa).toBeUndefined();
    const same = tally([pair('a', 'O', 'O'), pair('b', 'O', 'O')]).summary;
    expect(same.pairs).toBe(2);
    expect(same.kappa).toBeUndefined();
    expect(formatKappa(same.kappa)).toBe('');
    expect(formatKappa(0.5)).toBe('0.500');
  });
});
