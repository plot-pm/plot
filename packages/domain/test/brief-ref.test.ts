import { describe, expect, it } from 'vitest';

import { refsFixture } from '../src/adapters/index.js';
import { failed } from '../src/port-result.js';
import { briefRefOf, readBrief } from '../src/workflows/brief-ref.js';

const STATE = 'refs/remotes/origin/plot/state';
const PATH = '.plot/briefs/a.md';
const source = { stateBranch: 'plot/state', defaultBranch: 'main' };
const stateShas = { [`${STATE}^{commit}`]: 's' };

describe('briefRefOf', () => {
  it('names the state ref where the state ref holds the brief', async () => {
    const refs = refsFixture({ files: { [`${STATE}:${PATH}`]: '# Brief' }, shas: stateShas });
    expect(await briefRefOf(refs, source, 'feature/a', '')).toEqual({ ref: STATE, path: PATH });
  });

  it('names origin/<default> where the state ref does not hold the brief', async () => {
    const refs = refsFixture({ shas: stateShas });
    expect(await briefRefOf(refs, source, 'feature/a', '')).toEqual({ ref: 'origin/main', path: PATH });
  });

  it('names origin/<default> with no State branch key', async () => {
    const refs = refsFixture({ files: { [`${STATE}:${PATH}`]: '# Brief' }, shas: stateShas });
    expect(await briefRefOf(refs, { stateBranch: '', defaultBranch: 'main' }, 'feature/a', '')).toEqual({ ref: 'origin/main', path: PATH });
  });

  it('names the sprint base for a slice with a base, whatever the state ref holds', async () => {
    const refs = refsFixture({ files: { [`${STATE}:${PATH}`]: '# Brief' }, shas: stateShas });
    expect(await briefRefOf(refs, source, 'feature/a', 'sprint/s')).toEqual({ ref: 'origin/sprint/s', path: PATH });
  });
});

describe('readBrief', () => {
  it('answers present at the state ref for a brief only the state ref holds', async () => {
    const refs = refsFixture({ files: { [`${STATE}:${PATH}`]: '# Brief' }, shas: stateShas });
    expect(await readBrief(refs, source, 'feature/a', '')).toEqual({ present: true, ref: STATE, path: PATH });
  });

  it('answers absent at origin/<default> where no ref holds the brief', async () => {
    const refs = refsFixture({ shas: stateShas });
    expect(await readBrief(refs, source, 'feature/a', '')).toEqual({ present: false, ref: 'origin/main', path: PATH });
  });

  it('answers absent where the read fails', async () => {
    const refs = { ...refsFixture({ files: { [`origin/main:${PATH}`]: '# Brief' } }), fileExistsSync: () => failed<boolean>() };
    expect(await readBrief(refs, source, 'feature/a', '')).toEqual({ present: false, ref: 'origin/main', path: PATH });
  });
});
