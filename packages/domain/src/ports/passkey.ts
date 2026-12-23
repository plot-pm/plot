import type { PasskeyCredential, PasskeyStore } from '../entities/passkey.ts';
import type { PortResult } from '../port-result.ts';
import type { PasskeyCheck } from '../rules/passkey-verdict.ts';

/** The fields of a WebAuthn assertion the server needs, each base64url as the browser sent it. */
export interface PasskeyAssertion {
  readonly credentialId: string;
  readonly authenticatorData: string;
  readonly clientDataJSON: string;
  readonly signature: string;
}

/** What the server expects of the assertion it asked for. */
export interface PasskeyExpected {
  /** The challenge the server issued, base64url. */
  readonly challenge: string;
  /** The exact origin the request came from: `http://localhost:<port>`, or a declared `https://` origin. */
  readonly origin: string;
  /** The relying party id of that origin: `localhost`, or the declared origin's host. */
  readonly rpId: string;
}

/** What `verify` answers: a verified assertion, or why it did not verify. */
export type PasskeyOutcome =
  | { readonly kind: 'verified'; readonly credentialId: string }
  | { readonly kind: 'unregistered' }
  | { readonly kind: 'refused'; readonly check: PasskeyCheck | 'credential' | 'malformed' };

/** What `register` answers: the credential was stored, or one is already registered. */
export type PasskeyRegistered = 'registered' | 'exists';

/** What `remove` answers: the credential was deleted, or none was stored for that relying party id. */
export type PasskeyRemoved = 'removed' | 'absent';

/**
 * Keeps one registered passkey per relying party id and verifies assertions
 * against them — one file per repository, local to the machine that wrote it.
 */
export interface Passkey {
  /**
   * Reads the registered credentials.
   *
   * @returns the store; a first-format file reads as its `localhost` entry. `null` where no file
   *   exists or the file is not one this Plot knows; `failed` where the read itself broke.
   */
  read(): Promise<PortResult<PasskeyStore | null>>;

  /**
   * Stores a credential for a relying party id that has none. The first
   * registration wins: a second call changes nothing and answers `exists`, and
   * so does a file that exists and does not parse.
   *
   * @param rpId - the relying party id the credential binds to.
   * @param credential - the credential to store.
   */
  register(rpId: string, credential: PasskeyCredential): Promise<PortResult<PasskeyRegistered>>;

  /**
   * Replaces the credential of one relying party id and keeps every other. The
   * caller has verified an assertion from the credential being replaced.
   *
   * @param rpId - the relying party id the credential binds to.
   * @param credential - the credential to store.
   */
  replace(rpId: string, credential: PasskeyCredential): Promise<PortResult<void>>;

  /**
   * Deletes the credential of one relying party id and keeps every other.
   *
   * @param rpId - the relying party id whose credential goes.
   * @returns `removed`, or `absent` where no file exists or it holds no credential for `rpId`. A file
   *   that exists and does not parse answers `failed` and stays as it is.
   */
  remove(rpId: string): Promise<PortResult<PasskeyRemoved>>;

  /**
   * Verifies an assertion against the credential the assertion names and, on a
   * pass, stores the new sign count.
   *
   * @param assertion - the browser's assertion.
   * @param expected - the challenge, and the origin and RP id of the request.
   * @returns the outcome. No credential for `expected.rpId` is `unregistered`, never a pass. A
   *   credential registered for another RP id or another origin refuses `origin`.
   */
  verify(assertion: PasskeyAssertion, expected: PasskeyExpected): Promise<PortResult<PasskeyOutcome>>;
}
