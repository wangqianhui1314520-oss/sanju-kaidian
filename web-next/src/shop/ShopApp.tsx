import { useEffect, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { client } from '@/lib/api';
import { ShopSchema, type Shop } from '@/lib/schemas';
import { buttonCls } from '@/components/ui/button';
import { ShopRenderer } from './ShopRenderer';

/** 服务端直出时把店铺数据塞在 <script type="application/json" id="santou-shop"> 里，页面不用再等一次接口 */
function readInjected(): Shop | undefined {
  const el = document.getElementById('santou-shop');
  if (!el?.textContent) return undefined;
  try {
    const r = ShopSchema.safeParse(JSON.parse(el.textContent));
    return r.success ? r.data : undefined;
  } catch {
    return undefined;
  }
}

export function ShopApp() {
  const id = location.pathname.match(/^\/s\/([a-z0-9-]+)/)?.[1];
  const preview = new URLSearchParams(location.search).get('preview') === '1';
  const injected = useMemo(readInjected, []);

  const { data, isLoading, isError } = useQuery({
    queryKey: ['shop', id, preview],
    queryFn: () => client.shop(id!, preview),
    enabled: !!id && !injected,
    initialData: injected,
    staleTime: injected ? 60_000 : 0,
  });

  useEffect(() => {
    if (id && !preview) void client.view(id);
  }, [id, preview]);

  useEffect(() => {
    if (data) document.title = `${data.shopName} · ${data.marketName || '黎黄陂路 OPC 市集'}`;
  }, [data]);

  if (!id || isError) {
    return (
      <div className="shop-bg min-h-dvh">
        <div className="mx-auto max-w-[460px] px-6 pt-20 text-center">
          <h1 className="mb-2 text-[22px] font-extrabold">没有找到这家小店</h1>
          <p className="text-muted">可能还没上线，或者摊主已经收摊下线了。</p>
          <p className="mt-4">
            <a href="/market" className={buttonCls()}>
              逛逛黎黄陂路 OPC 市集
            </a>
          </p>
        </div>
      </div>
    );
  }

  if (isLoading || !data) {
    return (
      <div className="shop-bg min-h-dvh">
        <div className="mx-auto max-w-[460px] px-6 pt-20 text-center text-muted" aria-busy="true">
          正在打开小店…
        </div>
      </div>
    );
  }

  return (
    <div className="shop-bg min-h-dvh">
      <ShopRenderer shop={data} />
    </div>
  );
}
