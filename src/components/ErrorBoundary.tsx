import React from 'react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, ErrorBoundaryState> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, message: error.message || 'An unexpected error occurred.' };
  }

  componentDidCatch(error: Error) {
    console.error('UI ErrorBoundary caught:', error);
  }

  render() {
    if (this.state.hasError) {
      let friendly = this.state.message;
      try {
        const parsed = JSON.parse(this.state.message);
        if (parsed?.error) friendly = `Database access error (${parsed.operationType}): ${parsed.error}`;
      } catch {
        // Keep original message
      }
      return (
        <div className="min-h-screen bg-[#F5F5F5] dark:bg-neutral-950 flex items-center justify-center p-6">
          <div className="max-w-lg w-full bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-8 shadow-sm">
            <p className="text-xs font-semibold text-[var(--brand-accent)] mb-2">Application Notice</p>
            <h1 className="font-display text-2xl font-bold text-[#111111] dark:text-white mb-3">
              Something needs attention
            </h1>
            <p className="text-sm text-neutral-600 dark:text-neutral-300 mb-6 break-words">{friendly}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-5 py-2.5 bg-[#111111] dark:bg-white text-white dark:text-[#111111] text-sm font-medium rounded-lg hover:bg-[#202020] transition-colors"
            >
              Reload Afro-Lancers.com
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
