import { z } from 'zod';

/* 接口契约（对应 docs/API.md）。所有响应先过一遍 schema：
   - 字段齐全、类型正确 → 用解析后的数据（缺省值也补上了）；
   - 后端改了形状 → 不崩，保留原始数据并在控制台告警，留给联调时发现。 */

/** 字符串字段：缺失或 null 都当空串 */
const s = () => z.string().nullish().transform((v) => v ?? '');
const nullableStr = () => z.string().nullable().default(null);

export const ProductSchema = z
  .object({
    name: s(),
    price: z.number().nullable().default(null),
    unit: s(),
    priceNote: s(),
    deal: s(),
    desc: s(),
    emoji: z.string().optional(),
    image: nullableStr(),
    imageAI: z.boolean().default(false),
    quote: s(),
  })
  .passthrough();
export type Product = z.infer<typeof ProductSchema>;

export const HoursSchema = z
  .object({ days: z.array(z.number()).nullable().default(null), start: s(), end: s() })
  .passthrough();
export type Hours = z.infer<typeof HoursSchema>;

export const FaqSchema = z.object({ q: s(), a: s(), by: z.string().optional() }).passthrough();
export type Faq = z.infer<typeof FaqSchema>;

export const LayoutItemSchema = z
  .object({ type: z.string(), text: z.string().optional(), off: z.boolean().optional() })
  .passthrough();
export type LayoutItem = z.infer<typeof LayoutItemSchema>;

export const ThemeOverrideSchema = z
  .object({ palette: z.string().optional(), font: z.string().optional(), radius: z.string().optional() })
  .passthrough()
  .default({});
export type ThemeOverride = z.infer<typeof ThemeOverrideSchema>;

export const IssueSchema = z.object({ level: z.string(), field: z.string().optional(), text: s() }).passthrough();
export type Issue = z.infer<typeof IssueSchema>;

export const SourceSchema = z
  .object({
    source: z.string().default('rule'),
    model: nullableStr(),
    aiError: nullableStr(),
    ms: z.number().default(0),
    import: z.boolean().optional(),
    files: z.array(z.object({ name: s(), chars: z.number().optional(), note: s() })).optional(),
    skipped: z.array(z.object({ name: s(), error: nullableStr() })).optional(),
  })
  .passthrough()
  .default({});
export type Source = z.infer<typeof SourceSchema>;

export const VerifiedSchema = z
  .object({ at: s(), by: s(), source: z.string().optional() })
  .passthrough()
  .nullable()
  .default(null);

export const TimingSchema = z
  .object({ seconds: z.number(), startedAt: z.number().optional(), publishedAt: z.number().optional() })
  .passthrough()
  .nullable()
  .default(null);

export const OpenStatusSchema = z
  .object({ open: z.boolean().nullable(), text: s() })
  .passthrough()
  .default({ open: null, text: '' });

export const ReservationSchema = z
  .object({
    id: z.string(),
    product: s(),
    qty: z.number().default(1),
    pickup: s(),
    contact: s(),
    status: z.string(),
    createdAt: z.string().optional(),
  })
  .passthrough();
export type Reservation = z.infer<typeof ReservationSchema>;

export const ClusterSchema = z
  .object({
    topic: z.string().default('other'),
    label: s(),
    count: z.number().default(0),
    examples: z.array(z.string()).default([]),
  })
  .passthrough();
export type Cluster = z.infer<typeof ClusterSchema>;

/** 顾客看到的店铺（/api/shop/{id}） */
export const ShopSchema = z
  .object({
    id: z.string(),
    shopName: s(),
    owner: s(),
    category: s(),
    theme: z.string().default('slate'),
    intro: s(),
    stall: s(),
    hours: z.array(HoursSchema).default([]),
    hoursText: s(),
    payment: z.array(z.string()).default([]),
    notes: z.array(z.string()).default([]),
    products: z.array(ProductSchema).default([]),
    faq: z.array(FaqSchema).default([]),
    banner: nullableStr(),
    bannerAI: z.boolean().default(false),
    sample: z.boolean().default(false),
    status: z.string().default('draft'),
    open: OpenStatusSchema,
    sentences: z.array(z.string()).default([]),
    timing: TimingSchema,
    publishedAt: z.number().nullable().default(null),
    shareUrl: s(),
    layout: z.array(LayoutItemSchema).default([]),
    themeOverride: ThemeOverrideSchema,
    verified: VerifiedSchema,
    marketName: s(),
    modules: z
      .object({ booking: z.boolean().optional(), stamp: z.boolean().optional() })
      .passthrough()
      .default({}),
    subscribers: z.number().default(0),
    stampReward: z.number().default(6),
    aiInfo: z
      .object({ source: z.string().default('rule'), text: nullableStr(), image: nullableStr() })
      .passthrough()
      .default({}),
  })
  .passthrough();
export type Shop = z.infer<typeof ShopSchema>;

/** 摊主/运营方看到的店铺（带红线、溯源、经营数据） */
export const OwnerShopSchema = ShopSchema.extend({
  shopNameSuggested: z.boolean().default(false),
  stallNo: s(),
  issues: z.array(IssueSchema).default([]),
  blocks: z.array(IssueSchema).default([]),
  source: SourceSchema,
  createdAt: z.number().nullable().default(null),
  startedAt: z.number().nullable().default(null),
  stats: z
    .object({ views: z.number().default(0), questions: z.number().default(0), unknown: z.number().default(0) })
    .passthrough()
    .default({}),
  unanswered: z.array(z.object({ q: s(), at: z.unknown().optional() }).passthrough()).default([]),
  recent: z
    .array(
      z
        .object({ q: s(), a: s(), known: z.boolean().default(false), source: z.string().nullable().optional(), at: z.unknown().optional() })
        .passthrough(),
    )
    .default([]),
  knowledge: z.array(z.object({ q: s(), a: s(), by: z.string().optional() }).passthrough()).default([]),
  marketId: z.string().nullable().default(null),
  ownerId: z.string().nullable().default(null),
  reservations: z.array(ReservationSchema).default([]),
  insight: z.array(ClusterSchema).default([]),
  art: z
    .object({
      generated: z.number().default(0),
      failed: z.array(z.object({ slot: z.union([z.number(), z.string()]), error: nullableStr() })).default([]),
      model: nullableStr(),
      ms: z.number().default(0),
    })
    .passthrough()
    .optional(),
  import: z
    .object({
      files: z.array(z.object({ name: s(), chars: z.number().optional(), note: s() })).default([]),
      skipped: z.array(z.object({ name: s(), error: nullableStr() })).default([]),
    })
    .passthrough()
    .optional(),
});
export type OwnerShop = z.infer<typeof OwnerShopSchema>;

export const StatusSchema = z
  .object({
    ai: z
      .object({
        configured: z.boolean().default(false),
        disabled: z.boolean().default(false),
        model: nullableStr(),
        imageModel: nullableStr(),
      })
      .passthrough(),
    shareBase: s(),
    lan: z.boolean().default(false),
    owner: z.boolean().default(false),
    role: z.string().default('guest'),
    market: s(),
    version: s(),
    categories: z.array(z.string()).default([]),
    payments: z.array(z.string()).default([]),
    now: z.number().optional(),
  })
  .passthrough();
export type Status = z.infer<typeof StatusSchema>;

export const MeSchema = z
  .object({ role: z.string().default('guest'), name: s(), userId: z.string().nullable().default(null) })
  .passthrough();
export type Me = z.infer<typeof MeSchema>;

export const DemoSchema = z
  .object({
    demo: z.object({ sentences: z.array(z.string()).default([]) }).passthrough(),
    samples: z.array(z.object({ id: z.string(), sentences: z.array(z.string()).default([]) }).passthrough()).default([]),
  })
  .passthrough();
export type Demo = z.infer<typeof DemoSchema>;

export const MarketCardSchema = z
  .object({
    id: z.string(),
    shopName: s(),
    owner: s(),
    category: s(),
    theme: z.string().default('slate'),
    intro: s(),
    banner: nullableStr(),
    open: OpenStatusSchema,
    sample: z.boolean().default(false),
    hoursText: s(),
    top: z
      .array(
        z
          .object({ name: s(), price: z.number().nullable().default(null), unit: s(), emoji: z.string().optional(), priceNote: s() })
          .passthrough(),
      )
      .default([]),
    priceRange: z.array(z.number()).nullable().default(null),
    count: z.number().default(0),
  })
  .passthrough();
export type MarketCard = z.infer<typeof MarketCardSchema>;

export const MarketSchema = z
  .object({
    id: z.string(),
    name: s(),
    place: s(),
    modules: z.object({ booking: z.boolean().default(true), stamp: z.boolean().default(true) }).passthrough().default({ booking: true, stamp: true }),
    themeDefault: s(),
  })
  .passthrough();
export type Market = z.infer<typeof MarketSchema>;

export const MarketListSchema = z.object({ market: s(), shops: z.array(MarketCardSchema).default([]), shareUrl: s() }).passthrough();

export const OwnerSchema = z
  .object({ id: z.string(), name: s(), phone: s(), marketId: z.string().nullable().default(null), createdAt: z.string().optional() })
  .passthrough();

export const AdminOverviewSchema = z
  .object({
    markets: z.array(MarketSchema).default([]),
    owners: z.array(OwnerSchema).default([]),
    shops: z
      .object({ total: z.number().default(0), online: z.number().default(0), draft: z.number().default(0), offline: z.number().default(0) })
      .passthrough(),
    views: z.number().default(0),
    questions: z.number().default(0),
    unansweredClusters: z.array(ClusterSchema).default([]),
    shopList: z
      .array(
        z
          .object({
            id: z.string(),
            shopName: s(),
            owner: s(),
            ownerId: z.string().nullable().optional(),
            status: z.string(),
            sample: z.boolean().default(false),
            verified: z.boolean().default(false),
            marketId: z.string().nullable().optional(),
            views: z.number().default(0),
          })
          .passthrough(),
      )
      .default([]),
  })
  .passthrough();
export type AdminOverview = z.infer<typeof AdminOverviewSchema>;

export const TraceSchema = z
  .object({
    id: z.string(),
    shopName: s(),
    owner: s(),
    sentences: z.array(z.string()).default([]),
    verified: VerifiedSchema,
    source: SourceSchema,
    artModel: nullableStr(),
    redlineLog: z
      .object({ issues: z.array(IssueSchema).default([]), blocks: z.array(IssueSchema).default([]) })
      .passthrough()
      .default({}),
    products: z
      .array(z.object({ name: s(), price: z.number().nullable().default(null), quote: s() }).passthrough())
      .default([]),
    models: z
      .object({ configured: z.boolean().default(false), chat: nullableStr(), image: nullableStr() })
      .passthrough()
      .default({}),
  })
  .passthrough();
export type Trace = z.infer<typeof TraceSchema>;

export const AskSchema = z
  .object({
    answer: s(),
    known: z.boolean().default(false),
    source: z.string().nullable().default(null),
    model: nullableStr(),
    ms: z.number().default(0),
    checked: z.unknown().optional(),
  })
  .passthrough();
export type AskResult = z.infer<typeof AskSchema>;

export const StampCardSchema = z.object({ code: s(), count: z.number().default(0), reward: z.number().default(6) }).passthrough();
