import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import { canonicalBoardPath } from './lib/board-path.ts';
import './index.css';

// A board under a path opened as `/plot` shows as `/plot/`, so an address the
// browser resolves against the page stays under the path.
const canonical = canonicalBoardPath(location.pathname);
if (canonical !== null) history.replaceState(history.state, '', `${canonical}${location.search}${location.hash}`);

const el = document.getElementById('root');
if (el) {
  createRoot(el).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}
