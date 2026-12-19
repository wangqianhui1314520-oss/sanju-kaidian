import type { OwnerShop } from './schemas';

/* 红线：商品描述不夸大。
   规则与后端 redline.py 的 ABSOLUTE 完全一致（只拦绝对化、夸大和功效用语），
   放在前端是为了「边打字边提示」；能不能上线仍以后端 publish 的复查为准。 */

export const ABSOLUTE =
  /最(?:好|佳|优|棒|强|大|低|高|便宜|实惠|划算|正宗|地道|好吃|好喝|新鲜|受欢迎|火|红|美|全|专业|先进|新|值得|靠谱|出名|有名|牛|具|顶)|第一(?![次步天周批口眼站期页章节号个位句])|唯一|首[个家选]|顶级|顶尖|极品|极致|绝对|完美|万能|无敌|史上|全网|全国|全球|全世界|全武汉|全市|全城|世界级|国家级|宇宙|王牌|冠军|百分之百|100\s*%|永久|永不|零风险|无副作用|根治|特效|神效|包治|药到病除|治疗|疗效|治愈|延年益寿|抗癌|防癌|降血[压糖脂]|减肥|瘦身|美白|祛斑|秒杀|必买|必吃|必喝|必入|必备|爆款|销量冠军|天下第一|独一无二|无与伦比|前所未有|闭眼入|吊打|碾压|好吃到哭|无可挑剔|天花板/g;

/** 文本里命中的夸大词（去重，按出现顺序） */
export function findHits(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(ABSOLUTE)) if (!out.includes(m[0])) out.push(m[0]);
  return out;
}

export type DraftLike = Pick<OwnerShop, 'shopName' | 'intro' | 'products' | 'notes' | 'faq'>;

export interface Hit {
  /** 字段路径，与后端 review() 的 field 一致：shopName / intro / products.N.name|desc|deal / notes.N / faq.N */
  field: string;
  label: string;
  /** name：名称类，只能去掉那个词；text：整句删掉含问题说法的小句（与后端 sanitize 一致） */
  kind: 'name' | 'text';
  words: string[];
  text: string;
}

/** 按后端 review() 的口径扫一遍草稿（名称、介绍、商品名/描述/优惠、须知、问答答案） */
export function reviewDraft(d: DraftLike): Hit[] {
  const hits: Hit[] = [];
  const add = (field: string, label: string, kind: Hit['kind'], text: string) => {
    const words = findHits(text);
    if (words.length) hits.push({ field, label, kind, words, text });
  };
  add('shopName', '店名', 'name', d.shopName);
  add('intro', '一句话介绍', 'text', d.intro);
  d.products.forEach((p, i) => {
    const name = p.name || `第 ${i + 1} 件商品`;
    add(`products.${i}.name`, `商品「${name}」的名称`, 'name', p.name);
    add(`products.${i}.desc`, `商品「${name}」的描述`, 'text', p.desc);
    add(`products.${i}.deal`, `商品「${name}」的优惠`, 'text', p.deal);
  });
  d.notes.forEach((n, i) => add(`notes.${i}`, '须知', 'text', n));
  d.faq.forEach((f, i) => add(`faq.${i}`, `问答「${f.q || '…'}」的回答`, 'text', f.a));
  return hits;
}

const PUNCT = '，,。；;！!？?、';
const CLAUSE = new RegExp(`[^${PUNCT}]+[${PUNCT}]*`, 'g');
const TRIM = new RegExp(`^[${PUNCT}\\s]+|[${PUNCT}\\s]+$`, 'g');

/** 删掉含问题说法的小句（保留其余小句），与后端 sanitize 的处理一致 */
export function stripClauses(text: string, words: string[]): string {
  const clauses = text.match(CLAUSE) ?? (text ? [text] : []);
  return clauses
    .filter((c) => !words.some((w) => c.includes(w)))
    .join('')
    .trim()
    .replace(TRIM, '');
}

/** 名称类字段：只把那个词去掉 */
export function stripWords(text: string, words: string[]): string {
  let out = text;
  for (const w of words) out = out.split(w).join('');
  return out.replace(/\s+/g, ' ').trim();
}

export function setField<T extends DraftLike>(d: T, field: string, value: string): T {
  let m = field.match(/^products\.(\d+)\.(name|desc|deal)$/);
  if (m) {
    const i = Number(m[1]);
    const key = m[2] as 'name' | 'desc' | 'deal';
    return { ...d, products: d.products.map((p, idx) => (idx === i ? { ...p, [key]: value } : p)) };
  }
  m = field.match(/^notes\.(\d+)$/);
  if (m) {
    const i = Number(m[1]);
    return { ...d, notes: d.notes.map((n, idx) => (idx === i ? value : n)) };
  }
  m = field.match(/^faq\.(\d+)$/);
  if (m) {
    const i = Number(m[1]);
    return { ...d, faq: d.faq.map((f, idx) => (idx === i ? { ...f, a: value } : f)) };
  }
  if (field === 'shopName' || field === 'intro') return { ...d, [field]: value } as T;
  return d;
}

/** 一键修：返回修好的草稿。名称类字段修完会变空（没法自动修）时返回 null，让摊主自己改写 */
export function fixHit<T extends DraftLike>(d: T, hit: Hit): T | null {
  const fixed = hit.kind === 'name' ? stripWords(hit.text, hit.words) : stripClauses(hit.text, hit.words);
  // 名称不能为空；描述、须知、回答这类选填字段，整句删掉后留空是可以的
  if (findHits(fixed).length || (hit.kind === 'name' && !fixed)) return null;
  return setField(d, hit.field, fixed);
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** 把文本按命中词切成片段，方便把问题词标红 */
export function splitByWords(text: string, words: string[]): { text: string; hit: boolean }[] {
  if (!words.length) return [{ text, hit: false }];
  const re = new RegExp(`(${words.map(escapeRe).join('|')})`, 'g');
  return text
    .split(re)
    .filter((p) => p !== '')
    .map((p) => ({ text: p, hit: words.includes(p) }));
}

/** 找原话出处：quote 是第几句里的片段；找不到就按两字片段重合度猜一个最像的 */
export function findSentence(quote: string, sentences: string[]): number {
  const q = quote.replace(/\s+/g, '');
  if (!q) return -1;
  const exact = sentences.findIndex((s) => s.replace(/\s+/g, '').includes(q));
  if (exact >= 0) return exact;
  const grams = new Set<string>();
  for (let i = 0; i < q.length - 1; i++) grams.add(q.slice(i, i + 2));
  let best = -1;
  let bestScore = 0;
  sentences.forEach((s, idx) => {
    const t = s.replace(/\s+/g, '');
    let score = 0;
    grams.forEach((g) => {
      if (t.includes(g)) score++;
    });
    if (score > bestScore) {
      bestScore = score;
      best = idx;
    }
  });
  return bestScore >= Math.max(2, grams.size * 0.4) ? best : -1;
}
