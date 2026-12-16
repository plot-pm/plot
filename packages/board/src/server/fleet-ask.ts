// The plot-ask bundle's entry. It registers the fleet's and the Delivery tab's
// commands before `entry/main.ts` runs, so `entry/main.ts` imports no module
// of either and `plot-ask.mjs` still answers every command.
import './fleet-ask-commands.ts';
import './fleet-readings.ts';
import './entry/main.ts';
