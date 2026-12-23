import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { passkeyPath } from '@plot-pm/domain/adapters';
import { LOST_KEY_HINT } from '@plot-pm/domain/rules/passkey-settings';

import { run } from '../../src/server/entry/main.ts';
import { SettingsView } from '../../src/app/components/SettingsView.tsx';
import { removeTree } from '../rm-tree.ts';

/**
 * `plot-ask.mjs passkey-remove`: deletes the `localhost` credential from
 * `.plot/state/passkey.json` and keeps every other relying party's entry.
 */

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REAL_SCRIPTS = path.resolve(HERE, '../../../../skills/plot/scripts');

const LOCALHOST_ENTRY = { credentialId: 'cred-local', publicKey: 'pk-local', signCount: 3, registeredAt: '2026-12-19T08:00:00Z' };
const DECLARED_ENTRY = { credentialId: 'cred-zio', publicKey: 'pk-zio', signCount: 7, registeredAt: '2026-12-20T08:00:00Z', origin: 'https://zio.example.net' };

const made: string[] = [];
const savedEnv = { root: process.env.PLOT_REPO_ROOT, scripts: process.env.PLOT_SCRIPTS_DIR, unattended: process.env.PLOT_UNATTENDED };
const restore = (name: string, value: string | undefined): void => {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
};

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  restore('PLOT_REPO_ROOT', savedEnv.root);
  restore('PLOT_SCRIPTS_DIR', savedEnv.scripts);
  restore('PLOT_UNATTENDED', savedEnv.unattended);
  for (const dir of made.splice(0)) removeTree(dir);
});

/** A repository root with the passkey file holding `text`, or no file where `text` is null. */
const aRepo = (text: string | null): string => {
  const repoRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-ask-passkey-remove-'));
  made.push(repoRoot);
  process.env.PLOT_REPO_ROOT = repoRoot;
  process.env.PLOT_SCRIPTS_DIR = REAL_SCRIPTS;
  delete process.env.PLOT_UNATTENDED;
  if (text !== null) {
    fs.mkdirSync(path.dirname(passkeyPath(repoRoot)), { recursive: true });
    fs.writeFileSync(passkeyPath(repoRoot), text);
  }
  return repoRoot;
};

const storeText = (credentials: Record<string, unknown>): string => `${JSON.stringify({ v: 2, credentials }, null, 2)}\n`;

/** Runs the command and answers its exit code and the one JSON line it printed. */
const ask = async (argv: string[] = ['passkey-remove']): Promise<{ code: number; lines: Record<string, unknown>[] }> => {
  const write = vi.fn();
  vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
  const code = await run(argv, HERE, write);
  const lines = write.mock.calls.map(([s]) => JSON.parse(String(s)) as Record<string, unknown>);
  return { code, lines };
};

describe('plot-ask passkey-remove', () => {
  it('removes the localhost credential and keeps a declared origin entry byte-for-byte', async () => {
    const root = aRepo(storeText({ localhost: LOCALHOST_ENTRY, 'zio.example.net': DECLARED_ENTRY }));
    const { code, lines } = await ask();
    expect(code).toBe(0);
    expect(lines).toEqual([expect.objectContaining({ ok: true, rpId: 'localhost', outcome: 'removed', store: passkeyPath(root), next: expect.stringContaining('Settings') })]);
    const after = JSON.parse(fs.readFileSync(passkeyPath(root), 'utf8')) as { credentials: Record<string, unknown> };
    expect(Object.keys(after.credentials)).toEqual(['zio.example.net']);
    expect(JSON.stringify(after.credentials['zio.example.net'])).toBe(JSON.stringify(DECLARED_ENTRY));
  });

  it('reads a first-format file as its localhost entry and removes it', async () => {
    const root = aRepo(`${JSON.stringify({ v: 1, ...LOCALHOST_ENTRY })}\n`);
    const { code, lines } = await ask();
    expect(code).toBe(0);
    expect(lines[0]).toMatchObject({ outcome: 'removed' });
    expect(JSON.parse(fs.readFileSync(passkeyPath(root), 'utf8'))).toEqual({ v: 2, credentials: {} });
  });

  it.each([
    ['a store', storeText({ localhost: LOCALHOST_ENTRY })],
    ['a store that does not parse', '{ not json'],
  ])('refuses PLOT_UNATTENDED=1 with exit 1 and leaves %s unchanged', async (_name, text) => {
    const root = aRepo(text);
    const before = fs.statSync(passkeyPath(root)).mtimeMs;
    process.env.PLOT_UNATTENDED = '1';
    for (const argv of [['passkey-remove'], ['passkey-remove', 'extra']]) {
      const { code, lines } = await ask(argv);
      expect(code).toBe(1);
      expect(lines).toEqual([{ ok: false, reason: 'unattended', rpId: 'localhost', store: passkeyPath(root), detail: expect.stringContaining('PLOT_UNATTENDED=1') }]);
    }
    expect(fs.readFileSync(passkeyPath(root), 'utf8')).toBe(text);
    expect(fs.statSync(passkeyPath(root)).mtimeMs).toBe(before);
  });

  it.each([
    ['no file', null],
    ['a file that holds only a declared origin', storeText({ 'zio.example.net': DECLARED_ENTRY })],
  ])('answers absent with exit 0 for %s', async (_name, text) => {
    const root = aRepo(text);
    const { code, lines } = await ask();
    expect(code).toBe(0);
    expect(lines).toEqual([{ ok: true, rpId: 'localhost', outcome: 'absent', store: passkeyPath(root) }]);
    if (text === null) expect(fs.existsSync(passkeyPath(root))).toBe(false);
    else expect(fs.readFileSync(passkeyPath(root), 'utf8')).toBe(text);
  });

  it('answers unaskable with exit 1 for a file that does not parse, and leaves it as it is', async () => {
    const text = '{ not json';
    const root = aRepo(text);
    const { code, lines } = await ask();
    expect(code).toBe(1);
    expect(lines).toEqual([expect.objectContaining({ ok: false, reason: 'unaskable', rpId: 'localhost', store: passkeyPath(root) })]);
    expect(fs.readFileSync(passkeyPath(root), 'utf8')).toBe(text);
  });

  it('exits 2 with the usage line on an extra argument and leaves the store unchanged', async () => {
    const text = storeText({ localhost: LOCALHOST_ENTRY });
    const root = aRepo(text);
    const err = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    const write = vi.fn();
    expect(await run(['passkey-remove', '--origin', 'zio.example.net'], HERE, write)).toBe(2);
    expect(err).toHaveBeenCalledWith('usage: plot-ask.mjs passkey-remove\n');
    expect(write).not.toHaveBeenCalled();
    expect(fs.readFileSync(passkeyPath(root), 'utf8')).toBe(text);
  });
});

describe('SettingsView', () => {
  it('renders the lost-key hint under the Replace control on http://localhost:<port>', () => {
    vi.stubGlobal('window', { location: { origin: 'http://localhost:4173' } });
    const held = { registered: true, credentialId: 'cred', registeredAt: '2026-12-21T09:00:00Z', port: 4173 };
    const html = renderToStaticMarkup(createElement(SettingsView, { held, onRegistration: () => {}, onClose: () => {} }));
    expect(html).toMatch(/>Replace<\/button><p data-testid="passkey-lost-key"[^>]*>([^<]*)<\/p>/);
    expect(html).toContain(LOST_KEY_HINT.replace(/'/g, '&#x27;'));
  });
});
