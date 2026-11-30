/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { ErrorBoundary } from './components/ErrorBoundary';
import { LandingPage } from './components/LandingPage';
import { ToastContainer } from './components/ui/SharedUi';
import { WorkspaceShell } from './components/WorkspaceShell';
import { AppDataProvider, useAppData } from './context/AppDataContext';

const RootRouter: React.FC = () => {
  const { authMode, authReady, toasts, dismissToast } = useAppData();

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#ECEFEC] dark:bg-[#080B0F] text-[#202722] dark:text-[#F3F5F7] flex items-center justify-center">
        <div className="text-center space-y-1.5">
          <div className="text-base font-semibold tracking-tight">INVO GEN</div>
          <p className="text-xs text-[#515B54] dark:text-[#B7C0CA]">Loading workspace...</p>
        </div>
      </div>
    );
  }

  return (
    <>
      {authMode === 'guest' ? <LandingPage /> : <WorkspaceShell />}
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
