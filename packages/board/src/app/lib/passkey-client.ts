// The browser's calls to the passkey routes, shared by the settings view
// (registration) and the release PR row (release approval). The server decides;
// this file only calls.
import type { PasskeyRegistration } from '@plot-pm/domain/rules/passkey-settings';
import { ACTION_TIMEOUT_MS } from './bounded-fetch.ts';
import { assertWith, b64url, refusalWording, registrationKey, type IssuedChallenge } from './passkey.ts';
import { boardBase, boardScopedAt, boardUrl } from './board-path.ts';

/**
 * The user handle a board registers its passkey under.
 *
 * An authenticator keeps one discoverable credential per relying party and user
 * handle, and two boards behind one origin share the relying party, so the
 * handle carries the base. WebAuthn caps a user handle at 64 bytes, which a
 * long base would pass, so under a path the handle is a digest.
 *
 * @param base - the page's base, as `boardBaseOf` gives it.
 * @returns the bytes of `plot-board` at `/`, the handle every board used before;
 *   under a path the SHA-256 of `plot-board:<base>`, 32 bytes.
 */
export const passkeyUserHandleAt = async (base: string): Promise<Uint8Array<ArrayBuffer>> => {
  const name = new TextEncoder().encode(boardScopedAt(base, 'plot-board'));
  return base === '/' ? name : new Uint8Array(await crypto.subtle.digest('SHA-256', name));
};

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
    const res = await fetch(boardUrl(`/api/passkey?origin=${encodeURIComponent(origin)}`), { signal: AbortSignal.timeout(ACTION_TIMEOUT_MS) });
    return (await res.json()) as PasskeyRegistration;
  } catch {
    return null;
  }
};

/** Asks `POST /api/passkey/challenge` for a challenge over `what`; throws the refusal's wording on a refusal. */
export const challenge = async (what: Record<string, unknown>): Promise<IssuedChallenge> => {
  const got = await post(boardUrl('/api/passkey/challenge'), what);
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
  const got = await post(boardUrl('/api/passkey/enrol'), { origin });
  if (got.status !== 200) return refusalWording(String(got.body.reason ?? ''), String(got.body.detail ?? ''));
  return `Enrolment code for ${origin}, single use, valid ${Number(got.body.expiresInMs) / 1000} s: ${String(got.body.code)}`;
};

/**
 * Asks `POST /api/passkey/remove` to delete the stored passkey of one declared origin.
 *
 * @param origin - the declared origin whose passkey goes.
 * @returns the sentence to show the operator.
 */
export const removePasskey = async (origin: string): Promise<string> => {
  const got = await post(boardUrl('/api/passkey/remove'), { origin });
  if (got.status !== 200) return refusalWording(String(got.body.reason ?? ''), String(got.body.detail ?? ''));
  return `Passkey for ${origin} removed.`;
};

/**
 * Registers a platform passkey for the page's origin, or replaces the one registered there.
 *
 * @param held - the registration answer for the page's origin; `rpId` is the relying party the credential
 * binds to.
 * @param replaceProof - what a Replace sends as its proof, as `passkeySettings` decides it: `assertion`
 * asks the registered credential to sign first; `code` and `null` ask for no assertion.
 * @param enrolment - the enrolment code a declared origin needs; ignored on `http://localhost:<port>`.
 * @returns the sentence to show the operator.
 */
export const registerPasskey = async (
  held: PasskeyRegistration,
  replaceProof: 'code' | 'assertion' | null,
  enrolment?: string,
): Promise<string> => {
  const replace = replaceProof === 'assertion' ? await assertWith(await challenge({ action: 'passkey-replace' })) : undefined;
  const created = (await navigator.credentials.create({
    publicKey: {
      challenge: crypto.getRandomValues(new Uint8Array(32)),
      rp: { id: held.rpId ?? 'localhost', name: 'Plot board' },
      user: { id: await passkeyUserHandleAt(boardBase()), name: 'plot', displayName: 'Plot board' },
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
      authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'discouraged' },
      timeout: 60_000,
    },
  })) as PublicKeyCredential | null;
  if (!created) return 'No credential was created.';
  const response = created.response as AuthenticatorAttestationResponse;
  const key = registrationKey(response);
  const done = await post(boardUrl('/api/passkey/register'), {
    credentialId: b64url(created.rawId),
    publicKey: b64url(key.publicKey),
    alg: key.alg,
    assertion: replace,
    enrolment: enrolment === '' ? undefined : enrolment?.trim(),
  });
  return done.status === 200 ? 'Passkey registered.' : refusalWording(String(done.body.reason ?? ''), String(done.body.detail ?? ''));
};
