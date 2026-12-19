import { Component, type ErrorInfo, type ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from './theme';
import { Toaster } from './toast';

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: { retry: 1, refetchOnWindowFocus: false, staleTime: 15_000 },
    mutations: { retry: 0 },
  },
});

/** 渲染出错时别让整页白屏：给一句能看懂的提示，并把错误留在控制台里 */
class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[三句开店] 页面出错：', error, info.componentStack);
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="studio-bg grid min-h-dvh place-items-center p-6">
        <div className="w-full max-w-md rounded-card border border-line bg-card p-6 shadow-pop">
          <h1 className="text-lg font-extrabold">页面出了点问题</h1>
          <p className="mt-2 text-sm text-ink-2">刷新一下通常就好了。如果一直这样，把下面这句话告诉开发者：</p>
          <pre className="mt-3 overflow-auto rounded-lg bg-line-2 p-3 text-xs whitespace-pre-wrap text-ink-2">
            {String(this.state.error.message || this.state.error)}
          </pre>
          <button
            type="button"
            onClick={() => location.reload()}
            className="mt-4 inline-flex min-h-9 items-center justify-center rounded-full bg-linear-to-br from-t-btn to-t-btn-2 px-4 py-2 font-semibold text-white"
          >
            刷新页面
          </button>
        </div>
      </div>
    );
  }
}

/** 每个页面（多入口）的公共外壳：数据层 + 主题 + 提示 */
export function Providers({ children }: { children: ReactNode }) {
  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <ErrorBoundary>{children}</ErrorBoundary>
        <Toaster />
      </ThemeProvider>
    </QueryClientProvider>
  );
}
