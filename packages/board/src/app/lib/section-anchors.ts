import type { DeliverySection } from '@plot-pm/domain';

/** The Delivery tab's sections: the five of `DELIVERY_LAYOUT`, then Tickets and Not placed. */
export type TabSection = DeliverySection | 'tickets' | 'not-placed';

/** The anchor of a section's header line. */
export const sectionAnchor = (key: TabSection): string => `delivery-section-${key}`;

/** The anchor of one Tickets row. */
export const ticketAnchor = (number: string | number): string => `delivery-ticket-${number}`;
