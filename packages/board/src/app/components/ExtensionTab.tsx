import { useEffect, useRef, useState } from 'react';

import type { BoardExtensionContext, BoardExtensionListing } from '../../contract/extension.ts';
import type { Board } from '../../contract/schema.ts';
import { boardUrl } from '../lib/board-path.ts';
import { onBoardEvent } from '../lib/event-listener.ts';

/** Calls an extension's board listener; a listener that throws stays in the extension. */
const tell = (listener: (board: Board | null) => void, board: Board | null): void => {
  try {
    listener(board);
  } catch {
    // The extension's failure is its own; the board renders on.
  }
};

/** What the app hands an extension tab. */
export interface ExtensionTabProps {
  /** The extension as `/api/extensions` lists it. */
  listing: BoardExtensionListing;
  /** The board payload, or `null` until the first one lands. */
  board: Board | null;
  /** Opens a plan file in the plan modal; answers whether it did or will. */
  onOpenPlanFile: (planFile: string) => boolean;
}

/**
 * A board extension's tab: imports the extension's client module from
 * `/api/ext/<id>/client.js` and calls its `mount(element, context)` export.
 *
 * The context carries the board payload, the messages of the board's own
 * `/api/events` stream and the board's open-plan action. The function `mount`
 * returns, if any, runs when the tab closes, and the container is emptied. A
 * failed import or a module with no `mount` export is named in the tab.
 */
export const ExtensionTab = ({ listing, board, onOpenPlanFile }: ExtensionTabProps) => {
  const container = useRef<HTMLDivElement>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const { id, client } = listing;
  const boardRef = useRef(board);
  const openRef = useRef(onOpenPlanFile);
  const boardListeners = useRef(new Set<(board: Board | null) => void>());
  openRef.current = onOpenPlanFile;

  useEffect(() => {
    boardRef.current = board;
    for (const listener of [...boardListeners.current]) tell(listener, board);
  }, [board]);

  useEffect(() => {
    const element = container.current;
    if (!client || element === null) return;
    setFailure(null);
    const listeners = boardListeners.current;
    const stops = new Set<() => void>();
    const context: BoardExtensionContext = {
      id,
      apiBase: boardUrl(`/api/ext/${id}/`),
      onBoard: (listener) => {
        listeners.add(listener);
        tell(listener, boardRef.current);
        return () => {
          listeners.delete(listener);
        };
      },
      onEvent: (listener) => {
        const stop = onBoardEvent(listener);
        stops.add(stop);
        return () => {
          stops.delete(stop);
          stop();
        };
      },
      openPlanFile: (planFile) => openRef.current(planFile),
    };
    let live = true;
    let cleanup: (() => void) | undefined;
    import(/* @vite-ignore */ `${context.apiBase}client.js`).then(
      (module: { mount?: unknown }) => {
        if (!live) return;
        if (typeof module.mount !== 'function') {
          setFailure('its client module exports no mount function');
          return;
        }
        let result: unknown;
        try {
          result = module.mount(element, context);
        } catch (err) {
          setFailure(`its mount function failed: ${err instanceof Error ? err.message : String(err)}`);
          return;
        }
        if (typeof result === 'function') cleanup = result as () => void;
      },
      (err: unknown) => {
        if (live) setFailure(`its client module did not load: ${err instanceof Error ? err.message : String(err)}`);
      },
    );
    return () => {
      live = false;
      cleanup?.();
      listeners.clear();
      for (const stop of stops) stop();
      element.replaceChildren();
    };
  }, [id, client]);

  if (!client) {
    return <p className="text-sm text-slate-500">The extension {listing.label} names no client module.</p>;
  }
  return (
    <>
      {failure !== null && (
        <p role="alert" className="mb-4 text-sm text-rose-700 dark:text-rose-300">
          The extension {listing.label} did not open: {failure}
        </p>
      )}
      <div ref={container} data-extension-tab={id} />
    </>
  );
};
