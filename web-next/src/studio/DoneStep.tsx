import { useEffect, useRef } from 'react';
import { Check } from 'lucide-react';
import { fmtSec } from '@/lib/format';
import { copyText, downloadBlob, makePoster } from '@/lib/poster';
import { drawQR } from '@/lib/qr';
import { toast } from '@/lib/toast';
import { Button, buttonCls } from '@/components/ui/button';
import { useStudio } from './state';

/** 第三步：店铺已上线。给二维码、链接、摊位码海报 */
export function DoneStep() {
  const { state, dispatch } = useStudio();
  const s = state.server ?? state.draft;
  const qrRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (qrRef.current && s?.shareUrl) void drawQR(qrRef.current, s.shareUrl, 480).catch(() => {});
  }, [s?.shareUrl]);

  if (!s) return null;
  const t = s.timing;
  const local = /^https?:\/\/(127\.|localhost)/.test(s.shareUrl);

  return (
    <section className="rounded-card border border-line-2 bg-card p-6 shadow-pop max-[640px]:p-4" aria-labelledby="done-title">
      <div className="flex items-center gap-4">
        <div className="grid size-[58px] shrink-0 place-items-center rounded-full bg-ok text-white shadow-[0_8px_20px_rgba(44,138,87,.3)]">
          <Check className="size-8" strokeWidth={3} aria-hidden />
        </div>
        <div>
          <h2 id="done-title" className="text-[22px] font-extrabold">
            店铺已上线
          </h2>
          <p className="mt-0.5 text-base text-ink-2">
            {t && !state.editing ? (
              <>
                从说第一句到上线：<b className="text-xl text-ok">{fmtSec(t.seconds)}</b>
                {t.seconds <= 600 && '　✓ 在 10 分钟以内'}
              </>
            ) : (
              '店铺页已更新，顾客扫码就能看到最新内容。'
            )}
          </p>
        </div>
      </div>

      <div className="mt-5 grid items-center gap-6 min-[640px]:grid-cols-[280px_1fr]">
        <div className="rounded-block border-[1.5px] border-line bg-card p-4 text-center shadow-card">
          <canvas ref={qrRef} width={240} height={240} aria-label="店铺二维码" className="qr-canvas mx-auto size-[220px]" />
          <p className="mt-1.5 text-sm text-muted">扫码看店、提问</p>
        </div>

        <div className="min-w-0">
          <label htmlFor="done-url" className="text-[13px] font-bold text-muted">
            店铺链接
          </label>
          <div className="my-1.5 flex gap-2">
            <input
              id="done-url"
              readOnly
              value={s.shareUrl}
              className="min-w-0 flex-1 rounded-ctl border-[1.5px] border-line bg-line-2 px-3 py-2 text-sm"
            />
            <Button
              size="sm"
              onClick={() =>
                copyText(s.shareUrl)
                  .then(() => toast('链接已复制'))
                  .catch(() => toast('复制失败，请手动复制', true))
              }
            >
              复制
            </Button>
          </div>
          {local && (
            <p className="mb-3 rounded-[10px] bg-warn-soft px-3 py-2 text-[13.5px] text-warn-ink">
              二维码现在只能在这台电脑打开。手机扫码：关掉本窗口，双击「启动重构版（手机可访问）.cmd」，手机连同一个 Wi-Fi。
            </p>
          )}
          <div className="flex flex-wrap gap-2.5">
            <a href={`/s/${s.id}`} target="_blank" rel="noopener" className={buttonCls()}>
              打开店铺页
            </a>
            <Button
              onClick={() =>
                makePoster(s, s.shareUrl)
                  .then((b) => downloadBlob(b, `摊位码_${s.shopName}.png`))
                  .catch((e: Error) => toast(e.message || '海报生成失败', true))
              }
            >
              下载摊位码海报
            </Button>
            <Button variant="primary" onClick={() => dispatch({ type: 'again' })}>
              再开一家
            </Button>
          </div>
        </div>
      </div>
    </section>
  );
}
