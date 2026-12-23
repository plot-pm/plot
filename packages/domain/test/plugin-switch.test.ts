import { describe, expect, it } from 'vitest';

import { pluginTurnedOffBy } from '../src/rules/plugin-switch.ts';

const KEY = 'fixture-0@market';

describe('pluginTurnedOffBy', () => {
  it('answers local where the local file sets the key to false', () => {
    expect(pluginTurnedOffBy(KEY, { local: { [KEY]: false } })).toBe('local');
  });

  it('answers project where only the project file sets the key to false', () => {
    expect(pluginTurnedOffBy(KEY, { project: { [KEY]: false } })).toBe('project');
  });

  it('lets a true in the local file win over a false in the project file', () => {
    expect(pluginTurnedOffBy(KEY, { local: { [KEY]: true }, project: { [KEY]: false } })).toBeNull();
  });

  it('lets a false in the local file win over a true in the project file', () => {
    expect(pluginTurnedOffBy(KEY, { local: { [KEY]: false }, project: { [KEY]: true } })).toBe('local');
  });

  it('reads the project file where the local file does not name the key', () => {
    expect(pluginTurnedOffBy(KEY, { local: { 'other@market': true }, project: { [KEY]: false } })).toBe('project');
  });

  it('leaves a plugin on where neither file names it', () => {
    expect(pluginTurnedOffBy(KEY, {})).toBeNull();
    expect(pluginTurnedOffBy(KEY, { local: { 'other@market': false }, project: { 'other@market': false } })).toBeNull();
  });

  it('leaves a plugin on for a value that is not a boolean false', () => {
    for (const value of [true, 'false', 0, null, {}]) {
      expect(pluginTurnedOffBy(KEY, { local: { [KEY]: value } })).toBeNull();
    }
  });

  it('lets a non-boolean value in the local file decide over a false in the project file', () => {
    expect(pluginTurnedOffBy(KEY, { local: { [KEY]: 'off' }, project: { [KEY]: false } })).toBeNull();
  });

  it('skips an enabledPlugins value that is not an object', () => {
    for (const value of [null, [KEY], 'x', false]) {
      expect(pluginTurnedOffBy(KEY, { local: value, project: { [KEY]: false } })).toBe('project');
    }
  });

  it('matches the key exactly, not by plugin name', () => {
    expect(pluginTurnedOffBy(KEY, { local: { fixture: false, 'fixture-0@other': false } })).toBeNull();
  });

  it('reads only own properties', () => {
    expect(pluginTurnedOffBy('toString', { local: {} })).toBeNull();
  });
});
