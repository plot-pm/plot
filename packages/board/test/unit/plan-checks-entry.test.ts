import { describe, it, expect, vi } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { run, EXIT } from '../../src/server/entry/plan-checks.js';

/** Runs the entry, capturing stdout and stderr rather than emitting them. */
const call = (argv: string[], text: string) => {
  const out: string[] = [];
  const errors: string[] = [];
  const stderr = vi.spyOn(process.stderr, 'write').mockImplementation((s) => {
    errors.push(String(s));
    return true;
  });
  try {
    const code = run(argv, text, (s) => out.push(s));
    return { code, stdout: out.join(''), stderr: errors.join('') };
  } finally {
    stderr.mockRestore();
  }
};

const PLAN = [
  '# A plan',
  '',
  '## Status',
  '',
  '- **Shape:** A — data model; a technology expert',
  '',
  '## Slices',
  '',
  '- `feature/x-one` <!-- shape: a -->',
  '- `feature/x-two`',
  '',
].join('\n');

describe('plot-plan-checks shape', () => {
  it('prints the shape as JSON and exits 0', () => {
    const { code, stdout } = call(['shape'], PLAN);
    expect(code).toBe(EXIT.ok);
    expect(JSON.parse(stdout)).toEqual({
      shape: 'A',
      shape_raw: 'A — data model; a technology expert',
      slices: [{ branch: 'feature/x-one', shape: 'A' }, { branch: 'feature/x-two' }],
    });
  });

  it('exits 0 for a plan with no shape', () => {
    const { code, stdout } = call(['shape'], '# A plan\n');
    expect(code).toBe(EXIT.ok);
    expect(JSON.parse(stdout)).toEqual({ shape: 'NONE', shape_raw: '', slices: [] });
  });

  it('exits 2 for an unknown verb or none', () => {
    expect(call(['nope'], PLAN).code).toBe(EXIT.usage);
    const none = call([], PLAN);
    expect(none.code).toBe(EXIT.usage);
    expect(none.stderr).toContain('shape');
  });
});

describe('plot-plan-checks blind', () => {
  it('writes the plan without its shape to stdout and exits 0', () => {
    const { code, stdout, stderr } = call(['blind'], PLAN);
    expect(code).toBe(EXIT.ok);
    expect(stdout).toBe(['# A plan', '', '## Status', '', '', '## Slices', '', '- `feature/x-one`', '- `feature/x-two`', ''].join('\n'));
    expect(stderr).toBe('');
  });

  it('writes a plan with no shape byte-identical, with no added newline', () => {
    const text = '# A plan\r\n\r\n## Status\r\n\r\n- **State:** Draft';
    expect(call(['blind'], text)).toEqual({ code: EXIT.ok, stdout: text, stderr: '' });
  });

  it('writes nothing for an empty stdin and exits 0', () => {
    expect(call(['blind'], '')).toEqual({ code: EXIT.ok, stdout: '', stderr: '' });
  });
});

/** One `plot-plan-meta.sh` record with one slice per `[branch, builds]` pair. */
const record = (file: string, slices: [string, string | undefined][]): string =>
  JSON.stringify({
    file,
    format: 'canonical',
    waves: [
      {
        name: 'One',
        branches: slices.map(([branch, builds]) => ({ branch, deferred: false, ...(builds === undefined ? {} : { builds }) })),
      },
    ],
  });

describe('plot-plan-checks duplicate-builds', () => {
  it('prints one line naming the plan, the name and both branches, and exits 0', () => {
    const input = [
      record('docs/plans/one.md', [
        ['feature/one-a', 'youCaseOfItem, the held check'],
        ['feature/one-b', 'youCaseOfItem, the TSDoc'],
      ]),
      record('docs/plans/two.md', [
        ['feature/two-a', 'planShape'],
        ['feature/two-b', 'blindPlanText'],
      ]),
    ].join('\n');
    const { code, stdout } = call(['duplicate-builds'], `${input}\n`);
    expect(code).toBe(EXIT.ok);
    expect(stdout).toBe('docs/plans/one.md\tyouCaseOfItem\tfeature/one-a\tfeature/one-b\n');
  });

  it('prints nothing and exits 0 where no name is shared', () => {
    const input = [
      record('docs/plans/one.md', [
        ['feature/one-a', 'RegistrationForm'],
        ['feature/one-b', 'registrationForm'],
        ['feature/one-c', undefined],
        ['feature/one-d', undefined],
      ]),
      JSON.stringify({ file: 'docs/plans/none.md', format: 'none' }),
    ].join('\n');
    const { code, stdout, stderr } = call(['duplicate-builds'], input);
    expect(code).toBe(EXIT.ok);
    expect(stdout).toBe('');
    expect(stderr).toBe('');
  });

  it('prints error and the file on stderr for an error record, and exits 0', () => {
    const input = [
      JSON.stringify({ file: '/nonexistent.md', format: 'none', error: 'file not found' }),
      record('docs/plans/one.md', [
        ['feature/one-a', 'the board'],
        ['feature/one-b', 'the board'],
      ]),
    ].join('\n');
    const { code, stdout, stderr } = call(['duplicate-builds'], input);
    expect(code).toBe(EXIT.ok);
    expect(stderr).toBe('error\t/nonexistent.md\n');
    expect(stdout).toBe('docs/plans/one.md\tthe board\tfeature/one-a\tfeature/one-b\n');
  });

  it('exits 2 for a line that is not JSON, and prints nothing on stdout', () => {
    const input = [record('docs/plans/one.md', [['feature/one-a', 'x'], ['feature/one-b', 'x']]), 'not json'].join('\n');
    const { code, stdout } = call(['duplicate-builds'], input);
    expect(code).toBe(EXIT.input);
    expect(stdout).toBe('');
  });
});

describe('plot-plan-checks shape-tally', () => {
  /** Builds a fixture repository in a fresh temp directory and removes it by the name `mkdtempSync` returned. */
  const inRepo = (files: Record<string, string>, body: (dir: string) => void) => {
    const dir = mkdtempSync(join(tmpdir(), 'plot-shape-tally-'));
    try {
      for (const [path, text] of Object.entries(files)) {
        mkdirSync(dirname(join(dir, path)), { recursive: true });
        writeFileSync(join(dir, path), text);
      }
      body(dir);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  };
  const tally = (dir: string, args: string[] = []) => {
    const out: string[] = [];
    const errors: string[] = [];
    const stderr = vi.spyOn(process.stderr, 'write').mockImplementation((s) => {
      errors.push(String(s));
      return true;
    });
    try {
      const code = run(['shape-tally', ...args], '', (s) => out.push(s), dir);
      return { code, stdout: out.join(''), stderr: errors.join('') };
    } finally {
      stderr.mockRestore();
    }
  };
  const verdict = (letter: string) => `Position: proceed\nShape: ${letter}\n`;

  it('prints one TSV line per plan and one summary line, and exits 0', () => {
    inRepo(
      {
        'docs/plans/2026-12-01-one.md': PLAN,
        'docs/plans/2026-12-02-two.md': PLAN.replace('Shape:** A', 'Shape:** O'),
        'docs/plans/active/ignored.txt': '',
        '.plot/panels/2026-12-01-one/shape-r1-shape-and-slices.md': verdict('O'),
        '.plot/panels/2026-12-01-one/shape-r1-panel.md': 'Cited original: no\nCost: 41 s, 18000 tokens\n',
        '.plot/panels/2026-12-01-one/correctness.md': verdict('A'),
        '.plot/panels/2026-12-02-two/shape-r1-shape-and-slices.md': verdict('O'),
        '.plot/panels/gone/shape-r1-shape-and-slices.md': verdict('V'),
      },
      (dir) => {
        const { code, stdout, stderr } = tally(dir);
        expect(code).toBe(EXIT.ok);
        expect(stderr).toBe('');
        expect(stdout).toBe(
          [
            '2026-12-01-one\t1\tA\tO\tdiffer\tno\t41 s, 18000 tokens\tno\tabsent',
            '2026-12-02-two\t1\tO\tO\tsame\t\t\tno\tabsent',
            'summary\tpairs=2\tkappa=0.000\texcluded=0\tA/O=1\tO/O=1',
            '',
          ].join('\n'),
        );
      },
    );
  });

  it('prints author letters with empty juror columns over an empty .plot/panels/, and reads a plan-dir argument', () => {
    inRepo({ 'plans/one.md': PLAN, '.plot/panels/.keep': '' }, (dir) => {
      const { code, stdout } = tally(dir, ['plans']);
      expect(code).toBe(EXIT.ok);
      expect(stdout).toBe(['one\t\tA\t\tone-side\t\t\tno\tabsent', 'summary\tpairs=0\tkappa=\texcluded=0', ''].join('\n'));
    });
  });

  it('exits 2 with a message on stderr and nothing on stdout for an unreadable plan directory', () => {
    inRepo({ 'README.md': '' }, (dir) => {
      const { code, stdout, stderr } = tally(dir);
      expect(code).toBe(EXIT.input);
      expect(stdout).toBe('');
      expect(stderr).toContain('shape-tally: cannot read the plan directory');
    });
  });
});
