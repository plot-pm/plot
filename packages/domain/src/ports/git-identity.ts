import type { PortResult } from '../port-result.ts';

/**
 * Reads the identity git commits under in a checkout.
 *
 * A port of its own rather than an operation on `Trees`: the bundler keeps a
 * `Trees` adapter whole, so every entry that asks one tree question would
 * carry this read too. Only the board server constructs an implementation.
 */
export interface GitIdentity {
  /**
   * Names the email git commits under in a checkout — its `user.email`.
   *
   * Asked by path because git resolves the value per checkout: an
   * `includeIf` can set it for one directory and not another.
   *
   * @param path - the checkout's absolute path.
   * @returns the email; `failed` where git has none configured.
   */
  userEmail(path: string): Promise<PortResult<string>>;
}
