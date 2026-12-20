// The passkey routes: a release approval needs a verified, single-use assertion
// bound to its (pr, sha), and a verified assertion reads `person` on the two
// routes that otherwise read the board's own environment.
import { createHash, generateKeyPairSync, sign, type KeyObject } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type http from 'node:http';
import { Readable } from 'node:stream';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { actionReceiptPath } from '../../src/server/action-receipt.ts';
import { challengeStore } from '../../src/server/passkey-challenges.ts';
import { handMergePortsFor } from '../../src/server/entry/hand-merge-ports.ts';
import { handlePasskeyChallenge, handlePasskeyEnrol, handlePasskeyRegister, handlePasskeyRemove, handlePasskeyState, handleReleaseApprove, type PasskeyDeps, type ReleaseApproveLift } from '../../src/server/passkey.ts';
import { passkeyFile, passkeyPath } from '@plot-pm/domain/adapters/passkey/passkey-file';

// Wraps the real merge ports so a test can assert that no merge port was built.
vi.mock('../../src/server/entry/hand-merge-ports.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/server/entry/hand-merge-ports.ts')>();
  return { ...real, handMergePortsFor: vi.fn(real.handMergePortsFor) };
});

const PORT = 4399;
const TAILNET = 'https://zio.taile33394.ts.net';
const TAILNET_RP = 'zio.taile33394.ts.net';
/** A declared origin that keeps the localhost limit: WebAuthn needs a secure context off localhost. */
const PLAIN = 'http://zio.taile33394.ts.net:7777';
const LOCAL = `http://localhost:${PORT}`;
const SHA = 'a'.repeat(40);
const OTHER_SHA = 'b'.repeat(40);

const request = (body: unknown, origin?: string, headers: Record<string, string> = {}): http.IncomingMessage => {
  const req = Readable.from([JSON.stringify(body)]) as unknown as http.IncomingMessage;
  req.headers = { ...(origin === undefined ? {} : { origin }), ...headers };
  req.method = 'POST';
  return req;
};

const response = () => {
  const out: { status: number; body: Record<string, unknown> } = { status: 0, body: {} };
  const res = {
    writeHead(status: number) {
      out.status = status;
      return res;
    },
    end(text?: string) {
      out.body = text ? JSON.parse(text) : {};
    },
    headersSent: false,
  } as unknown as http.ServerResponse;
  return { res, out };
};

const spki = (key: KeyObject): string => key.export({ type: 'spki', format: 'der' }).toString('base64url');

/** A user-verified assertion over the given challenge, signed as the platform authenticator would. */
const assertionFor = (privateKey: KeyObject, challenge: string, signCount: number, at = { origin: LOCAL, rpId: 'localhost', credentialId: 'cred-1' }) => {
  const clientDataJSON = Buffer.from(JSON.stringify({ type: 'webauthn.get', challenge, origin: at.origin }));
  const authData = Buffer.alloc(37);
  createHash('sha256').update(at.rpId).digest().copy(authData, 0);
  authData[32] = 0x05;
  authData.writeUInt32BE(signCount, 33);
  const signature = sign('sha256', Buffer.concat([authData, createHash('sha256').update(clientDataJSON).digest()]), privateKey);
  return {
    credentialId: at.credentialId,
    authenticatorData: authData.toString('base64url'),
    clientDataJSON: clientDataJSON.toString('base64url'),
    signature: signature.toString('base64url'),
  };
};

describe('the passkey routes', () => {
  let root: string;
  let now: number;
  let privateKey: KeyObject;
  let deps: PasskeyDeps;
  let opts: never;
  let counter: number;
  const saved = process.env.PLOT_UNATTENDED;

  beforeEach(async () => {
    root = mkdtempSync(path.join(tmpdir(), 'passkey-routes-'));
    now = 1_000_000;
    counter = 0;
    const pair = generateKeyPairSync('ec', { namedCurve: 'P-256' });
    privateKey = pair.privateKey;
    deps = { passkey: passkeyFile(root), challenges: challengeStore(() => now), enrolments: challengeStore(() => now), now: () => now, finish: () => undefined };
    opts = { host: '127.0.0.1', port: PORT, repoRoot: root, scriptsDir: '/nonexistent' } as never;
    await passkeyFile(root).register('localhost', { credentialId: 'cred-1', publicKey: spki(pair.publicKey), signCount: 0, registeredAt: 'then' });
  });
  afterEach(() => {
    if (saved === undefined) delete process.env.PLOT_UNATTENDED;
    else process.env.PLOT_UNATTENDED = saved;
    rmSync(root, { recursive: true, force: true });
  });

  const challengeFor = async (what: Record<string, unknown>): Promise<string> => {
    const { res, out } = response();
    await handlePasskeyChallenge(request(what), res, opts, deps);
    expect(out.status).toBe(200);
    return out.body.challenge as string;
  };
  const signed = (challenge: string) => assertionFor(privateKey, challenge, ++counter);

  describe('POST /api/release-approve', () => {
    for (const unattended of [undefined, '0', '1']) {
      it(`without an assertion refuses person-unproven with PLOT_UNATTENDED ${unattended ?? 'unset'}`, async () => {
        if (unattended === undefined) delete process.env.PLOT_UNATTENDED;
        else process.env.PLOT_UNATTENDED = unattended;
        const { res, out } = response();
        await handleReleaseApprove(request({ pr: 7, sha: SHA }), res, opts, deps);
        expect(out.status).toBe(409);
        expect(out.body).toMatchObject({ approved: false, reason: 'person-unproven' });
      });
    }

    it('a verified assertion passes the proof check and writes a receipt naming the credential id', async () => {
      process.env.PLOT_UNATTENDED = '1';
      const challenge = await challengeFor({ action: 'release-approve', pr: 7, sha: SHA });
      const { res, out } = response();
      await handleReleaseApprove(request({ pr: 7, sha: SHA, assertion: signed(challenge) }), res, opts, deps);
      // The host is unreachable here, so the approval refuses later than the proof.
      expect(out.body.reason).not.toBe('person-unproven');
      expect(out.body.reason).not.toBe('unattended');
      expect(readFileSync(actionReceiptPath(root, 'release-approve'), 'utf8')).toContain('passkey:cred-1');
    });

    it('refuses a replayed challenge as challenge-expired', async () => {
      const challenge = await challengeFor({ action: 'release-approve', pr: 7, sha: SHA });
      const assertion = signed(challenge);
      await handleReleaseApprove(request({ pr: 7, sha: SHA, assertion }), response().res, opts, deps);
      const { res, out } = response();
      await handleReleaseApprove(request({ pr: 7, sha: SHA, assertion: signed(challenge) }), res, opts, deps);
      expect(out).toMatchObject({ status: 403, body: { approved: false, reason: 'challenge-expired' } });
    });

    it('refuses a challenge 121 s old as challenge-expired, and accepts one 120 s old', async () => {
      const stale = await challengeFor({ action: 'release-approve', pr: 7, sha: SHA });
      now += 121_000;
      const late = response();
      await handleReleaseApprove(request({ pr: 7, sha: SHA, assertion: signed(stale) }), late.res, opts, deps);
      expect(late.out).toMatchObject({ status: 403, body: { reason: 'challenge-expired' } });

      const fresh = await challengeFor({ action: 'release-approve', pr: 7, sha: SHA });
      now += 120_000;
      const edge = response();
      await handleReleaseApprove(request({ pr: 7, sha: SHA, assertion: signed(fresh) }), edge.res, opts, deps);
      expect(edge.out.body.reason).not.toBe('challenge-expired');
    });

    it('does not approve a different sha with a challenge issued for another', async () => {
      const challenge = await challengeFor({ action: 'release-approve', pr: 7, sha: SHA });
      const { res, out } = response();
      await handleReleaseApprove(request({ pr: 7, sha: OTHER_SHA, assertion: signed(challenge) }), res, opts, deps);
      expect(out).toMatchObject({ status: 403, body: { approved: false, reason: 'challenge-expired' } });
    });

    it('names the failed check where the assertion is signed by another key', async () => {
      const challenge = await challengeFor({ action: 'release-approve', pr: 7, sha: SHA });
      const other = generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey;
      const { res, out } = response();
      await handleReleaseApprove(request({ pr: 7, sha: SHA, assertion: assertionFor(other, challenge, 1) }), res, opts, deps);
      expect(out).toMatchObject({ status: 403, body: { reason: 'passkey-refused' } });
      expect(String(out.body.detail)).toContain('signature');
    });
  });

  describe('POST /api/release-approve lifts the hold the click took', () => {
    // A recording lift: the route calls it with the approval's head after a refusal of a click that took the hold.
    let lifted: string[] = [];
    const liftHold: ReleaseApproveLift = async (_opts, sha) => { lifted.push(sha); };
    beforeEach(() => { delete process.env.PLOT_UNATTENDED; lifted = []; });

    it('lifts the hold after a passkey-refused approval', async () => {
      const challenge = await challengeFor({ action: 'release-approve', pr: 7, sha: SHA });
      const other = generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey;
      const { res, out } = response();
      await handleReleaseApprove(request({ pr: 7, sha: SHA, hold: true, assertion: assertionFor(other, challenge, 1) }), res, opts, { ...deps, liftHold });
      expect(out.body.reason).toBe('passkey-refused');
      expect(lifted).toEqual([SHA]);
    });

    it('lifts the hold after a head-moved approval', async () => {
      const challenge = await challengeFor({ action: 'release-approve', pr: 7, sha: SHA });
      const approve = async () => ({ approved: false as const, reason: 'head-moved' as const, detail: 'the head moved' });
      const { res, out } = response();
      await handleReleaseApprove(request({ pr: 7, sha: SHA, hold: true, assertion: signed(challenge) }), res, opts, { ...deps, approve, liftHold });
      expect(out).toMatchObject({ status: 409, body: { reason: 'head-moved' } });
      expect(lifted).toEqual([SHA]);
    });

    it('lifts after person-unproven, challenge-expired and review-missing', async () => {
      const unproven = response();
      await handleReleaseApprove(request({ pr: 7, sha: SHA, hold: true }), unproven.res, opts, { ...deps, liftHold });
      expect(unproven.out.body.reason).toBe('person-unproven');
      const expired = response();
      await handleReleaseApprove(request({ pr: 7, sha: SHA, hold: true, assertion: signed('never-issued') }), expired.res, opts, { ...deps, liftHold });
      expect(expired.out.body.reason).toBe('challenge-expired');
      const challenge = await challengeFor({ action: 'release-approve', pr: 7, sha: SHA });
      const approve = async () => ({ approved: false as const, reason: 'review-missing' as const, detail: 'no review' });
      const missing = response();
      await handleReleaseApprove(request({ pr: 7, sha: SHA, hold: true, assertion: signed(challenge) }), missing.res, opts, { ...deps, approve, liftHold });
      expect(missing.out.body.reason).toBe('review-missing');
      expect(lifted).toEqual([SHA, SHA, SHA]);
    });

    it('lifts nothing where the click took no hold', async () => {
      const challenge = await challengeFor({ action: 'release-approve', pr: 7, sha: SHA });
      const approve = async () => ({ approved: false as const, reason: 'head-moved' as const, detail: 'the head moved' });
      await handleReleaseApprove(request({ pr: 7, sha: SHA, hold: false, assertion: signed(challenge) }), response().res, opts, { ...deps, approve, liftHold });
      expect(lifted).toEqual([]);
    });

    it('lifts nothing after an approval that merged', async () => {
      const challenge = await challengeFor({ action: 'release-approve', pr: 7, sha: SHA });
      const approve = async () => ({ approved: true as const, pr: 7, sha: SHA }) as never;
      const { res, out } = response();
      await handleReleaseApprove(request({ pr: 7, sha: SHA, hold: true, assertion: signed(challenge) }), res, opts, { ...deps, approve, liftHold });
      expect(out.status).toBe(200);
      expect(lifted).toEqual([]);
    });

    it('answers the refusal where the lift throws', async () => {
      const throwing: ReleaseApproveLift = async () => { throw new Error('lift failed'); };
      const { res, out } = response();
      await handleReleaseApprove(request({ pr: 7, sha: SHA, hold: true }), res, opts, { ...deps, liftHold: throwing });
      expect(out.body.reason).toBe('person-unproven');
    });
  });

  describe('a declared http:// origin', () => {
    const savedOrigins = process.env.PLOT_BOARD_ORIGINS;
    beforeEach(() => {
      process.env.PLOT_BOARD_ORIGINS = PLAIN;
      vi.mocked(handMergePortsFor).mockClear();
    });
    afterEach(() => {
      if (savedOrigins === undefined) delete process.env.PLOT_BOARD_ORIGINS;
      else process.env.PLOT_BOARD_ORIGINS = savedOrigins;
    });
    /** The test's challenge store, counting every issue and consume. */
    const counted = () => {
      const calls = { issue: 0, consume: 0 };
      const store = deps.challenges!;
      deps = { ...deps, challenges: {
        issue: (b) => { calls.issue += 1; return store.issue(b); },
        consume: (c, b) => { calls.consume += 1; return store.consume(c, b); },
      } };
      return calls;
    };

    it('POST /api/passkey/challenge answers origin-not-local and issues no challenge', async () => {
      const calls = counted();
      const { res, out } = response();
      await handlePasskeyChallenge(request({ action: 'release-approve', pr: 7, sha: SHA }, PLAIN), res, opts, deps);
      expect(out).toMatchObject({ status: 403, body: { ok: false, reason: 'origin-not-local' } });
      expect(String(out.body.detail)).toContain(`ssh -L ${PORT}:localhost:${PORT}`);
      expect(calls).toEqual({ issue: 0, consume: 0 });
    });

    it('POST /api/release-approve spends no challenge and merges nothing', async () => {
      const challenge = await challengeFor({ action: 'release-approve', pr: 7, sha: SHA });
      const calls = counted();
      const finished: number[] = [];
      deps = { ...deps, finish: (_o, pr) => { finished.push(pr); } };
      const assertion = signed(challenge);
      const { res, out } = response();
      await handleReleaseApprove(request({ pr: 7, sha: SHA, assertion }, PLAIN), res, opts, deps);
      expect(out).toMatchObject({ status: 403, body: { approved: false, reason: 'origin-not-local' } });
      expect(calls).toEqual({ issue: 0, consume: 0 });
      expect(vi.mocked(handMergePortsFor)).not.toHaveBeenCalled();
      expect(finished).toEqual([]);
      // The challenge is still unspent: the same assertion from the local origin passes the proof check.
      const local = response();
      await handleReleaseApprove(request({ pr: 7, sha: SHA, assertion }, `http://localhost:${PORT}`), local.res, opts, deps);
      expect(local.out.body.reason).not.toBe('challenge-expired');
      expect(local.out.body.reason).not.toBe('origin-not-local');
    });

    it('POST /api/passkey/register answers origin-not-local and stores nothing', async () => {
      const empty = mkdtempSync(path.join(tmpdir(), 'passkey-empty-'));
      try {
        const store = passkeyFile(empty);
        const { res, out } = response();
        await handlePasskeyRegister(request({ credentialId: 'cred-2', publicKey: 'key', alg: -7 }, PLAIN), res, opts, { ...deps, passkey: store });
        expect(out).toMatchObject({ status: 403, body: { reason: 'origin-not-local' } });
        expect(await store.read()).toEqual({ ok: true, value: null });
      } finally {
        rmSync(empty, { recursive: true, force: true });
      }
    });

    it('keeps a request from http://localhost:<port> on today\'s path', async () => {
      const { res, out } = response();
      await handlePasskeyChallenge(request({ action: 'release-approve', pr: 7, sha: SHA }, `http://localhost:${PORT}`), res, opts, deps);
      expect(out.status).toBe(200);
    });
  });

  describe('POST /api/passkey/challenge', () => {
    it('refuses passkey-unregistered where no credential is stored', async () => {
      const empty = mkdtempSync(path.join(tmpdir(), 'passkey-empty-'));
      try {
        const { res, out } = response();
        await handlePasskeyChallenge(request({ action: 'restart', branch: 'feature/x' }), res, opts, { ...deps, passkey: passkeyFile(empty) });
        expect(out).toMatchObject({ status: 409, body: { reason: 'passkey-unregistered' } });
      } finally {
        rmSync(empty, { recursive: true, force: true });
      }
    });
  });

  describe('POST /api/passkey/register', () => {
    it('keeps the first registration and refuses a second without an assertion', async () => {
      const { res, out } = response();
      await handlePasskeyRegister(request({ credentialId: 'cred-2', publicKey: 'AAAA', alg: -7 }), res, opts, deps);
      expect(out).toMatchObject({ status: 409, body: { reason: 'passkey-exists' } });
      const held = await passkeyFile(root).read();
      expect(held.ok && held.value?.credentials.localhost?.credentialId).toBe('cred-1');
    });

    it('refuses an algorithm other than ES256', async () => {
      const { res, out } = response();
      await handlePasskeyRegister(request({ credentialId: 'cred-2', publicKey: 'AAAA', alg: -257 }), res, opts, deps);
      expect(out.status).toBe(400);
      expect(out.body.reason).toBe('passkey-refused');
    });

    it('replaces the credential on an assertion from the registered one', async () => {
      const challenge = await challengeFor({ action: 'passkey-replace' });
      const { res, out } = response();
      await handlePasskeyRegister(request({ credentialId: 'cred-2', publicKey: 'AAAA', alg: -7, assertion: signed(challenge) }), res, opts, deps);
      expect(out.status).toBe(200);
      const held = await passkeyFile(root).read();
      expect(held.ok && held.value?.credentials.localhost?.credentialId).toBe('cred-2');
    });
  });

  describe('a declared https:// origin with its own passkey', () => {
    const savedOrigins = process.env.PLOT_BOARD_ORIGINS;
    let zio: KeyObject;
    let zioKey: string;
    const there = { origin: TAILNET, rpId: TAILNET_RP, credentialId: 'cred-zio' };
    beforeEach(() => {
      process.env.PLOT_BOARD_ORIGINS = `${TAILNET},${PLAIN}`;
      const pair = generateKeyPairSync('ec', { namedCurve: 'P-256' });
      zio = pair.privateKey;
      zioKey = spki(pair.publicKey);
    });
    afterEach(() => {
      if (savedOrigins === undefined) delete process.env.PLOT_BOARD_ORIGINS;
      else process.env.PLOT_BOARD_ORIGINS = savedOrigins;
    });
    const localEnrol = (origin: string) => request({ origin }, LOCAL, { host: `localhost:${PORT}` });
    const codeFor = async (origin = TAILNET): Promise<string> => {
      const { res, out } = response();
      await handlePasskeyEnrol(localEnrol(origin), res, opts, deps);
      expect(out.status).toBe(200);
      return out.body.code as string;
    };
    const registerThere = async (enrolment?: string) => {
      const { res, out } = response();
      await handlePasskeyRegister(request({ credentialId: 'cred-zio', publicKey: zioKey, alg: -7, enrolment }, TAILNET), res, opts, deps);
      return out;
    };
    const zioEntry = async () => {
      const held = await passkeyFile(root).read();
      return held.ok ? held.value?.credentials[TAILNET_RP] : 'failed';
    };

    it('refuses a registration with no enrolment code and stores nothing', async () => {
      expect(await registerThere()).toMatchObject({ status: 403, body: { reason: 'enrolment-refused' } });
      expect(await zioEntry()).toBeUndefined();
    });

    it('refuses a registration with a code no one issued and stores nothing', async () => {
      expect(await registerThere('made-up')).toMatchObject({ status: 403, body: { reason: 'enrolment-refused' } });
      expect(await zioEntry()).toBeUndefined();
    });

    it('registers with a valid code, beside the localhost credential', async () => {
      expect(await registerThere(await codeFor())).toMatchObject({ status: 200, body: { ok: true, credentialId: 'cred-zio' } });
      expect(await zioEntry()).toMatchObject({ credentialId: 'cred-zio', origin: TAILNET });
      const held = await passkeyFile(root).read();
      expect(held.ok && held.value?.credentials.localhost?.credentialId).toBe('cred-1');
    });

    it('spends a code once: a second registration with it refuses', async () => {
      const code = await codeFor();
      await registerThere(code);
      const empty = mkdtempSync(path.join(tmpdir(), 'passkey-empty-'));
      try {
        const { res, out } = response();
        await handlePasskeyRegister(request({ credentialId: 'cred-z2', publicKey: zioKey, alg: -7, enrolment: code }, TAILNET), res, opts, { ...deps, passkey: passkeyFile(empty) });
        expect(out).toMatchObject({ status: 403, body: { reason: 'enrolment-refused' } });
      } finally {
        rmSync(empty, { recursive: true, force: true });
      }
    });

    it('expires a code after 120 s on the injected clock, and accepts one 120 s old', async () => {
      const stale = await codeFor();
      now += 121_000;
      expect(await registerThere(stale)).toMatchObject({ status: 403, body: { reason: 'enrolment-refused' } });
      const edge = await codeFor();
      now += 120_000;
      expect(await registerThere(edge)).toMatchObject({ status: 200 });
    });

    it('refuses a code issued for another declared origin', async () => {
      const other = `${TAILNET}:7778`;
      process.env.PLOT_BOARD_ORIGINS = `${TAILNET},${other}`;
      expect(await registerThere(await codeFor(other))).toMatchObject({ status: 403, body: { reason: 'enrolment-refused' } });
    });

    it('a credential registered there verifies there and refuses on http://localhost:<port>', async () => {
      await registerThere(await codeFor());
      const ask = response();
      await handlePasskeyChallenge(request({ action: 'release-approve', pr: 7, sha: SHA }, TAILNET), ask.res, opts, deps);
      expect(ask.out).toMatchObject({ status: 200, body: { rpId: TAILNET_RP, origin: TAILNET, credentialId: 'cred-zio' } });
      const challenge = ask.out.body.challenge as string;

      const away = response();
      await handleReleaseApprove(request({ pr: 7, sha: SHA, assertion: assertionFor(zio, challenge, 1, there) }, LOCAL), away.res, opts, deps);
      expect(away.out).toMatchObject({ status: 403, body: { reason: 'passkey-refused' } });
      expect(String(away.out.body.detail)).toContain('origin');

      const again = response();
      await handlePasskeyChallenge(request({ action: 'release-approve', pr: 7, sha: SHA }, TAILNET), again.res, opts, deps);
      const home = response();
      await handleReleaseApprove(request({ pr: 7, sha: SHA, assertion: assertionFor(zio, again.out.body.challenge as string, 2, there) }, TAILNET), home.res, opts, deps);
      // The host is unreachable here, so the approval refuses later than the proof.
      expect(home.out.body.reason).not.toBe('passkey-refused');
      expect(home.out.body.reason).not.toBe('person-unproven');
      expect(readFileSync(actionReceiptPath(root, 'release-approve'), 'utf8')).toContain('passkey:cred-zio');
    });

    it('the localhost credential refuses on the tailnet origin', async () => {
      await registerThere(await codeFor());
      const ask = response();
      await handlePasskeyChallenge(request({ action: 'release-approve', pr: 7, sha: SHA }, TAILNET), ask.res, opts, deps);
      const { res, out } = response();
      await handleReleaseApprove(request({ pr: 7, sha: SHA, assertion: signed(ask.out.body.challenge as string) }, TAILNET), res, opts, deps);
      expect(out).toMatchObject({ status: 403, body: { reason: 'passkey-refused' } });
      expect(String(out.body.detail)).toContain('origin');
    });

    it('answers passkey-unregistered on the tailnet origin while only localhost holds a credential', async () => {
      const { res, out } = response();
      await handlePasskeyChallenge(request({ action: 'release-approve', pr: 7, sha: SHA }, TAILNET), res, opts, deps);
      expect(out).toMatchObject({ status: 409, body: { reason: 'passkey-unregistered' } });
    });

    it('an http:// declared origin keeps the localhost limit and issues no code', async () => {
      const ask = response();
      await handlePasskeyChallenge(request({ action: 'release-approve', pr: 7, sha: SHA }, PLAIN), ask.res, opts, deps);
      expect(ask.out).toMatchObject({ status: 403, body: { reason: 'origin-not-local' } });
      const enrol = response();
      await handlePasskeyEnrol(localEnrol(PLAIN), enrol.res, opts, deps);
      expect(enrol.out).toMatchObject({ status: 400, body: { reason: 'enrolment-origin' } });
    });

    describe('POST /api/passkey/enrol', () => {
      it.each([
        ['no Origin header', request({ origin: TAILNET }, undefined, { host: `localhost:${PORT}` })],
        ['the tailnet Origin', request({ origin: TAILNET }, TAILNET, { host: TAILNET_RP })],
        ['a forged local Origin with the tailnet Host', request({ origin: TAILNET }, LOCAL, { host: TAILNET_RP })],
        ['a forged local Origin and Host through tailscale serve', request({ origin: TAILNET }, LOCAL, {
          host: `localhost:${PORT}`, 'x-forwarded-for': '100.78.92.75', 'tailscale-user-login': 'someone@github',
        })],
      ])('refuses %s and issues nothing', async (_name, req) => {
        const issued: string[] = [];
        const store = deps.enrolments!;
        const counting = { ...deps, enrolments: { issue: (b: string) => { issued.push(b); return store.issue(b); }, consume: store.consume } };
        const { res, out } = response();
        await handlePasskeyEnrol(req, res, opts, counting);
        expect(out).toMatchObject({ status: 403, body: { reason: 'enrolment-not-local' } });
        expect(issued).toEqual([]);
      });

      it('refuses http://localhost:<port> as the origin to enrol', async () => {
        const { res, out } = response();
        await handlePasskeyEnrol(localEnrol(LOCAL), res, opts, deps);
        expect(out).toMatchObject({ status: 400, body: { reason: 'enrolment-origin' } });
      });
    });

    describe('a Replace there by enrolment code', () => {
      // The credential a browser no longer holds: stored for the tailnet origin before the test asks.
      beforeEach(async () => {
        await passkeyFile(root).register(TAILNET_RP, { credentialId: 'cred-lost', publicKey: zioKey, signCount: 0, registeredAt: 'then', origin: TAILNET });
      });
      const replaceThere = async (enrolment?: string, extra: Record<string, unknown> = {}) => {
        const { res, out } = response();
        await handlePasskeyRegister(request({ credentialId: 'cred-new', publicKey: zioKey, alg: -7, enrolment, ...extra }, TAILNET), res, opts, deps);
        return out;
      };

      it('replaces the stored credential with a valid code and no assertion, and keeps the localhost one', async () => {
        expect(await replaceThere(await codeFor())).toMatchObject({ status: 200, body: { ok: true, credentialId: 'cred-new', replaced: true } });
        expect(await zioEntry()).toMatchObject({ credentialId: 'cred-new', origin: TAILNET });
        const held = await passkeyFile(root).read();
        expect(held.ok && held.value?.credentials.localhost?.credentialId).toBe('cred-1');
      });

      it.each([
        ['no code', async () => undefined],
        ['a wrong code', async () => 'made-up'],
        ['a spent code', async () => {
          const code = await codeFor();
          // Spent by a registration that failed later, on its malformed body.
          await handlePasskeyRegister(request({ enrolment: code }, TAILNET), response().res, opts, deps);
          return code;
        }],
        ['a code bound to another origin', async () => {
          const other = `${TAILNET}:7778`;
          process.env.PLOT_BOARD_ORIGINS = `${TAILNET},${other}`;
          return codeFor(other);
        }],
      ])('refuses %s as enrolment-refused and keeps the stored credential', async (_name, code) => {
        expect(await replaceThere(await code())).toMatchObject({ status: 403, body: { reason: 'enrolment-refused' } });
        expect(await zioEntry()).toMatchObject({ credentialId: 'cred-lost' });
      });

      it('still verifies an assertion sent with the code', async () => {
        const forged = { credentialId: 'cred-lost', authenticatorData: 'AAAA', clientDataJSON: 'AAAA', signature: 'AAAA' };
        expect(await replaceThere(await codeFor(), { assertion: forged })).toMatchObject({ status: 403, body: { reason: 'passkey-refused' } });
        expect(await zioEntry()).toMatchObject({ credentialId: 'cred-lost' });
      });

      it('refuses a code over a credential another origin of the same host stored', async () => {
        const other = `${TAILNET}:7778`;
        process.env.PLOT_BOARD_ORIGINS = `${TAILNET},${other}`;
        await passkeyFile(root).remove(TAILNET_RP);
        await passkeyFile(root).register(TAILNET_RP, { credentialId: 'cred-other', publicKey: zioKey, signCount: 0, registeredAt: 'then', origin: other });
        expect(await replaceThere(await codeFor())).toMatchObject({ status: 409, body: { reason: 'passkey-exists' } });
        expect(await zioEntry()).toMatchObject({ credentialId: 'cred-other' });
      });

      it('on http://localhost:<port> a Replace still needs the assertion', async () => {
        const { res, out } = response();
        await handlePasskeyRegister(request({ credentialId: 'cred-2', publicKey: 'AAAA', alg: -7, enrolment: 'made-up' }, LOCAL), res, opts, deps);
        expect(out).toMatchObject({ status: 409, body: { reason: 'passkey-exists' } });
        const held = await passkeyFile(root).read();
        expect(held.ok && held.value?.credentials.localhost?.credentialId).toBe('cred-1');
      });
    });

    describe('POST /api/passkey/remove', () => {
      const OTHER = 'https://board.example.net';
      beforeEach(async () => {
        process.env.PLOT_BOARD_ORIGINS = `${TAILNET},${OTHER},${PLAIN}`;
        await passkeyFile(root).register(TAILNET_RP, { credentialId: 'cred-zio', publicKey: zioKey, signCount: 0, registeredAt: 'then', origin: TAILNET });
        await passkeyFile(root).register('board.example.net', { credentialId: 'cred-b', publicKey: zioKey, signCount: 0, registeredAt: 'then', origin: OTHER });
      });
      const removeFrom = async (req: http.IncomingMessage) => {
        const { res, out } = response();
        await handlePasskeyRemove(req, res, opts, deps);
        return out;
      };
      const stored = async () => {
        const held = await passkeyFile(root).read();
        return held.ok ? Object.keys(held.value?.credentials ?? {}).sort() : 'failed';
      };

      it('deletes the named origin\'s credential and keeps localhost and the other origin', async () => {
        expect(await removeFrom(localEnrol(TAILNET))).toMatchObject({ status: 200, body: { ok: true, origin: TAILNET, removed: true } });
        expect(await stored()).toEqual(['board.example.net', 'localhost']);
      });

      it.each([
        ['the declared Origin', request({ origin: TAILNET }, TAILNET, { host: TAILNET_RP })],
        ['no Origin header', request({ origin: TAILNET }, undefined, { host: `localhost:${PORT}` })],
        ['a forged local Origin and Host through tailscale serve', request({ origin: TAILNET }, LOCAL, {
          host: `localhost:${PORT}`, 'x-forwarded-for': '100.78.92.75',
        })],
      ])('refuses %s as remove-not-local and removes nothing', async (_name, req) => {
        expect(await removeFrom(req)).toMatchObject({ status: 403, body: { reason: 'remove-not-local' } });
        expect(await stored()).toEqual(['board.example.net', 'localhost', TAILNET_RP]);
      });

      it.each([
        ['localhost', LOCAL],
        ['an origin that is not declared', 'https://elsewhere.example.net'],
        ['a declared http:// origin', PLAIN],
      ])('refuses %s as remove-origin and removes nothing', async (_name, origin) => {
        expect(await removeFrom(localEnrol(origin))).toMatchObject({ status: 400, body: { reason: 'remove-origin' } });
        expect(await stored()).toEqual(['board.example.net', 'localhost', TAILNET_RP]);
      });

      it('answers passkey-unregistered for a declared origin with no stored credential', async () => {
        await removeFrom(localEnrol(TAILNET));
        expect(await removeFrom(localEnrol(TAILNET))).toMatchObject({ status: 404, body: { reason: 'passkey-unregistered' } });
      });

      it('answers 500 where the store does not read', async () => {
        const broken: PasskeyDeps = { ...deps, passkey: { ...passkeyFile(root), read: async () => ({ ok: false as const, why: 'failed' as const }) } };
        const { res, out } = response();
        await handlePasskeyRemove(localEnrol(TAILNET), res, opts, broken);
        expect(out.status).toBe(500);
        expect(await stored()).toEqual(['board.example.net', 'localhost', TAILNET_RP]);
      });

      it('GET /api/passkey names the declared origins that hold a credential', async () => {
        const req = { url: '/api/passkey', headers: {}, method: 'GET' } as unknown as http.IncomingMessage;
        const { res, out } = response();
        await handlePasskeyState(req, res, opts, deps);
        expect(out.body).toMatchObject({ registeredOrigins: [TAILNET, OTHER] });
      });
    });

    it('GET /api/passkey answers the asked origin\'s RP id, its credential and the passkey origins', async () => {
      await registerThere(await codeFor());
      const ask = async (url: string) => {
        const req = { url, headers: {}, method: 'GET' } as unknown as http.IncomingMessage;
        const { res, out } = response();
        await handlePasskeyState(req, res, opts, deps);
        return out.body;
      };
      expect(await ask(`/api/passkey?origin=${encodeURIComponent(TAILNET)}`)).toMatchObject({ registered: true, rpId: TAILNET_RP, credentialId: 'cred-zio', origins: [TAILNET], port: PORT });
      expect(await ask('/api/passkey')).toMatchObject({ registered: true, rpId: 'localhost', credentialId: 'cred-1' });
      expect(await ask(`/api/passkey?origin=${encodeURIComponent(PLAIN)}`)).toMatchObject({ registered: false, rpId: null });
    });
  });

  it('reads a first-format store as the localhost credential: a challenge issues and the assertion verifies', async () => {
    const old = mkdtempSync(path.join(tmpdir(), 'passkey-v1-'));
    try {
      const pair = generateKeyPairSync('ec', { namedCurve: 'P-256' });
      mkdirSync(path.join(old, '.plot', 'state'), { recursive: true });
      writeFileSync(passkeyPath(old), JSON.stringify({ v: 1, credentialId: 'cred-1', publicKey: spki(pair.publicKey), signCount: 0, registeredAt: 'then' }));
      const oldDeps = { ...deps, passkey: passkeyFile(old) };
      const ask = response();
      await handlePasskeyChallenge(request({ action: 'release-approve', pr: 7, sha: SHA }), ask.res, opts, oldDeps);
      expect(ask.out).toMatchObject({ status: 200, body: { rpId: 'localhost', credentialId: 'cred-1' } });
      const { res, out } = response();
      await handleReleaseApprove(request({ pr: 7, sha: SHA, assertion: assertionFor(pair.privateKey, ask.out.body.challenge as string, 1) }), res, opts, oldDeps);
      expect(out.body.reason).not.toBe('passkey-unregistered');
      expect(out.body.reason).not.toBe('passkey-refused');
    } finally {
      rmSync(old, { recursive: true, force: true });
    }
  });
});
