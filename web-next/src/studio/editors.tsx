import { useEffect, useRef, useState, type InputHTMLAttributes } from 'react';
import { useQuery } from '@tanstack/react-query';
import { client } from '@/lib/api';
import { imgUrl } from '@/lib/format';
import { findSentence } from '@/lib/redline';
import type { Hours, Product } from '@/lib/schemas';
import { cn, DAYS } from '@/lib/utils';
import { Button, LinkButton, buttonCls } from '@/components/ui/button';
import { Field, Input, Select, Textarea, ToggleChip } from '@/components/ui/input';
import { ALL_DAYS } from './helpers';
import { useDraft, useStudio } from './state';

const LABEL = 'text-[13px] font-bold tracking-wide text-muted';
const HIT = 'border-bad ring-2 ring-bad-soft';

/**
 * 价格输入：受控组件直接存数字会把「15.」吞掉（没法接着敲 5），
 * 所以这里自己留一份文字，只有数字真的变了才跟外部对齐。
 */
export function NumberInput({
  value,
  onChange,
  ...props
}: { value: number | null; onChange: (v: number | null) => void } & Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'>) {
  const [text, setText] = useState(value == null ? '' : String(value));
  useEffect(() => {
    const ext = value == null ? '' : String(value);
    setText((t) => ((t === '' && value == null) || (t !== '' && Number(t) === value) ? t : ext));
  }, [value]);
  return (
    <Input
      {...props}
      inputMode="decimal"
      value={text}
      onChange={(e) => {
        const t = e.target.value;
        setText(t);
        const n = Number(t.trim());
        onChange(t.trim() === '' || !Number.isFinite(n) ? null : n);
      }}
    />
  );
}

/** 出摊时间：星期多选 + 起止时间 */
export function HoursEditor() {
  const { draft, update } = useDraft();
  if (!draft) return null;
  const setSeg = (i: number, patch: Partial<Hours>) =>
    update((d) => ({ ...d, hours: d.hours.map((h, k) => (k === i ? { ...h, ...patch } : h)) }));
  const toggleDay = (i: number, n: number) => {
    const set = new Set(draft.hours[i].days ?? ALL_DAYS);
    if (set.has(n)) set.delete(n);
    else set.add(n);
    const arr = [...set].sort();
    setSeg(i, { days: arr.length === 7 ? null : arr });
  };
  return (
    <div className="grid gap-1.5">
      <span className={LABEL}>出摊时间</span>
      {draft.hours.map((h, i) => (
        <div key={i} className="flex flex-wrap items-center gap-2 rounded-xl bg-line-2 px-2.5 py-2">
          <div className="flex gap-0.5" role="group" aria-label="星期">
            {ALL_DAYS.map((n) => (
              <ToggleChip
                key={n}
                on={(h.days ?? ALL_DAYS).includes(n)}
                aria-label={`周${DAYS[n - 1]}`}
                className="size-8 px-0"
                onClick={() => toggleDay(i, n)}
              >
                {DAYS[n - 1]}
              </ToggleChip>
            ))}
          </div>
          <Input type="time" value={h.start} aria-label="开始时间" onChange={(e) => setSeg(i, { start: e.target.value })} className="w-[140px]" />
          <span className="text-muted">到</span>
          <Input type="time" value={h.end} aria-label="结束时间" onChange={(e) => setSeg(i, { end: e.target.value })} className="w-[140px]" />
          <LinkButton danger onClick={() => update((d) => ({ ...d, hours: d.hours.filter((_, k) => k !== i) }))}>
            删除
          </LinkButton>
        </div>
      ))}
      <LinkButton
        className="justify-self-start"
        onClick={() => update((d) => ({ ...d, hours: [...d.hours, { days: null, start: '10:00', end: '18:00' }] }))}
      >
        + 加一段时间
      </LinkButton>
    </div>
  );
}

const EMPTY_PRODUCT: Product = {
  name: '',
  price: null,
  unit: '',
  priceNote: '',
  deal: '',
  desc: '',
  emoji: '🛍️',
  image: null,
  imageAI: false,
  quote: '',
};

/** 商品：每件下面是它对应的原话；点一下原话，右上角的「摊主原话」会高亮那一句 */
export function ProductsEditor({ highlight, onEvidence }: { highlight: number; onEvidence: (i: number) => void }) {
  const { state, dispatch, hits, artOne, photoOne } = useStudio();
  const d = state.draft;
  const prevLen = useRef(d?.products.length ?? 0);
  useEffect(() => {
    const n = d?.products.length ?? 0;
    if (n > prevLen.current) document.getElementById(`f-products-${n - 1}-name`)?.focus();
    prevLen.current = n;
  }, [d?.products.length]);

  if (!d) return null;
  const sentences = d.sentences.filter(Boolean);
  const hit = (field: string) => hits.some((h) => h.field === field);
  const patch = (i: number, p: Partial<Product>) =>
    dispatch({ type: 'updateDraft', updater: (x) => ({ ...x, products: x.products.map((q, k) => (k === i ? { ...q, ...p } : q)) }) });
  const artBusy = !!state.art?.busy;

  return (
    <div className="grid gap-2.5">
      <span className={LABEL}>商品 · 每件下面是它对应的原话</span>
      {d.products.map((p, i) => {
        const sIdx = p.quote ? findSentence(p.quote, sentences) : -1;
        const active = sIdx >= 0 && sIdx === highlight;
        return (
          <div
            key={i}
            className="grid grid-cols-[84px_minmax(0,1fr)] gap-3 rounded-2xl border-[1.5px] border-line bg-surface p-3 min-[640px]:grid-cols-[84px_minmax(0,1fr)_auto]"
          >
            <div className="relative grid size-[84px] place-items-center overflow-hidden rounded-[14px] bg-linear-to-br from-t-soft to-card text-[40px]">
              {p.image ? (
                <>
                  <img src={imgUrl(p.image)} alt="" className="size-full object-cover" />
                  {p.imageAI && (
                    <span className="absolute bottom-1 left-1 rounded-full bg-black/52 px-1.5 text-[10px] text-white">AI 示意</span>
                  )}
                </>
              ) : (
                <span aria-hidden>{p.emoji || '🛍️'}</span>
              )}
            </div>

            <div className="grid min-w-0 gap-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <Input
                  id={`f-products-${i}-name`}
                  maxLength={16}
                  value={p.name}
                  placeholder="商品名"
                  aria-label="商品名"
                  aria-invalid={hit(`products.${i}.name`)}
                  className={cn('min-w-[120px] flex-[1.4] font-bold', hit(`products.${i}.name`) && HIT)}
                  onChange={(e) => patch(i, { name: e.target.value })}
                />
                <span className="font-bold text-muted">¥</span>
                <NumberInput
                  id={`f-products-${i}-price`}
                  value={p.price}
                  placeholder="价格"
                  aria-label="价格"
                  className="w-[86px]"
                  onChange={(v) => patch(i, { price: v })}
                />
                <span className="font-bold text-muted">/</span>
                <Input
                  maxLength={2}
                  value={p.unit}
                  placeholder="单位"
                  aria-label="单位"
                  className="w-[56px]"
                  onChange={(e) => patch(i, { unit: e.target.value })}
                />
                <label className="inline-flex items-center gap-1 text-[13px] whitespace-nowrap text-muted">
                  <input
                    type="checkbox"
                    checked={p.priceNote === '起'}
                    onChange={(e) => patch(i, { priceNote: e.target.checked ? '起' : '' })}
                    className="accent-[var(--t-btn)]"
                  />
                  起
                </label>
              </div>
              <div className="flex flex-wrap gap-2">
                <Input
                  id={`f-products-${i}-desc`}
                  maxLength={40}
                  value={p.desc}
                  placeholder="描述（选填）：做法、规格、用时"
                  aria-label="描述"
                  aria-invalid={hit(`products.${i}.desc`)}
                  className={cn('min-w-[140px] flex-[1.6]', hit(`products.${i}.desc`) && HIT)}
                  onChange={(e) => patch(i, { desc: e.target.value })}
                />
                <Input
                  id={`f-products-${i}-deal`}
                  maxLength={30}
                  value={p.deal}
                  placeholder="优惠（选填）"
                  aria-label="优惠"
                  aria-invalid={hit(`products.${i}.deal`)}
                  className={cn('min-w-[110px] flex-1', hit(`products.${i}.deal`) && HIT)}
                  onChange={(e) => patch(i, { deal: e.target.value })}
                />
              </div>
              {p.quote ? (
                <button
                  type="button"
                  onClick={() => sIdx >= 0 && onEvidence(sIdx)}
                  onMouseEnter={() => sIdx >= 0 && onEvidence(sIdx)}
                  className={cn(
                    'self-start rounded-lg bg-line-2 px-2 py-1 text-left text-[12.5px] text-muted transition-colors',
                    active && 'bg-t-soft ring-1 ring-t',
                  )}
                >
                  原话：“<b className="font-semibold text-ink-2">{p.quote}</b>”
                  {sIdx >= 0 && <span className="ml-1 font-semibold text-t">· 第 {sIdx + 1} 句</span>}
                </button>
              ) : p.name ? (
                <div className="self-start rounded-lg bg-warn-soft px-2 py-1 text-[12.5px] text-warn-ink">原话里没有这件，是你后来加的</div>
              ) : null}
            </div>

            <div className="col-span-2 flex flex-wrap gap-1.5 min-[640px]:col-span-1 min-[640px]:flex-col">
              <label className={buttonCls('outline', 'sm', 'cursor-pointer')}>
                实拍
                <input
                  type="file"
                  accept="image/*"
                  hidden
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = '';
                    if (f) void photoOne(i, f);
                  }}
                />
              </label>
              <Button size="sm" onClick={() => artOne(i)} disabled={artBusy}>
                AI 画
              </Button>
              <Button
                size="sm"
                variant="danger"
                onClick={() => dispatch({ type: 'updateDraft', updater: (x) => ({ ...x, products: x.products.filter((_, k) => k !== i) }) })}
              >
                删除
              </Button>
            </div>
          </div>
        );
      })}
      <LinkButton
        className="justify-self-start"
        onClick={() => dispatch({ type: 'updateDraft', updater: (x) => ({ ...x, products: [...x.products, { ...EMPTY_PRODUCT }] }) })}
      >
        + 加一件商品
      </LinkButton>
    </div>
  );
}

/** 须知：下雨不出摊之类的提醒 */
export function NotesEditor() {
  const { state, dispatch, hits } = useStudio();
  const d = state.draft;
  if (!d) return null;
  const hit = (field: string) => hits.some((h) => h.field === field);
  return (
    <div className="grid gap-1.5">
      <span className={LABEL}>须知</span>
      {d.notes.map((n, i) => (
        <div key={i} className="flex items-center gap-2">
          <Input
            id={`f-notes-${i}`}
            maxLength={30}
            value={n}
            aria-label="须知"
            aria-invalid={hit(`notes.${i}`)}
            className={cn(hit(`notes.${i}`) && HIT)}
            onChange={(e) =>
              dispatch({ type: 'updateDraft', updater: (x) => ({ ...x, notes: x.notes.map((q, k) => (k === i ? e.target.value : q)) }) })
            }
          />
          <LinkButton danger onClick={() => dispatch({ type: 'updateDraft', updater: (x) => ({ ...x, notes: x.notes.filter((_, k) => k !== i) }) })}>
            删除
          </LinkButton>
        </div>
      ))}
      <LinkButton className="justify-self-start" onClick={() => dispatch({ type: 'updateDraft', updater: (x) => ({ ...x, notes: [...x.notes, ''] }) })}>
        + 加一条
      </LinkButton>
    </div>
  );
}

/** 常见问答：店铺智能体会优先参考 */
export function FaqEditor() {
  const { state, dispatch, hits } = useStudio();
  const d = state.draft;
  if (!d) return null;
  const hit = (field: string) => hits.some((h) => h.field === field);
  const set = (i: number, key: 'q' | 'a', value: string) =>
    dispatch({ type: 'updateDraft', updater: (x) => ({ ...x, faq: x.faq.map((f, k) => (k === i ? { ...f, [key]: value } : f)) }) });
  return (
    <details className="rounded-xl border border-line-2 px-3.5 py-2.5">
      <summary className="cursor-pointer font-bold text-ink-2">常见问答 {d.faq.length} 条（店铺智能体会优先参考）</summary>
      <div className="mt-2.5 grid gap-1.5">
        {d.faq.map((f, i) => (
          <div key={i} className="flex flex-wrap items-center gap-2">
            <Input maxLength={30} value={f.q} placeholder="问题" aria-label="问题" className="min-w-[120px] flex-1" onChange={(e) => set(i, 'q', e.target.value)} />
            <Input
              id={`f-faq-${i}`}
              maxLength={90}
              value={f.a}
              placeholder="回答"
              aria-label="回答"
              aria-invalid={hit(`faq.${i}`)}
              className={cn('min-w-[160px] flex-[2]', hit(`faq.${i}`) && HIT)}
              onChange={(e) => set(i, 'a', e.target.value)}
            />
            {f.by === 'owner' && <span className="text-[11px] whitespace-nowrap text-ok">摊主补充</span>}
            <LinkButton danger onClick={() => dispatch({ type: 'updateDraft', updater: (x) => ({ ...x, faq: x.faq.filter((_, k) => k !== i) }) })}>
              删除
            </LinkButton>
          </div>
        ))}
        <LinkButton
          className="justify-self-start"
          onClick={() => dispatch({ type: 'updateDraft', updater: (x) => ({ ...x, faq: [...x.faq, { q: '', a: '', by: 'owner' }] }) })}
        >
          + 加一条问答
        </LinkButton>
      </div>
    </details>
  );
}

/** 核对店铺的表单：只改草稿，自动保存到后端 */
export function ShopForm({ highlight, onEvidence }: { highlight: number; onEvidence: (i: number) => void }) {
  const { state, dispatch, hits } = useStudio();
  const { data: status } = useQuery({ queryKey: ['status'], queryFn: client.status });
  const d = state.draft;
  if (!d) return null;

  const hit = (field: string) => hits.some((h) => h.field === field);
  const update = (updater: (x: NonNullable<typeof state.draft>) => NonNullable<typeof state.draft>) => dispatch({ type: 'updateDraft', updater });
  const categories = status?.categories ?? [];
  const payments = status?.payments ?? [];
  const togglePay = (p: string) =>
    update((x) => ({ ...x, payment: x.payment.includes(p) ? x.payment.filter((q) => q !== p) : [...x.payment, p] }));

  return (
    <div className="grid gap-4">
      <div className="grid gap-3.5 min-[640px]:grid-cols-[1.3fr_1fr]">
        <Field label="店名" hint={d.shopNameSuggested ? 'AI 建议的名字，可以改' : undefined} htmlFor="f-shopName">
          <Input
            id="f-shopName"
            maxLength={16}
            value={d.shopName}
            aria-invalid={hit('shopName')}
            className={cn(hit('shopName') && HIT)}
            onChange={(e) => update((x) => ({ ...x, shopName: e.target.value }))}
          />
        </Field>
        <Field label="摊主称呼" htmlFor="f-owner">
          <Input id="f-owner" maxLength={8} value={d.owner} onChange={(e) => update((x) => ({ ...x, owner: e.target.value }))} />
        </Field>
      </div>

      <div className="grid gap-3.5 min-[640px]:grid-cols-[1fr_1fr_2fr]">
        <Field label="类别" htmlFor="f-category">
          <Select id="f-category" value={d.category} onChange={(e) => update((x) => ({ ...x, category: e.target.value }))}>
            {!categories.includes(d.category) && <option value={d.category}>{d.category}</option>}
            {categories.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="摊位号（选填）" htmlFor="f-stallNo">
          <Input
            id="f-stallNo"
            maxLength={4}
            inputMode="numeric"
            placeholder="如 12"
            value={d.stallNo}
            onChange={(e) => update((x) => ({ ...x, stallNo: e.target.value }))}
          />
        </Field>
        <div className="grid gap-1.5">
          <span className={LABEL}>付款方式</span>
          <div className="flex flex-wrap gap-1.5">
            {payments.map((p) => (
              <ToggleChip key={p} on={d.payment.includes(p)} onClick={() => togglePay(p)}>
                {p}
              </ToggleChip>
            ))}
          </div>
        </div>
      </div>

      <Field label="一句话介绍" htmlFor="f-intro">
        <Textarea
          id="f-intro"
          rows={2}
          maxLength={80}
          value={d.intro}
          aria-invalid={hit('intro')}
          className={cn(hit('intro') && HIT)}
          onChange={(e) => update((x) => ({ ...x, intro: e.target.value }))}
        />
      </Field>

      <HoursEditor />
      <ProductsEditor highlight={highlight} onEvidence={onEvidence} />
      <NotesEditor />
      <FaqEditor />
    </div>
  );
}
