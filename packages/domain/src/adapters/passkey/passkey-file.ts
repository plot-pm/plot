import { createHash, createPublicKey, verify as cryptoVerify } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { answered, failed, type PortResult } from '../../port-result.ts';
import {
  decodePasskeyStore,
  encodePasskeyStore,
  PASSKEY_VERSION,
  type PasskeyCredential,
  type PasskeyStore,
} from '../../entities/passkey.ts';
import type { Passkey, PasskeyAssertion, PasskeyExpected, PasskeyOutcome } from '../../ports/passkey.ts';
import { passkeyVerdict } from '../../rules/passkey-verdict.ts';

/** Where the credential lives under a repository root. */
export const passkeyPath = (repoRoot: string): string =>
  join(repoRoot, '.plot', 'state', 'passkey.json');

const b64 = (text: string): Buffer => Buffer.from(text, 'base64url');

/** The signature check: ES256 over `authenticatorData ‖ sha256(clientDataJSON)` under an SPKI key. */
const signatureHolds = (record: PasskeyCredential, assertion: PasskeyAssertion): boolean => {
  try {
    const key = createPublicKey({ key: b64(record.publicKey), format: 'der', type: 'spki' });
    const signed = Buffer.concat([
      b64(assertion.authenticatorData),
      createHash('sha256').update(b64(assertion.clientDataJSON)).digest(),
    ]);
    return cryptoVerify('sha256', signed, key, b64(assertion.signature));
  } catch {
    return false;
  }
};

/**
 * Keeps the credentials in `.plot/state/passkey.json`, one per relying party id,
 * and verifies assertions over `node:crypto`. Every write carries the current
 * version; a first-format file is read as its `localhost` entry and rewritten
 * on the next write.
 *
 * @param repoRoot - the repository the file belongs to.
 * @returns a `Passkey` over that one file.
 */
export const passkeyFile = (repoRoot: string): Passkey => {
  const path = passkeyPath(repoRoot);

  /** The file's text, `null` where it does not exist. */
  const readText = async (): Promise<PortResult<string | null>> => {
    try {
      return answered<string | null>(await readFile(path, 'utf8'));
    } catch (error) {
      if ((error as { code?: string }).code === 'ENOENT') return answered<string | null>(null);
      return failed<string | null>();
    }
  };

  const read = async (): Promise<PortResult<PasskeyStore | null>> => {
    const text = await readText();
    if (!text.ok) return failed();
    return answered(text.value === null ? null : decodePasskeyStore(text.value));
  };

  const write = async (store: PasskeyStore): Promise<PortResult<void>> => {
    const temp = `${path}.${process.pid}.tmp`;
    try {
      await mkdir(dirname(path), { recursive: true });
      await writeFile(temp, encodePasskeyStore(store), { encoding: 'utf8', mode: 0o600 });
      await rename(temp, path);
      return answered(undefined);
    } catch {
      return failed<void>();
    }
  };

  const withEntry = (store: PasskeyStore | null, rpId: string, credential: PasskeyCredential): PasskeyStore => ({
    v: PASSKEY_VERSION,
    credentials: { ...(store?.credentials ?? {}), [rpId]: credential },
  });

  return {
    read,
    register: async (rpId, credential) => {
      const text = await readText();
      if (!text.ok) return failed();
      const store = text.value === null ? null : decodePasskeyStore(text.value);
      // A file that exists and does not parse is not an absent store: refuse to overwrite it.
      if (text.value !== null && store === null) return answered('exists' as const);
      if (store !== null && Object.hasOwn(store.credentials, rpId)) return answered('exists' as const);
      const wrote = await write(withEntry(store, rpId, credential));
      return wrote.ok ? answered('registered' as const) : failed();
    },
    replace: async (rpId, credential) => {
      const held = await read();
      if (!held.ok) return failed();
      return write(withEntry(held.value, rpId, credential));
    },
    remove: async (rpId) => {
      const text = await readText();
      if (!text.ok) return failed();
      if (text.value === null) return answered('absent' as const);
      const store = decodePasskeyStore(text.value);
      // A file that exists and does not parse is not an empty store: leave it for a person to read.
      if (store === null) return failed();
      if (!Object.hasOwn(store.credentials, rpId)) return answered('absent' as const);
      const credentials = Object.fromEntries(Object.entries(store.credentials).filter(([id]) => id !== rpId));
      const wrote = await write({ v: PASSKEY_VERSION, credentials });
      return wrote.ok ? answered('removed' as const) : failed();
    },
    verify: async (assertion: PasskeyAssertion, expected: PasskeyExpected): Promise<PortResult<PasskeyOutcome>> => {
      const held = await read();
      if (!held.ok) return failed();
      const store = held.value;
      if (store === null || !Object.hasOwn(store.credentials, expected.rpId)) {
        return answered<PasskeyOutcome>({ kind: 'unregistered' });
      }
      const owner = Object.entries(store.credentials).find(([, c]) => c.credentialId === assertion.credentialId);
      if (owner === undefined) return answered<PasskeyOutcome>({ kind: 'refused', check: 'credential' });
      const [rpId, record] = owner;
      // The credential's own entry names its RP id and origin; the request's must be the same.
      if (rpId !== expected.rpId || (record.origin !== undefined && record.origin !== expected.origin)) {
        return answered<PasskeyOutcome>({ kind: 'refused', check: 'origin' });
      }
      let client: { type?: unknown; challenge?: unknown; origin?: unknown };
      const authData = b64(assertion.authenticatorData);
      try {
        client = JSON.parse(b64(assertion.clientDataJSON).toString('utf8')) as typeof client;
      } catch {
        return answered<PasskeyOutcome>({ kind: 'refused', check: 'malformed' });
      }
      if (authData.length < 37 || typeof client !== 'object' || client === null) {
        return answered<PasskeyOutcome>({ kind: 'refused', check: 'malformed' });
      }
      const signCount = authData.readUInt32BE(33);
      const verdict = passkeyVerdict(
        {
          type: String(client.type),
          challenge: String(client.challenge),
          origin: String(client.origin),
          rpIdHash: authData.subarray(0, 32).toString('hex'),
          flags: authData[32] ?? 0,
          signCount,
          signature: signatureHolds(record, assertion) ? 'valid' : 'invalid',
        },
        {
          challenge: expected.challenge,
          origin: expected.origin,
          rpIdHash: createHash('sha256').update(rpId).digest('hex'),
          storedSignCount: record.signCount,
        },
      );
      if (!verdict.ok) return answered<PasskeyOutcome>({ kind: 'refused', check: verdict.check });
      if (signCount > record.signCount) {
        const wrote = await write(withEntry(store, rpId, { ...record, signCount }));
        if (!wrote.ok) return failed();
      }
      return answered<PasskeyOutcome>({ kind: 'verified', credentialId: record.credentialId });
    },
  };
};
