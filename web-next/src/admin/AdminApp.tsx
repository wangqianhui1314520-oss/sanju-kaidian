import { useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { client } from '@/lib/api';
import { fmtWhen, STATUS_LABEL } from '@/lib/format';
import { toast } from '@/lib/toast';
import { ThemeToggle } from '@/lib/theme';
import { Button, buttonCls } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Chip, ConfirmDialog } from '@/components/ui/misc';
import { LoginBox } from '@/components/LoginBox';

function Stat({ n, label }: { n: number; label: string }) {
  return (
    <div className="rounded-card border border-line bg-card p-4 shadow-card">
      <b className="block text-[28px] tabular-nums text-t">{n}</b>
      <span className="text-[13px] text-muted">{label}</span>
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mb-4 rounded-card border border-line bg-card p-4 shadow-card">
      <h2 className="mb-3 text-base font-extrabold">{title}</h2>
      {children}
    </section>
  );
}

function Console({ meName, onLogout }: { meName: string; onLogout: () => void }) {
  const qc = useQueryClient();
  const overview = useQuery({ queryKey: ['admin', 'overview'], queryFn: client.adminOverview });
  const owners = useQuery({ queryKey: ['admin', 'owners'], queryFn: client.adminOwners });
  const markets = useQuery({ queryKey: ['admin', 'markets'], queryFn: client.adminMarkets });
  const refresh = () => void qc.invalidateQueries({ queryKey: ['admin'] });

  const shopAct = useMutation({
    mutationFn: ({ id, action }: { id: string; action: 'approve' | 'offline' }) => client.adminShopAction(id, action),
    onSuccess: (_d, v) => {
      toast(v.action === 'approve' ? '已复核上线' : '已强制下线');
      setForceOffline(null);
      refresh();
    },
    onError: (e: Error) => toast(e.message, true),
  });
  const [forceOffline, setForceOffline] = useState<{ id: string; name: string } | null>(null);

  const [invite, setInvite] = useState({ name: '', phone: '' });
  const [invited, setInvited] = useState<{ name: string; phone: string; password: string } | null>(null);
  const inviteM = useMutation({
    mutationFn: () => client.inviteOwner(invite.name.trim(), invite.phone.trim()),
    onSuccess: (o) => {
      setInvited(o);
      setInvite({ name: '', phone: '' });
      refresh();
    },
    onError: (e: Error) => toast(e.message, true),
  });

  const [removeOwner, setRemoveOwner] = useState<{ id: string; name: string } | null>(null);
  const removeM = useMutation({
    mutationFn: (id: string) => client.removeOwner(id),
    onSuccess: () => {
      toast('已移除');
      setRemoveOwner(null);
      refresh();
    },
    onError: (e: Error) => toast(e.message, true),
  });

  const marketM = useMutation({
    mutationFn: ({ id, modules }: { id: string; modules: { booking: boolean; stamp: boolean } }) => client.saveMarket(id, { modules }),
    onSuccess: () => {
      toast('市集设置已更新');
      refresh();
    },
    onError: (e: Error) => toast(e.message, true),
  });

  const [newMarket, setNewMarket] = useState({ name: '', place: '' });
  const addMarketM = useMutation({
    mutationFn: () => client.addMarket(newMarket.name.trim(), newMarket.place.trim()),
    onSuccess: () => {
      toast('已新建市集');
      setNewMarket({ name: '', place: '' });
      refresh();
    },
    onError: (e: Error) => toast(e.message, true),
  });

  const d = overview.data;
  const clusters = d?.unansweredClusters ?? [];
  const max = Math.max(1, ...clusters.map((c) => c.count));

  return (
    <div className="mx-auto max-w-[1080px] px-[18px] pt-5 pb-16">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-[22px] font-extrabold">市集运营方管理台</h1>
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded-full bg-line-2 px-3 py-1 text-[13px] text-ink-2">{meName} · 运营方</span>
          <ThemeToggle />
          <Button size="sm" onClick={onLogout}>
            退出
          </Button>
          <a href="/market" target="_blank" rel="noopener" className={buttonCls('outline', 'sm')}>
            市集总览 ↗
          </a>
        </div>
      </div>

      <div className="mb-5 grid grid-cols-[repeat(auto-fit,minmax(128px,1fr))] gap-3">
        <Stat n={d?.shops.total ?? 0} label="店铺总数" />
        <Stat n={d?.shops.online ?? 0} label="在线" />
        <Stat n={d?.shops.draft ?? 0} label="草稿" />
        <Stat n={d?.shops.offline ?? 0} label="已下线" />
        <Stat n={d?.views ?? 0} label="总浏览" />
        <Stat n={d?.questions ?? 0} label="总提问" />
        <Stat n={d?.owners.length ?? 0} label="摊主数" />
      </div>

      <Section title="顾客最想知道什么（未答问题热力）">
        {clusters.length ? (
          clusters.map((c) => (
            <div key={c.topic} className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-line-2 py-2 last:border-b-0">
              <span className="w-[90px] font-semibold">{c.label}</span>
              <span className="h-2 min-w-0 flex-1 overflow-hidden rounded-full bg-line-2">
                <span className="block h-full rounded-full bg-t-2" style={{ width: `${Math.round((c.count / max) * 100)}%` }} />
              </span>
              <b className="tabular-nums">{c.count}</b>
              <span className="basis-full text-[12px] text-muted">{c.examples.join(' ／ ')}</span>
            </div>
          ))
        ) : (
          <p className="text-[13px] text-muted">还没有未答问题。顾客问到店主没提到的，会自动聚到这里。</p>
        )}
      </Section>

      <Section title="店铺管理">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] border-collapse text-sm">
            <thead>
              <tr className="text-left text-[13px] text-muted">
                {['店铺', '摊主', '状态', '可信', '浏览', '操作'].map((h) => (
                  <th key={h} className="border-b border-line-2 px-2.5 py-2 font-semibold">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {d?.shopList.map((x) => (
                <tr key={x.id} className="border-b border-line-2 last:border-b-0">
                  <td className="px-2.5 py-2">
                    <a
                      href={`/s/${x.id}${x.status === 'online' ? '' : '?preview=1'}`}
                      target="_blank"
                      rel="noopener"
                      className="font-semibold text-t hover:underline"
                    >
                      {x.shopName}
                    </a>
                    {x.sample && <Chip className="ml-1.5">样例</Chip>}
                  </td>
                  <td className="px-2.5 py-2">{x.owner || '—'}</td>
                  <td className="px-2.5 py-2">
                    <Chip tone={x.status === 'online' ? 'ok' : x.status === 'offline' ? 'bad' : 'warn'}>
                      {STATUS_LABEL[x.status] ?? x.status}
                    </Chip>
                  </td>
                  <td className="px-2.5 py-2">{x.verified ? <span className="font-bold text-ok">已核对</span> : <span className="text-muted">—</span>}</td>
                  <td className="px-2.5 py-2 tabular-nums">{x.views}</td>
                  <td className="space-x-1.5 px-2.5 py-2 whitespace-nowrap">
                    <a href={`/s/${x.id}/trace`} target="_blank" rel="noopener" className={buttonCls('outline', 'sm')}>
                      溯源
                    </a>
                    {x.status !== 'online' && (
                      <Button size="sm" disabled={shopAct.isPending} onClick={() => shopAct.mutate({ id: x.id, action: 'approve' })}>
                        复核上线
                      </Button>
                    )}
                    {x.status === 'online' && (
                      <Button size="sm" variant="danger" onClick={() => setForceOffline({ id: x.id, name: x.shopName })}>
                        强制下线
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
              {!d?.shopList.length && (
                <tr>
                  <td colSpan={6} className="px-2.5 py-4 text-muted">
                    还没有店铺
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Section>

      <Section title="摊主管理">
        {owners.data?.owners.length ? (
          <div className="grid gap-2">
            {owners.data.owners.map((o) => (
              <div key={o.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-ctl border border-line px-3 py-2">
                <b>{o.name}</b>
                <span className="text-muted">{o.phone}</span>
                <span className="text-[13px] text-muted">入驻 {fmtWhen(o.createdAt)}</span>
                <Button size="sm" variant="danger" className="ml-auto" onClick={() => setRemoveOwner({ id: o.id, name: o.name })}>
                  移除
                </Button>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-[13px] text-muted">还没有摊主，用下面的表单邀请入驻。</p>
        )}
        <form
          className="mt-3 flex flex-wrap items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            inviteM.mutate();
          }}
        >
          <Input className="w-auto min-w-[140px] flex-1" maxLength={12} placeholder="摊主称呼，如 老周" value={invite.name} onChange={(e) => setInvite({ ...invite, name: e.target.value })} />
          <Input className="w-auto min-w-[160px] flex-1" maxLength={20} placeholder="手机号（登录账号）" value={invite.phone} onChange={(e) => setInvite({ ...invite, phone: e.target.value })} />
          <Button type="submit" variant="primary" size="sm" disabled={inviteM.isPending}>
            邀请入驻
          </Button>
        </form>
        {invited && (
          <p className="mt-2 text-[13px] text-ink-2">
            已邀请 <b>{invited.name}</b>（账号 {invited.phone}），初始密码：<b className="text-t">{invited.password}</b> —— 请当面告知摊主，仅显示这一次。
          </p>
        )}
      </Section>

      <Section title="市集设置">
        <div className="grid gap-2.5">
          {markets.data?.markets.map((m) => (
            <div key={m.id} className="rounded-ctl border border-line px-3 py-2.5">
              <b>{m.name}</b> <span className="text-[13px] text-muted">{m.place}</span>
              <div className="mt-2 flex flex-wrap items-center gap-4">
                {(['booking', 'stamp'] as const).map((key) => (
                  <label key={key} className="inline-flex items-center gap-1.5 text-sm font-semibold">
                    <input
                      type="checkbox"
                      className="size-4 accent-[var(--t-btn)]"
                      checked={m.modules[key]}
                      disabled={marketM.isPending}
                      onChange={(e) => marketM.mutate({ id: m.id, modules: { ...m.modules, [key]: e.target.checked } })}
                    />
                    {key === 'booking' ? '开放留货' : '开放集章'}
                  </label>
                ))}
              </div>
            </div>
          ))}
        </div>
        <form
          className="mt-3 flex flex-wrap items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            addMarketM.mutate();
          }}
        >
          <Input className="w-auto min-w-[140px] flex-1" maxLength={24} placeholder="新市集名称" value={newMarket.name} onChange={(e) => setNewMarket({ ...newMarket, name: e.target.value })} />
          <Input className="w-auto min-w-[140px] flex-1" maxLength={24} placeholder="地点（选填）" value={newMarket.place} onChange={(e) => setNewMarket({ ...newMarket, place: e.target.value })} />
          <Button type="submit" size="sm" disabled={addMarketM.isPending}>
            新建市集
          </Button>
        </form>
      </Section>

      <ConfirmDialog
        open={!!forceOffline}
        title="强制下线这家店？"
        description={`「${forceOffline?.name}」下线后顾客扫码会看到“没有找到这家小店”，摊主可以再上线。`}
        confirmText="强制下线"
        danger
        onCancel={() => setForceOffline(null)}
        onConfirm={() => forceOffline && shopAct.mutate({ id: forceOffline.id, action: 'offline' })}
      />
      <ConfirmDialog
        open={!!removeOwner}
        title="移除该摊主账号？"
        description={`「${removeOwner?.name}」将无法再登录。其店铺仍保留，由运营方代管。`}
        confirmText="移除"
        danger
        onCancel={() => setRemoveOwner(null)}
        onConfirm={() => removeOwner && removeM.mutate(removeOwner.id)}
      />
    </div>
  );
}

/** 运营方管理台：总览、店铺审核、摊主邀请、市集设置 */
export function AdminApp() {
  const qc = useQueryClient();
  const me = useQuery({ queryKey: ['me'], queryFn: client.me });
  const logout = useMutation({
    mutationFn: client.logout,
    onSuccess: () => void qc.invalidateQueries(),
  });

  if (me.isLoading) return <div className="studio-bg min-h-dvh" />;

  if (!me.data || me.data.role === 'guest') {
    return (
      <div className="studio-bg min-h-dvh">
        <LoginBox
          title="运营方登录"
          description="管理整条街的市集：招商、审核、摊位与数据。"
          hint="本机启动时控制台会打印初始密码（也存在 data/.admin_pass）。摊主账号由运营方在下方邀请生成。"
          defaultPhone="admin"
          phoneLabel="账号"
          onDone={() => void qc.invalidateQueries()}
        />
      </div>
    );
  }

  const meName = me.data.role === 'local' ? '本机管理' : me.data.name;
  return (
    <div className="studio-bg min-h-dvh">
      <Console meName={meName} onLogout={() => logout.mutate()} />
    </div>
  );
}
