import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import { isChunkLoadError, reloadOnceForNewVersion } from '../utils/errorRecovery';

interface ErrorBoundaryProps {
  children: React.ReactNode;
  /** 'page' replaces the whole screen, 'section' only the broken area. */
  variant?: 'page' | 'section';
  /** When this value changes (e.g. the active tab), a shown error is cleared. */
  resetKey?: string;
  /** Optional way back for the section variant, e.g. switch to the forum. */
  onGoHome?: () => void;
}

interface ErrorBoundaryState {
  error: Error | null;
  reloading: boolean;
}

export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null, reloading: false };

  static getDerivedStateFromError(error: Error): Partial<ErrorBoundaryState> {
    return { error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('[App-Fehler abgefangen]:', error, info.componentStack);
    if (isChunkLoadError(error) && reloadOnceForNewVersion()) {
      this.setState({ reloading: true });
    }
  }

  componentDidUpdate(prevProps: ErrorBoundaryProps): void {
    if (this.state.error && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ error: null, reloading: false });
    }
  }

  private handleReload = () => {
    window.location.reload();
  };

  private handleGoHome = () => {
    this.setState({ error: null, reloading: false });
    this.props.onGoHome?.();
  };

  render() {
    const { error, reloading } = this.state;
    if (!error) return this.props.children;

    const isPage = this.props.variant === 'page';
    const isUpdate = isChunkLoadError(error);
    const title = reloading
      ? 'Neue Version wird geladen…'
      : isUpdate
        ? 'Die App wurde aktualisiert'
        : isPage
          ? 'Da ist etwas schiefgelaufen'
          : 'Dieser Bereich konnte nicht angezeigt werden';
    const text = reloading
      ? 'Einen Moment bitte.'
      : isUpdate
        ? 'Bitte lade die Seite neu, um die neueste Version zu verwenden.'
        : 'Bitte lade die Seite neu. Wenn der Fehler wieder auftritt, gib dem Präsidium kurz Bescheid.';

    const box = (
      <div
        role="alert"
        className="w-full max-w-md mx-auto bg-white dark:bg-slate-900 border border-rose-200 dark:border-rose-900/60 rounded-2xl shadow-xs p-6 text-center space-y-4"
      >
        <AlertTriangle className="w-8 h-8 text-rose-600 mx-auto" aria-hidden="true" />
        <div className="space-y-1.5">
          <h2 className="text-base font-bold text-slate-900 dark:text-white">{title}</h2>
          <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">{text}</p>
        </div>
        {!reloading && (
          <div className="flex flex-col sm:flex-row gap-2 justify-center">
            <button
              type="button"
              onClick={this.handleReload}
              className="px-5 py-2.5 text-sm font-semibold text-white bg-red-700 hover:bg-red-800 rounded-lg transition-colors inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" aria-hidden="true" />
              <span>Neu laden</span>
            </button>
            {!isPage && this.props.onGoHome && (
              <button
                type="button"
                onClick={this.handleGoHome}
                className="px-5 py-2.5 text-sm font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg transition-colors cursor-pointer"
              >
                Zum Forum
              </button>
            )}
          </div>
        )}
      </div>
    );

    if (isPage) {
      return (
        <div className="min-h-screen flex items-center justify-center px-4 bg-slate-50 dark:bg-slate-950">
          {box}
        </div>
      );
    }
    return <div className="py-10">{box}</div>;
  }
}
