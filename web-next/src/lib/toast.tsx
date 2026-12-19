import { useSyncExternalStore } from 'react';
import { cn } from './utils';

export interface ToastItem {
  id: number;
  text: string;
  bad: boolean;
}

let items: ToastItem[] = [];
let seq = 0;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((fn) => fn());

/** 顶部提示：成功是深色胶囊，出错是红色。最多同时留 3 条。 */
export function toast(text: string, bad = false) {
  const id = ++seq;
  items = [...items.slice(-2), { id, text, bad }];
  emit();
  window.setTimeout(() => {
    items = items.filter((t) => t.id !== id);
    emit();
  }, 2600);
}

function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

const getSnapshot = () => items;

export function Toaster() {
  const list = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  return (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-none fixed inset-x-0 bottom-7 z-50 flex flex-col items-center gap-2 px-4"
    >
      {list.map((t) => (
        <div
          key={t.id}
          className={cn(
            'max-w-[90vw] rounded-full px-4 py-2.5 text-sm shadow-pop',
            t.bad ? 'bg-bad text-white' : 'bg-[#2b2118] text-white dark:bg-[#f4ebe2] dark:text-[#1a1512]',
          )}
        >
          {t.text}
        </div>
      ))}
    </div>
  );
}
