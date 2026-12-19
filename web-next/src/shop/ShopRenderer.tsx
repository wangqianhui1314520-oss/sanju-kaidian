import type { ComponentType } from 'react';
import type { Shop } from '@/lib/schemas';
import { cn } from '@/lib/utils';
import { AskBlock } from './blocks/Ask';
import { BookingBlock } from './blocks/Booking';
import { FactsBlock } from './blocks/Facts';
import { HeroBlock } from './blocks/Hero';
import { ProductsBlock } from './blocks/Products';
import { SaidBlock, ShareBlock, TextBlock } from './blocks/Share';
import { StampBlock } from './blocks/Stamp';
import { resolveLayout, shopPalette, type BlockProps, type BlockType } from './types';

/** 模块目录：版面清单里写什么类型，就渲染哪个组件。新增模块只改这一处 */
const REGISTRY: Record<BlockType, ComponentType<BlockProps>> = {
  hero: HeroBlock,
  facts: FactsBlock,
  products: ProductsBlock,
  ask: AskBlock,
  share: ShareBlock,
  said: SaidBlock,
  text: TextBlock,
  booking: BookingBlock,
  stamp: StampBlock,
};

export interface ShopRendererProps {
  shop: Shop;
  /** 嵌在手机外壳里（开店台预览）时不要外边距和圆角 */
  embedded?: boolean;
}

/** 一份店铺 JSON → 一家店。顾客店铺页、开店台预览、装修面板共用这一个渲染器。 */
export function ShopRenderer({ shop, embedded = false }: ShopRendererProps) {
  const layout = resolveLayout(shop);
  const font = shop.themeOverride?.font;
  const radius = shop.themeOverride?.radius;
  return (
    <div
      data-palette={shopPalette(shop)}
      data-font={font || undefined}
      data-radius={radius || undefined}
      className={cn(
        'mx-auto max-w-[460px] bg-[var(--shop-paper)] text-ink',
        embedded
          ? 'min-h-full pb-7'
          : 'min-h-dvh pb-7 min-[600px]:my-6 min-[600px]:min-h-0 min-[600px]:overflow-hidden min-[600px]:rounded-[28px] min-[600px]:shadow-[0_20px_60px_rgba(70,35,10,.18)]',
      )}
    >
      {layout.map((item) => {
        const Block = REGISTRY[item.type as BlockType];
        return <Block key={item.type} shop={shop} item={item} />;
      })}
      <footer className="mx-3.5 mt-7 flex flex-col gap-1.5 text-center text-[13px] text-muted">
        <a href="/market" className="font-bold text-t no-underline">
          逛逛市集里的其他小摊 →
        </a>
        <span>三句开店 · 摊主说三句话开的店</span>
      </footer>
    </div>
  );
}
