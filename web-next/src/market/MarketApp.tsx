import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { client } from '@/lib/api';
import { imgUrl, num } from '@/lib/format';
import { copyText } from '@/lib/poster';
import { drawQR } from '@/lib/qr';
import { toast } from '@/lib/toast';
import { ThemeToggle } from '@/lib/theme';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import type { MarketCard } from '@/lib/schemas';

function StallCard({ s }: { s: MarketCard }) {
  return (
    <a
      href={`/s/${s.id}`}
      className="flex flex-col overflow-hidden rounded-card border border-line-2 bg-card shadow-card no-underline transition-[transform,box-shadow] hover:-translate-y-0.5 hover:shadow-pop"
    >
      <div
        data-palette={s.theme}
        className="relative grid h-[150px] place-items-center overflow-hidden bg-linear-to-br from-t-btn to-t-btn-2 text-[56px]"
      >
        {s.banner ? (
          <img src={imgUrl(s.banner)} alt="" loading="lazy" className="absolute inset-0 size-full object-cover" />
        ) : (
          <span aria-hidden>{s.top[0]?.emoji || '🛍️'}</span>
        )}
        <span
          className={cn(
            'absolute top-3 left-3 inline-flex items-center gap-1.5 rounded-full bg-white px-2.5 py-0.5 text-[12px] font-bold',
            s.open.open ? 'text-ok' : 'text-[#5b6670]',
          )}
        >
          <span className="size-2 rounded-full bg-current" aria-hidden />
          {s.open.open ? '营业中' : s.open.open === false ? '已收摊' : '时间问摊主'}
        </span>
        <span className="absolute top-3 right-3 rounded-full bg-black/45 px-2.5 py-0.5 text-[12px] text-white">{s.category}</span>
      </div>
      <div data-palette={s.theme} className="flex flex-col gap-1.5 p-4">
        <h2 className="text-xl font-extrabold">{s.shopName}</h2>
        <p className="text-[13px] text-muted">{[s.owner ? '摊主 ' + s.owner : '', s.hoursText].filter(Boolean).join(' · ')}</p>
        <p className="line-clamp-2 text-sm text-ink-2">{s.intro}</p>
        <div className="mt-1 flex flex-wrap gap-1.5">
          {s.top.map((p, i) => (
            <span key={i} className="rounded-full bg-t-soft px-2.5 py-0.5 text-[13px] text-t-ink">
              {p.name}
              {p.price != null && (
                <b className="text-t">
                  {' '}
                  ¥{num(p.price)}
                  {p.priceNote}
                </b>
              )}
            </span>
          ))}
        </div>
      </div>
    </a>
  );
}

/** 市集总览：所有已上线的小摊，可按分类或「营业中」筛选 */
export function MarketApp() {
  const { data, isLoading, isError } = useQuery({ queryKey: ['market'], queryFn: client.market });
  const [filter, setFilter] = useState('全部');
  const qrRef = useRef<HTMLCanvasElement>(null);

  const shops = useMemo(() => data?.shops ?? [], [data]);
  const cats = useMemo(() => {
    const out: string[] = [];
    for (const s of shops) if (s.category && !out.includes(s.category)) out.push(s.category);
    return out;
  }, [shops]);
  const list = useMemo(
    () => shops.filter((s) => filter === '全部' || (filter === '营业中' ? s.open.open : s.category === filter)),
    [shops, filter],
  );

  useEffect(() => {
    if (qrRef.current && data?.shareUrl) void drawQR(qrRef.current, data.shareUrl, 300).catch(() => {});
  }, [data?.shareUrl]);

  const openN = shops.filter((s) => s.open.open).length;
  const goods = shops.reduce((n, s) => n + s.count, 0);

  return (
    <div className="studio-bg min-h-dvh">
      <header className="hero-awning gold relative overflow-hidden bg-linear-to-br from-[#8f331d] via-[#b4442a] to-[#d8623e] px-6 pt-16 pb-11 text-white">
        <div className="relative z-1 mx-auto max-w-[1120px]">
          <p className="text-sm tracking-[3px] opacity-85">武汉 · 江岸 · 黎黄陂路</p>
          <h1 className="my-1 text-[46px] leading-tight font-black tracking-[4px] max-[640px]:text-4xl">OPC 市集</h1>
          <p className="text-base opacity-92">一人一摊，摊主说三句话开的店。扫码看店，问问店铺智能体。</p>
          <div className="mt-4 flex flex-wrap gap-2.5">
            <span className="rounded-full border border-white/30 bg-white/16 px-3.5 py-0.5 text-sm">
              <b className="mr-1 text-[17px]">{shops.length}</b>家小摊
            </span>
            <span className="rounded-full border border-white/30 bg-white/16 px-3.5 py-0.5 text-sm">
              <b className="mr-1 text-[17px]">{openN}</b>家正在营业
            </span>
            <span className="rounded-full border border-white/30 bg-white/16 px-3.5 py-0.5 text-sm">
              <b className="mr-1 text-[17px]">{goods}</b>件在售
            </span>
          </div>
          <p className="mt-4">
            <ThemeToggle onHero />
          </p>
        </div>
      </header>

      <main className="mx-auto max-w-[1120px] px-6 pt-5 pb-10 max-[640px]:px-3.5">
        <div className="mb-4 flex flex-wrap gap-2" role="toolbar" aria-label="筛选">
          {['全部', '营业中', ...cats].map((c) => (
            <button
              key={c}
              type="button"
              aria-pressed={filter === c}
              onClick={() => setFilter(c)}
              className={cn(
                'rounded-full border-[1.5px] px-4 py-1.5 text-sm transition-colors',
                filter === c ? 'border-t-btn bg-t-btn text-white' : 'border-line bg-card text-ink-2 hover:border-t-2',
              )}
            >
              {c}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-[repeat(auto-fill,minmax(320px,1fr))] gap-4 max-[640px]:grid-cols-1" aria-live="polite">
          {list.map((s) => (
            <StallCard key={s.id} s={s} />
          ))}
        </div>
        {isLoading && <p className="py-8 text-muted">正在逛市集…</p>}
        {!isLoading && !isError && !list.length && <p className="py-8 text-muted">这个分类暂时没有小摊。</p>}
        {isError && <p className="py-8 text-bad">市集暂时打不开，请稍后再试。</p>}

        <section className="mt-8 flex max-w-[560px] items-center gap-4 rounded-block border border-line-2 bg-card px-5 py-4">
          <canvas
            ref={qrRef}
            width={150}
            height={150}
            aria-label="市集总览二维码"
            className="qr-canvas size-[120px] shrink-0 rounded-xl border border-line bg-white"
          />
          <div className="min-w-0">
            <h2 className="text-lg font-extrabold">把市集发给朋友</h2>
            <p className="my-1 break-all text-[13px] text-muted">{data?.shareUrl}</p>
            <Button
              size="sm"
              onClick={() =>
                copyText(data?.shareUrl ?? '')
                  .then(() => toast('链接已复制'))
                  .catch(() => toast('复制失败，请手动复制', true))
              }
            >
              复制链接
            </Button>
          </div>
        </section>
      </main>

      <footer className="px-5 pb-8 text-center text-[13px] text-muted">
        三句开店 · 页面里的样例摊位和摊主都是虚构的，仅供比赛演示
      </footer>
    </div>
  );
}
