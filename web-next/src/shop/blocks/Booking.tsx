import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { client } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/input';
import { StatusLine } from '@/components/ui/misc';
import type { BlockProps } from '../types';
import { BlockHead } from './Hero';

/** 留货预订：先留一份，到摊位报联系方式取货付款（不在线收款） */
export function BookingBlock({ shop }: BlockProps) {
  const [form, setForm] = useState({ product: shop.products[0]?.name ?? '', qty: 1, pickup: '', contact: '' });
  const [status, setStatus] = useState<{ text: string; bad: boolean } | null>(null);

  const reserve = useMutation({
    mutationFn: () =>
      client.reserve(shop.id, {
        product: form.product,
        qty: Number(form.qty) || 1,
        pickup: form.pickup.trim(),
        contact: form.contact.trim(),
      }),
    onSuccess: () => {
      setStatus({ text: '已留货！到摊位报联系方式取货付款。', bad: false });
      setForm((f) => ({ ...f, qty: 1, pickup: '', contact: '' }));
    },
    onError: (e: Error) => setStatus({ text: e.message, bad: true }),
  });

  return (
    <section data-block="booking" className="mx-3.5 mt-[18px]" aria-labelledby="book-title">
      <BlockHead id="book-title" title="留货预订" note="到场付款 · 不在线收款" />
      <p className="text-[13px] text-muted">先留一份，到摊位报联系方式取货付款。</p>
      <form
        className="mt-3 grid gap-2.5"
        onSubmit={(e) => {
          e.preventDefault();
          reserve.mutate();
        }}
      >
        <div className="grid grid-cols-2 gap-2.5">
          <label className="grid gap-1 text-[13px] font-semibold text-ink-2">
            商品
            <Select value={form.product} onChange={(e) => setForm({ ...form, product: e.target.value })}>
              {shop.products.map((p, i) => (
                <option key={i} value={p.name}>
                  {p.name}
                </option>
              ))}
            </Select>
          </label>
          <label className="grid gap-1 text-[13px] font-semibold text-ink-2">
            数量
            <Input
              type="number"
              min={1}
              max={20}
              value={form.qty}
              onChange={(e) => setForm({ ...form, qty: Number(e.target.value) })}
            />
          </label>
        </div>
        <label className="grid gap-1 text-[13px] font-semibold text-ink-2">
          取货时间
          <Input
            maxLength={40}
            placeholder="如：周六下午3点左右"
            value={form.pickup}
            onChange={(e) => setForm({ ...form, pickup: e.target.value })}
          />
        </label>
        <label className="grid gap-1 text-[13px] font-semibold text-ink-2">
          联系方式
          <Input
            maxLength={40}
            placeholder="微信或手机号，摊主好确认"
            value={form.contact}
            onChange={(e) => setForm({ ...form, contact: e.target.value })}
          />
        </label>
        <Button type="submit" variant="primary" disabled={reserve.isPending} className="justify-self-start">
          留一份
        </Button>
      </form>
      <StatusLine bad={status?.bad}>{status?.text}</StatusLine>
    </section>
  );
}
