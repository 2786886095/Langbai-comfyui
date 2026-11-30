import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode; scopeName?: string },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode; scopeName?: string }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, message: error?.message || '未知渲染错误' };
  }

  componentDidCatch(error: Error) {
    console.error(`[ErrorBoundary:${this.props.scopeName || 'App'}]`, error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="studio-card p-6 m-4 max-w-lg mx-auto text-center space-y-3">
          <AlertTriangle className="w-6 h-6 text-amber-500 mx-auto" />
          <div className="text-sm font-semibold">
            {this.props.scopeName || '当前面板'} 遇到异常（已自动隔离，不影响其他功能）
          </div>
          <p className="text-xs font-mono text-zinc-500 dark:text-[#9AA1B2] break-all">
            {this.state.message}
          </p>
          <button
            type="button"
            onClick={() => this.setState({ hasError: false, message: '' })}
            className="btn-primary rounded-md px-3.5 py-1.5 text-xs font-medium inline-flex items-center gap-1.5"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            重新加载此面板
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}
