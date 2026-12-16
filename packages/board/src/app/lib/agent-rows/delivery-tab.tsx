import '../../styles/delivery.css';
import { useCallback, useMemo } from 'react';
import { AgentList } from '../../components/AgentList.tsx';
import { AmendReadingsContext, type AmendReadings } from '../../components/AmendControls.tsx';
import { planFileForSlug } from './plan-level-row.tsx';
import type { DeliveryTab, DeliveryTabInput } from '../tab-renderers.ts';

/**
 * The Delivery tab: `AgentList` over the fleet payload, inside the amend
 * readings its amend, route-decide and ticket-plan-retry controls read.
 *
 * Every board field it passes is `undefined` until the first board lands,
 * which each reader takes as no reading: the identity filter hides nothing,
 * `defaultBranchStatus` shows nothing, and `spawnerStatus` reads unknown.
 */
const DeliveryTabView = ({ fleet, board, ...input }: DeliveryTabInput) => {
  const amendReadings = useMemo<AmendReadings>(
    () => ({ rows: fleet.rows ?? [], roleRuns: fleet.roleRuns ?? [], editHolds: board?.editHolds, unattended: board?.unattended === true }),
    [fleet, board],
  );
  // A plan-level row names a plan by slug and carries no file, so its plan
  // link reads the file from the card; `''` before the board loads.
  const planFileForSlugOnBoard = useCallback(
    (slug: string): string => (board ? planFileForSlug(board.columns.flatMap((c) => c.cards), slug) : ''),
    [board],
  );
  return (
    <AmendReadingsContext.Provider value={amendReadings}>
      <AgentList
        {...input}
        fleet={fleet}
        phaseMap={board?.phaseMap}
        stories={board ? (board.storyLanes ?? []).filter((l) => l.lane === 'Draft' || l.lane === 'Active').flatMap((l) => l.stories) : []}
        planFileForSlug={planFileForSlugOnBoard}
        server={board?.server}
        defaultBranch={board?.defaultBranch}
        checkoutClean={board?.checkoutClean}
        spawnContract={board?.spawnContract}
        lastRelease={board?.lastRelease ?? null}
        releaseHold={board?.releaseHold}
        mainRunBlocked={board?.mainRunBlocked}
        prHolds={board?.prHolds}
      />
    </AmendReadingsContext.Provider>
  );
};

/** The Delivery tab's renderer, for `registerDeliveryTab`. */
export const deliveryTabRenderer: DeliveryTab = {
  render: (input) => <DeliveryTabView {...input} />,
};
