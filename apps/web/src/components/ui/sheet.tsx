'use client';

import { X } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { cn } from '@/lib/cn';
import { IconButton } from './button';

/** Open sheets, top-most last; only the top sheet handles Escape and focus trapping. */
const stack: symbol[] = [];

/**
 * One overlay primitive:
 *  - variant "drawer": right slide-over on desktop, bottom sheet on mobile.
 *  - variant "modal": centered dialog on desktop, bottom sheet on mobile.
 */
export function Sheet({
  open, onClose, title, description, children, footer, variant = 'drawer', size = 'md', headerAction,
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  description?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  variant?: 'drawer' | 'modal';
  size?: 'sm' | 'md' | 'lg';
  headerAction?: ReactNode;
}) {
  const [mounted, setMounted] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  const titleId = useId();
  const descriptionId = useId();

  useEffect(() => {
    onCloseRef.current = onClose;
  });

  useEffect(() => setMounted(true), []);

  useEffect(() => {
    if (!open) return;
    const previousFocus = document.activeElement as HTMLElement | null;
    const token = Symbol('sheet');
    stack.push(token);
    document.body.style.overflow = 'hidden';

    const focusTimer = window.setTimeout(() => {
      const panel = panelRef.current;
      if (!panel) return;
      const preferred = panel.querySelector<HTMLElement>('[data-autofocus]');
      (preferred ?? panel).focus({ preventScroll: true });
    }, 30);

    const onKey = (event: KeyboardEvent) => {
      if (stack[stack.length - 1] !== token) return;
      if (event.key === 'Escape') {
        event.stopPropagation();
        onCloseRef.current();
        return;
      }
      if (event.key !== 'Tab' || !panelRef.current) return;
      const focusable = [...panelRef.current.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      )].filter((element) => element.offsetParent !== null);
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKey);

    return () => {
      window.clearTimeout(focusTimer);
      document.removeEventListener('keydown', onKey);
      stack.splice(stack.indexOf(token), 1);
      if (stack.length === 0) document.body.style.overflow = '';
      previousFocus?.focus?.({ preventScroll: true });
    };
  }, [open]);

  if (!mounted || !open) return null;

  const widths = { sm: 'md:max-w-[400px]', md: 'md:max-w-[460px]', lg: 'md:max-w-[560px]' };

  return createPortal(
    <div className="fixed inset-0 z-[60]">
      <div className="pg-fade-in absolute inset-0 bg-[var(--pg-overlay)]" onClick={onClose} aria-hidden />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descriptionId : undefined}
        tabIndex={-1}
        className={cn(
          'absolute flex flex-col bg-surface text-ink shadow-pop outline-none',
          // Mobile: bottom sheet.
          'pg-slide-up inset-x-0 bottom-0 max-h-[92dvh] rounded-t-2xl',
          variant === 'drawer'
            ? cn('md:pg-slide-right md:inset-y-0 md:left-auto md:right-0 md:h-full md:max-h-none md:w-full md:rounded-none md:rounded-l-2xl', widths[size])
            : cn('md:pg-pop-in md:inset-x-auto md:bottom-auto md:left-1/2 md:top-1/2 md:max-h-[86vh] md:w-full md:-translate-x-1/2 md:-translate-y-1/2 md:rounded-2xl', widths[size]),
        )}
      >
        <div className="mx-auto mt-2.5 h-1 w-10 shrink-0 rounded-full bg-track md:hidden" aria-hidden />
        <header className="flex shrink-0 items-start justify-between gap-3 border-b border-line px-5 pb-4 pt-3 md:px-6 md:pt-5">
          <div className="min-w-0">
            <h2 id={titleId} className="text-lg font-bold tracking-[-0.01em]">{title}</h2>
            {description ? <p id={descriptionId} className="mt-0.5 text-sm text-ink-2">{description}</p> : null}
          </div>
          <div className="flex items-center gap-1">
            {headerAction}
            <IconButton label="Close" size="sm" tone="subtle" onClick={onClose}>
              <X className="size-4" aria-hidden />
            </IconButton>
          </div>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-5 md:px-6">{children}</div>
        {footer ? (
          <footer className="shrink-0 border-t border-line px-5 py-4 pb-[calc(16px+env(safe-area-inset-bottom))] md:px-6 md:pb-4">{footer}</footer>
        ) : null}
      </div>
    </div>,
    document.body,
  );
}
