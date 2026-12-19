import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { client } from '@/lib/api';
import { cn } from '@/lib/utils';
import { Spinner } from '@/components/ui/misc';
import type { BlockProps } from '../types';
import { BlockHead } from './Hero';

interface Msg {
  id: number;
  who: 'me' | 'bot';
  text: string;
  meta?: string;
  unknown?: boolean;
  pending?: boolean;
}

const DEFAULT_Q = ['现在开着吗？', '可以怎么付款？'];

/** 问问店铺：只按摊主原话回答的智能体；答不上会直说，并把问题转告摊主 */
export function AskBlock({ shop }: BlockProps) {
  const [messages, setMessages] = useState<Msg[]>([]);
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const seq = useRef(0);
  const logRef = useRef<HTMLDivElement>(null);

  const chips = useMemo(() => {
    const out: string[] = [];
    for (const f of shop.faq) {
      if (out.length >= 4) break;
      if (f.q && !out.includes(f.q)) out.push(f.q);
    }
    for (const d of DEFAULT_Q) if (out.length < 5 && !out.includes(d)) out.push(d);
    return out;
  }, [shop.faq]);

  useEffect(() => {
    const last = logRef.current?.lastElementChild as HTMLElement | null;
    last?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [messages]);

  async function ask(text: string) {
    const t = text.trim();
    if (!t || busy) return;
    const meId = ++seq.current;
    const botId = ++seq.current;
    setMessages((m) => [...m, { id: meId, who: 'me', text: t }, { id: botId, who: 'bot', text: '', pending: true }]);
    setBusy(true);
    try {
      const r = await client.ask(shop.id, t);
      setMessages((m) =>
        m.map((x) =>
          x.id === botId
            ? {
                ...x,
                pending: false,
                unknown: !r.known,
                text: r.answer,
                meta: r.known
                  ? r.source === 'ai'
                    ? '店铺智能体 · 按摊主原话回答'
                    : '店铺智能体 · 按摊主原话（规则）'
                  : '摊主没提到这个，问题已转告摊主',
              }
            : x,
        ),
      );
    } catch (e) {
      setMessages((m) =>
        m.map((x) =>
          x.id === botId
            ? { ...x, pending: false, unknown: true, text: e instanceof Error ? e.message : '网络不太好，稍后再问', meta: '没有发送成功' }
            : x,
        ),
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <section data-block="ask" className="mx-3.5 mt-[18px]" aria-labelledby="ask-title">
      <BlockHead
        id="ask-title"
        title="问问店铺"
        note={<span className="rounded-full bg-t-soft px-2.5 py-0.5 text-[12px] font-bold text-t">店铺智能体</span>}
      />
      <p className="text-[13px] text-muted">只按摊主说过的话回答；答不上会直说，并把问题转告摊主。</p>

      <div className="my-2.5 flex flex-wrap gap-2">
        {chips.map((c) => (
          <button
            key={c}
            type="button"
            disabled={busy}
            onClick={() => ask(c)}
            className="rounded-full border border-line bg-card px-3 py-1 text-[13.5px] text-ink-2 transition-colors hover:border-t hover:text-t disabled:opacity-50"
          >
            {c}
          </button>
        ))}
      </div>

      <div ref={logRef} className="flex flex-col gap-2.5" aria-live="polite">
        {messages.map((m) =>
          m.who === 'me' ? (
            <div
              key={m.id}
              className="bubble-me max-w-[86%] self-end rounded-2xl bg-t-btn px-3.5 py-2 text-[14.5px] leading-[1.55] whitespace-pre-wrap break-words text-white"
            >
              {m.text}
            </div>
          ) : (
            <div
              key={m.id}
              className={cn(
                'bubble-bot max-w-[86%] self-start rounded-2xl border px-3.5 py-2 text-[14.5px] leading-[1.55] whitespace-pre-wrap break-words shadow-card',
                m.unknown ? 'border-[#f1d9a8] bg-[#fffaf0] dark:border-[#5c4a2a] dark:bg-warn-soft' : 'border-line bg-card',
              )}
            >
              {m.pending ? (
                <span className="flex items-center gap-2 text-muted">
                  <Spinner />
                  正在看摊主怎么说的…
                </span>
              ) : (
                <>
                  {m.text}
                  {m.meta && <span className="mt-1.5 block text-[11.5px] whitespace-normal text-muted">{m.meta}</span>}
                </>
              )}
            </div>
          ),
        )}
      </div>

      <form
        className="mt-3 flex gap-2"
        autoComplete="off"
        onSubmit={(e) => {
          e.preventDefault();
          ask(q);
          setQ('');
        }}
      >
        <label className="sr-only" htmlFor="ask-q">
          输入你的问题
        </label>
        <input
          id="ask-q"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          maxLength={200}
          placeholder="比如：几点出摊？能用支付宝吗？"
          enterKeyHint="send"
          className="min-w-0 flex-1 rounded-full border-[1.5px] border-line bg-card px-4 py-2.5 text-[15px] outline-none focus:border-t focus:ring-3 focus:ring-t-soft"
        />
        <button
          type="submit"
          aria-label="发送"
          disabled={busy}
          className="grid size-[46px] shrink-0 place-items-center rounded-full bg-t-btn text-white disabled:opacity-50"
        >
          <ArrowRight className="size-[22px]" aria-hidden />
        </button>
      </form>
    </section>
  );
}
