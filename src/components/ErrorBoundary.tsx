import { Component, type ErrorInfo, type ReactNode } from 'react';
import { RotateCcw } from 'lucide-react';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = {
    hasError: false,
    message: '',
  };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'Unexpected rendering error.',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('3D Universe ErrorBoundary caught:', error, info.componentStack);
  }

  handleReload = (): void => {
    window.location.reload();
  };

  render(): ReactNode {
    if (!this.state.hasError) return this.props.children;

    return (
      <div className="flex h-dvh w-screen items-center justify-center bg-[#05070e] p-6 text-slate-100">
        <div className="w-full max-w-md rounded-xl border border-slate-700/60 bg-[rgba(10,14,24,0.96)] p-6 text-center shadow-2xl">
          <div className="mx-auto mb-3 font-mono text-[10px] uppercase tracking-[0.16em] text-amber-300">
            3D Universe Observatory Recovery
          </div>
          <h1 className="font-[family-name:var(--font-display)] text-lg font-semibold text-white">
            The 3D view hit an unexpected error
          </h1>
          <p className="mt-2 break-words text-[12px] leading-relaxed text-slate-400">
            {this.state.message}
          </p>
          <button
            type="button"
            onClick={this.handleReload}
            className="mt-5 inline-flex items-center gap-2 rounded-lg border border-sky-400/50 bg-sky-500/20 px-4 py-2 text-[12.5px] font-medium text-sky-100 transition-colors hover:bg-sky-500/30 cursor-pointer"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reload Observatory
          </button>
        </div>
      </div>
    );
  }
}
