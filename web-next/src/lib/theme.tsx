import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Moon, Sun } from 'lucide-react';
import { cn } from './utils';

export type Theme = 'light' | 'dark';

const KEY = 'santou_theme'; // 与旧版前端同一个键：两个前端来回切，深浅色保持一致

function systemTheme(): Theme {
  try {
    return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

function readTheme(): Theme {
  return document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
}

interface ThemeContextValue {
  theme: Theme;
  toggle: () => void;
}

const ThemeContext = createContext<ThemeContextValue>({ theme: 'light', toggle: () => {} });

/** 手动选过就记住；没选过就跟着系统偏好走 */
export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setTheme] = useState<Theme>(readTheme);

  const apply = useCallback((next: Theme, remember: boolean) => {
    const root = document.documentElement;
    root.setAttribute('data-theme', next);
    root.setAttribute('data-theme-src', remember ? 'user' : 'system');
    try {
      if (remember) localStorage.setItem(KEY, next);
      else localStorage.removeItem(KEY);
    } catch {
      /* 隐私模式下存不了，本次会话内仍然生效 */
    }
    setTheme(next);
  }, []);

  const toggle = useCallback(() => apply(theme === 'dark' ? 'light' : 'dark', true), [apply, theme]);

  useEffect(() => {
    const mq = window.matchMedia?.('(prefers-color-scheme: dark)');
    const onSystem = () => {
      if (document.documentElement.getAttribute('data-theme-src') !== 'user') apply(systemTheme(), false);
    };
    const onStorage = (e: StorageEvent) => {
      if (e.key !== KEY) return;
      const saved = e.newValue;
      apply(saved === 'dark' || saved === 'light' ? saved : systemTheme(), saved === 'dark' || saved === 'light');
    };
    mq?.addEventListener?.('change', onSystem);
    window.addEventListener('storage', onStorage);
    return () => {
      mq?.removeEventListener?.('change', onSystem);
      window.removeEventListener('storage', onStorage);
    };
  }, [apply]);

  const value = useMemo(() => ({ theme, toggle }), [theme, toggle]);
  return <ThemeContext value={value}>{children}</ThemeContext>;
}

export const useTheme = () => useContext(ThemeContext);

/** 深浅色切换按钮。onHero：放在彩色店招上时用半透明底；compact：只留图标（店招上地方紧张） */
export function ThemeToggle({ className, onHero = false, compact = false }: { className?: string; onHero?: boolean; compact?: boolean }) {
  const { theme, toggle } = useTheme();
  const dark = theme === 'dark';
  const label = dark ? '切换浅色' : '切换深色';
  const title = dark ? '现在是深色，点一下换成浅色' : '现在是浅色，点一下换成深色';
  const icon = dark ? <Moon className="size-4" aria-hidden /> : <Sun className="size-4 text-gold" aria-hidden />;

  if (compact) {
    return (
      <button
        type="button"
        onClick={toggle}
        aria-label={label}
        aria-pressed={dark}
        title={title}
        className={cn(
          'grid size-8 shrink-0 place-items-center rounded-full border transition-colors',
          onHero
            ? 'border-white/40 bg-black/28 text-white hover:border-white'
            : 'border-line bg-card text-ink-2 hover:border-t-2 hover:text-t',
          className,
        )}
      >
        {icon}
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={toggle}
      aria-pressed={dark}
      title={title}
      className={cn(
        'inline-flex min-h-6 items-center gap-1.5 rounded-full border px-3 py-1 text-[13px] font-semibold whitespace-nowrap transition-colors',
        onHero
          ? 'border-white/40 bg-black/28 text-white hover:border-white'
          : 'border-line bg-card text-ink-2 hover:border-t-2 hover:text-t',
        className,
      )}
    >
      {icon}
      {label}
    </button>
  );
}

/* ---------- 店铺色板 ---------- */

export const PALETTES = ['amber', 'teal', 'green', 'indigo', 'rose', 'slate'] as const;
export type Palette = (typeof PALETTES)[number];

export const PALETTE_COLOR: Record<string, string> = {
  amber: '#d4500f',
  teal: '#0d7a87',
  green: '#2f8a3e',
  indigo: '#3b55c9',
  rose: '#c2285e',
  slate: '#4f5b66',
};

export const PALETTE_LABEL: Record<string, string> = {
  amber: '琥珀橙',
  teal: '青瓷绿',
  green: '草木绿',
  indigo: '靛蓝',
  rose: '玫瑰红',
  slate: '石板灰',
};

/** 色板只是给元素写一个 data-palette 属性，颜色全部由 tokens.css 的变量决定 */
export function applyPalette(el: HTMLElement, palette: string | undefined | null) {
  const name = palette && (PALETTES as readonly string[]).includes(palette) ? palette : 'slate';
  el.setAttribute('data-palette', name);
}
