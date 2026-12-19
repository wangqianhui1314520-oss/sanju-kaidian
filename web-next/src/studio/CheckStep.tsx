import { useState } from 'react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Spinner, StatusLine } from '@/components/ui/misc';
import { EvidencePanel } from './EvidencePanel';
import { ShopForm } from './editors';
import { RedlinePanel } from './RedlinePanel';
import { useStudio } from './state';

function SaveBadge({ save, dirty }: { save: string; dirty: boolean }) {
  if (save === 'saving') return <span className="text-[13px] text-muted">保存中…</span>;
  if (save === 'error') return <span className="text-[13px] font-semibold text-bad">没保存成功，改完再试</span>;
  if (save === 'saved' && !dirty) return <span className="text-[13px] text-ok">已保存</span>;
  return null;
}

/** 第二步：核对店铺。左边改内容，右边手机预览实时变；红线通过、勾选确认后才能上线 */
export function CheckStep() {
  const { state, dispatch, hits, warnings, publish, applyFix, artAll } = useStudio();
  const [evidence, setEvidence] = useState(-1);
  const d = state.draft;
  if (!d) return null;

  const src = state.server?.source ?? d.source;
  const srcText =
    src.source === 'ai'
      ? `${src.import ? 'AI 读文件整理 · ' : 'AI 整理 · '}${src.model} · ${((src.ms || 0) / 1000).toFixed(1)} 秒`
      : src.aiError
        ? `云端模型${src.aiError}，已用规则整理`
        : src.import
          ? '规则整理（读文件）'
          : '规则整理';
  const files = (src.files ?? []).map((f) => f.name).join('、');
  const named = d.products.filter((p) => p.name.trim()).length;

  const reason = state.publishing || state.save === 'saving'
    ? '正在保存…'
    : hits.length
      ? `还有 ${hits.length} 处夸大说法要改`
      : !named
        ? '至少要有一件商品'
        : !state.confirmed
          ? '先勾选左边的确认'
          : '';

  const locate = (field: string) => {
    const el = document.getElementById(`f-${field.replace(/\./g, '-')}`);
    if (!el) return;
    el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    (el as HTMLElement).focus();
  };

  return (
    <section className="rounded-card border border-line-2 bg-card p-6 shadow-pop max-[640px]:p-4" aria-labelledby="check-title">
      <div className="mb-3.5 flex flex-wrap items-center justify-between gap-3">
        <h2 id="check-title" className="text-[22px] font-extrabold">
          核对店铺
        </h2>
        <div className="flex flex-wrap items-center gap-2">
          <SaveBadge save={state.save} dirty={state.dirty} />
          <span
            title={files ? '导入的文件：' + files : undefined}
            className={cn(
              'rounded-full px-3 py-0.5 text-[13px] font-semibold',
              src.source === 'ai' ? 'bg-ok-soft text-ok' : 'bg-warn-soft text-warn-ink',
            )}
          >
            {srcText}
          </span>
        </div>
      </div>

      <RedlinePanel
        hits={hits}
        warnings={warnings}
        issues={state.server?.issues ?? []}
        onLocate={locate}
        onFix={applyFix}
      />
      <EvidencePanel highlight={evidence} />
      <ShopForm highlight={evidence} onEvidence={setEvidence} />

      <div className="mt-5 flex flex-wrap items-center justify-between gap-4 rounded-2xl bg-t-soft p-3.5">
        <div className="min-w-0 flex-1">
          <b className="mr-2">配图</b>
          <span className="text-sm text-ink-2">AI 画店招和商品图，标「AI 示意图」；也可上传实拍。</span>
        </div>
        <Button onClick={() => void artAll()} disabled={!!state.art?.busy}>
          AI 配图
        </Button>
      </div>
      <StatusLine bad={state.art?.bad}>
        {state.art?.text ? (
          <>
            {state.art.busy && <Spinner />}
            {state.art.text}
          </>
        ) : null}
      </StatusLine>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-4 border-t border-dashed border-line pt-4">
        <label className="inline-flex cursor-pointer items-center gap-2 text-base font-semibold">
          <input
            type="checkbox"
            checked={state.confirmed}
            onChange={(e) => dispatch({ type: 'confirm', value: e.target.checked })}
            className="size-[22px] accent-[var(--t-btn)]"
          />
          内容都是我说的，商品描述没有夸大
        </label>
        <div className="flex flex-wrap items-center gap-3">
          {reason && <span className="text-[13px] text-muted">{reason}</span>}
          <Button variant="primary" size="lg" onClick={() => void publish()} disabled={!!reason}>
            {d.status === 'online' ? '保存并更新店铺' : '确认上线'}
          </Button>
        </div>
      </div>
    </section>
  );
}
