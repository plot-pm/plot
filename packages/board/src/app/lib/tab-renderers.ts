import type { ReactNode } from 'react';
import type { CardFacts } from '@plot-pm/domain/entities/card-facts';
import type { PasskeyRegistration } from '@plot-pm/domain/rules/passkey-settings';
import type { Board, Card, DispatchInfo, Fleet } from '../../contract/schema.ts';
import type { BoardExtensionListing } from '../../contract/extension.ts';

/** The extension id whose tab the registered Delivery renderer draws. */
export const DELIVERY_TAB_ID = 'delivery';

/**
 * What the app hands the Delivery tab's renderer: the two payloads as read, and
 * the lookups, actions and reveal state the app owns.
 */
export interface DeliveryTabInput {
  /** The fleet payload; the app renders the tab only once it has one. */
  fleet: Fleet;
  /** The board payload, or `null` until the first one lands. */
  board: Board | null;
  /** The card facts of each ticket, keyed by ticket key. */
  ticketFacts: ReadonlyMap<string, CardFacts>;
  /** The fleet poll interval in seconds. */
  pollSeconds: number | null;
  /** Seconds since the fleet last answered while it is unreachable, else `null`. */
  staleSeconds: number | null;
  /** Opens a plan file in the modal; answers whether it did. */
  onOpenPlan: (planFile: string) => boolean;
  /** The board card of a plan file, or `null`. */
  cardForPlanFile: (planFile: string) => Card | null;
  /** Every plan card on the board. */
  cards: readonly Card[];
  dispatch: DispatchInfo | undefined;
  approve: DispatchInfo | undefined;
  continueWith: DispatchInfo | undefined;
  restartWith: DispatchInfo | undefined;
  idea: DispatchInfo | undefined;
  story: DispatchInfo | undefined;
  reslice: DispatchInfo | undefined;
  deliver: DispatchInfo | undefined;
  implement: DispatchInfo | undefined;
  drop: DispatchInfo | undefined;
  /** The count of board refreshes. */
  pulse: number;
  /** Reports that an action started or ended. */
  onStarting: (active: boolean) => void;
  /** Reveals a branch's row. */
  onRevealBranch: (branch: string) => void;
  /** The branch whose row wears the reveal ring, or `''`. */
  highlightBranch: string;
  /** Increments on each reveal. */
  revealNonce: number;
  /** This browser's passkey registration, or `null`. */
  passkey: PasskeyRegistration | null;
}

/** A renderer for the Delivery tab. */
export interface DeliveryTab {
  render: (input: DeliveryTabInput) => ReactNode;
}

let registered: DeliveryTab | undefined;

/**
 * Register the Delivery tab's renderer. A later registration replaces an
 * earlier one.
 *
 * @param tab - the renderer.
 */
export const registerDeliveryTab = (tab: DeliveryTab): void => {
  registered = tab;
};

/** The registered Delivery renderer, or `undefined` where none is registered. */
export const deliveryTab = (): DeliveryTab | undefined => registered;

/**
 * The extension listing the app can show: the listing without a `delivery`
 * entry that names no client where no Delivery renderer is registered. A
 * `delivery` entry with a client renders through its own client module, and
 * stays.
 *
 * @param listing - the listing `/api/extensions` answered, or `null` before it answers.
 * @param hasDelivery - whether a Delivery renderer is registered.
 * @returns `null` where `listing` is `null`, else the entries the app can render.
 */
export const shownExtensions = (
  listing: readonly BoardExtensionListing[] | null,
  hasDelivery: boolean,
): BoardExtensionListing[] | null =>
  listing === null
    ? null
    : listing.filter((extension) => hasDelivery || extension.client || extension.id !== DELIVERY_TAB_ID);
