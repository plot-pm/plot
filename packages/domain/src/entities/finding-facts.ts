/** The finding kinds a fixer attempt answers. */
export type FixerFindingKind = 'high' | 'ci' | 'conflict';

/** Where a fixer sent the HIGH findings of a head it did not fix, and why. */
export interface FixerRerouteFacts {
  readonly route: 'ticket' | 'next-sprint';
  readonly reason: string;
}

/** The fields of one fixer attempt that the ticket and findings rules read. */
export interface FixerAttemptFacts {
  /** The head SHA the fixer was started for. */
  readonly headSha: string;
  /** The finding the attempt answered. */
  readonly finding: { readonly kind: FixerFindingKind };
  /** `'failed'` where the run was refused before any agent started. */
  readonly start?: 'failed' | undefined;
  /** The head the PR carried when the attempt was settled, where it differs from `headSha`. */
  readonly pushedSha?: string | undefined;
  /** The route the fixer gave the head's HIGH findings. */
  readonly rerouted?: FixerRerouteFacts | undefined;
}

/** The fields of one PR's fixer attempts record that the ticket and findings rules read. */
export interface FixerAttemptsFacts {
  readonly pr: number;
  readonly attempts: readonly FixerAttemptFacts[];
}

/** The route recorded for one head on a ticket. */
export type TicketRouteWord = 'same-sprint' | 'next-sprint';

/** The fields of one PR's ticket record that the ticket and findings rules read. */
export type TicketRecordFacts =
  | { readonly pr: number; readonly ticket: 'pending' }
  | {
      readonly pr: number;
      readonly ticket: 'opened';
      /** The tracker's identifier for the issue. */
      readonly id: string;
      /** Every head SHA whose findings are on the ticket. */
      readonly heads: readonly string[];
      /** The route recorded per head SHA. */
      readonly routes?: Readonly<Record<string, TicketRouteWord>> | undefined;
    };

/** The fields of a person's route decision on one PR head that the ticket and findings rules read. */
export interface RouteDecisionFacts {
  readonly pr: number;
  readonly head: string;
  readonly decision: 'accept' | 'fixer';
}

/** What a route decision file reads: no file, a record, or a file that does not decode. */
export type RouteDecisionFileFacts =
  | { readonly kind: 'absent' }
  | { readonly kind: 'record'; readonly record: RouteDecisionFacts }
  | { readonly kind: 'unreadable' };
