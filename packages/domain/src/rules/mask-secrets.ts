/** The replacement for a masked secret. */
const MASK = '***';

/**
 * The secret forms the mask replaces, each with the replacement that keeps its
 * surrounding words.
 */
const SECRET_FORMS: ReadonlyArray<readonly [RegExp, string]> = [
  // A credential in a URL: `https://<user>:<secret>@`, Bitbucket's `x-token-auth:<secret>@` included.
  [/(\b[a-z][a-z0-9+.-]*:\/\/[^\s:/@]+:)[^\s@]+@/gi, `$1${MASK}@`],
  // GitHub tokens.
  [/\b(?:gh[pousr]_|github_pat_)[A-Za-z0-9_]+/g, MASK],
  // Atlassian API tokens.
  [/\bATATT[A-Za-z0-9_=+/-]+/g, MASK],
  // `Authorization: token <value>`; a bare `token <value>` elsewhere keeps its words.
  [/(\bAuthorization:\s*token\s+)\S+/gi, `$1${MASK}`],
  // `Bearer <value>`, inside an `Authorization:` header or not.
  [/(\bBearer\s+)\S+/gi, `$1${MASK}`],
  // Any other `Authorization: [<scheme>] <value>`, `Basic <base64>` included: the scheme word stays.
  [/(\bAuthorization:\s*(?:[A-Za-z-]+\s+)?)\S+/gi, `$1${MASK}`],
];

/**
 * Replaces the credentials in a text with `***`.
 *
 * Masks GitHub tokens (`ghp_`, `gho_`, `ghu_`, `ghs_`, `ghr_`, `github_pat_`),
 * Atlassian API tokens (`ATATT…`), the secret of a URL credential
 * (`https://<user>:<secret>@`), the value after `Bearer `, and the value
 * after `Authorization:` or after its scheme word (`Authorization: Basic
 * <value>`, `Authorization: token <value>`). A scheme word (`token`, `Bearer`,
 * `Basic`) stays; any other word stays.
 *
 * @param text - the text to mask.
 * @returns the text with each credential replaced by `***`.
 */
export const maskSecrets = (text: string): string =>
  SECRET_FORMS.reduce((masked, [pattern, replacement]) => masked.replace(pattern, replacement), text);
