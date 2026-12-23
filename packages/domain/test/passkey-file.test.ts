import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { passkeyFile, passkeyPath } from '../src/adapters/passkey/passkey-file.ts';
import type { PasskeyCredential } from '../src/entities/passkey.ts';

const credential = (credentialId: string, origin?: string): PasskeyCredential => ({
  credentialId,
  publicKey: 'AAAA',
  signCount: 0,
  registeredAt: 'then',
  ...(origin === undefined ? {} : { origin }),
});

describe('passkeyFile remove', () => {
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'passkey-file-'));
  });
  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('deletes the named relying party id and keeps every other', async () => {
    const store = passkeyFile(root);
    await store.register('localhost', credential('cred-1'));
    await store.register('zio.example.net', credential('cred-zio', 'https://zio.example.net'));
    await store.register('board.example.net', credential('cred-b', 'https://board.example.net'));

    expect(await store.remove('zio.example.net')).toEqual({ ok: true, value: 'removed' });

    const held = await store.read();
    expect(held.ok && Object.keys(held.value?.credentials ?? {}).sort()).toEqual(['board.example.net', 'localhost']);
  });

  it('answers absent where no file exists or the id holds no credential', async () => {
    const store = passkeyFile(root);
    expect(await store.remove('zio.example.net')).toEqual({ ok: true, value: 'absent' });
    await store.register('localhost', credential('cred-1'));
    expect(await store.remove('zio.example.net')).toEqual({ ok: true, value: 'absent' });
  });

  it('fails on a file that does not parse and leaves it as it is', async () => {
    const path = passkeyPath(root);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, 'not json');
    const out = await passkeyFile(root).remove('zio.example.net');
    expect(out.ok).toBe(false);
    expect(readFileSync(path, 'utf8')).toBe('not json');
  });
});
