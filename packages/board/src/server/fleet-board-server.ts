// The board server bundle's entry. It registers the Delivery extension's
// server half before `index.ts` runs, so `index.ts` imports no Delivery module
// and activates the part only where the Delivery extension is loaded.
import './fleet-routes.ts';
import './index.ts';
