import type { BoardExtensionModule, ExtensionRoute } from '../contract/extension.ts';

/**
 * The in-repo Delivery extension: the board's Delivery tab, registered through
 * the board extension point by Plot's own `board-extension.json`.
 *
 * It adds no route and names no client module. Its routes are the board's
 * existing `/api/fleet` family, and its renderer is the board's own
 * `AgentList`, which the board renders for the extension id `delivery` when
 * the extension names no client module.
 *
 * Node loads this file by type stripping, so it imports types only.
 */
export const id: BoardExtensionModule['id'] = 'delivery';
export const label: BoardExtensionModule['label'] = 'Delivery';
export const routes: readonly ExtensionRoute[] = [];
