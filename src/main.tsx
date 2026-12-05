import { installBrowserPolyfills } from './lib/browserCompat';
installBrowserPolyfills();

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';

const originalConsoleError = console.error.bind(console);
console.error = (...args) => {
  if (typeof args[0] === 'string' && (args[0].includes('quota') || args[0].includes('Quota') || args[0].includes('@firebase/firestore'))) {
    return;
  }
  if (args[0] && args[0].code === 'resource-exhausted') {
    return;
  }
  originalConsoleError(...args);
};

(window as any).__CBT_BOOTED__ = true;

const rootEl = document.getElementById('root');
if (rootEl) {
  createRoot(rootEl).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}
