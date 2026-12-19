import type { ReactNode } from 'react';
import { ShieldCheck } from 'lucide-react';
import { imgUrl, shopPath } from '@/lib/format';
import { ThemeToggle } from '@/lib/theme';
import { cn } from '@/lib/utils';
import type { BlockProps } from '../types';

/** 店招：没有配图时是主题色渐变 + 遮阳棚波浪边；有配图时铺满图片并压一层暗角 */
export function HeroBlock({ shop }: BlockProps) {
  const hasArt = !!shop.banner;
  return (
    <header
      data-block="hero"
      className={cn('relative h-[268px] overflow-hidden bg-linear-to-br from-t-btn to-t-btn-2 text-white', !hasArt && 'hero-awning')}
    >
      {hasArt ? (
        <>
          <img src={imgUrl(shop.banner)} alt="" fetchPriority="high" className="absolute inset-0 size-full object-cover" />
          <div className="hero-shade absolute inset-0" aria-hidden />
          {shop.bannerAI && (
            <span className="absolute right-3 bottom-[34px] z-2 rounded-full bg-black/52 px-2 py-px text-[11px]">AI 示意图</span>
          )}
        </>
      ) : (
        <div className="hero-shade plain absolute inset-0" aria-hidden />
      )}

      <div className={cn('absolute inset-x-[18px] z-2 flex items-start justify-between gap-2', hasArt ? 'top-4' : 'top-[46px]')}>
        <a
          href="/market"
          className="max-w-[48%] min-w-0 truncate rounded-full bg-black/28 px-3 py-0.5 text-[12.5px] whitespace-nowrap no-underline backdrop-blur-xs"
        >
          {shop.marketName || '黎黄陂路 OPC 市集'}
        </a>
        <div className="flex flex-wrap items-center justify-end gap-1.5">
          {shop.verified && (
            <a
              href={`${shopPath(shop.id)}/trace`}
              className="inline-flex items-center gap-1 rounded-full bg-white/92 px-2.5 py-0.5 text-[12px] font-bold text-ok no-underline shadow-card dark:bg-card/92"
            >
              <ShieldCheck className="size-3.5" aria-hidden />
              已核对 · 看溯源
            </a>
          )}
          {shop.status !== 'online' && (
            <span className="rounded-full bg-white/92 px-2.5 py-0.5 text-[12px] font-semibold text-t-ink dark:bg-card/92">预览 · 未上线</span>
          )}
          {shop.sample && (
            <span className="rounded-full bg-white/92 px-2.5 py-0.5 text-[12px] font-semibold text-t-ink dark:bg-card/92">虚构样例店铺</span>
          )}
          <ThemeToggle onHero compact />
        </div>
      </div>

      <div className="absolute inset-x-5 bottom-9 z-2">
        {shop.category && (
          <span className="mb-1.5 inline-block rounded-full border border-white/40 bg-white/22 px-2.5 text-[12px]">{shop.category}</span>
        )}
        <h1 className="text-[32px] leading-[1.2] font-extrabold tracking-[.5px] [text-shadow:0_2px_12px_rgba(0,0,0,.22)]">{shop.shopName}</h1>
        {shop.owner && <p className="mt-1 text-sm opacity-95">摊主 · {shop.owner}</p>}
      </div>
    </header>
  );
}

/** 模块标题行：左边标题，右边一句补充说明 */
export function BlockHead({ id, title, note }: { id: string; title: string; note?: ReactNode }) {
  return (
    <div className="mb-2.5 flex items-baseline justify-between gap-2">
      <h2 id={id} className="text-[19px] font-extrabold">
        {title}
      </h2>
      {note && <span className="text-[13px] text-muted">{note}</span>}
    </div>
  );
}
