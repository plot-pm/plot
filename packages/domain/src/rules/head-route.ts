import type { ReviewRoutes } from './review-verdict.js';

/** One route per reviewed head, over its HIGH findings; `unrouted` where the verdict gives none. */
export type HeadRoute = 'fixer' | 'ticket' | 'next-sprint' | 'unrouted';

/**
 * The route of one head, read from its own verdict's routes.
 *
 * @param routes - what `reviewRoutes` answered for the head's verdict, or
 *   null where the head has no verdict.
 * @returns `next-sprint` where any HIGH is routed `next-sprint`, else `ticket`
 *   where any HIGH is routed `ticket`, else `fixer`; `unrouted` for a refused,
 *   unrouted or absent verdict.
 */
export const headRoute = (routes: ReviewRoutes | null): HeadRoute => {
  if (routes === null || routes.read !== 'routed') return 'unrouted';
  const high = routes.findings.filter((f) => f.severity === 'HIGH');
  if (high.some((f) => f.route === 'next-sprint')) return 'next-sprint';
  if (high.some((f) => f.route === 'ticket')) return 'ticket';
  return 'fixer';
};
