import type { LayoutItem, Shop } from '@/lib/schemas';

/* 店铺页的模块目录：页面 = 一份店铺 JSON + 一份版面清单（layout）。
   顾客店铺页、开店台的手机预览、装修面板用的是同一套渲染器，所以三处永远不会长得不一样。 */

export type BlockType = 'hero' | 'facts' | 'products' | 'ask' | 'share' | 'said' | 'text' | 'booking' | 'stamp';

export const BLOCK_ORDER: BlockType[] = ['hero', 'facts', 'products', 'ask', 'share', 'said', 'text', 'booking', 'stamp'];

export const BLOCK_LABEL: Record<BlockType, string> = {
  hero: '店招',
  facts: '介绍与出摊信息',
  products: '在售商品',
  ask: '问问店铺',
  share: '扫码分享',
  said: '摊主原话',
  text: '自定义文字',
  booking: '留货预订',
  stamp: '熟客集章',
};

export const DEFAULT_LAYOUT: BlockType[] = ['hero', 'facts', 'products', 'ask', 'share', 'said'];

export interface BlockProps {
  shop: Shop;
  item: LayoutItem;
}

export function isBlockType(t: string): t is BlockType {
  return (BLOCK_ORDER as string[]).includes(t);
}

/** 实际要渲染的模块：按 layout 的顺序；市集关掉的留货/集章不出现；没写内容的自定义文字不占位 */
export function resolveLayout(shop: Shop): LayoutItem[] {
  const base: LayoutItem[] = shop.layout?.length ? shop.layout : DEFAULT_LAYOUT.map((type) => ({ type }));
  const seen = new Set<string>();
  const out: LayoutItem[] = [];
  for (const b of base) {
    if (!isBlockType(b.type) || seen.has(b.type)) continue;
    if (b.type === 'booking' && shop.modules?.booking === false) continue;
    if (b.type === 'stamp' && shop.modules?.stamp === false) continue;
    if (b.type === 'text' && !(b.text || '').trim()) continue;
    seen.add(b.type);
    out.push(b);
  }
  return out;
}

/** 装修里选定的色板优先于类别默认色板 */
export function shopPalette(shop: Shop): string {
  return shop.themeOverride?.palette || shop.theme || 'slate';
}
