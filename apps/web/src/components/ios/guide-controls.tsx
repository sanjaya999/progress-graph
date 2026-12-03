'use client';

import { ArrowLeft, Check, Copy, Moon, Sun } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useAuth } from '@/components/providers/auth-provider';
import { useTheme } from '@/components/providers/theme-provider';
import { useToast } from '@/components/providers/toast-provider';
import { Wordmark } from '@/components/shell/wordmark';
import { Button, IconButton } from '@/components/ui/button';

export function GuideHeader() {
  const { status } = useAuth();
  const { resolved, toggle } = useTheme();
  const signedIn = status === 'authenticated';

  return (
    <header className="sticky top-0 z-40 border-b border-line bg-canvas/90 pt-[env(safe-area-inset-top)] backdrop-blur-md supports-[backdrop-filter]:bg-canvas/80">
      <div className="mx-auto flex h-16 w-full max-w-[880px] items-center justify-between gap-4 px-4 sm:px-6">
        <Wordmark href={signedIn ? '/' : '/login'} />
        <div className="flex items-center gap-1">
          {status === 'loading' ? null : (
            <Link
              href={signedIn ? '/' : '/login'}
              className="inline-flex h-10 items-center gap-1.5 rounded-full px-3 text-sm font-semibold text-ink transition-colors hover:bg-subtle"
            >
              <ArrowLeft className="size-4" aria-hidden />
              {signedIn ? 'Back to app' : 'Log in'}
            </Link>
          )}
          <IconButton label={resolved === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'} onClick={toggle}>
            {resolved === 'dark' ? <Sun className="size-5" aria-hidden /> : <Moon className="size-5" aria-hidden />}
          </IconButton>
        </div>
      </div>
    </header>
  );
}

export function CopyLinkButton({ url }: { url: string }) {
  const toast = useToast();
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 2000);
    return () => window.clearTimeout(timer);
  }, [copied]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      toast('Link copied. Send it to your iPhone.', { tone: 'success' });
    } catch {
      toast(`Copy failed. The link is ${url}`, { tone: 'error' });
    }
  }

  return (
    <Button
      variant="secondary"
      size="sm"
      onClick={() => void copy()}
      icon={copied ? <Check className="size-4" aria-hidden /> : <Copy className="size-4" aria-hidden />}
    >
      {copied ? 'Copied' : 'Copy link'}
    </Button>
  );
}
