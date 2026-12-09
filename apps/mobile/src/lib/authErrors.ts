import type { EMAIL_CODE_RESEND_SECONDS, EMAIL_NOT_VERIFIED, VerificationRequired } from '@progress-graph/core';

/**
 * What the sign-in and sign-up screens say when something is wrong. Each problem
 * belongs to one field, or to the whole form when `field` is null, so the screen
 * can show it under the input the person has to fix.
 */
export type AuthMode = 'login' | 'register';
export type AuthField = 'email' | 'password';

export interface AuthProblem {
  field: AuthField | null;
  message: string;
}

export const MIN_PASSWORD_LENGTH = 8;

const EMAIL = /^\S+@\S+\.\S+$/;

/** The first problem with the form as typed, checked before anything is sent. */
export function checkCredentials(mode: AuthMode, email: string, password: string): AuthProblem | null {
  const trimmed = email.trim();
  if (!trimmed) return { field: 'email', message: 'Enter your email address.' };
  if (!EMAIL.test(trimmed)) return { field: 'email', message: 'That email doesn’t look right. Check for typos.' };
  if (!password) return { field: 'password', message: mode === 'register' ? 'Choose a password.' : 'Enter your password.' };
  if (mode === 'register' && password.length < MIN_PASSWORD_LENGTH) {
    return { field: 'password', message: `Use at least ${MIN_PASSWORD_LENGTH} characters.` };
  }
  return null;
}

/**
 * Turns a failed sign-in into plain words. Reads `status` off the error rather
 * than importing ApiError, so this file stays free of React Native.
 */
export function describeAuthFailure(mode: AuthMode, failure: unknown): AuthProblem {
  const status = statusOf(failure);
  const form = (message: string): AuthProblem => ({ field: null, message });

  if (status === null) {
    return form(failure instanceof Error && failure.message ? failure.message : 'Something went wrong. Try again.');
  }
  if (status === 0) return form('Can’t connect right now. Check your internet connection and try again.');
  if (status === 401 && mode === 'login') return form('That email and password don’t match. Try again.');
  if (status === 409 && mode === 'register') {
    return { field: 'email', message: 'There’s already an account with this email. Sign in instead.' };
  }
  if (status === 400 || status === 422) return form('Check your email and password, then try again.');
  if (status === 429) return form('Too many tries. Wait a minute, then try again.');
  if (status >= 500) return form('Something went wrong on our end. Try again in a moment.');
  return form('Something went wrong. Try again.');
}

function statusOf(failure: unknown): number | null {
  const status = (failure as { status?: unknown } | null)?.status;
  return typeof status === 'number' ? status : null;
}

// Runtime copies of core's values, because this file also runs in Node tests that can't load the
// core package. The type annotations keep them equal to core's.
const NOT_VERIFIED: typeof EMAIL_NOT_VERIFIED = 'EMAIL_NOT_VERIFIED';
const RESEND_SECONDS: typeof EMAIL_CODE_RESEND_SECONDS = 60;
export const CODE_LENGTH = 6;

/** Opens the code step: the address the code goes to, and seconds until another may be sent. */
export interface PendingVerification {
  email: string;
  cooldown: number;
}

/** A sign-up answer that asks for the emailed code. Null for a session, which servers from before email verification send. */
export function pendingFromRegister(result: unknown, typedEmail: string): PendingVerification | null {
  const body = result as Partial<VerificationRequired> | null;
  if (body?.verificationRequired !== true) return null;
  return {
    email: typeof body.email === 'string' ? body.email : typedEmail.trim().toLowerCase(),
    cooldown: typeof body.cooldownSeconds === 'number' ? body.cooldownSeconds : RESEND_SECONDS,
  };
}

/** A failed sign-in or sign-up that should open the code step instead of showing an error. */
export function pendingFromFailure(mode: AuthMode, failure: unknown, typedEmail: string): PendingVerification | null {
  const { code, retryAfterSeconds } = (failure ?? {}) as { code?: unknown; retryAfterSeconds?: unknown };
  const email = typedEmail.trim().toLowerCase();
  if (code === NOT_VERIFIED) return { email, cooldown: 0 };
  // Signed up again within the cooldown: the code from the first try is still valid.
  if (mode === 'register' && code === 'RESEND_COOLDOWN') {
    return { email, cooldown: typeof retryAfterSeconds === 'number' ? retryAfterSeconds : RESEND_SECONDS };
  }
  return null;
}

/** The digits of a typed or pasted code, up to six, so "123 456" and "Code: 123456" both work. */
export function cleanCode(raw: string): string {
  return raw.replace(/\D/g, '').slice(0, CODE_LENGTH);
}

/** Plain words for a failed code check or resend. The server's own message names the problem there. */
export function describeCodeFailure(failure: unknown): string {
  const status = statusOf(failure);
  const message = failure instanceof Error ? failure.message : '';
  if (status === null) return message || 'Something went wrong. Try again.';
  if (status === 0) return 'Can’t connect right now. Check your internet connection and try again.';
  if ((status === 400 || status === 429 || status === 503) && message) return message;
  if (status >= 500) return 'Something went wrong on our end. Try again in a moment.';
  return 'Something went wrong. Try again.';
}
