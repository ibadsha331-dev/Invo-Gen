import React from 'react';

interface State {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, errorMessage: error.message || 'An unexpected error occurred.' };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[var(--bg)] text-[var(--ink)] flex items-center justify-center p-6">
          <div className="max-w-lg w-full ig-card p-6 sm:p-7 shadow-[var(--sh)] space-y-4">
            <div className="inline-flex items-center gap-2.5 font-display text-sm font-semibold tracking-[0.05em] text-[var(--ink)]">
              <span className="w-[28px] h-[28px] rounded-[8px] bg-[var(--pri)] grid place-items-center text-[var(--on)]">
                <span
                  role="img"
                  aria-label="INVO GEN logo"
                  className="brand-logo-mark w-3.5 h-3.5 !bg-current"
                />
              </span>
              <span>INVO GEN</span>
            </div>
            <div className="space-y-1.5">
              <h1 className="font-display text-xl font-semibold tracking-[-0.015em] text-[var(--ink)]">
                Something went wrong
              </h1>
              <p className="text-sm text-[var(--mute)] break-words">{this.state.errorMessage}</p>
            </div>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-5 py-2.5 text-xs font-medium bg-[var(--pri)] hover:bg-[var(--pri-h)] text-[var(--on)] rounded-full transition-all duration-200 hover:-translate-y-0.5"
            >
              Reload Application
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
