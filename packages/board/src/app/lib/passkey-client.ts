// The browser's calls to the passkey routes, shared by the settings view
// (registration) and the release PR row (release approval). The server decides;
// this file only calls.
import type { PasskeyRegistration } from '@plot-pm/domain/rules/passkey-settings';
import { ACTION_TIMEOUT_MS } from './bounded-fetch.js';
import { assertWith, b64url, refusalWording, registrationKey, type IssuedChallenge } from './passkey.js';

/** POSTs a JSON body and answers the status with the parsed body, `{}` where it does not parse. */
export const post = async (url: string, body: unknown): Promise<{ status: number; body: Record<string, unknown> }> => {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(ACTION_TIMEOUT_MS),
  });
  return { status: res.status, body: (await res.json().catch(() => ({}))) as Record<string, unknown> };
};

/** Reads `GET /api/passkey` for the page's own origin; answers `null` where the read fails. */
export const readRegistration = async (): Promise<PasskeyRegistration | null> => {
  try {
    const origin = typeof location === 'undefined' ? '' : location.origin;
    const res = await fetch(`/api/passkey?origin=${encodeURIComponent(origin)}`, { signal: AbortSignal.timeout(ACTION_TIMEOUT_MS) });
    return (await res.json()) as PasskeyRegistration;
  } catch {
    return null;
  }
};

/** Asks `POST /api/passkey/challenge` for a challenge over `what`; throws the refusal's wording on a refusal. */
export const challenge = async (what: Record<string, unknown>): Promise<IssuedChallenge> => {
  const got = await post('/api/passkey/challenge', what);
  if (got.status !== 200) throw new Error(refusalWording(String(got.body.reason ?? ''), String(got.body.detail ?? '')));
  return got.body as unknown as IssuedChallenge;
};

/**
 * Asks `POST /api/passkey/enrol` for the enrolment code of one declared origin.
 *
 * @param origin - the declared origin the code lets register.
 * @returns the sentence to show the operator, naming the code where one was issued.
 */
export const issueEnrolment = async (origin: string): Promise<string> => {
  const got = await post('/api/passkey/enrol', { origin });
  if (got.status !== 200) return refusalWording(String(got.body.reason ?? ''), String(got.body.detail ?? ''));
  return `Enrolment code for ${origin}, single use, valid ${Number(got.body.expiresInMs) / 1000} s: ${String(got.body.code)}`;
};

/**
 * Registers a platform passkey for the page's origin, or replaces the one registered there.
 *
 * @param held - the registration answer for the page's origin; `registered` means replacing, which needs
 * an assertion from the registered credential first, and `rpId` is the relying party the credential binds to.
 * @param enrolment - the enrolment code a declared origin needs; ignored on `http://localhost:<port>`.
 * @returns the sentence to show the operator.
 */
export const registerPasskey = async (held: PasskeyRegistration, enrolment?: string): Promise<string> => {
  const replace = held.registered ? await assertWith(await challenge({ action: 'passkey-replace' })) : undefined;
  const created = (await navigator.credentials.create({
    publicKey: {
      challenge: crypto.getRandomValues(new Uint8Array(32)),
      rp: { id: held.rpId ?? 'localhost', name: 'Plot board' },
      user: { id: new TextEncoder().encode('plot-board'), name: 'plot', displayName: 'Plot board' },
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
      authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'discouraged' },
      timeout: 60_000,
    },
  })) as PublicKeyCredential | null;
  if (!created) return 'No credential was created.';
  const response = created.response as AuthenticatorAttestationResponse;
  const key = registrationKey(response);
  const done = await post('/api/passkey/register', {
    credentialId: b64url(created.rawId),
    publicKey: b64url(key.publicKey),
    alg: key.alg,
    assertion: replace,
    enrolment: enrolment === '' ? undefined : enrolment?.trim(),
  });
  return done.status === 200 ? 'Passkey registered.' : refusalWording(String(done.body.reason ?? ''), String(done.body.detail ?? ''));
};
