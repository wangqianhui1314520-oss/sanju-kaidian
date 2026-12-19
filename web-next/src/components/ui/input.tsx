import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode, SelectHTMLAttributes, TextareaHTMLAttributes } from 'react';
import { cn } from '@/lib/utils';

const CONTROL =
  'w-full rounded-ctl border-[1.5px] border-line bg-surface px-3 py-2 text-[15px] outline-none transition-[border-color,box-shadow] placeholder:text-muted focus:border-t-2 focus:bg-card disabled:opacity-60';

export function Input({ className, ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return <input className={cn(CONTROL, className)} {...props} />;
}

export function Textarea({ className, ...props }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea className={cn(CONTROL, 'resize-y leading-relaxed', className)} {...props} />;
}

export function Select({ className, children, ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select className={cn(CONTROL, 'bg-card', className)} {...props}>
      {children}
    </select>
  );
}

export interface FieldProps {
  label: ReactNode;
  hint?: ReactNode;
  error?: ReactNode;
  htmlFor?: string;
  className?: string;
  children: ReactNode;
}

/** 表单的一格：标签 + 控件 + 出错时的说明 */
export function Field({ label, hint, error, htmlFor, className, children }: FieldProps) {
  return (
    <div className={cn('grid gap-1.5', className)}>
      <label htmlFor={htmlFor} className="text-[13px] font-bold tracking-wide text-muted">
        {label}
        {hint && <span className="ml-2 font-semibold text-warn-ink">{hint}</span>}
      </label>
      {children}
      {error && <p className="text-[13px] text-bad">{error}</p>}
    </div>
  );
}

/** 一组可多选的小开关（付款方式、星期） */
export function ToggleChip({
  on,
  children,
  className,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { on: boolean; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      className={cn(
        'min-h-8 rounded-full border-[1.5px] px-3 text-sm transition-colors',
        on ? 'border-t-btn bg-t-btn text-white' : 'border-line bg-card text-ink-2 hover:border-t-2',
        className,
      )}
      {...props}
    >
      {children}
    </button>
  );
}
