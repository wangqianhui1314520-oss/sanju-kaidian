import { cn } from '@/lib/utils';
import { useStudio } from './state';

/** 摊主原话：核对时一直摆在上面；点某件商品的「原话」，对应的那一句会亮起来 */
export function EvidencePanel({ highlight }: { highlight: number }) {
  const { state } = useStudio();
  const sentences = (state.draft?.sentences ?? []).filter(Boolean);
  if (!sentences.length) return null;
  return (
    <details open className="mb-4 rounded-2xl border border-line bg-surface px-4 py-3">
      <summary className="cursor-pointer font-bold">摊主原话 · 每件商品都对得上其中一句</summary>
      <ol className="mt-2 grid gap-1">
        {sentences.map((s, i) => (
          <li
            key={i}
            className={cn('flex gap-2 rounded-lg px-2 py-1 text-sm transition-colors', highlight === i && 'bg-t-soft ring-2 ring-t')}
          >
            <span className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-full bg-t-btn text-[12px] text-white">{i + 1}</span>
            <span>{s}</span>
          </li>
        ))}
      </ol>
      <p className="mt-2 text-[12px] text-muted">点商品行里的「原话」可以定位到对应的这一句。</p>
    </details>
  );
}
