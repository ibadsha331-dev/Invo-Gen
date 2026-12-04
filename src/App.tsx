/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { AuthModal } from './components/AuthModal';
import { ErrorBoundary } from './components/ErrorBoundary';
import { LandingPage } from './components/LandingPage';
import { ToastContainer } from './components/ui/SharedUi';
import { WorkspaceShell } from './components/WorkspaceShell';
import { AppDataProvider, useAppData } from './context/AppDataContext';

const RootRouter: React.FC = () => {
  const {
    authMode,
    authReady,
    passwordRecoveryActive,
    clearPasswordRecovery,
    toasts,
    dismissToast,
  } = useAppData();

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] dark:bg-[#0A0F16] text-[#111827] dark:text-[#F3F6FA] flex items-center justify-center">
        <div className="text-center space-y-2">
          <div className="inline-flex items-center justify-center gap-2 text-base font-semibold tracking-tight">
            <span
              role="img"
              aria-label="INVO GEN logo"
              className="brand-logo-mark w-5 h-5"
            />
            <span>INVO GEN</span>
          </div>
          <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">Loading workspace...</p>
        </div>
      </div>
    );
  }

  return (
    <>
      {authMode === 'guest' ? <LandingPage /> : <WorkspaceShell />}
      <AuthModal
        open={passwordRecoveryActive}
        initialMode="update-password"
        onClose={clearPasswordRecovery}
      />
      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </>
  );
};

export default function App() {
  return (
    <ErrorBoundary>
      <AppDataProvider>
        <RootRouter />
      </AppDataProvider>
    </ErrorBoundary>
  );
}
