'use client';

import { LoaderCircle } from 'lucide-react';
import Link from 'next/link';
import { forwardRef } from 'react';
import type { ButtonHTMLAttributes, ComponentProps, ReactNode } from 'react';
import { cn } from '@/lib/cn';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'subtle' | 'danger';
export type ButtonSize = 'sm' | 'md' | 'lg';

const base =
  'inline-flex select-none items-center justify-center gap-2 whitespace-nowrap rounded-xl font-semibold transition-[background-color,color,box-shadow,scale,opacity] duration-150 motion-safe:active:scale-[0.97] disabled:pointer-events-none disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink';

const variants: Record<ButtonVariant, string> = {
  primary: 'bg-primary text-primary-ink hover:opacity-85',
  secondary: 'border border-line-strong bg-surface text-ink hover:border-ink',
  ghost: 'text-ink hover:bg-subtle',
  subtle: 'bg-subtle text-ink hover:bg-track',
  danger: 'border border-line-strong bg-surface text-miss hover:border-miss',
};

const sizes: Record<ButtonSize, string> = {
  sm: 'h-9 px-3.5 text-[13px]',
  md: 'h-11 px-4 text-sm',
  lg: 'h-12 px-6 text-[15px]',
};

export function buttonClass(variant: ButtonVariant = 'primary', size: ButtonSize = 'md', className?: string) {
  return cn(base, variants[variant], sizes[size], className);
}

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  icon?: ReactNode;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'primary', size = 'md', loading, icon, className, children, disabled, type = 'button', ...props },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      className={buttonClass(variant, size, className)}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...props}
    >
      {loading ? <LoaderCircle className="size-4 animate-spin" aria-hidden /> : icon}
      {children}
    </button>
  );
});

interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  label: string;
  size?: 'sm' | 'md' | 'lg';
  tone?: 'subtle' | 'ghost' | 'outline';
}

const iconSizes = { sm: 'size-8', md: 'size-10', lg: 'size-11' };
const iconTones = {
  subtle: 'bg-subtle text-ink hover:bg-track',
  ghost: 'text-ink hover:bg-subtle',
  outline: 'border border-line-strong bg-surface text-ink hover:border-ink',
};

/** Circular icon button (Airbnb's ⟶ / bell affordance). */
export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  { label, size = 'md', tone = 'ghost', className, children, type = 'button', ...props },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      aria-label={label}
      title={label}
      className={cn(
        'relative inline-flex shrink-0 items-center justify-center rounded-full transition-[background-color,border-color,transform] duration-150 active:scale-[0.94] disabled:pointer-events-none disabled:opacity-40',
        iconSizes[size],
        iconTones[tone],
        className,
      )}
      {...props}
    >
      {children}
    </button>
  );
});

export function ArrowLink({ href, label, className }: { href: string; label: string } & Pick<ComponentProps<'a'>, 'className'>) {
  return (
    <Link
      href={href}
      aria-label={label}
      title={label}
      className={cn(
        'inline-flex size-9 shrink-0 items-center justify-center rounded-full bg-subtle text-ink transition-[background-color,transform] duration-150 hover:bg-track active:scale-[0.94]',
        className,
      )}
    >
      <svg viewBox="0 0 16 16" className="size-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <path d="M2.5 8h11M9 3.5 13.5 8 9 12.5" />
      </svg>
    </Link>
  );
}
