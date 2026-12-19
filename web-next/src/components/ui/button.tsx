import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { cn } from '@/lib/utils';

type Variant = 'primary' | 'outline' | 'ghost' | 'danger';
type Size = 'sm' | 'md' | 'lg';

const VARIANT: Record<Variant, string> = {
  primary:
    'border-transparent bg-linear-to-br from-t-btn to-t-btn-2 text-white shadow-[0_6px_16px_rgba(180,68,42,.28)] hover:shadow-[0_8px_22px_rgba(180,68,42,.36)]',
  outline: 'border-line bg-card text-ink hover:shadow-card',
  ghost: 'border-transparent bg-transparent text-ink-2 hover:bg-line-2',
  danger: 'border-line bg-card text-bad hover:bg-bad-soft',
};

const SIZE: Record<Size, string> = {
  sm: 'min-h-6 px-3 py-1 text-[13px]',
  md: 'min-h-9 px-4 py-2 text-[15px]',
  lg: 'min-h-12 px-7 py-3 text-[17px]',
};

/** 按钮的类名，<a> 也能用（链接长得像按钮时） */
export function buttonCls(variant: Variant = 'outline', size: Size = 'md', className?: string) {
  return cn(
    'inline-flex items-center justify-center gap-2 rounded-full border font-semibold whitespace-nowrap no-underline transition-[transform,box-shadow,background-color,border-color,color] active:translate-y-px disabled:pointer-events-none disabled:opacity-50 disabled:shadow-none',
    VARIANT[variant],
    SIZE[size],
    className,
  );
}

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  children?: ReactNode;
}

export function Button({ variant = 'outline', size = 'md', className, type = 'button', ...props }: ButtonProps) {
  return <button type={type} className={buttonCls(variant, size, className)} {...props} />;
}

/** 只有文字的轻量按钮：+ 加一件商品、删除 */
export function LinkButton({ className, danger, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { danger?: boolean }) {
  return (
    <button
      type="button"
      className={cn(
        'min-h-6 shrink-0 rounded-md px-1.5 py-1 text-sm font-semibold whitespace-nowrap transition-colors',
        danger ? 'text-muted hover:text-bad' : 'text-t hover:underline',
        className,
      )}
      {...props}
    />
  );
}
