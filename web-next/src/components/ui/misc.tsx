import { useEffect, useRef, type ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { Button } from './button';

type Tone = 'plain' | 'ok' | 'warn' | 'bad' | 'accent';

const TONE: Record<Tone, string> = {
  plain: 'bg-line-2 text-ink-2',
  ok: 'bg-ok-soft text-ok',
  warn: 'bg-warn-soft text-warn-ink',
  bad: 'bg-bad-soft text-bad',
  accent: 'bg-t-soft text-t',
};

/** 小标签：状态、计数、提示 */
export function Chip({ tone = 'plain', className, children }: { tone?: Tone; className?: string; children: ReactNode }) {
  return (
    <span className={cn('inline-flex items-center gap-1.5 rounded-full border border-transparent px-2.5 py-0.5 text-[13px]', TONE[tone], className)}>
      {children}
    </span>
  );
}

export function Spinner({ className }: { className?: string }) {
  return <span aria-hidden className={cn('inline-block size-4 animate-spin rounded-full border-[2.5px] border-current border-r-transparent', className)} />;
}

/** 进行中 / 出错的说明行 */
export function StatusLine({ children, bad, className }: { children: ReactNode; bad?: boolean; className?: string }) {
  if (!children) return null;
  return (
    <p role="status" className={cn('mt-3.5 flex items-center gap-2.5 font-semibold', bad ? 'text-bad' : 'text-t', className)}>
      {children}
    </p>
  );
}

export interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description: ReactNode;
  confirmText?: string;
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

/** 危险操作确认框：用原生 <dialog>，焦点锁定、Esc 关闭、背景不可点都由浏览器保证 */
export function ConfirmDialog({ open, title, description, confirmText = '确定', danger, onConfirm, onCancel }: ConfirmDialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open && !el.open) el.showModal();
    else if (!open && el.open) el.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        onCancel();
      }}
      aria-labelledby="confirm-title"
      className="m-auto w-[min(92vw,420px)] rounded-card border border-line bg-card p-6 text-ink shadow-pop backdrop:bg-black/40"
    >
      <h2 id="confirm-title" className="text-lg font-extrabold">
        {title}
      </h2>
      <div className="mt-2 text-sm text-ink-2">{description}</div>
      <div className="mt-5 flex justify-end gap-2">
        <Button onClick={onCancel}>取消</Button>
        <Button variant={danger ? 'danger' : 'primary'} onClick={onConfirm} autoFocus>
          {confirmText}
        </Button>
      </div>
    </dialog>
  );
}
