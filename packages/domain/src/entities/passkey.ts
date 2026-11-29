import { z } from 'zod';

/** The version word the passkey file carries. A literal, so another format fails the parse. */
export const PASSKEY_VERSION = 2;

/** The version the one-credential file of the first format carried. */
export const PASSKEY_VERSION_ONE = 1;

/** The relying party id of the board's own origin, `http://localhost:<port>`. */
export const LOCAL_RP_ID = 'localhost';

/** The COSE algorithm id for ES256, the only algorithm a registration accepts. */
export const COSE_ES256 = -7;

/**
 * One registered credential: a person's platform authenticator for one relying party id.
 *
 * `publicKey` is the SPKI DER the browser returns from
 * `AuthenticatorAttestationResponse.getPublicKey()`, base64url. `signCount` is
 * the last counter a verified assertion carried. `origin` is the exact origin
 * the credential was registered on; the `localhost` entry carries none, because
 * its origin follows the board's port.
 */
export const PasskeyCredentialSchema = z
  .object({
    credentialId: z.string().min(1),
    publicKey: z.string().min(1),
    signCount: z.number().int().min(0),
    registeredAt: z.string().min(1),
    origin: z.string().min(1).optional(),
  })
  .strict();
export type PasskeyCredential = z.infer<typeof PasskeyCredentialSchema>;

/** The passkey file: one credential per relying party id. */
export const PasskeyStoreSchema = z
  .object({
    v: z.literal(PASSKEY_VERSION),
    credentials: z.record(z.string().min(1), PasskeyCredentialSchema),
  })
  .strict();
export type PasskeyStore = z.infer<typeof PasskeyStoreSchema>;

/** The first format: one record, the `localhost` credential. */
const PasskeyRecordOneSchema = z
  .object({
    v: z.literal(PASSKEY_VERSION_ONE),
    credentialId: z.string().min(1),
    publicKey: z.string().min(1),
    signCount: z.number().int().min(0),
    registeredAt: z.string().min(1),
  })
  .strict();

/**
 * Parses the passkey file's text.
 *
 * @param text - the file's contents.
 * @returns the store; a first-format file reads as the store whose one entry is the `localhost`
 * credential. `null` where the text is empty, unparseable or of a version this Plot does not know.
 */
export const decodePasskeyStore = (text: string): PasskeyStore | null => {
  if (text.trim() === '') return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  const current = PasskeyStoreSchema.safeParse(parsed);
  if (current.success) return current.data;
  const one = PasskeyRecordOneSchema.safeParse(parsed);
  if (!one.success) return null;
  const { v: _v, ...credential } = one.data;
  return { v: PASSKEY_VERSION, credentials: { [LOCAL_RP_ID]: credential } };
};

/**
 * Renders a store as the text written to disk.
 *
 * @param store - the store to render.
 * @returns the file's contents, newline-terminated.
 */
export const encodePasskeyStore = (store: PasskeyStore): string =>
  `${JSON.stringify(store, null, 2)}\n`;
