import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { client } from '@/lib/api';
import type { BlockProps } from '../types';
import { BlockHead } from './Hero';

/* 集章码：顾客手机本机随机生成并记住，摊主凭码确认盖章，避免自己刷章 */
const KEY = 'santou_stamp_code';
function stampCode(): string {
  const fresh = String(Math.floor(1000 + Math.random() * 9000));
  try {
    let c = localStorage.getItem(KEY);
    if (!c) {
      c = fresh;
      localStorage.setItem(KEY, c);
    }
    return c;
  } catch {
    return fresh;
  }
}

/** 熟客集章：买一次盖一章，把集章码给摊主确认 */
export function StampBlock({ shop }: BlockProps) {
  const code = useMemo(stampCode, []);
  const online = shop.status === 'online';
  const { data } = useQuery({
    queryKey: ['stamp', shop.id, code],
    queryFn: () => client.stamp(shop.id, code),
    enabled: online,
    retry: false,
  });
  const reward = data?.reward ?? shop.stampReward ?? 6;
  const count = data?.count ?? 0;

  return (
    <section data-block="stamp" className="mx-3.5 mt-[18px]" aria-labelledby="stamp-title">
      <BlockHead id="stamp-title" title="熟客集章" note={`集满 ${reward} 章有小礼`} />
      <p className="text-[13px] text-muted">买一次盖一章，把下面的集章码给摊主确认，集满有小礼。</p>
      <div className="mt-3 flex flex-wrap items-center gap-4">
        <span className="text-[30px] font-extrabold tracking-[4px] tabular-nums text-t">{online ? code : '上线后生成'}</span>
        <div className="flex gap-1.5" aria-label={`已集 ${count} 章，共 ${reward} 章`}>
          {Array.from({ length: reward }, (_, i) => (
            <span
              key={i}
              className={
                i < count
                  ? 'inline-flex size-[22px] items-center justify-center rounded-full border-2 border-t-btn bg-t-btn text-[12px] text-white'
                  : 'inline-flex size-[22px] items-center justify-center rounded-full border-2 border-t-2 text-[12px]'
              }
            >
              {i < count ? '✓' : ''}
            </span>
          ))}
        </div>
      </div>
    </section>
  );
}
