import { z } from 'zod';
import {
  AdminOverviewSchema,
  AskSchema,
  DemoSchema,
  MarketListSchema,
  MarketSchema,
  MeSchema,
  OwnerSchema,
  OwnerShopSchema,
  ReservationSchema,
  ShopSchema,
  StampCardSchema,
  StatusSchema,
  TraceSchema,
  type OwnerShop,
  type ThemeOverride,
} from './schemas';

/* 前后端分离：同源部署时留空；把 window.SANTOU_API_BASE 指向后端地址即可跨源调接口（与旧版一致）。 */
export const apiBase = () =>
  String((window as unknown as { SANTOU_API_BASE?: string }).SANTOU_API_BASE || '').replace(/\/+$/, '');

export class ApiError extends Error {
  status: number;
  data: Record<string, unknown>;
  constructor(message: string, status: number, data: Record<string, unknown>) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.data = data;
  }
}

/** GET 不带 body；带 body 即 POST，并按约定带上 X-Santou 头 */
export async function api<T = unknown>(path: string, body?: unknown): Promise<T> {
  const cross = !!apiBase();
  const init: RequestInit =
    body === undefined
      ? { headers: {}, credentials: cross ? 'include' : 'same-origin' }
      : {
          method: 'POST',
          credentials: cross ? 'include' : 'same-origin',
          headers: { 'Content-Type': 'application/json', 'X-Santou': '1' },
          body: JSON.stringify(body),
        };
  let res: Response;
  try {
    res = await fetch(apiBase() + path, init);
  } catch {
    throw new ApiError('网络不太好，请稍后再试', 0, {});
  }
  let data: Record<string, unknown> = {};
  try {
    data = (await res.json()) as Record<string, unknown>;
  } catch {
    /* 非 JSON 响应（极少见）按空对象处理 */
  }
  if (!res.ok) throw new ApiError(String(data.error || `请求失败 ${res.status}`), res.status, data);
  return data as T;
}

/** 响应先过 schema；形状对不上时保留原始数据并告警，不让页面崩 */
export function parse<T extends z.ZodTypeAny>(schema: T) {
  return (data: unknown): z.infer<T> => {
    const r = schema.safeParse(data);
    if (!r.success) {
      console.warn('[三句开店] 接口返回与约定不符：', r.error.issues.slice(0, 6));
      return data as z.infer<T>;
    }
    return r.data;
  };
}

const MineSchema = z.object({ shops: z.array(OwnerShopSchema).default([]) }).passthrough();
const OwnersSchema = z.object({ owners: z.array(OwnerSchema).default([]) }).passthrough();
const MarketsSchema = z.object({ markets: z.array(MarketSchema).default([]) }).passthrough();
const ReservationResultSchema = z.object({ reservation: ReservationSchema }).passthrough();
const InviteSchema = z.object({ id: z.string(), name: z.string(), phone: z.string(), password: z.string() }).passthrough();

export interface SavePayload {
  shopName: string;
  owner: string;
  category: string;
  stallNo: string;
  intro: string;
  payment: string[];
  hours: { days: number[] | null; start: string; end: string }[];
  products: {
    name: string;
    price: number | null;
    unit: string;
    priceNote: string;
    deal: string;
    desc: string;
    image: string | null;
    imageAI: boolean;
  }[];
  notes: string[];
  faq: { q: string; a: string; by?: string }[];
}

export type ReservationAction = 'confirm' | 'done' | 'cancel';

export const client = {
  /* 公共 */
  status: () => api('/api/status').then(parse(StatusSchema)),
  market: () => api('/api/market').then(parse(MarketListSchema)),
  shop: (id: string, preview = false) => api(`/api/shop/${id}${preview ? '?preview=1' : ''}`).then(parse(ShopSchema)),
  trace: (id: string) => api(`/api/shop/${id}/trace`).then(parse(TraceSchema)),

  /* 账号 */
  me: () => api('/api/auth/me').then(parse(MeSchema)),
  login: (phone: string, password: string) => api<{ role: string; name: string }>('/api/auth/login', { phone, password }),
  logout: () => api<{ ok: boolean }>('/api/auth/logout', {}),

  /* 摊主 */
  mine: () => api('/api/mine').then(parse(MineSchema)),
  demo: () => api('/api/demo').then(parse(DemoSchema)),
  shopOwner: (id: string) => api(`/api/shop/${id}?preview=1`).then(parse(OwnerShopSchema)),
  draft: (sentences: string[], startedAt: number | null, useAI: boolean) =>
    api('/api/draft', { sentences, startedAt, useAI }).then(parse(OwnerShopSchema)),
  importFiles: (files: { name: string; data: string }[], startedAt: number | null, useAI: boolean) =>
    api('/api/import', { files, useAI, startedAt }).then(parse(OwnerShopSchema)),
  save: (id: string, payload: SavePayload) => api(`/api/shop/${id}/save`, payload).then(parse(OwnerShopSchema)),
  art: (id: string, targets?: number[], banner = true) =>
    api(`/api/shop/${id}/art`, targets ? { targets, banner } : { banner }).then(parse(OwnerShopSchema)),
  photo: (id: string, index: number, dataUrl: string) => api(`/api/shop/${id}/photo`, { index, dataUrl }).then(parse(OwnerShopSchema)),
  publish: (id: string) => api(`/api/shop/${id}/publish`, { confirm: true }).then(parse(OwnerShopSchema)),
  offline: (id: string) => api(`/api/shop/${id}/offline`, {}).then(parse(OwnerShopSchema)),
  remove: (id: string) => api<{ ok: boolean }>(`/api/shop/${id}/delete`, {}),
  addFaq: (id: string, q: string, a: string) => api(`/api/shop/${id}/faq`, { q, a }).then(parse(OwnerShopSchema)),
  saveLayout: (id: string, layout: { type: string; text?: string }[], themeOverride: ThemeOverride) =>
    api(`/api/shop/${id}/layout`, { layout, themeOverride }).then(parse(OwnerShopSchema)),
  saveKnowledge: (id: string, knowledge: { q: string; a: string }[]) =>
    api(`/api/shop/${id}/knowledge`, { knowledge }).then(parse(OwnerShopSchema)),
  manageReservation: (id: string, rid: string, action: ReservationAction) =>
    api(`/api/shop/${id}/reservemanage`, { rid, action }).then(parse(ReservationResultSchema)),
  stampConfirm: (id: string, code: string) => api(`/api/shop/${id}/stampconfirm`, { code }).then(parse(StampCardSchema)),

  /* 顾客 */
  ask: (id: string, q: string) => api(`/api/shop/${id}/ask`, { q }).then(parse(AskSchema)),
  view: (id: string) => api<{ ok: boolean }>(`/api/shop/${id}/view`, {}).catch(() => undefined),
  reserve: (id: string, body: { product: string; qty: number; pickup: string; contact: string }) =>
    api<{ id: string; status: string }>(`/api/shop/${id}/reserve`, body),
  stamp: (id: string, code: string) => api(`/api/shop/${id}/stamp`, { code }).then(parse(StampCardSchema)),
  subscribe: (id: string, contact: string) => api<{ subscribers: number }>(`/api/shop/${id}/subscribe`, { contact }),

  /* 运营方 */
  adminOverview: () => api('/api/admin/overview').then(parse(AdminOverviewSchema)),
  adminOwners: () => api('/api/admin/owners').then(parse(OwnersSchema)),
  adminMarkets: () => api('/api/admin/markets').then(parse(MarketsSchema)),
  inviteOwner: (name: string, phone: string, marketId?: string) =>
    api('/api/admin/owners', { name, phone, marketId }).then(parse(InviteSchema)),
  removeOwner: (id: string) => api<{ ok: boolean }>(`/api/admin/owners/${id}`, {}),
  addMarket: (name: string, place: string) => api<{ id: string }>('/api/admin/markets', { name, place }),
  saveMarket: (id: string, patch: { name?: string; modules?: { booking: boolean; stamp: boolean }; themeDefault?: string }) =>
    api(`/api/admin/market/${id}`, patch).then(parse(MarketSchema)),
  adminShopAction: (id: string, action: 'approve' | 'offline') => api(`/api/admin/shop/${id}/${action}`, {}).then(parse(OwnerShopSchema)),
};

export function isOwnerShop(shop: unknown): shop is OwnerShop {
  return !!shop && typeof shop === 'object' && 'blocks' in (shop as Record<string, unknown>);
}
