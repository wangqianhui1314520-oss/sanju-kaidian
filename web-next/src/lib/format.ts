import { apiBase } from './api';

/** 价格数字：最多两位小数，去掉多余的 0 */
export function num(v: number | null | undefined): string {
  return v == null ? '' : String(Math.round(v * 100) / 100);
}

export interface PriceLike {
  price: number | null;
  unit?: string;
  priceNote?: string;
}

/** 纯文本价格：¥15/个、¥20 起、价格面议 */
export function priceText(p: PriceLike): string {
  if (p.price == null) return '价格面议';
  return `¥${num(p.price)}${p.unit ? '/' + p.unit : ''}${p.priceNote || ''}`;
}

/** 00:00 形式的计时 */
export function clock(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m < 10 ? '0' : ''}${m}:${r < 10 ? '0' : ''}${r}`;
}

export function fmtSec(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return m ? `${m} 分 ${r < 10 ? '0' : ''}${r} 秒` : `${r} 秒`;
}

/** 后端给的时间：毫秒数或 'YYYY-MM-DDTHH:MM:SS'（北京时间） */
export function fmtWhen(v: string | number | null | undefined): string {
  if (!v) return '';
  const d = new Date(typeof v === 'number' ? v : String(v).replace(' ', 'T'));
  if (Number.isNaN(d.getTime())) return String(v);
  const p = (n: number) => (n < 10 ? '0' : '') + n;
  return `${d.getMonth() + 1}月${d.getDate()}日 ${p(d.getHours())}:${p(d.getMinutes())}`;
}

export function imgUrl(name: string | null | undefined): string {
  return name ? `${apiBase()}/img/${encodeURIComponent(name)}` : '';
}

export function shopPath(id: string, preview = false): string {
  return `/s/${id}${preview ? '?preview=1' : ''}`;
}

export const STATUS_LABEL: Record<string, string> = { online: '在线', draft: '草稿', offline: '已下线' };
export const RESERVATION_LABEL: Record<string, string> = { pending: '待确认', confirmed: '已确认', done: '已完成', cancelled: '已取消' };
