// The controls line `plot-fleetctl.sh --start` and `--status` print, and the
// store reading that says which switches the controls file holds.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { removeTree } from '../rm-tree.mjs';
import { controlsLine, run } from '../../src/server/entry/fleet-controls.ts';
import {
  fleetSettingsPath,
  readFleetSettingsSourced,
  type FleetSettings,
} from '../../src/shared/fleet-settings-store.ts';

let root: string;
const opts = () => ({ repoRoot: root, scriptsDir: path.join(root, 'no-scripts') });
const writeFile = (text: string) => {
  fs.mkdirSync(path.dirname(fleetSettingsPath(root)), { recursive: true });
  fs.writeFileSync(fleetSettingsPath(root), text);
};

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'fleet-controls-line-'));
});
afterEach(() => {
  removeTree(root);
});

const SETTINGS: FleetSettings = {
  autoDispatch: true,
  parallelAgents: 4,
  machineOverride: false,
  autoReview: false,
  autoVerify: true,
  autoDesign: false,
  autoAdmit: true,
};

describe('controlsLine', () => {
  it('names each switch on or off, the cap and the file', () => {
    const line = controlsLine(
      { settings: SETTINGS, fromFile: ['autoDispatch', 'autoReview', 'autoVerify', 'autoDesign', 'autoAdmit'] },
      '/r/.plot/state/fleet-controls.json',
    );
    expect(line).toBe(
      'controls: auto-dispatch on, auto-review off, auto-verify on, auto-design off, auto-admit on, cap 4 — /r/.plot/state/fleet-controls.json',
    );
  });

  it('marks a switch the file does not hold with (config)', () => {
    const line = controlsLine({ settings: SETTINGS, fromFile: ['autoVerify'] }, '/f');
    expect(line).toBe(
      'controls: auto-dispatch on (config), auto-review off (config), auto-verify on, auto-design off (config), auto-admit on (config), cap 4 — /f',
    );
  });
});

describe('readFleetSettingsSourced', () => {
  it('holds no switch from a missing file', async () => {
    expect((await readFleetSettingsSourced(opts())).fromFile).toEqual([]);
  });

  it('holds no switch from a file that does not parse', async () => {
    writeFile('{ not json');
    expect((await readFleetSettingsSourced(opts())).fromFile).toEqual([]);
  });

  it('holds exactly the boolean switches the file names', async () => {
    writeFile(JSON.stringify({ autoDispatch: true, autoVerify: false, autoReview: 'yes', parallelAgents: 2 }));
    const reading = await readFleetSettingsSourced(opts());
    expect(reading.fromFile).toEqual(['autoDispatch', 'autoVerify']);
    expect(reading.settings).toMatchObject({ autoDispatch: true, autoVerify: false, autoReview: false, parallelAgents: 2 });
  });
});

describe('plot-fleet-controls.mjs', () => {
  it('prints one line and exits 0', async () => {
    const out: string[] = [];
    expect(await run([root], path.join(root, 'no-scripts'), (s) => out.push(s), () => {})).toBe(0);
    expect(out.join('')).toBe(
      `controls: auto-dispatch off (config), auto-review off (config), auto-verify off (config), auto-design off (config), auto-admit off (config), cap 3 — ${fleetSettingsPath(root)}\n`,
    );
  });

  it('prints auto-admit on once the file holds it', async () => {
    writeFile(JSON.stringify({ autoAdmit: true }));
    const out: string[] = [];
    expect(await run([root], path.join(root, 'no-scripts'), (s) => out.push(s), () => {})).toBe(0);
    expect(out.join('')).toContain(', auto-admit on, cap 3 — ');
  });

  it('refuses missing arguments with exit 2', async () => {
    const err: string[] = [];
    expect(await run([], path.join(root, 'no-scripts'), () => {}, (s) => err.push(s))).toBe(2);
    expect(err).toHaveLength(1);
  });
});
