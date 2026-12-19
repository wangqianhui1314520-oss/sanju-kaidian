import { useEffect } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { client } from '@/lib/api';
import type { Me, Status } from '@/lib/schemas';
import { LoginBox } from '@/components/LoginBox';
import { PhonePreview } from '@/shop/PhonePreview';
import { CheckStep } from './CheckStep';
import { DecorView } from './DecorView';
import { DoneStep } from './DoneStep';
import { MineView } from './MineView';
import { SayStep } from './SayStep';
import { Steps } from './Steps';
import { StudioProvider, useStudio } from './state';
import { TopBar } from './TopBar';

function StudioShell({ me, status, mineCount }: { me: Me; status: Status | undefined; mineCount: number }) {
  const { state, preview } = useStudio();

  useEffect(() => {
    history.replaceState(null, '', state.view === 'open' ? location.pathname : `#${state.view}`);
  }, [state.view]);

  return (
    <div className="studio-bg min-h-dvh">
      <TopBar me={me} status={status} mineCount={mineCount} />

      {state.view === 'open' && (
        <main className="mx-auto grid max-w-[1280px] grid-cols-1 items-start gap-7 px-7 pt-5 pb-12 min-[1100px]:grid-cols-[minmax(0,1fr)_392px] max-[640px]:px-3.5">
          <div className="min-w-0">
            <Steps />
            {state.step === 'say' && <SayStep />}
            {state.step === 'check' && <CheckStep />}
            {state.step === 'done' && <DoneStep />}
          </div>
          <aside className="min-[1100px]:sticky min-[1100px]:top-[84px]" aria-label="店铺页预览">
            <PhonePreview shop={preview} />
          </aside>
        </main>
      )}
      {state.view === 'mine' && <MineView />}
      {state.view === 'decor' && <DecorView />}
    </div>
  );
}

/** 摊主开店台：说三句话 → 核对 → 上线；我的小店；装修 */
export function StudioApp() {
  const qc = useQueryClient();
  const me = useQuery({ queryKey: ['me'], queryFn: client.me });
  const authed = !!me.data && me.data.role !== 'guest';
  const status = useQuery({ queryKey: ['status'], queryFn: client.status, enabled: authed });
  const mine = useQuery({ queryKey: ['mine'], queryFn: client.mine, enabled: authed });

  if (me.isLoading) return <div className="studio-bg min-h-dvh" />;

  if (!me.data || !authed) {
    return (
      <div className="studio-bg min-h-dvh">
        <LoginBox
          title="摊主登录"
          description="远程管理小店，本机不用登录。"
          hint="没有账号？找运营方在管理台邀请。"
          onDone={() => void qc.invalidateQueries()}
        />
      </div>
    );
  }

  return (
    <StudioProvider status={status.data}>
      <StudioShell me={me.data} status={status.data} mineCount={mine.data?.shops.length ?? 0} />
    </StudioProvider>
  );
}
