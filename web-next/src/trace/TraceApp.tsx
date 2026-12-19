import { useEffect, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Check, ShieldCheck } from 'lucide-react';
import { client } from '@/lib/api';
import { fmtWhen, num } from '@/lib/format';
import { ThemeToggle } from '@/lib/theme';
import { buttonCls } from '@/components/ui/button';
import { Chip } from '@/components/ui/misc';

function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="my-3.5 rounded-card border border-line bg-card p-4 shadow-card">
      <h2 className="mb-2.5 text-base font-extrabold">{title}</h2>
      {children}
    </section>
  );
}

function Quote({ children }: { children: ReactNode }) {
  return <div className="my-2 rounded-r-lg border-l-[3px] border-t-2 bg-t-soft px-3 py-1 text-ink-2">{children}</div>;
}

/** 可信溯源页：原话、商品逐项核对、红线记录、可信戳、AI 使用说明 */
export function TraceApp() {
  const id = location.pathname.match(/^\/s\/([a-z0-9-]+)/)?.[1];
  const { data: t, isLoading, isError } = useQuery({
    queryKey: ['trace', id],
    queryFn: () => client.trace(id!),
    enabled: !!id,
  });

  useEffect(() => {
    if (t) document.title = `${t.shopName} · 可信溯源`;
  }, [t]);

  const v = t?.verified;
  const src = t?.source;
  const byAI = src?.source === 'ai' && !!src.model;
  const how = byAI ? `云端 AI 整理（${src.model}）＋原话核对` : '规则整理＋原话核对';
  const log = t?.redlineLog;
  const cfg = t?.models;

  return (
    <div className="min-h-dvh bg-surface">
      <div className="mx-auto max-w-[720px] px-[18px] pt-6 pb-16" aria-busy={isLoading}>
        <div className="mb-1.5 flex flex-wrap items-center gap-2.5">
          {t &&
            (v ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-card px-2.5 py-0.5 text-[12px] font-bold text-ok shadow-card">
                <ShieldCheck className="size-3.5" aria-hidden />
                已核对
              </span>
            ) : (
              <Chip tone="warn">未上线核对</Chip>
            ))}
          <h1 className="text-xl font-extrabold">{t ? `${t.shopName} · 可信溯源` : '可信溯源'}</h1>
          <ThemeToggle className="ml-auto" />
        </div>
        <p className="text-[13px] text-muted">这家店的每一项内容都对得上摊主原话，下面是核对记录。</p>

        {isError && (
          <Card title="没有记录">
            <p className="text-muted">没有找到这家店的溯源记录，可能还没上线。</p>
          </Card>
        )}

        {t && (
          <>
            {v && (
              <Card title="可信戳">
                <p className="flex items-center gap-1.5 font-bold text-ok">
                  <Check className="size-4" aria-hidden />
                  摊主已确认上线{v.by === 'admin' ? '，运营方已复核' : ''}
                </p>
                <p className="mt-1 text-[13px] text-muted">
                  核对时间：{fmtWhen(v.at)} · 整理方式：{how}
                </p>
              </Card>
            )}

            <Card title="摊主原话">
              {t.sentences
                .filter(Boolean)
                .map((s, i) => (
                  <Quote key={i}>第 {i + 1} 句：{s}</Quote>
                ))}
            </Card>

            <Card title="商品逐项核对">
              {t.products.map((p, i) => (
                <div key={i} className="my-2.5">
                  <b>{p.name}</b>
                  {p.price != null && <span className="ml-1 font-extrabold tabular-nums text-t">¥{num(p.price)}</span>}
                  <Quote>原话：{p.quote || '（摊主后来补充）'}</Quote>
                </div>
              ))}
            </Card>

            <Card title="红线自检记录">
              {!log?.issues.length && !log?.blocks.length ? (
                <p className="flex items-center gap-1.5 font-bold text-ok">
                  <Check className="size-4" aria-hidden />
                  未发现夸大说法，商品和价格都对得上原话。
                </p>
              ) : (
                <>
                  {log?.issues.map((i, k) => (
                    <p key={k} className={i.level === 'warn' ? 'text-warn-ink' : 'font-semibold text-ok'}>
                      {i.level === 'warn' ? '待确认：' : '已处理：'}
                      {i.text}
                    </p>
                  ))}
                  {log?.blocks.map((b, k) => (
                    <p key={k} className="text-bad">
                      拦截：{b.text}
                    </p>
                  ))}
                </>
              )}
              <p className="mt-2.5 text-[13px] text-muted">
                “最、第一、绝对、100%、秒杀”等绝对化或夸大说法不会出现在店铺页；原话没提到的背书词和数字也会被拦下。
              </p>
            </Card>

            <Card title="AI 使用说明">
              <p className="text-[13px] text-muted">店铺文字整理：{byAI ? src.model : '未调用云端模型（规则整理）'}</p>
              <p className="text-[13px] text-muted">
                店招与商品配图：{t.artModel ? `${t.artModel}（示意插画，以摊位实物为准）` : '未使用 AI 配图'}
              </p>
              <p className="text-[13px] text-muted">
                店铺智能体问答：{cfg?.configured && cfg.chat ? `${cfg.chat}，只按摊主原话回答` : '规则回答（未配置云端模型）'}
              </p>
              <p className="text-[13px] text-muted">
                本机当前配置的模型：文字 {cfg?.chat || '未配置'}；配图 {cfg?.image || '未配置'}。
              </p>
            </Card>
          </>
        )}

        <p className="mt-5">
          <a href={id ? `/s/${id}` : '/market'} className={buttonCls()}>
            返回店铺
          </a>
        </p>
      </div>
    </div>
  );
}
