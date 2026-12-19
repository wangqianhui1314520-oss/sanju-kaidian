import type { SavePayload } from '@/lib/api';
import type { OwnerShop, Product } from '@/lib/schemas';

/* 开店台里把草稿变成接口要的形状、读文件、压缩图片等纯函数 */

export const SAMPLE_NAMES: Record<string, string> = {
  'laozhou-tanghua': '老周糖画',
  'zhuanjiao-coffee': '转角手冲',
  'xiaoman-hanxiu': '小满汉绣',
  'afang-duorou': '阿芳多肉',
  'laojie-postcard': '老街明信片',
};

const ALL_DAYS = [1, 2, 3, 4, 5, 6, 7];

/** 草稿 → /api/shop/{id}/save 的请求体（字段与后端 apply_edit 一一对应） */
export function toSavePayload(d: OwnerShop): SavePayload {
  return {
    shopName: d.shopName,
    owner: d.owner,
    category: d.category,
    stallNo: d.stallNo,
    intro: d.intro,
    payment: d.payment,
    hours: d.hours.map((h) => {
      const days = h.days?.length ? [...h.days].sort() : null;
      return { days: days && days.length === 7 ? null : days, start: h.start, end: h.end };
    }),
    products: d.products.map((p) => ({
      name: p.name,
      price: p.price,
      unit: p.unit,
      priceNote: p.priceNote,
      deal: p.deal,
      desc: p.desc,
      image: p.image ?? null,
      imageAI: !!p.imageAI,
    })),
    notes: d.notes,
    faq: d.faq.map((f) => ({ q: f.q, a: f.a, by: f.by })),
  };
}

/** 这一行在「已填名字的商品」里排第几（后端只保存有名字的商品）；没填名字返回 -1 */
export function namedIndex(products: Product[], row: number): number {
  if (!products[row]?.name.trim()) return -1;
  let n = 0;
  for (let i = 0; i < row; i++) if (products[i].name.trim()) n++;
  return n;
}

/** 还没填全的地方，实时提醒（不是红线，只是别漏） */
export function liveWarnings(d: OwnerShop): string[] {
  const w: string[] = [];
  for (const p of d.products) if (p.name.trim() && p.price == null) w.push(`「${p.name}」还没价格，在下面填上`);
  if (!d.products.some((p) => p.name.trim())) w.push('还没有商品。第二句可以说：“糖画15元一个，龙须酥10元一盒”');
  if (!d.hours.length) w.push('还不知道何时出摊，在下面加一段时间');
  return w;
}

/**
 * 手机预览用的店铺：文字类字段用草稿里正在编辑的值（没保存也能立刻看到），
 * 派生字段（营业状态、出摊时间文字、摊位、主题、分享链接等）用后端最近一次返回的。
 */
export function previewShop(draft: OwnerShop, server: OwnerShop | null): OwnerShop {
  if (!server) return draft;
  const emoji = new Map(server.products.map((p) => [p.name, p.emoji]));
  return {
    ...server,
    shopName: draft.shopName,
    owner: draft.owner,
    category: draft.category,
    stallNo: draft.stallNo,
    intro: draft.intro,
    payment: draft.payment,
    hours: draft.hours,
    notes: draft.notes,
    faq: draft.faq,
    products: draft.products.map((p) => ({ ...p, emoji: emoji.get(p.name) ?? p.emoji ?? '🛍️' })),
  };
}

export function readAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => {
      const s = String(fr.result || '');
      resolve(s.includes(',') ? s.slice(s.indexOf(',') + 1) : s);
    };
    fr.onerror = () => reject(new Error('读不了这个文件：' + file.name));
    fr.readAsDataURL(file);
  });
}

/** 实拍照片先缩到最长边 1000 像素再上传（后端限制 6MB） */
export function downscale(file: File, max: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * k);
      c.height = Math.round(img.height * k);
      c.getContext('2d')?.drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(img.src);
      resolve(c.toDataURL('image/jpeg', 0.85));
    };
    img.onerror = () => reject(new Error('这张图片打不开'));
    img.src = URL.createObjectURL(file);
  });
}

export { ALL_DAYS };
