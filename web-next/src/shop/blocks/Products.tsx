import { imgUrl, num } from '@/lib/format';
import { cn } from '@/lib/utils';
import type { Product } from '@/lib/schemas';
import type { BlockProps } from '../types';
import { BlockHead } from './Hero';

export function Price({ product: p, big = false }: { product: Product; big?: boolean }) {
  if (p.price == null) return <span className={cn('font-extrabold text-t', big ? 'text-[22px]' : 'text-[18px]')}>价格面议</span>;
  return (
    <span className={cn('font-extrabold tabular-nums text-t', big ? 'text-[22px]' : 'text-[18px]')}>
      ¥{num(p.price)}
      {p.unit && <small className="ml-px text-[.72em] font-semibold text-muted">/{p.unit}</small>}
      {p.priceNote && <small className="ml-px text-[.72em] font-semibold text-muted">{p.priceNote}</small>}
    </span>
  );
}

export function ProductCard({ product: p, wide = false }: { product: Product; wide?: boolean }) {
  return (
    <article
      className={cn(
        'flex flex-col overflow-hidden rounded-[18px] border border-line-2 bg-card shadow-card',
        wide && 'col-span-2 flex-row',
      )}
    >
      <div
        className={cn(
          'relative grid aspect-square place-items-center overflow-hidden bg-linear-to-br from-t-soft to-card',
          wide && 'w-[46%] shrink-0',
        )}
      >
        {p.image ? (
          <>
            <img
              src={imgUrl(p.image)}
              alt={p.name + (p.imageAI ? '（AI 示意图）' : '')}
              loading="lazy"
              className="size-full object-cover"
            />
            {p.imageAI && (
              <span className="absolute bottom-2 left-2 rounded-full bg-black/52 px-2 py-px text-[11px] text-white">AI 示意图</span>
            )}
          </>
        ) : (
          <span className="text-[58px] drop-shadow-[0_6px_10px_rgba(0,0,0,.12)]" aria-hidden>
            {p.emoji || '🛍️'}
          </span>
        )}
      </div>
      <div className={cn('flex min-w-0 flex-col gap-[3px] px-3 pt-2.5 pb-3', wide && 'justify-center p-3.5')}>
        <h3 className={cn('text-[15.5px] leading-[1.35] font-bold', wide && 'text-lg')}>{p.name}</h3>
        <Price product={p} big={wide} />
        {p.deal && (
          <span className="self-start rounded-[6px] border border-dashed border-t bg-t-soft px-2 text-[12px] font-bold text-t-deep">
            {p.deal}
          </span>
        )}
        {p.desc && <p className="line-clamp-3 text-[12.5px] leading-[1.5] text-muted">{p.desc}</p>}
      </div>
    </article>
  );
}

/** 在售商品：两列卡片；件数是奇数时第一件横跨两列 */
export function ProductsBlock({ shop }: BlockProps) {
  const prods = shop.products;
  const anyAI = prods.some((p) => p.imageAI);
  return (
    <section data-block="products" className="mx-3.5 mt-[18px]" aria-labelledby="goods-title">
      <BlockHead id="goods-title" title="在售" note={`${prods.length} 件`} />
      {prods.length ? (
        <div className="grid grid-cols-2 gap-3">
          {prods.map((p, i) => (
            <ProductCard key={i} product={p} wide={prods.length % 2 === 1 && i === 0} />
          ))}
        </div>
      ) : (
        <p className="text-sm text-muted">摊主还没摆上商品。</p>
      )}
      {anyAI && <p className="mt-2.5 text-[12px] text-muted">标着「AI 示意图」的是 AI 画的示意插画，以摊位实物为准。</p>}
    </section>
  );
}
