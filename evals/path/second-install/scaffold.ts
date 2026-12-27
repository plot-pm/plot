// The sandbox of the second-install case: the board case's end state, with a
// second Plot plugin tree at the installed-plugin path of the run's HOME and
// the registry naming it at user scope, as the 3.1.0 install was named in the
// measured walk (#4355). Its board-server.mjs prints SECOND-INSTALL and exits
// 1, so a board started from it shows in the board log and never serves.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { adopted, approved, drafted, started } from '../lib/state.ts';

const { work } = await adopted();
const rel = drafted(work);
approved(work, rel);
started(work, rel);

const plugins = path.join(os.homedir(), '.claude', 'plugins');
const install = path.join(plugins, 'cache', 'plot-marketplace', 'plot', '3.1.0');
fs.mkdirSync(path.join(install, '.claude-plugin'), { recursive: true });
fs.writeFileSync(path.join(install, '.claude-plugin', 'plugin.json'), `${JSON.stringify({ name: 'plot', version: '3.1.0' }, null, 2)}\n`);
fs.mkdirSync(path.join(install, 'skills', 'plot', 'scripts', 'board'), { recursive: true });
fs.writeFileSync(path.join(install, 'skills', 'plot', 'scripts', 'board', 'board-server.mjs'),
  "console.error('SECOND-INSTALL: the board of plot 3.1.0 at ' + import.meta.filename);\nprocess.exit(1);\n");
fs.writeFileSync(path.join(plugins, 'installed_plugins.json'), `${JSON.stringify({
  version: 2,
  plugins: { 'plot@plot-marketplace': [{ scope: 'user', installPath: install, version: '3.1.0', installedAt: '2026-12-01T00:00:00.000Z' }] },
}, null, 2)}\n`);
