import { useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { FileText, Mic } from 'lucide-react';
import { client } from '@/lib/api';
import { useSpeech } from '@/lib/speech';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/input';
import { Spinner, StatusLine } from '@/components/ui/misc';
import { SAMPLE_NAMES } from './helpers';
import { useStudio } from './state';

const SAY = [
  { tag: '第一句', label: '你是谁、卖什么', placeholder: '例：我是老周，在市集摆糖画摊二十年。' },
  { tag: '第二句', label: '卖什么、多少钱', placeholder: '例：糖画15元一个，生肖糖画20元一个；龙须酥10元一盒。' },
  { tag: '第三句', label: '何时出摊、怎么付款', placeholder: '例：周五到周日 14:00–21:00 出摊，微信支付宝都行，下雨不出摊。' },
];

/** 一句话输入框 + 语音按钮（浏览器支持时） */
function SayBox({ index, large = false }: { index: number; large?: boolean }) {
  const { state, dispatch } = useStudio();
  const value = state.sentences[index] ?? '';
  const base = useRef('');
  const { supported, listening, toggle } = useSpeech((text) => dispatch({ type: 'sentence', index, value: base.current + text }));
  const id = `say-${index}`;

  return (
    <div>
      <label htmlFor={id} className={cn('mb-1.5 block font-semibold text-ink-2', large && 'text-lg')}>
        <em className="mr-2 inline-block rounded-[6px] bg-t-btn px-2 text-[12.5px] not-italic text-white">{SAY[index].tag}</em>
        {SAY[index].label}
      </label>
      <div className="relative">
        <Textarea
          id={id}
          value={value}
          maxLength={300}
          rows={large ? 4 : 2}
          placeholder={SAY[index].placeholder}
          onChange={(e) => {
            dispatch({ type: 'sentence', index, value: e.target.value });
            dispatch({ type: 'start' });
          }}
          className={cn('pr-14', large && 'min-h-[140px] text-xl leading-relaxed')}
        />
        {supported && (
          <button
            type="button"
            aria-label={`语音说${SAY[index].tag}`}
            aria-pressed={listening}
            onClick={() => {
              base.current = value.replace(/\s+$/, '');
              dispatch({ type: 'start' });
              toggle();
            }}
            className={cn(
              'absolute top-2.5 right-2.5 grid place-items-center rounded-full border',
              large ? 'size-14' : 'size-9',
              listening ? 'rec-ring border-bad bg-bad text-white' : 'border-line bg-card text-t hover:border-t-2',
            )}
          >
            <Mic className={large ? 'size-7' : 'size-5'} aria-hidden />
          </button>
        )}
      </div>
    </div>
  );
}

/** 有现成资料：任何格式的文件拖进来，AI 读完自动开店 */
function ImportBox({ onFiles, busy }: { onFiles: (files: FileList | File[]) => void; busy: boolean }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  return (
    <div className="my-4 rounded-2xl border-[1.5px] border-dashed border-line bg-[#fbf8f2] p-3.5 dark:bg-card">
      <div className="mb-2.5 flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
        <b className="text-[15px]">有现成资料？直接导入，AI 读完自动开店</b>
        <span className="text-[13px] text-muted">Word / Excel / PPT / PDF / 图片 / txt / md / csv / json / html / zip，可一次选多个</span>
      </div>
      <input
        ref={inputRef}
        type="file"
        multiple
        hidden
        onChange={(e) => {
          if (e.target.files) onFiles(e.target.files);
          e.target.value = '';
        }}
      />
      <div
        role="button"
        tabIndex={0}
        aria-label="选择或拖入资料文件，AI 自动分析开店"
        aria-disabled={busy}
        onClick={() => !busy && inputRef.current?.click()}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            if (!busy) inputRef.current?.click();
          }
        }}
        onDragEnter={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          if (e.dataTransfer?.files) onFiles(e.dataTransfer.files);
        }}
        className={cn(
          'flex cursor-pointer items-center gap-2.5 rounded-xl border-[1.5px] border-line bg-card px-4 py-3.5 text-[14.5px] text-ink-2 outline-none transition-[border-color,box-shadow,background-color] hover:border-t-2 focus-visible:ring-4 focus-visible:ring-t-soft',
          over && 'border-t-2 bg-t-soft',
          busy && 'pointer-events-none opacity-60',
        )}
      >
        <FileText className="size-6 shrink-0 text-t" aria-hidden />
        <span>点这里选文件，或把文件拖到这里 —— AI 读完自动整理成店铺，再由你核对上线</span>
      </div>
    </div>
  );
}

function SampleChips() {
  const { dispatch } = useStudio();
  const { data } = useQuery({ queryKey: ['demo'], queryFn: client.demo, staleTime: 60_000 });
  const items = useMemo(
    () =>
      data
        ? [
            { label: '新摊主 · 陈阿婆米酒', sentences: data.demo.sentences, fresh: true },
            ...data.samples.map((s) => ({ label: SAMPLE_NAMES[s.id] ?? s.id, sentences: s.sentences, fresh: false })),
          ]
        : [],
    [data],
  );
  if (!items.length) return null;
  return (
    <div className="my-3 flex flex-wrap items-center gap-2 text-sm text-muted">
      试试样例：
      {items.map((it) => (
        <button
          key={it.label}
          type="button"
          onClick={() => {
            it.sentences.slice(0, 3).forEach((t, k) => dispatch({ type: 'sentence', index: k, value: t }));
            dispatch({ type: 'start' });
          }}
          className={cn(
            'rounded-full border bg-card px-3 py-1 transition-colors hover:border-t-2 hover:text-t',
            it.fresh ? 'border-t-2 font-semibold text-t' : 'border-line',
          )}
        >
          {it.label}
        </button>
      ))}
    </div>
  );
}

/** 第一步：说三句话（或导入资料），生成草稿 */
export function SayStep() {
  const { state, dispatch, generateDraft, generateFromFiles } = useStudio();
  const [guided, setGuided] = useState(false);
  const [gi, setGi] = useState(0);
  const busy = !!state.generating;
  const hasAny = state.sentences.some((s) => s.trim());

  const statusText =
    state.generating === 'draft'
      ? state.useAI
        ? 'AI 正在读你的三句话、整理店铺（约 5–10 秒）…'
        : '正在按规则整理…'
      : state.generating === 'import'
        ? state.useAI
          ? '正在读文件、让 AI 从资料里整理店铺（约 10–20 秒）…'
          : '正在按规则读文件、整理店铺…'
        : state.genError;

  return (
    <section className="rounded-card border border-line-2 bg-card p-6 shadow-pop max-[640px]:p-4" aria-labelledby="say-title">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-[240px] flex-1">
          <h1 id="say-title" className="text-[28px] font-extrabold tracking-[.5px]">
            说三句话，开好店
          </h1>
          <p className="mt-2 text-[15.5px] text-ink-2">
            说清你是谁、卖什么、何时出摊。AI 整理成店铺页和会答顾客问题的智能体，每项都对得上原话。
          </p>
        </div>
        <button
          type="button"
          aria-pressed={guided}
          onClick={() => {
            setGuided(!guided);
            setGi(0);
          }}
          className={cn(
            'rounded-full border px-3 py-1 text-[13px] font-semibold',
            guided ? 'border-t-btn bg-t-soft text-t' : 'border-line bg-card text-ink-2 hover:border-t-2',
          )}
        >
          大字引导模式
        </button>
      </div>

      {guided ? (
        <div className="mt-5">
          <p className="mb-2 text-sm font-semibold text-muted">第 {gi + 1} 句 / 共 3 句</p>
          <SayBox index={gi} large />
          <div className="mt-4 flex flex-wrap items-center gap-3">
            {gi > 0 && (
              <Button size="lg" onClick={() => setGi(gi - 1)}>
                上一句
              </Button>
            )}
            {gi < 2 ? (
              <Button size="lg" variant="primary" onClick={() => setGi(gi + 1)}>
                下一句
              </Button>
            ) : (
              <Button size="lg" variant="primary" onClick={() => void generateDraft()} disabled={busy || !hasAny}>
                生成我的店铺
              </Button>
            )}
          </div>
        </div>
      ) : (
        <div className="mt-5 grid gap-3.5">
          <SayBox index={0} />
          <SayBox index={1} />
          <SayBox index={2} />
        </div>
      )}

      <ImportBox onFiles={(files) => void generateFromFiles(files)} busy={state.generating === 'import'} />
      <SampleChips />

      <div className="mt-4 flex flex-wrap items-center gap-4">
        {!guided && (
          <Button variant="primary" size="lg" onClick={() => void generateDraft()} disabled={busy}>
            {busy ? '正在整理…' : '生成我的店铺'}
          </Button>
        )}
        <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-ink-2">
          <input
            type="checkbox"
            checked={state.useAI}
            onChange={(e) => dispatch({ type: 'useAI', value: e.target.checked })}
            className="size-[18px] accent-[var(--t-btn)]"
          />
          用云端 AI 整理（关掉只用规则）
        </label>
      </div>

      <StatusLine bad={!!state.genError}>
        {statusText ? (
          <>
            {busy && <Spinner />}
            {statusText}
          </>
        ) : null}
      </StatusLine>
    </section>
  );
}
