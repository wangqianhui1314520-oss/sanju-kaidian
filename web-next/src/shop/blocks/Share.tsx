import { useEffect, useRef, useState } from 'react';
import { copyText, downloadBlob, makePoster } from '@/lib/poster';
import { drawQR } from '@/lib/qr';
import { toast } from '@/lib/toast';
import { Button } from '@/components/ui/button';
import type { BlockProps } from '../types';

/** 扫码分享：二维码、复制链接、保存可打印的摊位码海报 */
export function ShareBlock({ shop }: BlockProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [posterBusy, setPosterBusy] = useState(false);

  useEffect(() => {
    const cv = canvasRef.current;
    if (!cv || !shop.shareUrl) return;
    void drawQR(cv, shop.shareUrl, 300).catch(() => {
      /* 二维码画不出来不影响看店 */
    });
  }, [shop.shareUrl]);

  async function savePoster() {
    setPosterBusy(true);
    try {
      downloadBlob(await makePoster(shop, shop.shareUrl), `摊位码_${shop.shopName}.png`);
    } catch (e) {
      toast(e instanceof Error ? e.message : '海报生成失败', true);
    } finally {
      setPosterBusy(false);
    }
  }

  return (
    <section data-block="share" className="mx-3.5 mt-[18px] rounded-block border border-line-2 bg-card p-3.5 shadow-card" aria-labelledby="share-title">
      <div className="flex items-center gap-3.5">
        {/* 二维码必须白底才扫得出来，深色下也保留白底 */}
        <div className="shrink-0 rounded-[14px] border border-line bg-white p-1.5">
          <canvas ref={canvasRef} width={150} height={150} aria-label="本店二维码" className="qr-canvas block size-[116px]" />
        </div>
        <div className="min-w-0">
          <h2 id="share-title" className="text-[17px] font-extrabold">
            扫码分享
          </h2>
          <p className="my-0.5 break-all text-[13px] text-muted">{shop.shareUrl}</p>
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              onClick={() =>
                copyText(shop.shareUrl)
                  .then(() => toast('链接已复制'))
                  .catch(() => toast('复制失败，请手动复制', true))
              }
            >
              复制链接
            </Button>
            <Button size="sm" onClick={savePoster} disabled={posterBusy}>
              保存摊位码
            </Button>
          </div>
        </div>
      </div>
    </section>
  );
}

/** 摊主原话：这家店的页面是按这几句话整理的，附逐项核对记录的入口和 AI 使用说明 */
export function SaidBlock({ shop }: BlockProps) {
  const sentences = shop.sentences.filter(Boolean);
  if (!sentences.length) return null;
  const ai = shop.aiInfo;
  const parts: string[] = [];
  if (ai.source === 'ai' && ai.text) parts.push(`文字由 ${ai.text} 整理`);
  if (ai.image) parts.push(`配图由 ${ai.image} 生成（示意插画）`);
  const aiLine = parts.length ? `本页 AI 使用：${parts.join('；')}。` : '本页未使用云端 AI 模型，由规则整理。';

  return (
    <details data-block="said" className="mx-3.5 mt-[18px] rounded-2xl border border-line-2 bg-card px-3.5 py-3">
      <summary className="cursor-pointer font-bold">摊主原话</summary>
      <ol className="my-2 list-decimal pl-5 text-sm text-ink-2">
        {sentences.map((s, i) => (
          <li key={i}>{s}</li>
        ))}
      </ol>
      <p className="text-[13px] text-muted">
        这家店的页面由「三句开店」按这几句话整理，摊主核对确认后上线。
        <a href={`/s/${shop.id}/trace`} className="text-t">
          看逐项核对记录 →
        </a>
      </p>
      <p className="text-[13px] text-muted">{aiLine}</p>
    </details>
  );
}

/** 自定义文字：装修里加的一段话（过红线） */
export function TextBlock({ item }: BlockProps) {
  return (
    <section
      data-block="text"
      className="mx-3.5 mt-[18px] rounded-card border border-line bg-card p-4 whitespace-pre-wrap shadow-card"
    >
      {item.text}
    </section>
  );
}
