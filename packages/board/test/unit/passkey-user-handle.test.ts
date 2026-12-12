import { describe, expect, it } from 'vitest';
import { passkeyUserHandleAt } from '../../src/app/lib/passkey-client.ts';

const text = (bytes: Uint8Array): string => new TextDecoder().decode(bytes);

describe('passkeyUserHandleAt', () => {
  it('keeps the handle of today at /, so a registered passkey keeps its handle', async () => {
    expect(text(await passkeyUserHandleAt('/'))).toBe('plot-board');
  });

  it('gives two boards behind one origin two handles', async () => {
    const a = await passkeyUserHandleAt('/boards/a/');
    const b = await passkeyUserHandleAt('/boards/b/');
    expect([...a]).not.toEqual([...b]);
    expect([...a]).toEqual([...(await passkeyUserHandleAt('/boards/a/'))]);
  });

  it('stays inside the 64 bytes WebAuthn allows a user handle, however long the base', async () => {
    for (const base of ['/a/', `/${'x'.repeat(60)}/`, `/${'deep/'.repeat(40)}`]) {
      const handle = await passkeyUserHandleAt(base);
      expect(handle.byteLength, base).toBeLessThanOrEqual(64);
    }
  });
});
