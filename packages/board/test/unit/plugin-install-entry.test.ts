import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { answered, unaskable } from '@plot-pm/domain';
import type { PluginRegistry } from '@plot-pm/domain/ports/plugin-registry';
import { EXIT, run } from '../../src/server/entry/plugin-install.js';

/**
 * THE ENTRY IS AN ADAPTER AND THESE TEST THE WIRE: four tab-separated fields,
 * `-` for an empty one, and the JSON form. Scope precedence is asserted in the
 * domain, once.
 */

const REPO = '/work/repo';
const INSTALL = '/plugins/cache/plot-marketplace/plot/2.45.0';

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

const answerOf = (args: string[], registry?: PluginRegistry): { code: number; out: string } => {
  let out = '';
  const code = run(
    args,
    (s) => {
      out += s;
    },
    registry,
  );
  return { code, out };
};

const portOf = (entries: unknown[]): PluginRegistry => ({
  read: () => answered({ version: 2, plugins: { 'plot@plot-marketplace': entries } }),
});

describe('plot-plugin-install entry', () => {
  it('answers all four fields for a user-scope install', () => {
    const port = portOf([{ scope: 'user', installPath: INSTALL, version: '2.45.0' }]);
    expect(answerOf([REPO], port)).toEqual({ code: EXIT.ok, out: `installed\tuser\t2.45.0\t${INSTALL}\n` });
    expect(JSON.parse(answerOf(['--json', REPO], port).out)).toEqual({
      registry: 'installed',
      scope: 'user',
      version: '2.45.0',
      installPath: INSTALL,
    });
  });

  it('answers other-install for a project entry of another repository', () => {
    const port = portOf([{ scope: 'project', installPath: INSTALL, version: '2.45.0', projectPath: '/work/other' }]);
    expect(answerOf([REPO], port).out).toBe('other-install\t-\t-\t-\n');
  });

  it('answers no-install for a registry with no Plot record', () => {
    const port: PluginRegistry = { read: () => answered({ version: 2, plugins: {} }) };
    expect(answerOf([REPO], port).out).toBe('no-install\t-\t-\t-\n');
  });

  it('answers unread where the registry cannot be read, never no-install', () => {
    const port: PluginRegistry = { read: () => unaskable('unread') };
    expect(answerOf([REPO], port).out).toBe('unread\t-\t-\t-\n');
  });

  it('reads installed_plugins.json under the plugin root it is given', () => {
    const root = mkdtempSync(join(tmpdir(), 'plot-plugin-install-'));
    roots.push(root);
    expect(answerOf([REPO, root]).out).toBe('unread\t-\t-\t-\n');
    writeFileSync(
      join(root, 'installed_plugins.json'),
      JSON.stringify({ plugins: { 'plot@m': [{ scope: 'user', installPath: INSTALL, version: '2.45.0' }] } }),
    );
    expect(answerOf([REPO, root]).out).toBe(`installed\tuser\t2.45.0\t${INSTALL}\n`);
  });

  it('refuses a call naming no repository root', () => {
    expect(answerOf([]).code).toBe(EXIT.usage);
    expect(answerOf(['--json']).code).toBe(EXIT.usage);
  });

  it('--refuse-marketplace exits 3 naming the install for a marketplace script, and 0 elsewhere', () => {
    const port = portOf([{ scope: 'user', installPath: INSTALL, version: '2.45.0' }]);
    let err = '';
    const script = '/plugins/marketplaces/plot-marketplace/skills/plot/scripts/plot-host.sh';
    const code = run(['--refuse-marketplace', script, REPO, '/plugins'], () => {}, port, (s) => (err += s));
    expect(code).toBe(EXIT.marketplace);
    expect(err).toContain(`run ${INSTALL}/skills/plot/scripts/plot-host.sh (plot@plot-marketplace 2.45.0, user scope)`);
    expect(run(['--refuse-marketplace', `${INSTALL}/skills/plot/scripts/plot-host.sh`, REPO, '/plugins'], () => {}, port)).toBe(EXIT.ok);
    const none: PluginRegistry = { read: () => unaskable('unread') };
    expect(run(['--refuse-marketplace', script, REPO, '/plugins'], () => {}, none)).toBe(EXIT.ok);
  });

  it('--fleetd names the install bundle where it exists, else the running copy with the word', () => {
    const port = portOf([{ scope: 'user', installPath: INSTALL, version: '2.45.0' }]);
    const own = '/copy/skills/plot/scripts';
    const out = (exists: boolean, reg = port): string => {
      let o = '';
      run(['--fleetd', own, REPO, '/plugins'], (s) => (o += s), reg, () => {}, () => exists);
      return o;
    };
    expect(out(true)).toBe(`installed\t${INSTALL}/skills/plot/scripts/board/plot-fleetd.mjs\n`);
    expect(out(false)).toBe(`install-missing-artifact\t${own}/board/plot-fleetd.mjs\n`);
    expect(out(true, { read: () => unaskable('unread') })).toBe(`unread\t${own}/board/plot-fleetd.mjs\n`);
  });

  it('--stale-unit prints a line only for a unit naming another bundle than the install', () => {
    const port = portOf([{ scope: 'user', installPath: INSTALL, version: '2.45.0' }]);
    const out = (loaded: string): string => {
      let o = '';
      run(['--stale-unit', loaded, REPO, '/plugins'], (s) => (o += s), port, () => {}, () => true);
      return o;
    };
    expect(out(`${INSTALL}/skills/plot/scripts/board/plot-fleetd.mjs`)).toBe('');
    expect(out('/plugins/cache/plot-marketplace/plot/2.39.0/skills/plot/scripts/board/plot-fleetd.mjs')).toContain(
      `STALE UNIT: it runs /plugins/cache/plot-marketplace/plot/2.39.0/skills/plot/scripts/board/plot-fleetd.mjs, not the applicable install ${INSTALL}/skills/plot/scripts/board/plot-fleetd.mjs (plot 2.45.0, user scope)`,
    );
  });

  it('--stale-unit answers nothing for an empty bundle path', () => {
    const port = portOf([{ scope: 'user', installPath: INSTALL, version: '2.45.0' }]);
    let o = '';
    expect(run(['--stale-unit', '', REPO, '/plugins'], (s) => (o += s), port, () => {}, () => true)).toBe(EXIT.ok);
    expect(o).toBe('');
  });

  it('--reload prints 1 or 0, and refuses while an agent runs', () => {
    const port = portOf([{ scope: 'user', installPath: INSTALL, version: '2.45.0' }]);
    const OLD = '/plugins/cache/plot-marketplace/plot/2.39.0/skills/plot/scripts/board/plot-fleetd.mjs';
    const ask = (loaded: string, agents: string): { code: number; out: string; err: string } => {
      let out = '';
      let err = '';
      const code = run(['--reload', loaded, REPO, '', 'com.plot-pm.fleetd'], (s) => (out += s), port, (s) => (err += s), () => true, () => agents);
      return { code, out, err };
    };
    expect(ask(OLD, '')).toEqual({ code: EXIT.ok, out: '1\n', err: `reloading 'com.plot-pm.fleetd': it runs ${OLD}\n` });
    expect(ask('', '')).toEqual({ code: EXIT.ok, out: '0\n', err: '' });
    const refused = ask(OLD, '  desk-a (pid 11)\n');
    expect(refused.code).toBe(EXIT.refused);
    expect(refused.out).toBe('');
    expect(refused.err).toContain('would stop these running agents:\n  desk-a (pid 11)\n');
  });
});
