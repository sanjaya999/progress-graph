import { describe, expect, it } from 'vitest';
import { resendVerificationSchema, verifyEmailSchema } from '../index';

describe('email verification schemas', () => {
  it('accepts a 6-digit code and trims a pasted one', () => {
    expect(verifyEmailSchema.parse({ email: 'a@example.com', code: '012345' })).toEqual({ email: 'a@example.com', code: '012345' });
    expect(verifyEmailSchema.parse({ email: 'a@example.com', code: ' 987654\n' }).code).toBe('987654');
  });

  it('rejects codes that are not exactly 6 digits', () => {
    for (const code of ['12345', '1234567', '12 456', 'abcdef', '１２３４５６', '', 123456]) {
      expect(verifyEmailSchema.safeParse({ email: 'a@example.com', code }).success).toBe(false);
    }
  });

  it('requires an email and rejects unknown fields', () => {
    expect(verifyEmailSchema.safeParse({ code: '123456' }).success).toBe(false);
    expect(verifyEmailSchema.safeParse({ email: 'nope', code: '123456' }).success).toBe(false);
    expect(verifyEmailSchema.safeParse({ email: 'a@example.com', code: '123456', userId: 'x' }).success).toBe(false);
    expect(resendVerificationSchema.parse({ email: 'a@example.com' })).toEqual({ email: 'a@example.com' });
    expect(resendVerificationSchema.safeParse({ email: 'a@example.com', force: true }).success).toBe(false);
  });
});
