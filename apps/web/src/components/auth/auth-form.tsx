'use client';

import { Eye, EyeOff } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { useAuth } from '@/components/providers/auth-provider';
import { Wordmark } from '@/components/shell/wordmark';
import { Button, buttonClass } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/controls';
import { api, ApiError, errorMessage } from '@/lib/api-client';
import { validateAuthForm } from '@/lib/validation';
import type { AuthErrors } from '@/lib/validation';

function GoogleGlyph() {
  return (
    <svg viewBox="0 0 24 24" className="size-[18px]" aria-hidden>
      <path fill="#4285F4" d="M23.5 12.27c0-.85-.08-1.67-.22-2.45H12v4.64h6.45a5.52 5.52 0 0 1-2.39 3.62v3h3.87c2.26-2.09 3.57-5.16 3.57-8.81Z" />
      <path fill="#34A853" d="M12 24c3.24 0 5.96-1.07 7.94-2.9l-3.87-3.01c-1.08.72-2.45 1.15-4.07 1.15-3.13 0-5.78-2.11-6.73-4.95H1.27v3.1A12 12 0 0 0 12 24Z" />
      <path fill="#FBBC05" d="M5.27 14.29A7.2 7.2 0 0 1 4.9 12c0-.8.14-1.57.38-2.29v-3.1H1.27A12 12 0 0 0 0 12c0 1.94.46 3.77 1.27 5.39l4-3.1Z" />
      <path fill="#EA4335" d="M12 4.77c1.76 0 3.34.61 4.59 1.8l3.43-3.43A11.97 11.97 0 0 0 12 0 12 12 0 0 0 1.27 6.61l4 3.1C6.22 6.88 8.87 4.77 12 4.77Z" />
    </svg>
  );
}

function safeNext() {
  if (typeof window === 'undefined') return '/';
  const next = new URLSearchParams(window.location.search).get('next');
  return next && next.startsWith('/') && !next.startsWith('//') ? next : '/';
}

export function AuthForm({ mode }: { mode: 'login' | 'register' }) {
  const router = useRouter();
  const { status, login, register } = useAuth();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [errors, setErrors] = useState<AuthErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [googleEnabled, setGoogleEnabled] = useState(false);
  const isRegister = mode === 'register';

  useEffect(() => {
    if (status === 'authenticated') router.replace(safeNext());
  }, [status, router]);

  useEffect(() => {
    let active = true;
    api.auth.providers().then(({ googleEnabled: enabled }) => active && setGoogleEnabled(enabled)).catch(() => undefined);
    const oauthError = new URLSearchParams(window.location.search).get('error');
    if (oauthError) setFormError('Google sign-in did not complete. Please try again.');
    return () => {
      active = false;
    };
  }, []);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    const nextErrors = validateAuthForm({ mode, email, password, name });
    setErrors(nextErrors);
    setFormError(null);
    if (Object.keys(nextErrors).length > 0) return;

    setSubmitting(true);
    try {
      if (isRegister) await register({ email: email.trim(), password, name: name.trim() || undefined });
      else await login(email.trim(), password);
      router.replace(safeNext());
    } catch (error) {
      if (error instanceof ApiError && error.status === 400 && error.details?.length) {
        setErrors({
          email: error.fieldError('email'),
          password: error.fieldError('password'),
          name: error.fieldError('name'),
        });
      } else {
        setFormError(errorMessage(error));
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="flex min-h-dvh flex-col bg-canvas">
      <header className="flex h-16 items-center px-5 md:px-10">
        <Wordmark href={isRegister ? '/register' : '/login'} />
      </header>
      <div className="flex flex-1 items-start justify-center px-5 pb-16 pt-6 md:items-center md:pt-0">
        <div className="w-full max-w-[420px] md:rounded-2xl md:border md:border-line md:p-8 md:shadow-pop">
          <h1 className="text-[28px] font-bold leading-tight tracking-[-0.025em]">
            {isRegister ? 'Create your account' : 'Welcome back'}
          </h1>
          <p className="mt-1.5 text-[15px] text-ink-2">
            {isRegister ? 'Weighted goals, honest momentum, calm nutrition.' : 'Log in to see how your momentum is moving.'}
          </p>

          {googleEnabled ? (
            <>
              <a href={api.auth.googleUrl()} className={buttonClass('secondary', 'lg', 'mt-7 w-full')}>
                <GoogleGlyph />
                Continue with Google
              </a>
              <div className="my-6 flex items-center gap-3 text-xs font-medium text-ink-2">
                <span className="h-px flex-1 bg-line" />
                or
                <span className="h-px flex-1 bg-line" />
              </div>
            </>
          ) : (
            <div className="h-7" />
          )}

          <form noValidate onSubmit={onSubmit} className="flex flex-col gap-4">
            {isRegister ? (
              <Field label="Name" htmlFor="name" error={errors.name}>
                <Input
                  id="name"
                  autoComplete="name"
                  placeholder="What should we call you?"
                  value={name}
                  invalid={Boolean(errors.name)}
                  onChange={(event) => setName(event.target.value)}
                />
              </Field>
            ) : null}
            <Field label="Email" htmlFor="email" error={errors.email}>
              <Input
                id="email"
                type="email"
                inputMode="email"
                autoComplete="email"
                placeholder="you@example.com"
                value={email}
                invalid={Boolean(errors.email)}
                onChange={(event) => setEmail(event.target.value)}
              />
            </Field>
            <Field
              label="Password"
              htmlFor="password"
              error={errors.password}
              hint={isRegister ? 'At least 8 characters.' : undefined}
            >
              <div className="relative">
                <Input
                  id="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete={isRegister ? 'new-password' : 'current-password'}
                  value={password}
                  invalid={Boolean(errors.password)}
                  onChange={(event) => setPassword(event.target.value)}
                  className="pr-12"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((value) => !value)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute inset-y-0 right-1 my-auto flex size-10 items-center justify-center rounded-lg text-ink-2 hover:text-ink"
                >
                  {showPassword ? <EyeOff className="size-[18px]" aria-hidden /> : <Eye className="size-[18px]" aria-hidden />}
                </button>
              </div>
            </Field>

            {formError ? (
              <p role="alert" className="rounded-xl bg-miss-soft px-3.5 py-3 text-sm font-medium text-miss">{formError}</p>
            ) : null}

            <Button type="submit" size="lg" loading={submitting} className="mt-2 w-full">
              {isRegister ? 'Create account' : 'Log in'}
            </Button>
          </form>

          <p className="mt-6 text-center text-sm text-ink-2">
            {isRegister ? 'Already have an account? ' : 'New to Progress Graph? '}
            <Link href={isRegister ? '/login' : '/register'} className="font-semibold text-ink underline underline-offset-2">
              {isRegister ? 'Log in' : 'Create an account'}
            </Link>
          </p>
          <p className="mt-3 text-center text-[13px] text-ink-2">
            <Link href="/ios" className="underline-offset-2 hover:text-ink hover:underline">
              Using an iPhone? Install on iOS →
            </Link>
          </p>
        </div>
      </div>
    </main>
  );
}
