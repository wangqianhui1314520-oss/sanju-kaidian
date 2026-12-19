import { useMemo, useState } from 'react';
import { shopPath } from '@/lib/format';
import type { LayoutItem, OwnerShop } from '@/lib/schemas';
import { PALETTES, PALETTE_COLOR, PALETTE_LABEL } from '@/lib/theme';
import { cn } from '@/lib/utils';
import { Button, LinkButton, buttonCls } from '@/components/ui/button';
import { Input, Textarea } from '@/components/ui/input';
import { PhonePreview } from '@/shop/PhonePreview';
import { BLOCK_LABEL, BLOCK_ORDER, type BlockType } from '@/shop/types';
import { useStudio } from './state';

interface Item {
  type: BlockType;
  text: string;
  off: boolean;
}

/** 后端只存「显示着」的模块；这里把九类模块补齐，隐藏的排在后面 */
function normalize(layout: LayoutItem[] | undefined): Item[] {
  const list: Item[] = (layout ?? [])
    .filter((b) => (BLOCK_ORDER as string[]).includes(b.type))
    .map((b) => ({ type: b.type as BlockType, text: b.text ?? '', off: !!b.off }));
  for (const t of BLOCK_ORDER) if (!list.some((b) => b.type === t)) list.push({ type: t, text: '', off: true });
  return list;
}

const FONTS = [
  { id: 'sans', label: '标准' },
  { id: 'hand', label: '手写' },
  { id: 'serif', label: '衬线' },
];
const RADII = [
  { id: 'soft', label: '圆润' },
  { id: 'sharp', label: '方正' },
];
const SECTION = 'rounded-card border border-line bg-card p-4 shadow-card';
const H3 = 'mb-3 text-[15px] font-extrabold';

function DecorEditor({ s }: { s: OwnerShop }) {
  const { dispatch, saveDecor } = useStudio();
  const [saving, setSaving] = useState(false);
  const patch = (p: Partial<OwnerShop>) => dispatch({ type: 'decorPatch', patch: p });

  const items = useMemo(() => normalize(s.layout), [s.layout]);
  const setItems = (next: Item[]) =>
    patch({ layout: next.map((b) => ({ type: b.type, text: b.type === 'text' ? b.text : undefined, off: b.off })) });
  const move = (i: number, dir: -1 | 1) => {
    const j = i + dir;
    if (j < 0 || j >= items.length) return;
    const next = [...items];
    [next[i], next[j]] = [next[j], next[i]];
    setItems(next);
  };
  const updateItem = (i: number, p: Partial<Item>) => setItems(items.map((b, k) => (k === i ? { ...b, ...p } : b)));

  const tov = s.themeOverride ?? {};
  const pal = tov.palette || s.theme;
  const font = tov.font || 'sans';
  const radius = tov.radius || 'soft';
  const knowledge = s.knowledge ?? [];
  const setKnowledge = (next: { q: string; a: string }[]) => patch({ knowledge: next });

  const preview = useMemo<OwnerShop>(
    () => ({
      ...s,
      theme: pal,
      themeOverride: { palette: pal, font, radius },
      layout: items.filter((b) => !b.off).map((b) => (b.type === 'text' ? { type: 'text', text: b.text } : { type: b.type })),
    }),
    [s, pal, font, radius, items],
  );

  return (
    <div className="mx-auto grid max-w-[1280px] grid-cols-1 items-start gap-6 px-7 pt-6 pb-12 min-[1100px]:grid-cols-[minmax(0,1fr)_392px] max-[640px]:px-3.5">
      <div className="grid min-w-0 gap-4">
        <div>
          <h1 className="text-[28px] font-extrabold">{s.shopName} · 装修店铺</h1>
          <p className="text-muted">改主题色、模块顺序、补充知识。商品、价格、时间只认原话，自定义文字也过红线。</p>
        </div>

        <section className={SECTION}>
          <h3 className={H3}>主题色</h3>
          <div className="flex flex-wrap gap-2.5">
            {PALETTES.map((p) => (
              <button
                key={p}
                type="button"
                aria-label={PALETTE_LABEL[p]}
                aria-pressed={p === pal}
                onClick={() => patch({ themeOverride: { ...tov, palette: p } })}
                style={{ background: PALETTE_COLOR[p] }}
                className={cn('size-10 rounded-xl border-[3px] transition-transform', p === pal ? 'border-ink scale-105' : 'border-transparent')}
              />
            ))}
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <span className="text-[13px] text-muted">字体</span>
            {FONTS.map((f) => (
              <button
                key={f.id}
                type="button"
                aria-pressed={font === f.id}
                onClick={() => patch({ themeOverride: { ...tov, font: f.id } })}
                className={cn(
                  'min-h-6 rounded-full border px-3 py-0.5 text-[13px]',
                  font === f.id ? 'border-t-btn bg-t-soft text-t' : 'border-line bg-card text-ink-2',
                )}
              >
                {f.label}
              </button>
            ))}
            <span className="ml-3 text-[13px] text-muted">圆角</span>
            {RADII.map((r) => (
              <button
                key={r.id}
                type="button"
                aria-pressed={radius === r.id}
                onClick={() => patch({ themeOverride: { ...tov, radius: r.id } })}
                className={cn(
                  'min-h-6 rounded-full border px-3 py-0.5 text-[13px]',
                  radius === r.id ? 'border-t-btn bg-t-soft text-t' : 'border-line bg-card text-ink-2',
                )}
              >
                {r.label}
              </button>
            ))}
          </div>
        </section>

        <section className={SECTION}>
          <h3 className={H3}>页面模块（上下移调顺序，点开关显隐）</h3>
          <div className="grid gap-2">
            {items.map((b, i) => (
              <div
                key={b.type}
                className={cn('flex flex-wrap items-center gap-2.5 rounded-ctl border border-line bg-card px-3 py-2', b.off && 'opacity-50')}
              >
                <span className="min-w-[6em] flex-1 font-semibold">{BLOCK_LABEL[b.type]}</span>
                {b.type === 'text' && (
                  <Textarea
                    className="basis-full"
                    rows={2}
                    maxLength={120}
                    placeholder="写一段想对顾客说的话（过红线）"
                    aria-label="自定义文字"
                    value={b.text}
                    onChange={(e) => updateItem(i, { text: e.target.value })}
                  />
                )}
                <Button size="sm" aria-label={`上移${BLOCK_LABEL[b.type]}`} disabled={i === 0} onClick={() => move(i, -1)}>
                  ↑
                </Button>
                <Button size="sm" aria-label={`下移${BLOCK_LABEL[b.type]}`} disabled={i === items.length - 1} onClick={() => move(i, 1)}>
                  ↓
                </Button>
                <Button size="sm" onClick={() => updateItem(i, { off: !b.off })}>
                  {b.off ? '显示' : '隐藏'}
                </Button>
              </div>
            ))}
          </div>
        </section>

        <section className={SECTION}>
          <h3 className={H3}>补充知识（店铺智能体会参考，仍过红线）</h3>
          <div className="grid gap-2">
            {knowledge.map((k, i) => (
              <div key={i} className="grid gap-2 min-[640px]:grid-cols-[1fr_1.4fr_auto]">
                <Input
                  maxLength={40}
                  value={k.q}
                  placeholder="问题"
                  aria-label="问题"
                  onChange={(e) => setKnowledge(knowledge.map((x, j) => (j === i ? { ...x, q: e.target.value } : x)))}
                />
                <Input
                  maxLength={120}
                  value={k.a}
                  placeholder="回答（只写真实情况）"
                  aria-label="回答"
                  onChange={(e) => setKnowledge(knowledge.map((x, j) => (j === i ? { ...x, a: e.target.value } : x)))}
                />
                <LinkButton danger onClick={() => setKnowledge(knowledge.filter((_, j) => j !== i))}>
                  删除
                </LinkButton>
              </div>
            ))}
          </div>
          <LinkButton className="mt-2" onClick={() => setKnowledge([...knowledge, { q: '', a: '' }])}>
            + 加一条知识
          </LinkButton>
        </section>

        <div className="flex flex-wrap gap-3">
          <Button
            variant="primary"
            size="lg"
            disabled={saving}
            onClick={async () => {
              setSaving(true);
              await saveDecor();
              setSaving(false);
            }}
          >
            保存装修
          </Button>
          <a href={shopPath(s.id, true)} target="_blank" rel="noopener" className={buttonCls()}>
            预览店铺
          </a>
        </div>
      </div>

      <aside className="min-[1100px]:sticky min-[1100px]:top-[84px]" aria-label="装修预览">
        <PhonePreview shop={preview} />
      </aside>
    </div>
  );
}

/** 装修：主题色、字体、圆角、模块顺序、补充知识。右边手机预览跟着改，不用保存也能看 */
export function DecorView() {
  const { state } = useStudio();
  const s = state.decor;
  if (!s) {
    return (
      <div className="mx-auto max-w-[1280px] px-7 pt-6 max-[640px]:px-3.5">
        <h1 className="text-[28px] font-extrabold">装修店铺</h1>
        <p className="text-muted">先在「我的小店」里点一家店的「装修」。</p>
      </div>
    );
  }
  return <DecorEditor key={s.id} s={s} />;
}
