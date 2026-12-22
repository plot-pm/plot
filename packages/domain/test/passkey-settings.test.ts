import { describe, expect, it } from 'vitest';

import { LOST_KEY_HINT, passkeyOriginReason, passkeySettings } from '../src/rules/passkey-settings.ts';

const LOCAL = 'http://localhost:4173';

describe('passkeySettings', () => {
  it('shows a pending line and no marker while the read is unanswered', () => {
    const s = passkeySettings(null, LOCAL);
    expect(s.line).toBe('Reading the registered passkey…');
    expect(s.marker).toBe(false);
    expect(s.action).toBeNull();
    expect(s.notice).toBeNull();
  });

  it('marks the gear and offers Register when no passkey is registered', () => {
    const s = passkeySettings({ registered: false, port: 4173 }, LOCAL);
    expect(s).toMatchObject({ line: 'No passkey registered', action: 'Register', marker: true, credential: null, notice: null });
  });

  it('offers Replace with a shortened id and the local date when a passkey is registered', () => {
    const at = '2026-11-07T10:30:00.000Z';
    const s = passkeySettings({ registered: true, credentialId: 'abcdefghijklmnopqrstuvwxyz', registeredAt: at, port: 4173 }, LOCAL);
    expect(s.line).toBe(`Passkey registered on ${new Date(at).toLocaleString()}`);
    expect(s.action).toBe('Replace');
    expect(s.credential).toBe('abcdefghijkl…');
    expect(s.marker).toBe(false);
  });

  it('keeps a short credential id whole', () => {
    expect(passkeySettings({ registered: true, credentialId: 'abc', registeredAt: '2026-11-07T10:30:00Z', port: 4173 }, LOCAL).credential).toBe('abc');
  });

  it('shows a registered date that does not parse as given', () => {
    expect(passkeySettings({ registered: true, credentialId: 'abc', registeredAt: 'yesterday', port: 4173 }, LOCAL).line).toBe('Passkey registered on yesterday');
  });

  it('names an unknown time and shows no id for a registration that carries neither', () => {
    const s = passkeySettings({ registered: true, port: 4173 }, LOCAL);
    expect(s.line).toBe('Passkey registered on an unknown time');
    expect(s.credential).toBe('');
    expect(s.action).toBe('Replace');
  });

  it.each([{ registered: false, port: 4173 }, { registered: true, credentialId: 'abc', registeredAt: '2026-11-07T10:30:00Z', port: 4173 }])(
    'answers passkeyOriginReason as the notice and no action or marker off localhost for %j',
    (held) => {
      const s = passkeySettings(held, 'https://zio.taile33394.ts.net');
      expect(s.notice).toBe(passkeyOriginReason('https://zio.taile33394.ts.net', 4173));
      expect(s.action).toBeNull();
      expect(s.marker).toBe(false);
    },
  );

  it('reads an answer with no port as not local', () => {
    expect(passkeySettings({ registered: false }, LOCAL).notice).toBe(passkeyOriginReason(LOCAL, undefined));
  });

  describe('on a declared origin that carries a passkey', () => {
    const TAILNET = 'https://zio.taile33394.ts.net';
    const held = { registered: false, port: 4173, rpId: 'zio.taile33394.ts.net', origins: [TAILNET] };

    it('offers Register with the code field enabled and every enrolment button disabled', () => {
      const s = passkeySettings(held, TAILNET);
      expect(s).toMatchObject({ notice: null, action: 'Register', marker: true, code: { state: 'enabled' } });
      expect(s.enrol).toEqual([{ origin: TAILNET, state: 'disabled', reason: expect.stringContaining('http://localhost:4173') }]);
    });

    it('on http://localhost:<port> disables the code field and enables the enrolment button', () => {
      const s = passkeySettings({ ...held, rpId: 'localhost' }, LOCAL);
      expect(s.code).toEqual({ state: 'disabled', reason: expect.stringContaining('needs no enrolment code') });
      expect(s.enrol).toEqual([{ origin: TAILNET, state: 'enabled', reason: expect.stringContaining(TAILNET) }]);
    });

    it('a Replace there takes the enrolment code, not an assertion', () => {
      const s = passkeySettings({ ...held, registered: true, credentialId: 'cred-zio', registeredAt: 'then' }, TAILNET);
      expect(s).toMatchObject({ action: 'Replace', replaceProof: 'code', code: { state: 'enabled' } });
    });

    it('a Replace on http://localhost:<port> takes an assertion from the registered credential', () => {
      const s = passkeySettings({ ...held, registered: true, rpId: 'localhost', credentialId: 'cred-1', registeredAt: 'then' }, LOCAL);
      expect(s).toMatchObject({ action: 'Replace', replaceProof: 'assertion' });
    });

    it('a Register takes no Replace proof', () => {
      expect(passkeySettings(held, TAILNET).replaceProof).toBeNull();
      expect(passkeySettings({ ...held, rpId: 'localhost' }, LOCAL).replaceProof).toBeNull();
    });
  });

  describe('the remove buttons', () => {
    const TAILNET = 'https://zio.taile33394.ts.net';
    const OTHER = 'https://board.example.net';
    const held = { registered: true, credentialId: 'cred-1', registeredAt: 'then', port: 4173, rpId: 'localhost', origins: [TAILNET, OTHER] };

    it('on http://localhost:<port> enables one per declared origin that holds a credential', () => {
      const s = passkeySettings({ ...held, registeredOrigins: [TAILNET] }, LOCAL);
      expect(s.remove).toEqual([{ origin: TAILNET, state: 'enabled', reason: expect.stringContaining(TAILNET) }]);
    });

    it('on a declared origin disables each with the reason', () => {
      const s = passkeySettings({ ...held, rpId: 'zio.taile33394.ts.net', registeredOrigins: [TAILNET, OTHER] }, TAILNET);
      expect(s.remove).toEqual([
        { origin: TAILNET, state: 'disabled', reason: expect.stringContaining('http://localhost:4173') },
        { origin: OTHER, state: 'disabled', reason: expect.stringContaining('http://localhost:4173') },
      ]);
    });

    it('shows none for an origin with no credential, and none for an origin that is not declared', () => {
      expect(passkeySettings({ ...held, registeredOrigins: [] }, LOCAL).remove).toEqual([]);
      expect(passkeySettings(held, LOCAL).remove).toEqual([]);
      expect(passkeySettings({ ...held, registeredOrigins: ['https://gone.example.net'] }, LOCAL).remove).toEqual([]);
    });

    it('shows them where the localhost credential is not registered', () => {
      const s = passkeySettings({ ...held, registered: false, registeredOrigins: [OTHER] }, LOCAL);
      expect(s.remove).toEqual([{ origin: OTHER, state: 'enabled', reason: expect.stringContaining(OTHER) }]);
    });

    it('shows none while the read is unanswered or the origin carries no passkey', () => {
      expect(passkeySettings(null, LOCAL).remove).toEqual([]);
      expect(passkeySettings({ ...held, registeredOrigins: [TAILNET] }, 'https://elsewhere.example.net').remove).toEqual([]);
    });
  });

  describe('the lost-key hint', () => {
    const TAILNET = 'https://zio.example.net';
    const registered = { registered: true, credentialId: 'cred', registeredAt: '2026-12-21T09:00:00Z', port: 4173, origins: [TAILNET] };

    it('names the passkey-remove command on http://localhost:<port> with a passkey registered', () => {
      const s = passkeySettings(registered, LOCAL);
      expect(s).toMatchObject({ action: 'Replace', replaceProof: 'assertion' });
      expect(s.lostKey).toBe(LOST_KEY_HINT);
      expect(s.lostKey).toContain('plot-ask.mjs passkey-remove');
    });

    it.each([
      ['a declared origin with a passkey registered', registered, TAILNET],
      ['no passkey registered', { ...registered, registered: false }, LOCAL],
      ['the read pending', null, LOCAL],
      ['an origin that carries no passkey', registered, 'https://elsewhere.example.net'],
    ])('is null on %s', (_name, held, origin) => {
      expect(passkeySettings(held, origin).lostKey).toBeNull();
    });
  });
});
