import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export const DAYS = '一二三四五六日';

export const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** 把文本按字数截断，末尾补省略号（表格、卡片里省地方用） */
export function ellipsis(text: string, max: number) {
  return text.length > max ? text.slice(0, max) + '…' : text;
}
