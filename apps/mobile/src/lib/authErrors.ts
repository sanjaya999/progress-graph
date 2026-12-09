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
  const status = typeof (failure as { status?: unknown })?.status === 'number'
    ? (failure as { status: number }).status
    : null;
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
