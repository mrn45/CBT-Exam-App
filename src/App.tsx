/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { AppProvider, useApp } from './lib/context';
import { ToastContainer, useToastManager } from './components/ui/Toast';
import { Login } from './components/Login';
import { Dashboard } from './components/Dashboard';
import { ErrorBoundary } from './components/ErrorBoundary';

function AppContent() {
  const { user } = useApp();
  const { toast } = useToastManager();

  return (
    <>
      <ToastContainer currentToast={toast} />
      {user ? <Dashboard /> : <Login />}
    </>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AppProvider>
        <AppContent />
      </AppProvider>
    </ErrorBoundary>
  );
}
