import type { Me, Status } from '@/lib/schemas';
import { ThemeToggle } from '@/lib/theme';
import { cn } from '@/lib/utils';
import { useStudio, type View } from './state';

const TAB = 'rounded-full px-4 py-1.5 font-semibold no-underline transition-colors';
const LINK = cn(TAB, 'text-ink-2 hover:bg-line-2');

export function TopBar({ me, status, mineCount }: { me: Me; status: Status | undefined; mineCount: number }) {
  const { state, dispatch } = useStudio();
  const tabs: { id: View; label: string; count?: number }[] = [
    { id: 'open', label: '开店' },
    { id: 'mine', label: '我的小店', count: mineCount },
    { id: 'decor', label: '装修' },
  ];
  const ai = status?.ai;
  const aiText = ai?.configured
    ? `云端 AI · ${ai.model}`
    : ai?.disabled
      ? '已关闭云端 AI · 只用规则'
      : '未配置云端 AI · 只用规则';

  return (
    <header className="sticky top-0 z-20 flex flex-wrap items-center gap-x-7 gap-y-2.5 border-b border-line bg-surface/92 px-7 py-2.5 backdrop-blur-md max-[640px]:px-3.5">
      <a href="/" className="flex items-center gap-2.5 no-underline">
        <img src="/favicon.svg" alt="" width={38} height={38} />
        <span>
          <b className="block text-[19px] tracking-[1px] text-t">三句开店</b>
          <small className="block text-[12px] leading-tight text-muted">黎黄陂路 OPC 市集 · 摊主开店台</small>
        </span>
      </a>

      <nav className="flex flex-wrap gap-1" aria-label="页面">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            aria-current={state.view === t.id ? 'page' : undefined}
            onClick={() => dispatch({ type: 'view', view: t.id })}
            className={cn(TAB, state.view === t.id ? 'bg-t-soft text-t' : 'text-ink-2 hover:bg-line-2')}
          >
            {t.label}
            {!!t.count && <span className="ml-1.5 rounded-full bg-t-btn px-1.5 text-[12px] text-white">{t.count}</span>}
          </button>
        ))}
        <a href="/market" target="_blank" rel="noopener" className={LINK}>
          市集总览 ↗
        </a>
        <a href="/admin" target="_blank" rel="noopener" className={LINK}>
          管理台 ↗
        </a>
      </nav>

      {me.role !== 'local' && (
        <span className="rounded-full bg-line-2 px-3 py-1 text-[13px] text-ink-2">
          {me.name} · {me.role === 'admin' ? '运营方' : '摊主'}
        </span>
      )}

      <div className="ml-auto flex items-center gap-2">
        <ThemeToggle />
        <span
          className={cn(
            'inline-flex items-center gap-2 rounded-full px-3 py-1 text-[13px]',
            ai?.configured ? 'bg-ok-soft text-ok' : 'bg-warn-soft text-warn-ink',
          )}
        >
          <span className="size-2 rounded-full bg-current" aria-hidden />
          {status ? aiText : '检查云端模型…'}
        </span>
      </div>
    </header>
  );
}
