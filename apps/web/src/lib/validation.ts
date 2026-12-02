export interface AuthErrors {
  name?: string;
  email?: string;
  password?: string;
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function validateAuthForm({
  mode, email, password, name = '',
}: { mode: 'login' | 'register'; email: string; password: string; name?: string }): AuthErrors {
  const errors: AuthErrors = {};
  if (!email.trim()) errors.email = 'Enter your email.';
  else if (!EMAIL_PATTERN.test(email.trim())) errors.email = 'Enter a valid email address.';

  if (!password) errors.password = 'Enter your password.';
  else if (mode === 'register' && password.length < 8) errors.password = 'Use at least 8 characters.';
  else if (password.length > 128) errors.password = 'Use 128 characters or fewer.';

  if (mode === 'register' && name.trim().length > 120) errors.name = 'Use 120 characters or fewer.';
  return errors;
}

export interface GoalFormErrors {
  title?: string;
  category?: string;
  weight?: string;
}

export function validateGoalForm({ title, category, weight }: { title: string; category: string; weight: number }): GoalFormErrors {
  const errors: GoalFormErrors = {};
  if (!title.trim()) errors.title = 'Give this goal a title.';
  else if (title.trim().length > 120) errors.title = 'Use 120 characters or fewer.';
  if (!category.trim()) errors.category = 'Pick or type a category.';
  else if (category.trim().length > 80) errors.category = 'Use 80 characters or fewer.';
  if (!Number.isInteger(weight) || weight < 1 || weight > 10) errors.weight = 'Weight must be 1–10.';
  return errors;
}

/** Parse a nonnegative number from a text input; empty → 0 when allowed. */
export function parseAmount(value: string, { allowEmpty = true } = {}): number | null {
  const trimmed = value.trim();
  if (!trimmed) return allowEmpty ? 0 : null;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}
