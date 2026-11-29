import { describe, expect, it } from 'vitest';
import { enrolmentFromLocal, passkeyOrigins, passkeySiteOf } from '../src/rules/passkey-origin.js';
import { passkeyOriginReason } from '../src/rules/release-hold-person.js';

const PORT = 4173;
const LOCAL = `http://localhost:${PORT}`;
const TAILNET = 'https://zio.taile33394.ts.net';

describe('passkeyOrigins', () => {
  it('keeps a declared https origin with a host name, with or without a port', () => {
    expect(passkeyOrigins([TAILNET, `${TAILNET}:7777`])).toEqual([TAILNET, `${TAILNET}:7777`]);
  });

  it.each([
    ['an http origin', 'http://zio.taile33394.ts.net'],
    ['an IPv4 address', 'https://100.78.92.75'],
    ['an IPv6 address', 'https://[fd7a:115c:a1e0::1]'],
    ['https on localhost', 'https://localhost'],
    ['an entry with a path', `${TAILNET}/board`],
    ['an entry that does not parse', 'zio'],
  ])('drops %s', (_name, entry) => {
    expect(passkeyOrigins([entry])).toEqual([]);
  });
});

describe('passkeySiteOf', () => {
  it('answers localhost for http://localhost:<port>', () => {
    expect(passkeySiteOf(LOCAL, PORT, [])).toEqual({ rpId: 'localhost', origin: LOCAL });
  });

  it('answers the host as the RP id for a declared https origin', () => {
    expect(passkeySiteOf(TAILNET, PORT, [TAILNET])).toEqual({ rpId: 'zio.taile33394.ts.net', origin: TAILNET });
  });

  it('answers null for an https origin no one declared', () => {
    expect(passkeySiteOf(TAILNET, PORT, [])).toBeNull();
  });

  it('keeps the localhost limit for a declared http origin', () => {
    const declared = ['http://zio.taile33394.ts.net:7777'];
    expect(passkeySiteOf(declared[0], PORT, declared)).toBeNull();
    expect(passkeyOriginReason(declared[0], PORT, passkeyOrigins(declared))).toContain(`ssh -L ${PORT}:localhost:${PORT}`);
  });

  it('answers null for localhost on another port and for 127.0.0.1', () => {
    expect(passkeySiteOf('http://localhost:5000', PORT, [])).toBeNull();
    expect(passkeySiteOf(`http://127.0.0.1:${PORT}`, PORT, [])).toBeNull();
  });

  it('answers null where the request names no origin, even with a declared https origin', () => {
    expect(passkeySiteOf(undefined, PORT, [TAILNET])).toBeNull();
  });
});

describe('passkeyOriginReason with passkey origins', () => {
  it('answers null on a declared origin that carries a passkey', () => {
    expect(passkeyOriginReason(TAILNET, PORT, [TAILNET])).toBeNull();
  });

  it('keeps the reason on an origin that is not among them', () => {
    expect(passkeyOriginReason(TAILNET, PORT, [`${TAILNET}:7777`])).toContain(LOCAL);
  });
});

describe('enrolmentFromLocal', () => {
  const local = { origin: LOCAL, host: `localhost:${PORT}` };

  it('admits a browser on http://localhost:<port> with no forwarding header', () => {
    expect(enrolmentFromLocal(local, PORT)).toBe(true);
  });

  it('refuses a request with no Origin header', () => {
    expect(enrolmentFromLocal({ host: `localhost:${PORT}` }, PORT)).toBe(false);
  });

  it('refuses the tailnet origin', () => {
    expect(enrolmentFromLocal({ origin: TAILNET, host: 'zio.taile33394.ts.net' }, PORT)).toBe(false);
  });

  it('refuses a forged Origin whose Host names the tailnet', () => {
    expect(enrolmentFromLocal({ origin: LOCAL, host: 'zio.taile33394.ts.net' }, PORT)).toBe(false);
  });

  // Measured on zio, 2026-11-29: tailscale serve passes a client's Origin and Host through unchanged
  // and adds X-Forwarded-For, X-Forwarded-Host, X-Forwarded-Proto and Tailscale-User-*.
  it.each([
    ['X-Forwarded-For', { 'x-forwarded-for': '100.78.92.75' }],
    ['X-Forwarded-Host', { 'x-forwarded-host': `localhost:${PORT}` }],
    ['X-Forwarded-Proto', { 'x-forwarded-proto': 'https' }],
    ['Forwarded', { forwarded: 'for=100.78.92.75' }],
    ['Via', { via: '1.1 proxy' }],
    ['Tailscale-User-Login', { 'tailscale-user-login': 'someone@github' }],
  ])('refuses a forged local Origin and Host that arrived with %s', (_name, extra) => {
    expect(enrolmentFromLocal({ ...local, ...extra }, PORT)).toBe(false);
  });
});
