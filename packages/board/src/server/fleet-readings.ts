import { registerDeliveryReadings } from './delivery-readings.ts';
import {
  boardInputsToServe,
  branchUrlBaseFor,
  ensureCache,
  issueUrlBaseFor,
  keptClosedRows,
  lastCompletePulseFor,
  planRefAgeSeconds,
  prsByNumber,
  pulseCompleteFor,
  pulseFor,
  recordRefutedIssues,
  ticketLaneData,
} from './fleet.ts';
import { dispatchLogExists } from './dispatch.ts';
import { releaseHoldViewFor } from './release-hold-view.ts';
import { editHoldsViewFor } from './edit-hold-view.ts';
import { continueAvailability } from './continue.ts';
import { restartAvailability } from './restart.ts';
import { resliceAvailability } from './reslice.ts';
import { dropAvailability } from './drop.ts';
import { fleetState } from './controllers/fleet-state.ts';
import { registerMockEstate } from './estate.ts';
import { mockEstate } from './mock-fleet.ts';

// Importing this module registers the fleet's readings for kept board code, and
// the mock estate `PLOT_BOARD_MOCK=1` asks for. `fleet-routes.ts` and the
// `plot-ask.mjs` entry import it.
registerDeliveryReadings({
  prsByNumber: (opts) => prsByNumber(opts),
  branchUrlBase: (opts) => branchUrlBaseFor(opts),
  issueUrlBase: (opts, tracker) => issueUrlBaseFor(opts, tracker),
  pulse: (opts) => pulseFor(opts),
  pulseComplete: (opts) => pulseCompleteFor(opts),
  lastCompletePulse: (opts) => lastCompletePulseFor(opts),
  recordRefutedIssues: (opts, keys) => recordRefutedIssues(opts, keys),
  dispatchLogExists: (repoRoot, slug) => dispatchLogExists(repoRoot, slug),
  releaseHoldView: (opts, checksWaitMs) => releaseHoldViewFor(opts, checksWaitMs),
  editHolds: (opts) => editHoldsViewFor(opts, pulseFor(opts)),
  planRefAgeSeconds: (opts) => planRefAgeSeconds(opts),
  ticketLaneData: (opts) => ticketLaneData(opts),
  keptClosedRows: (opts) => keptClosedRows(opts),
  issueReading: (opts) => {
    const { issueAnswer, issueAbsence, issueError } = ensureCache(opts);
    return { issueAnswer, issueAbsence, issueError };
  },
  boardInputs: (opts) => boardInputsToServe(opts),
  availability: (host) => ({
    continue: continueAvailability(host),
    restart: restartAvailability(host),
    reslice: resliceAvailability(host),
    drop: dropAvailability(host),
  }),
  fleetState: (query) => fleetState(query),
});
registerMockEstate(mockEstate);
