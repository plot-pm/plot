import type { BoardExtensionModule, ExtensionRoute } from '../contract/extension.ts';

/**
 * The in-repo Delivery extension: the board's Delivery tab, registered through
 * the board extension point by Plot's own `board-extension.json`.
 *
 * It adds no route and names no client module. Its routes are the board's
 * `/api/fleet` family: the built-in part `src/server/fleet-routes.ts`
 * registers them under the id `delivery`, and the board activates that part
 * only where this extension is loaded. Its renderer is the board's own
 * `AgentList`, which the board renders for the extension id `delivery` when
 * the extension names no client module.
 *
 * Node loads this file by type stripping, so it imports types only.
 */
export const id: BoardExtensionModule['id'] = 'delivery';
export const label: BoardExtensionModule['label'] = 'Delivery';
export const routes: readonly ExtensionRoute[] = [];
