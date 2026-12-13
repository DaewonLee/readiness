import { useSyncExternalStore } from 'react';

interface Toast {
  id: number;
  text: string;
  kind: 'info' | 'error';
}

let toasts: Toast[] = [];
let nextId = 0;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((fn) => fn());

export function toast(text: string, kind: Toast['kind'] = 'info') {
  const id = ++nextId;
  toasts = [...toasts, { id, text, kind }];
  notify();
  setTimeout(() => dismiss(id), kind === 'error' ? 7000 : 2500);
}

function dismiss(id: number) {
  toasts = toasts.filter((t) => t.id !== id);
  notify();
}

export function Toasts() {
  const list = useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    () => toasts,
  );
  return (
    <div className="toasts" role="status" aria-live="polite">
      {list.map((t) => (
        <button key={t.id} type="button" className={`toast toast-${t.kind}`} onClick={() => dismiss(t.id)}>
          {t.text}
        </button>
      ))}
    </div>
  );
}
