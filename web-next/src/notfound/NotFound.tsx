import { buttonCls } from '@/components/ui/button';
import { ThemeToggle } from '@/lib/theme';

export function NotFound() {
  return (
    <div className="studio-bg min-h-dvh">
      <main className="mx-auto max-w-[560px] px-6 pt-24 text-center">
        <div className="mb-4 flex justify-center">
          <ThemeToggle />
        </div>
        <h1 className="text-2xl font-extrabold">这一页没有找到</h1>
        <p className="mt-2 text-muted">可能链接不完整，或者这家小摊已经收摊下线了。</p>
        <p className="mt-5">
          <a href="/market" className={buttonCls('primary')}>
            逛逛黎黄陂路 OPC 市集
          </a>
        </p>
      </main>
    </div>
  );
}
