import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import { canonicalBoardPath } from './lib/board-path.ts';
import { SERVICE_WORKER_FILE } from '../server/service-worker.ts';
import './index.css';

// A board under a path opened as `/plot` shows as `/plot/`, so an address the
// browser resolves against the page stays under the path.
const canonical = canonicalBoardPath(location.pathname);
if (canonical !== null) history.replaceState(history.state, '', `${canonical}${location.search}${location.hash}`);

// The service worker that keeps the page and its reads for an offline open.
// Both addresses are relative to the page, so a board under a path registers
// at that path's scope.
if ('serviceWorker' in navigator && window.isSecureContext) {
  navigator.serviceWorker.register(SERVICE_WORKER_FILE, { scope: './' }).catch(() => undefined);
}

const el = document.getElementById('root');
if (el) {
  createRoot(el).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}
