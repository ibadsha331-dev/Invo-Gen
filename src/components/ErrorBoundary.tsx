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
        <div className="min-h-screen bg-[#ECEFEC] dark:bg-[#080B0F] text-[#202722] dark:text-[#F3F5F7] flex items-center justify-center p-6">
          <div className="max-w-lg w-full bg-white dark:bg-[#111821] border border-[#C9D1CA] dark:border-[#293440] rounded-lg p-6 space-y-4">
            <h1 className="text-xl font-semibold text-[#202722] dark:text-[#F3F5F7]">Something went wrong</h1>
            <p className="text-sm text-[#515B54] dark:text-[#B7C0CA] break-words">{this.state.errorMessage}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-4 py-2 text-sm font-medium bg-[#5489AA] hover:bg-[#416F8D] text-white rounded-md transition-colors"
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
