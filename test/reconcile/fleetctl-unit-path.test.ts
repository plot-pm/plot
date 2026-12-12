import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/**
 * `plot-fleetctl.sh --start` fills `__FLEETD__` from the applicable install
 * that `installed_plugins.json` names, not from the copy that ran it. A start
 * from `cache/<marketplace>/plot/2.39.0/` with a registry naming 2.46.0 names
 * the 2.46.0 bundle; every other registry word names the running copy and
 * prints the word.
 */

const made: string[] = [];
after(() => {
  for (const dir of made) fs.rmSync(dir, { recursive: true, force: true });
});

const here = path.dirname(fileURLToPath(import.meta.url));
const scripts = path.join(here, '..', '..', 'skills', 'plot', 'scripts');
const units = path.join(here, '..', '..', 'skills', 'plot', 'units');
const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { encoding: 'utf8', cwd });
const major = process.versions.node.split('.')[0];

const COPIED = [
  'plot-fleetctl.sh', 'plot-worker-state.sh', 'plot-config.sh', 'plot-monitor-subject.sh', 'plot-desk-root.sh', 'plot-desk-dirt.sh',
  'board/plot-desk-root.mjs', 'board/plot-old-label.mjs', 'board/plot-fleetctl-start.mjs', 'board/plot-fleet-controls.mjs', 'board/plot-plugin-install.mjs',
];

/** A plugin copy at `<plugins>/cache/m/plot/<version>/` holding the fleet scripts and a stub fleetd. */
const pluginCopy = (plugins: string, version: string) => {
  const top = path.join(plugins, 'cache', 'm', 'plot', version);
  const dst = path.join(top, 'skills', 'plot', 'scripts');
  fs.mkdirSync(path.join(dst, 'board'), { recursive: true });
  for (const f of COPIED) fs.copyFileSync(path.join(scripts, f), path.join(dst, f));
  fs.cpSync(units, path.join(top, 'skills', 'plot', 'units'), { recursive: true });
  fs.writeFileSync(path.join(dst, 'board', 'plot-fleetd.mjs'), 'process.exit(0);\n');
  fs.writeFileSync(path.join(dst, 'board', 'plot-write-probe.mjs'), 'process.exit(0);\n');
  fs.writeFileSync(path.join(top, '.nvmrc'), `${major}\n`);
  return { top, ctl: path.join(dst, 'plot-fleetctl.sh') };
};

const sandbox = (label: string) => {
  const box = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), `plot-unit-path-${label}-`)));
  made.push(box);
  const plugins = path.join(box, 'plugins');
  const old = pluginCopy(plugins, '2.39.0');
  const root = path.join(box, 'repo');
  fs.mkdirSync(root);
  git(root, 'init', '-q', '-b', 'main');
  fs.writeFileSync(path.join(root, 'CLAUDE.md'), '# t\n\n## Plot Config\n\n- **Plan directory:** docs/plans/\n');
  const bin = path.join(box, 'bin');
  fs.mkdirSync(bin);
  for (const [name, body] of [['launchctl', 'exit 113'], ['systemctl', 'exit 3'], ['claude', 'exit 0']]) {
    fs.writeFileSync(path.join(bin, name), `#!/bin/sh\n${body}\n`);
    fs.chmodSync(path.join(bin, name), 0o755);
  }
  const home = path.join(box, 'home');
  fs.mkdirSync(path.join(home, 'Library', 'LaunchAgents'), { recursive: true });
  return { box, plugins, old, root, bin, home };
};

const registry = (plugins: string, entries: { scope: string; installPath: string; version: string; }[]) => fs.writeFileSync(path.join(plugins, 'installed_plugins.json'), JSON.stringify({ version: 2, plugins: { 'plot@m': entries } }));

const dryStart = ({ old, root, bin, home, plugins }: ReturnType<typeof sandbox>) => {
  try {
    return execFileSync('bash', [old.ctl, '--start', '--dry-run'], {
      encoding: 'utf8',
      cwd: root,
      timeout: 60000,
      env: {
        ...process.env,
        PLOT_UNATTENDED: undefined,
        PLOT_FLEET_LABEL: `com.plot-pm.unit-path-test-${process.pid}`,
        HOME: home,
        PLOT_PLUGIN_ROOT: plugins,
        PATH: `${bin}:${process.env.PATH}`,
      },
    });
  } catch (e) {
    const failure = e as { status?: number | null; stdout?: string; stderr?: string };
    assert.fail(`--start --dry-run exited ${failure.status}\n${failure.stdout}${failure.stderr}`);
  }
};

test('a start from an older cached copy names the installed version\'s fleetd', () => {
  const s = sandbox('installed');
  const installed = pluginCopy(s.plugins, '2.46.0');
  registry(s.plugins, [{ scope: 'user', installPath: installed.top, version: '2.46.0' }]);
  const out = dryStart(s);
  const want = path.join(installed.top, 'skills', 'plot', 'scripts', 'board', 'plot-fleetd.mjs');
  assert.match(out, new RegExp(`^fleetd: ${want.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} \\(registry installed\\)$`, 'm'), out);
  assert.doesNotMatch(out, /2\.39\.0\/skills\/plot\/scripts\/board\/plot-fleetd\.mjs/, out);
});

test('an unread registry keeps the running copy and names the word', () => {
  const s = sandbox('unread');
  const out = dryStart(s);
  assert.ok(out.includes(`fleetd: ${path.join(s.old.top, 'skills', 'plot', 'scripts', 'board', 'plot-fleetd.mjs')} (registry unread)`), out);
});

test('an install with no fleetd bundle keeps the running copy and names the word', () => {
  const s = sandbox('missing');
  const installed = path.join(s.plugins, 'cache', 'm', 'plot', '2.46.0');
  fs.mkdirSync(installed, { recursive: true });
  registry(s.plugins, [{ scope: 'user', installPath: installed, version: '2.46.0' }]);
  const out = dryStart(s);
  assert.ok(out.includes(`fleetd: ${path.join(s.old.top, 'skills', 'plot', 'scripts', 'board', 'plot-fleetd.mjs')} (registry install-missing-artifact)`), out);
});

/**
 * A sandbox whose label is loaded on a Darwin `launchctl` stub, serving the
 * sandbox repository and running the 2.39.0 bundle, while the registry names
 * a 2.46.0 install. A desk under `.worktrees/` holds a live pid when `agent`
 * is set.
 */
const loadedStale = (name: string, agent: boolean) => {
  const s = sandbox(name);
  const installed = pluginCopy(s.plugins, '2.46.0');
  registry(s.plugins, [{ scope: 'user', installPath: installed.top, version: '2.46.0' }]);
  fs.appendFileSync(path.join(s.root, 'CLAUDE.md'), '- **Worktree root:** .worktrees\n');
  const desk = path.join(s.root, '.worktrees', 'desk-a');
  fs.mkdirSync(desk, { recursive: true });
  if (agent) fs.writeFileSync(path.join(desk, '.plot-worker.pid'), `${process.pid}\n`);
  const label = `com.plot-pm.unit-path-test-${process.pid}`;
  const loaded = path.join(s.old.top, 'skills', 'plot', 'scripts', 'board', 'plot-fleetd.mjs');
  const block = ['gui/501/x = {', '\tpid = 4242', `\tworking directory = ${s.root}`, '\targuments = {', '\t\t/usr/bin/node', `\t\t${loaded}`, '\t}', '}']
    .map((l) => `printf '%s\\n' '${l}'`).join('; ');
  fs.writeFileSync(path.join(s.bin, 'launchctl'), `#!/bin/sh\ncase "$1 $2" in "print gui/"*"/${label}") ${block}; exit 0 ;; esac\nexit 113\n`);
  fs.writeFileSync(path.join(s.bin, 'uname'), '#!/bin/sh\n[ "$1" = "-s" ] && echo Darwin || exec /usr/bin/uname "$@"\n');
  fs.chmodSync(path.join(s.bin, 'uname'), 0o755);
  const r = spawnSync('bash', [s.old.ctl, '--start', '--dry-run'], {
    encoding: 'utf8',
    cwd: s.root,
    timeout: 60000,
    env: { ...process.env, PLOT_UNATTENDED: undefined, PLOT_FLEET_LABEL: label, HOME: s.home, PLOT_PLUGIN_ROOT: s.plugins, PATH: `${s.bin}:${process.env.PATH}` },
  });
  return { ...r, label, loaded };
};

test('a loaded unit running another bundle than the install\'s is named for a reload', () => {
  const r = loadedStale('reload', false);
  assert.equal(r.status, 0, `${r.stdout}${r.stderr}`);
  assert.ok(r.stderr.includes(`reloading '${r.label}': it runs ${r.loaded}`), r.stderr);
  assert.doesNotMatch(r.stderr, /is already loaded/, r.stderr);
});

test('the reload refuses while an agent runs, and the start stops there', () => {
  const r = loadedStale('reload-refused', true);
  assert.equal(r.status, 1, `${r.stdout}${r.stderr}`);
  assert.ok(r.stderr.includes(`reloading '${r.label}' would stop these running agents:\n  desk-a (pid ${process.pid})\n`), r.stderr);
  assert.doesNotMatch(r.stdout, /would fill and load/, r.stdout);
  assert.doesNotMatch(r.stderr, /is already loaded/, r.stderr);
});
