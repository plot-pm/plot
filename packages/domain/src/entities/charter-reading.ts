/**
 * What a person declared one agent to be.
 *
 * Identity: the name it carries, which is what {@link CHARTER_ENV_VAR} holds
 * and what the file is named for. Declared rather than derived — a matcher
 * reading a plan could guess a capability, and a guess that is usually right
 * produces a fleet whose wrong answers cannot be explained.
 *
 * Capability and bounds only. It carries no run fact; see {@link RUN_FACTS}.
 */
export interface Charter {
  /** The agent's name — the identity, and the file's stem. */
  name: string;
  /** The prompt file this agent runs, relative to the repo root. */
  prompt: string;
  /** The harness that runs it; `''` when unstated. */
  harness: string;
  /** The model it runs on; `''` when unstated. */
  model: string;
  /** The reasoning effort it asks for; `''` when unstated. */
  effort: string;
  /** What it can do; empty when it named none. */
  capabilities: readonly string[];
  /** What it may spend. */
  bounds: CharterBounds;
}

/** What an agent may spend. */
export interface CharterBounds {
  /** The fraction of the context window past which it is spent, 0–1. */
  contextCeiling: number;
  /** The window that fraction is taken of, in tokens; `0` when unstated. */
  contextWindow: number;
  /** What happens at the ceiling. */
  atCeiling: 'finish' | 'end';
}

/**
 * The outcome of asking for one agent's charter.
 *
 * FOUR OUTCOMES, AND THE LAST TWO ARE NOT ONE, for the reason
 * {@link DeclarationReading} gives: `absent` is no charter, which is the estate
 * today and means the fallback prompt is correct; `unreadable` is a file that
 * exists and does not parse, which is a person's typo and must not be answered
 * with a silent fallback. `unnamed` is a third absence and a different one —
 * nothing asked for a charter, so no file was looked for at all.
 */
export type CharterReading =
  | { read: 'declared'; charter: Charter }
  | { read: 'unnamed' }
  | { read: 'absent'; name: string }
  | { read: 'unreadable'; name: string; why: string };

