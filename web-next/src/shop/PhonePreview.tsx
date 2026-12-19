import type { Shop } from '@/lib/schemas';
import { ShopRenderer } from './ShopRenderer';

/** 手机外壳：里面直接渲染真实的店铺组件（和顾客页同一套），不再用 iframe 整页重载 */
export function PhonePreview({ shop }: { shop: Shop | null }) {
  return (
    <div className="flex flex-col items-center">
      <div className="phone-frame" role="region" aria-label="店铺页预览">
        <div className="phone-notch" aria-hidden />
        <div className="phone-screen">
          {shop ? (
            <div className="phone-scroll">
              <ShopRenderer shop={shop} embedded />
            </div>
          ) : (
            <div className="flex h-full flex-col gap-3 overflow-hidden pb-5" aria-hidden>
              <div className="h-[220px] bg-linear-to-br from-[#f0d9cc] to-[#f6e6d2] dark:from-[#3a2c25] dark:to-[#2f2520]" />
              <div className="mx-5 h-4 rounded-lg bg-[#efe5da] dark:bg-[#2c2420]" />
              <div className="mx-5 h-4 w-1/2 rounded-lg bg-[#efe5da] dark:bg-[#2c2420]" />
              <div className="mx-5 mt-2 grid grid-cols-2 gap-3">
                <span className="h-[170px] rounded-2xl bg-[#f3ebe1] dark:bg-[#2c2420]" />
                <span className="h-[170px] rounded-2xl bg-[#f3ebe1] dark:bg-[#2c2420]" />
              </div>
              <p className="mt-auto text-center text-sm text-muted">店铺会在这里成形</p>
            </div>
          )}
        </div>
      </div>
      <p className="mt-2.5 text-center text-[13px] text-muted">顾客手机上看到的样子</p>
    </div>
  );
}
