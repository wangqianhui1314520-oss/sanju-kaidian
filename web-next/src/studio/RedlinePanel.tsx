import { ShieldCheck } from 'lucide-react';
import { splitByWords, type Hit } from '@/lib/redline';
import type { Issue } from '@/lib/schemas';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/misc';

export interface RedlinePanelProps {
  /** 草稿里当前的夸大说法（实时） */
  hits: Hit[];
  /** 还没填全的地方 */
  warnings: string[];
  /** 生成草稿时后端自动处理掉的说法 */
  issues: Issue[];
  onLocate: (field: string) => void;
  onFix: (hit: Hit) => void;
}

/** 红线自检：商品描述不夸大。命中项可以定位到那个字段，也可以一键删掉 */
export function RedlinePanel({ hits, warnings, issues, onLocate, onFix }: RedlinePanelProps) {
  const fixed = issues.filter((i) => i.level === 'fixed');
  const empty = !hits.length && !fixed.length && !warnings.length;

  return (
    <div
      className={cn(
        'mb-4 rounded-2xl border p-3.5',
        hits.length
          ? 'border-[#f2c4bc] bg-[#fff6f4] dark:border-[#5a2c25] dark:bg-bad-soft'
          : 'border-[#cfe9d9] bg-[#f6fbf7] dark:border-[#2a4736] dark:bg-ok-soft',
      )}
    >
      <div className="flex items-center gap-2 font-bold">
        <ShieldCheck className={cn('size-5', hits.length ? 'text-bad' : 'text-ok')} aria-hidden />
        红线自检 · 商品描述不夸大
        <Chip tone={hits.length ? 'bad' : 'ok'} className="ml-auto">
          {hits.length ? `${hits.length} 处要改` : '通过'}
        </Chip>
      </div>

      <ul className="mt-2 grid gap-1.5 text-sm">
        {hits.map((h) => (
          <li key={h.field} className="rounded-xl border border-[#f2c4bc] bg-card p-2.5 dark:border-[#5a2c25]">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
              <span className="size-2 shrink-0 rounded-full bg-bad" aria-hidden />
              <b className="text-bad">{h.label}</b>
              <span className="text-muted">里有</span>
              {h.words.map((w) => (
                <mark key={w} className="rounded bg-bad-soft px-1.5 text-bad">
                  {w}
                </mark>
              ))}
              <span className="text-muted">，属于绝对化或夸大说法</span>
              <span className="ml-auto flex gap-1.5">
                <Button size="sm" onClick={() => onLocate(h.field)}>
                  定位
                </Button>
                <Button size="sm" variant="primary" onClick={() => onFix(h)}>
                  {h.kind === 'name' ? '去掉这个词' : '删掉这处'}
                </Button>
              </span>
            </div>
            <p className="mt-1.5 text-[13px] text-ink-2">
              原文：
              {splitByWords(h.text, h.words).map((seg, i) =>
                seg.hit ? (
                  <del key={i} className="bg-bad-soft text-bad">
                    {seg.text}
                  </del>
                ) : (
                  <span key={i}>{seg.text}</span>
                ),
              )}
            </p>
          </li>
        ))}
        {fixed.map((i, k) => (
          <li key={k} className="flex items-start gap-2">
            <span className="mt-2 size-2 shrink-0 rounded-full bg-ok" aria-hidden />
            <span>已自动处理：{i.text}</span>
          </li>
        ))}
        {warnings.map((t, k) => (
          <li key={k} className="flex items-start gap-2 text-warn-ink">
            <span className="mt-2 size-2 shrink-0 rounded-full bg-gold" aria-hidden />
            <span>{t}</span>
          </li>
        ))}
        {empty && <li>没发现夸大，商品和价格都对得上原话。</li>}
      </ul>

      <p className="mt-2 text-[13px] text-muted">
        商品名和价格已逐项核对原话；「最、第一、绝对、100%、秒杀」不会出现在店铺页。
      </p>
    </div>
  );
}
