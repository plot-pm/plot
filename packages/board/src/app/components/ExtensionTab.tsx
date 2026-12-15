import { useEffect, useRef, useState } from 'react';

import type { BoardExtensionContext, BoardExtensionListing } from '../../contract/extension.ts';
import { boardUrl } from '../lib/board-path.ts';

/**
 * A board extension's tab: imports the extension's client module from
 * `/api/ext/<id>/client.js` and calls its `mount(element, context)` export.
 *
 * The function `mount` returns, if any, runs when the tab closes, and the
 * container is emptied. A failed import or a module with no `mount` export is
 * named in the tab.
 */
export const ExtensionTab = ({ listing }: { listing: BoardExtensionListing }) => {
  const container = useRef<HTMLDivElement>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const { id, client } = listing;

  useEffect(() => {
    const element = container.current;
    if (!client || element === null) return;
    setFailure(null);
    const context: BoardExtensionContext = { id, apiBase: boardUrl(`/api/ext/${id}/`) };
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
