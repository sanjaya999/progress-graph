'use client';

import { forwardRef, useId } from 'react';
import type { InputHTMLAttributes, ReactNode, SelectHTMLAttributes, TextareaHTMLAttributes } from 'react';
import { cn } from '@/lib/cn';
import { clampPercent } from '@/lib/format';
import type { Tone } from '@/lib/format';

/* ---------------------------- Pills ---------------------------- */

export interface PillOption<T extends string> {
  value: T;
  label: ReactNode;
  count?: number;
}

/** Tactile filter pills (Airbnb). Selected state is a solid ink pill. */
export function PillGroup<T extends string>({
  options, value, onChange, label, size = 'md', className,
}: {
  options: Array<PillOption<T>>;
  value: T;
  onChange: (value: T) => void;
  label: string;
  size?: 'sm' | 'md';
  className?: string;
}) {
  return (
    <div role="radiogroup" aria-label={label} className={cn('no-scrollbar -mx-1 flex gap-2 overflow-x-auto px-1 py-1', className)}>
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={selected}
            onClick={() => onChange(option.value)}
            className={cn(
              'inline-flex shrink-0 items-center gap-1.5 rounded-full border font-semibold transition-[background-color,border-color,color,transform,box-shadow] duration-150 active:scale-[0.97]',
              size === 'sm' ? 'h-8 px-3 text-[13px]' : 'h-10 px-4 text-sm',
              selected
                ? 'border-primary bg-primary text-primary-ink'
                : 'border-line bg-surface text-ink shadow-pill hover:border-line-strong',
            )}
          >
            {option.label}
            {option.count !== undefined ? (
              <span className={cn('num text-xs', selected ? 'opacity-70' : 'text-ink-2')}>{option.count}</span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}

/** Two-to-three option segmented toggle. */
export function Segmented<T extends string>({
  options, value, onChange, label, className,
}: {
  options: Array<PillOption<T>>;
  value: T;
  onChange: (value: T) => void;
  label: string;
  className?: string;
}) {
  return (
    <div role="radiogroup" aria-label={label} className={cn('inline-flex rounded-full bg-subtle p-1', className)}>
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={selected}
            onClick={() => onChange(option.value)}
            className={cn(
              'h-8 rounded-full px-3.5 text-[13px] font-semibold transition-[background-color,color,box-shadow,transform] duration-150 active:scale-[0.97]',
              selected ? 'bg-surface text-ink shadow-pill' : 'text-ink-2 hover:text-ink',
            )}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

/* ---------------------------- Fields ---------------------------- */

const fieldBase =
  'w-full rounded-xl border bg-surface px-3.5 text-base text-ink md:text-[15px] placeholder:text-ink-3 transition-[border-color,box-shadow] duration-150 focus:border-ink focus:outline-none focus:ring-1 focus:ring-ink disabled:opacity-50';

export function Field({
  label, error, hint, children, htmlFor, className,
}: {
  label: string;
  error?: string;
  hint?: ReactNode;
  children: ReactNode;
  htmlFor?: string;
  className?: string;
}) {
  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      <label htmlFor={htmlFor} className="text-[13px] font-semibold text-ink">{label}</label>
      {children}
      {error ? (
        <p role="alert" className="text-[13px] font-medium text-miss">{error}</p>
      ) : hint ? (
        <p className="text-[13px] text-ink-2">{hint}</p>
      ) : null}
    </div>
  );
}

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement> & { invalid?: boolean }>(
  function Input({ className, invalid, ...props }, ref) {
    return (
      <input
        ref={ref}
        aria-invalid={invalid || undefined}
        className={cn(fieldBase, 'h-12', invalid ? 'border-miss' : 'border-line-strong', className)}
        {...props}
      />
    );
  },
);

export const TextArea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement> & { invalid?: boolean }>(
  function TextArea({ className, invalid, ...props }, ref) {
    return (
      <textarea
        ref={ref}
        aria-invalid={invalid || undefined}
        className={cn(fieldBase, 'min-h-24 resize-y py-3 leading-relaxed', invalid ? 'border-miss' : 'border-line-strong', className)}
        {...props}
      />
    );
  },
);

export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement>>(
  function Select({ className, children, ...props }, ref) {
    return (
      <select ref={ref} className={cn(fieldBase, 'h-12 border-line-strong pr-3', className)} {...props}>
        {children}
      </select>
    );
  },
);

/** Labeled numeric input used for macros / targets. */
export function NumberField({
  label, value, onChange, suffix, min = 0, step = 'any', error, id,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  suffix?: string;
  min?: number;
  step?: number | 'any';
  error?: string;
  id?: string;
}) {
  const generated = useId();
  const inputId = id ?? generated;
  return (
    <Field label={label} htmlFor={inputId} error={error}>
      <div className="relative">
        <Input
          id={inputId}
          type="number"
          inputMode="decimal"
          min={min}
          step={step}
          value={value}
          invalid={Boolean(error)}
          onChange={(event) => onChange(event.target.value)}
          className={cn('num', suffix ? 'pr-12' : undefined)}
        />
        {suffix ? (
          <span className="pointer-events-none absolute inset-y-0 right-3.5 flex items-center text-[13px] text-ink-2">{suffix}</span>
        ) : null}
      </div>
    </Field>
  );
}

export function Switch({
  checked, onChange, label, disabled,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn(
        'relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors duration-200 disabled:opacity-40',
        checked ? 'bg-primary' : 'bg-track',
      )}
    >
      <span
        className={cn(
          'inline-block size-6 rounded-full shadow-[0_1px_3px_rgba(0,0,0,0.25)] transition-transform duration-200',
          checked ? 'bg-primary-ink' : 'bg-white',
          checked ? 'translate-x-[22px]' : 'translate-x-0.5',
        )}
      />
    </button>
  );
}

/* ---------------------------- Feedback ---------------------------- */

const toneBar: Record<Tone, string> = {
  done: 'bg-done',
  semi: 'bg-semi',
  miss: 'bg-miss',
  neutral: 'bg-ink',
};

export const toneText: Record<Tone, string> = {
  done: 'text-done',
  semi: 'text-semi',
  miss: 'text-miss',
  neutral: 'text-ink',
};

export const toneSoft: Record<Tone, string> = {
  done: 'bg-done-soft text-done',
  semi: 'bg-semi-soft text-semi',
  miss: 'bg-miss-soft text-miss',
  neutral: 'bg-subtle text-ink',
};

export function ProgressBar({
  value, tone = 'neutral', label, className, height = 'h-1.5',
}: {
  value: number;
  tone?: Tone;
  label?: string;
  className?: string;
  height?: string;
}) {
  const percent = clampPercent(value);
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(percent)}
      className={cn('w-full overflow-hidden rounded-full bg-track', height, className)}
    >
      <div className={cn('h-full rounded-full transition-[width] duration-500 ease-out', toneBar[tone])} style={{ width: `${percent}%` }} />
    </div>
  );
}

export function Badge({ tone = 'neutral', children, className }: { tone?: Tone; children: ReactNode; className?: string }) {
  return (
    <span className={cn('num inline-flex h-6 items-center gap-1 rounded-full px-2 text-xs font-semibold', toneSoft[tone], className)}>
      {children}
    </span>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn('animate-pulse rounded-lg bg-subtle', className)} aria-hidden />;
}

export function SectionHeader({
  title, action, subtitle, className, as: Heading = 'h2',
}: {
  title: ReactNode;
  action?: ReactNode;
  subtitle?: ReactNode;
  className?: string;
  as?: 'h1' | 'h2' | 'h3';
}) {
  return (
    <div className={cn('flex items-end justify-between gap-4', className)}>
      <div className="min-w-0">
        <Heading className="text-[22px] font-bold leading-tight tracking-[-0.02em] text-ink">{title}</Heading>
        {subtitle ? <p className="mt-1 text-sm text-ink-2">{subtitle}</p> : null}
      </div>
      {action ? <div className="flex shrink-0 items-center gap-2">{action}</div> : null}
    </div>
  );
}

export function EmptyState({
  icon, title, body, action,
}: {
  icon?: ReactNode;
  title: string;
  body?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center px-6 py-12 text-center">
      {icon ? <div className="mb-4 flex size-12 items-center justify-center rounded-full bg-subtle text-ink">{icon}</div> : null}
      <p className="text-base font-semibold text-ink">{title}</p>
      {body ? <p className="mt-1 max-w-sm text-sm text-ink-2">{body}</p> : null}
      {action ? <div className="mt-5">{action}</div> : null}
    </div>
  );
}

export function ErrorNotice({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div role="alert" className="flex items-center justify-between gap-3 rounded-xl border border-line px-4 py-3 text-sm">
      <span className="text-ink-2">{message}</span>
      {onRetry ? (
        <button type="button" onClick={onRetry} className="font-semibold text-ink underline underline-offset-2">Retry</button>
      ) : null}
    </div>
  );
}
