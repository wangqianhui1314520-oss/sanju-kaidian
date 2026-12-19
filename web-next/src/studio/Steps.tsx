import { clock } from '@/lib/format';
import { cn } from '@/lib/utils';
import { useStudio, type Step } from './state';

const ORDER: Step[] = ['say', 'check', 'done'];
const LABELS = ['说三句话', '核对店铺', '上线分享'];

/** 三步进度 + 开店计时 */
export function Steps() {
  const { state, elapsed } = useStudio();
  const k = ORDER.indexOf(state.step);
  const t = state.server?.timing;
  const finished = state.step === 'done' && !!t && !state.editing;

  let text = '00:00';
  if (state.editing) text = '--:--';
  else if (state.step === 'done') text = finished ? clock(t.seconds * 1000) : clock(elapsed);
  else if (state.startedAt) text = clock(elapsed);

  return (
    <div className="mb-3.5 flex flex-wrap items-center justify-between gap-4">
      <ol className="flex flex-wrap gap-1.5">
        {ORDER.map((s, i) => (
          <li
            key={s}
            aria-current={i === k ? 'step' : undefined}
            className={cn(
              'flex items-center gap-2 rounded-full border py-1.5 pr-3.5 pl-1.5 text-sm font-semibold',
              i < k
                ? 'border-line bg-card text-ok'
                : i === k
                  ? 'border-[#f0c9b9] bg-t-soft text-t dark:border-[#5a3528]'
                  : 'border-line bg-card text-muted',
            )}
          >
            <span
              className={cn(
                'grid size-6 place-items-center rounded-full text-[13px]',
                i < k ? 'bg-ok text-white' : i === k ? 'bg-t-btn text-white' : 'bg-line-2',
              )}
            >
              {i < k ? '✓' : i + 1}
            </span>
            {LABELS[i]}
          </li>
        ))}
      </ol>

      <div
        title="从说第一句开始计时，目标 10 分钟内上线"
        className={cn(
          'flex items-baseline gap-2 rounded-[14px] px-4 py-1.5 text-white',
          finished ? 'bg-ok' : 'bg-[#2b2118] dark:border dark:border-line dark:bg-card dark:text-ink',
        )}
      >
        <span className="text-[12px] opacity-70">开店计时</span>
        <b className="text-2xl tracking-[1px] tabular-nums">{text}</b>
        <small className="text-[12px] opacity-60">目标 ≤ 10 分钟</small>
      </div>
    </div>
  );
}
