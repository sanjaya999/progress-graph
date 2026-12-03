import Link from 'next/link';
import { cn } from '@/lib/cn';

export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={cn('size-8', className)} aria-hidden>
      <rect width="32" height="32" rx="9" fill="var(--pg-primary)" />
      <path
        d="M7 21.5 12.5 15l4 3.5L25 9.5"
        fill="none"
        stroke="var(--pg-primary-ink)"
        strokeWidth="2.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="25" cy="9.5" r="2.2" fill="var(--pg-accent)" />
    </svg>
  );
}

export function Wordmark({ href = '/', className }: { href?: string; className?: string }) {
  return (
    <Link href={href} className={cn('inline-flex items-center gap-2.5 rounded-lg', className)} aria-label="Progress Graph home">
      <LogoMark />
      <span className="text-[17px] font-bold tracking-[-0.02em] text-ink">Progress Graph</span>
    </Link>
  );
}
