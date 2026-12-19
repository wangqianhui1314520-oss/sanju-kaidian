import { useState, type ReactNode } from 'react';
import { useMutation } from '@tanstack/react-query';
import { CalendarPlus, Clock, Info, MapPin, Wallet } from 'lucide-react';
import { client } from '@/lib/api';
import { shopPath } from '@/lib/format';
import { toast } from '@/lib/toast';
import { cn } from '@/lib/utils';
import { Button, buttonCls } from '@/components/ui/button';
import type { BlockProps } from '../types';

/** 介绍与出摊信息：营业状态、一句话介绍、摊位/时间/付款/须知，出摊提醒订阅 */
export function FactsBlock({ shop }: BlockProps) {
  const { open } = shop;
  return (
    <section data-block="facts" className="relative z-3 mx-3.5 -mt-[22px] rounded-block bg-card px-4 pt-4 pb-2.5 shadow-pop">
      {open.open !== null && (
        <span
          className={cn(
            'mb-2 inline-flex items-center gap-1.5 rounded-full px-3 py-0.5 text-[13px] font-bold',
            open.open ? 'bg-ok-soft text-ok' : 'bg-[#eef0f2] text-[#5b6670] dark:bg-line-2 dark:text-ink-2',
          )}
        >
          <span className={cn('size-2 rounded-full bg-current', open.open && 'dot-pulse')} aria-hidden />
          {open.text}
        </span>
      )}
      {shop.intro && <p className="text-[15px] text-ink-2">{shop.intro}</p>}

      <ul className="mt-2.5 border-t border-dashed border-line">
        <Fact icon={<MapPin />}>
          <b className="font-semibold text-ink">{shop.stall || '黎黄陂路 OPC 市集'}</b>
        </Fact>
        {shop.hoursText && (
          <Fact icon={<Clock />}>
            <span>{shop.hoursText}</span>
          </Fact>
        )}
        {shop.payment.length > 0 && (
          <Fact icon={<Wallet />}>
            <span className="flex flex-wrap gap-1.5">
              {shop.payment.map((p) => (
                <span key={p} className="rounded-full bg-t-soft px-2 text-[12.5px] text-t-ink">
                  {p}
                </span>
              ))}
            </span>
          </Fact>
        )}
        {shop.notes.map((n, i) => (
          <Fact key={i} icon={<Info />}>
            <span>{n}</span>
          </Fact>
        ))}
      </ul>

      <SubscribeRow shop={shop} />
    </section>
  );
}

function Fact({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <li className="flex items-start gap-2.5 border-b border-dashed border-line py-2.5 text-sm last:border-b-0">
      <span className="mt-0.5 size-[18px] shrink-0 text-t [&>svg]:size-full" aria-hidden>
        {icon}
      </span>
      {children}
    </li>
  );
}

function SubscribeRow({ shop }: { shop: BlockProps['shop'] }) {
  const [contact, setContact] = useState('');
  const sub = useMutation({
    mutationFn: () => client.subscribe(shop.id, contact.trim()),
    onSuccess: () => {
      toast(contact.trim() ? '已订阅，出摊会提醒你' : '已记下，出摊动态见店铺页');
      setContact('');
    },
    onError: (e: Error) => toast(e.message, true),
  });
  return (
    <div className="mt-2.5 flex flex-wrap items-center gap-2">
      <input
        value={contact}
        onChange={(e) => setContact(e.target.value)}
        maxLength={40}
        placeholder="留个微信或手机号，出摊提醒你（选填）"
        aria-label="订阅联系方式"
        className="min-w-[140px] flex-1 rounded-full border border-line bg-card px-3.5 py-2 outline-none focus:border-t-2"
      />
      <Button size="sm" onClick={() => sub.mutate()} disabled={sub.isPending}>
        订阅出摊
      </Button>
      <a href={`${shopPath(shop.id)}/calendar.ics`} className={buttonCls('ghost', 'sm')}>
        <CalendarPlus className="size-4" aria-hidden />
        加入日历
      </a>
    </div>
  );
}
