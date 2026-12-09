// The five auto switches: one state file, seeded from `## Plot Config`, read by
// the passes that act on them.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { removeTree } from '../rm-tree.mjs';
import { run as raiseCap } from '../../src/server/entry/fleet-cap.js';
import {
  defaultFleetSettings,
  readFleetSettings,
  readSwitch,
  writeFleetSettings,
  fleetSettingsPath,
  fleetSettingsLogPath,
  type FleetSettings,
} from '../../src/shared/fleet-settings-store.js';

let root: string;
const opts = () => ({ repoRoot: root, scriptsDir: path.join(root, 'no-scripts') });

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'fleet-switches-'));
});
afterEach(() => {
  removeTree(root);
});

describe('readSwitch', () => {
  it('reads a switch off when neither a file nor a config key names it', () => {
    expect(readSwitch(opts(), 'autoReview')).toBe(false);
  });

  it('reads the state file in preference to the config key', async () => {
    const base = await defaultFleetSettings(opts());
    writeFleetSettings(root, { ...base, autoVerify: true }, 'board');
    expect(readSwitch(opts(), 'autoVerify')).toBe(true);
    expect(readSwitch(opts(), 'autoDesign')).toBe(false);
  });

  it('answers off from a file that does not parse', () => {
    fs.mkdirSync(path.dirname(fleetSettingsPath(root)), { recursive: true });
    fs.writeFileSync(fleetSettingsPath(root), '{ not json');
    expect(readSwitch(opts(), 'autoReview')).toBe(false);
  });
});

describe('writeFleetSettings', () => {
  it('round-trips the three switches beside auto-dispatch', async () => {
    const base = await defaultFleetSettings(opts());
    writeFleetSettings(root, { ...base, autoReview: true, autoDesign: true }, 'board');
    const read = await readFleetSettings(opts());
    expect(read).toMatchObject({ autoDispatch: false, autoReview: true, autoVerify: false, autoDesign: true });
  });

  it('round-trips Auto-admit through the clamped copy', async () => {
    const base = await defaultFleetSettings(opts());
    writeFleetSettings(root, { ...base, autoAdmit: true }, 'board');
    expect(JSON.parse(fs.readFileSync(fleetSettingsPath(root), 'utf8')).autoAdmit).toBe(true);
    expect(await readFleetSettings(opts())).toMatchObject({ autoAdmit: true, autoDesign: false });
    expect(readSwitch(opts(), 'autoAdmit')).toBe(true);
  });

  it('reads a file written before the switches existed as off', async () => {
    fs.mkdirSync(path.dirname(fleetSettingsPath(root)), { recursive: true });
    fs.writeFileSync(fleetSettingsPath(root), JSON.stringify({ autoDispatch: true, parallelAgents: 2, machineOverride: false }));
    const read = await readFleetSettings(opts());
    expect(read).toMatchObject({ autoDispatch: true, autoReview: false, autoVerify: false, autoDesign: false, autoAdmit: false });
  });
});

const logLines = (): Record<string, unknown>[] =>
  fs
    .readFileSync(fleetSettingsLogPath(root), 'utf8')
    .split('\n')
    .filter((line) => line !== '')
    .map((line) => JSON.parse(line) as Record<string, unknown>);

const ALL_OFF: FleetSettings = {
  autoDispatch: false,
  parallelAgents: 2,
  machineOverride: false,
  autoReview: false,
  autoVerify: false,
  autoDesign: false,
  autoAdmit: false,
};

describe('the fleet controls write log', () => {
  it('logs a first write with no file as before: null, with its source and the full settings', () => {
    writeFleetSettings(root, { ...ALL_OFF, parallelAgents: 0 }, 'board');
    const [line, ...rest] = logLines();
    expect(rest).toEqual([]);
    expect(line).toMatchObject({ source: 'board', before: null, after: { ...ALL_OFF, parallelAgents: 1 } });
    expect(Number.isNaN(Date.parse(line.at as string))).toBe(false);
  });

  it('logs the file as read before the write, not config-seeded defaults', () => {
    fs.mkdirSync(path.dirname(fleetSettingsPath(root)), { recursive: true });
    fs.writeFileSync(fleetSettingsPath(root), JSON.stringify({ autoDispatch: true, parallelAgents: 4 }));
    writeFleetSettings(root, ALL_OFF, 'dispatch');
    expect(logLines()).toEqual([
      expect.objectContaining({ source: 'dispatch', before: { autoDispatch: true, parallelAgents: 4 }, after: ALL_OFF }),
    ]);
  });

  it('appends exactly one line per write, a write that changes nothing included', () => {
    writeFleetSettings(root, ALL_OFF, 'board');
    writeFleetSettings(root, ALL_OFF, 'dispatch');
    const lines = logLines();
    expect(lines.map((l) => l.source)).toEqual(['board', 'dispatch']);
    expect(lines[1]).toMatchObject({ before: ALL_OFF, after: ALL_OFF });
  });

  it('leaves the controls file written and prints one warning when the append fails', () => {
    fs.mkdirSync(fleetSettingsLogPath(root), { recursive: true });
    const warn = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    try {
      expect(() => writeFleetSettings(root, { ...ALL_OFF, autoReview: true }, 'board')).not.toThrow();
      const warnings = warn.mock.calls.map(([s]) => String(s));
      expect(warnings).toHaveLength(1);
      expect(warnings[0]).toContain('fleet-controls.jsonl');
    } finally {
      warn.mockRestore();
    }
    expect(JSON.parse(fs.readFileSync(fleetSettingsPath(root), 'utf8'))).toEqual({ ...ALL_OFF, autoReview: true });
  });
});

describe('plot-fleet-cap.mjs', () => {
  const out: string[] = [];
  const err: string[] = [];
  const cap = (...argv: string[]) =>
    raiseCap(argv, path.join(root, 'no-scripts'), (s) => out.push(s), (s) => err.push(s));

  beforeEach(() => {
    out.length = 0;
    err.length = 0;
  });

  it('keeps every switch the file holds when it raises the cap', async () => {
    fs.mkdirSync(path.dirname(fleetSettingsPath(root)), { recursive: true });
    const held = { ...ALL_OFF, autoDispatch: true, machineOverride: true, autoDesign: true };
    fs.writeFileSync(fleetSettingsPath(root), JSON.stringify(held));
    expect(await cap(root, '5')).toBe(0);
    expect(out.join('')).toBe('5\n');
    expect(JSON.parse(fs.readFileSync(fleetSettingsPath(root), 'utf8'))).toEqual({ ...held, parallelAgents: 5 });
    expect(logLines()).toEqual([expect.objectContaining({ source: 'dispatch', before: held, after: { ...held, parallelAgents: 5 } })]);
  });

  it('refuses a cap that is not a whole number and writes nothing', async () => {
    expect(await cap(root, 'five')).toBe(2);
    expect(await cap(root)).toBe(2);
    expect(fs.existsSync(fleetSettingsPath(root))).toBe(false);
    expect(err).toHaveLength(2);
  });

  it('exits 1 when the controls file cannot be written', async () => {
    fs.mkdirSync(path.join(root, '.plot'), { recursive: true });
    fs.writeFileSync(path.join(root, '.plot', 'state'), 'a file where the directory goes');
    expect(await cap(root, '5')).toBe(1);
    expect(out).toEqual([]);
  });
});
