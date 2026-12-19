import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { client, type ReservationAction } from '@/lib/api';
import { fmtSec, imgUrl, RESERVATION_LABEL, shopPath, STATUS_LABEL } from '@/lib/format';
import { downloadBlob, makePoster } from '@/lib/poster';
import { toast } from '@/lib/toast';
import type { OwnerShop } from '@/lib/schemas';
import { cn } from '@/lib/utils';
import { Button, buttonCls } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Chip, ConfirmDialog } from '@/components/ui/misc';
import { useStudio } from './state';

function MineCard({ s }: { s: OwnerShop }) {
  const qc = useQueryClient();
  const { openShop, openDecor } = useStudio();
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [stamp, setStamp] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);

  const act = useMutation({
    mutationFn: (job: () => Promise<unknown>) => job(),
    onError: (e: Error) => toast(e.message, true),
  });
  const run = (job: () => Promise<unknown>, ok?: string) =>
    act.mutate(job, {
      onSuccess: () => {
        if (ok) toast(ok);
        refresh();
      },
    });

  function refresh() {
    void qc.invalidateQueries({ queryKey: ['mine'] });
  }

  const busy = act.isPending;
  const reservations = s.reservations.filter((r) => r.status === 'pending' || r.status === 'confirmed');

  return (
    <article className="flex flex-col overflow-hidden rounded-block border border-line-2 bg-card shadow-card">
      <div
        data-palette={s.theme}
        className="relative grid h-[120px] place-items-center overflow-hidden bg-linear-to-br from-t-btn to-t-btn-2 text-[48px]"
      >
        {s.banner ? <img src={imgUrl(s.banner)} alt="" className="absolute inset-0 size-full object-cover" /> : <span aria-hidden>{s.products[0]?.emoji || '🛍️'}</span>}
        <span
          className={cn(
            'absolute top-3 left-3 rounded-full bg-white px-2.5 py-0.5 text-[12px] font-bold',
            s.status === 'online' ? 'text-ok' : s.status === 'draft' ? 'text-warn-ink' : 'text-ink-2',
          )}
        >
          {STATUS_LABEL[s.status] ?? s.status}
        </span>
        {s.sample && <span className="absolute top-3 right-3 rounded-full bg-black/45 px-2.5 py-0.5 text-[12px] text-white">虚构样例</span>}
      </div>

      <div className="flex flex-col gap-2 p-4">
        <h3 className="text-lg font-extrabold">{s.shopName}</h3>
        <p className="text-[13px] text-muted">{[s.owner, s.category, s.hoursText].filter(Boolean).join(' · ')}</p>

        <div className="flex flex-wrap gap-x-3.5 gap-y-1 text-[13px] text-muted">
          <span>
            浏览 <b className="text-[15px] text-ink">{s.stats.views}</b>
          </span>
          <span>
            提问 <b className="text-[15px] text-ink">{s.stats.questions}</b>
          </span>
          <span>
            没答上 <b className="text-[15px] text-ink">{s.unanswered.length}</b>
          </span>
          {s.timing && (
            <span>
              开店用时 <b className="text-[15px] text-ink">{fmtSec(s.timing.seconds)}</b>
            </span>
          )}
        </div>

        <div className="flex flex-wrap gap-1.5">
          <a href={shopPath(s.id, s.status !== 'online')} target="_blank" rel="noopener" className={buttonCls('outline', 'sm')}>
            打开
          </a>
          <Button size="sm" onClick={() => void openShop(s.id)}>
            编辑
          </Button>
          <Button size="sm" onClick={() => void openDecor(s.id)}>
            装修
          </Button>
          <Button
            size="sm"
            onClick={() =>
              act.mutate(async () => {
                const shop = await client.shopOwner(s.id);
                downloadBlob(await makePoster(shop, shop.shareUrl), `摊位码_${shop.shopName}.png`);
              })
            }
          >
            摊位码
          </Button>
          {s.status === 'online' ? (
            <Button size="sm" disabled={busy} onClick={() => run(() => client.offline(s.id), '已下线，顾客暂时看不到')}>
              下线
            </Button>
          ) : (
            <Button size="sm" disabled={busy} onClick={() => run(() => client.publish(s.id), '已重新上线')}>
              上线
            </Button>
          )}
          <Button size="sm" variant="danger" disabled={busy} onClick={() => setConfirmDelete(true)}>
            删除
          </Button>
        </div>

        {!!s.insight.length && (
          <div className="border-t border-dashed border-line pt-2">
            <h4 className="mb-1.5 text-[13px] text-warn-ink">顾客最想知道（未答聚类）</h4>
            <div className="flex flex-wrap gap-1.5">
              {s.insight.map((c) => (
                <Chip key={c.topic} tone="accent">
                  {c.label} {c.count}
                </Chip>
              ))}
            </div>
          </div>
        )}

        {!!reservations.length && (
          <div className="border-t border-dashed border-line pt-2">
            <h4 className="mb-1.5 text-[13px] text-warn-ink">留货单（到场付款）</h4>
            <div className="grid gap-2">
              {reservations.map((r) => (
                <div key={r.id} className="flex flex-wrap items-center gap-2 rounded-ctl border border-line bg-card px-3 py-2">
                  <div className="min-w-[160px] flex-1">
                    <b>
                      {r.product} ×{r.qty}
                    </b>{' '}
                    <span className="text-[13px] text-muted">
                      {r.pickup} · {r.contact}
                    </span>
                  </div>
                  <Chip tone={r.status === 'pending' ? 'warn' : 'ok'}>{RESERVATION_LABEL[r.status] ?? r.status}</Chip>
                  {r.status === 'pending' && (
                    <Button size="sm" disabled={busy} onClick={() => run(() => client.manageReservation(s.id, r.id, 'confirm'), '留货单已更新')}>
                      确认
                    </Button>
                  )}
                  {r.status === 'confirmed' && (
                    <Button size="sm" disabled={busy} onClick={() => run(() => client.manageReservation(s.id, r.id, 'done'), '留货单已更新')}>
                      完成
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="danger"
                    disabled={busy}
                    onClick={() => run(() => client.manageReservation(s.id, r.id, 'cancel' as ReservationAction), '留货单已更新')}
                  >
                    取消
                  </Button>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="border-t border-dashed border-line pt-2">
          <h4 className="mb-1.5 text-[13px] text-warn-ink">熟客集章确认</h4>
          <div className="flex flex-wrap items-center gap-2">
            <Input
              className="w-auto min-w-[140px] flex-1"
              maxLength={6}
              inputMode="numeric"
              placeholder="顾客出示的集章码"
              aria-label="顾客出示的集章码"
              value={stamp}
              onChange={(e) => setStamp(e.target.value)}
            />
            <Button
              size="sm"
              disabled={busy}
              onClick={() => {
                const code = stamp.trim();
                if (!code) {
                  toast('先填顾客出示的集章码', true);
                  return;
                }
                act.mutate(async () => {
                  const r = await client.stampConfirm(s.id, code);
                  toast(`已盖章 ${r.count}/${r.reward}`);
                  setStamp('');
                });
              }}
            >
              盖章
            </Button>
          </div>
        </div>

        {!!s.unanswered.length && (
          <div className="border-t border-dashed border-line pt-2">
            <h4 className="mb-1.5 text-[13px] text-warn-ink">顾客问过、店铺没答上的问题</h4>
            {s.unanswered.map((u) => (
              <div key={u.q} className="mb-1.5 grid gap-1.5 rounded-xl border border-[#f1e0bb] bg-[#fffaf0] px-2.5 py-2 dark:border-[#5c4a2a] dark:bg-warn-soft">
                <p className="text-sm font-semibold">顾客问：{u.q}</p>
                <div className="flex gap-1.5">
                  <Input
                    className="min-w-0 flex-1 py-1.5 text-sm"
                    placeholder="补一句回答（只写真实情况）"
                    aria-label="补充回答"
                    maxLength={90}
                    value={answers[u.q] ?? ''}
                    onChange={(e) => setAnswers({ ...answers, [u.q]: e.target.value })}
                  />
                  <Button
                    size="sm"
                    disabled={busy}
                    onClick={() => {
                      const a = (answers[u.q] ?? '').trim();
                      if (!a) {
                        toast('先写一句回答', true);
                        return;
                      }
                      run(() => client.addFaq(s.id, u.q, a), '已补充，店铺智能体以后会这样答');
                    }}
                  >
                    补充
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}

        {!!s.recent.length && (
          <details className="text-[13px] text-muted">
            <summary className="cursor-pointer">最近的问答 {s.recent.length} 条</summary>
            <ul className="mt-1.5 grid gap-1.5">
              {s.recent.map((r, i) => (
                <li key={i}>
                  问：{r.q}
                  <br />
                  <span>答：{r.a}</span>
                </li>
              ))}
            </ul>
          </details>
        )}
      </div>

      <ConfirmDialog
        open={confirmDelete}
        title="删除这家店？"
        description={`「${s.shopName}」的店铺页和图片都会清掉，删除后无法恢复。`}
        confirmText="删除"
        danger
        onCancel={() => setConfirmDelete(false)}
        onConfirm={() => {
          setConfirmDelete(false);
          run(() => client.remove(s.id), '已删除');
        }}
      />
    </article>
  );
}

/** 我的小店：看店、提问、留货、集章；顾客没答上的问题，补一句，智能体下次会答 */
export function MineView() {
  const mine = useQuery({ queryKey: ['mine'], queryFn: client.mine, refetchOnMount: 'always' });
  const shops = mine.data?.shops ?? [];
  return (
    <div>
      <div className="mx-auto max-w-[1280px] px-7 pt-6 pb-2 max-[640px]:px-3.5">
        <h1 className="text-[28px] font-extrabold">我的小店</h1>
        <p className="text-muted">看店、提问、留货、集章。顾客没答上的问题，补一句，智能体下次会答。</p>
      </div>
      <div className="mx-auto grid max-w-[1280px] grid-cols-[repeat(auto-fill,minmax(360px,1fr))] gap-4 px-7 pt-2 pb-12 max-[640px]:grid-cols-1 max-[640px]:px-3.5">
        {shops.map((s) => (
          <MineCard key={s.id} s={s} />
        ))}
        {mine.isLoading && <p className="text-muted">正在打开你的小店…</p>}
        {mine.isError && <p className="text-bad">没打开成功，请刷新再试。</p>}
        {!mine.isLoading && !mine.isError && !shops.length && <p className="text-muted">还没有店铺，先去开一家吧。</p>}
      </div>
    </div>
  );
}
