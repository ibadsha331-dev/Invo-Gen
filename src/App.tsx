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
      <div className="min-h-screen bg-[#f3f6fa] dark:bg-[#05070b] text-[#101828] dark:text-[#f2f5fa] flex items-center justify-center">
        <div className="text-center space-y-2.5">
          <div className="inline-flex items-center justify-center gap-2.5 font-display text-base font-medium tracking-[0.06em]">
            <span className="w-[30px] h-[30px] rounded-[9px] bg-[#1e78b4] dark:bg-[#5ea6ff] grid place-items-center text-white dark:text-[#04101f]">
              <span
                role="img"
                aria-label="INVO GEN logo"
                className="brand-logo-mark w-4 h-4 !bg-current"
              />
            </span>
            <span>INVO GEN</span>
          </div>
          <p className="text-xs text-[#667085] dark:text-[#7d889b]">Loading workspace...</p>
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
