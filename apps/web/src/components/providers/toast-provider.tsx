'use client';

import { CircleAlert, CircleCheck } from 'lucide-react';
import { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';

type ToastTone = 'default' | 'error' | 'success';
interface Toast {
  id: number;
  message: string;
  tone: ToastTone;
  action?: { label: string; onClick: () => void };
}

interface ToastContextValue {
  toast: (message: string, options?: { tone?: ToastTone; action?: Toast['action'] }) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const nextId = useRef(1);

  const dismiss = useCallback((id: number) => setToasts((all) => all.filter((item) => item.id !== id)), []);

  const toast = useCallback<ToastContextValue['toast']>((message, options = {}) => {
    const id = nextId.current++;
    setToasts((all) => [...all.slice(-2), { id, message, tone: options.tone ?? 'default', action: options.action }]);
    window.setTimeout(() => dismiss(id), options.action ? 6000 : 3600);
  }, [dismiss]);

  const value = useMemo(() => ({ toast }), [toast]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div
        aria-live="polite"
        className="pointer-events-none fixed inset-x-0 bottom-[calc(76px+env(safe-area-inset-bottom))] z-[70] flex flex-col items-center gap-2 px-4 md:bottom-6"
      >
        {toasts.map((item) => (
          <div
            key={item.id}
            role={item.tone === 'error' ? 'alert' : 'status'}
            className="pg-pop-in pointer-events-auto flex max-w-md items-center gap-3 rounded-full bg-surface py-3 pl-4 pr-5 text-sm font-medium text-ink shadow-pop"
          >
            {item.tone === 'error' ? (
              <CircleAlert className="size-[18px] shrink-0 text-miss" aria-hidden />
            ) : item.tone === 'success' ? (
              <CircleCheck className="size-[18px] shrink-0 text-done" aria-hidden />
            ) : null}
            <span>{item.message}</span>
            {item.action ? (
              <button
                type="button"
                className="ml-1 font-semibold underline underline-offset-2"
                onClick={() => {
                  item.action?.onClick();
                  dismiss(item.id);
                }}
              >
                {item.action.label}
              </button>
            ) : null}
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const context = useContext(ToastContext);
  if (!context) throw new Error('useToast must be used inside ToastProvider');
  return context.toast;
}
