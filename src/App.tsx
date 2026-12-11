/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect } from 'react';
import { ErrorBoundary } from './components/ErrorBoundary';
import { LandingPage } from './components/LandingPage';
import { ToastContainer } from './components/ui/SharedUi';
import { WorkspaceShell } from './components/WorkspaceShell';
import { AppDataProvider, useAppData } from './context/AppDataContext';
import {
  WORKSPACE_PAGE_PATHS,
  normalizePathname,
  parseWorkspacePageFromPath,
  replaceBrowserPath,
} from './lib/routing';

const RootRouter: React.FC = () => {
  const {
    authMode,
    authReady,
    showLandingForSignedIn,
    setShowLandingForSignedIn,
    toasts,
    dismissToast,
  } = useAppData();

  useEffect(() => {
    if (!authReady) return;
    const onPopState = () => {
      const pathname = normalizePathname(window.location.pathname);
      if (authMode === 'guest') {
        if (pathname !== '/') {
          replaceBrowserPath('/');
        }
        return;
      }
      if (authMode === 'cloud') {
        if (pathname === '/') {
          setShowLandingForSignedIn(true);
          return;
        }
        if (!parseWorkspacePageFromPath(pathname)) {
          replaceBrowserPath(WORKSPACE_PAGE_PATHS.dashboard);
        }
        setShowLandingForSignedIn(false);
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [authMode, authReady, setShowLandingForSignedIn]);

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[var(--bg)] text-[var(--ink)] flex items-center justify-center">
        <div className="text-center space-y-2.5">
          <div className="inline-flex items-center justify-center gap-2.5 font-display text-base font-semibold tracking-[0.05em]">
            <span className="w-[30px] h-[30px] rounded-[9px] bg-[var(--pri)] grid place-items-center text-[var(--on)]">
              <span
                role="img"
                aria-label="INVO GEN logo"
                className="brand-logo-mark w-4 h-4 !bg-current"
              />
            </span>
            <span>INVO GEN</span>
          </div>
          <p className="text-xs text-[var(--mute)]">Loading workspace...</p>
        </div>
      </div>
    );
  }

  const showingLanding = authMode === 'guest' || (authMode === 'cloud' && showLandingForSignedIn);

  return (
    <>
      {showingLanding ? <LandingPage /> : <WorkspaceShell />}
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
