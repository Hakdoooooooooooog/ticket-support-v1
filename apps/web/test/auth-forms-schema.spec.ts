import { describe, it, expect } from 'vitest';
import { registerFormSchema } from '../src/components/auth/register-form';
import { loginFormSchema } from '../src/components/auth/login-form';
import {
  forgotPasswordStep1Schema,
  forgotPasswordStep2Schema,
} from '../src/components/auth/forgot-password-form';

describe('Auth Forms Schema Validation Invariants', () => {
  describe('registerFormSchema', () => {
    it('accepts valid registration input with matching passwords', () => {
      const result = registerFormSchema.safeParse({
        fullName: 'Jane Doe',
        email: 'jane.doe@example.com',
        password: 'Password123!',
        confirmPassword: 'Password123!',
      });

      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.fullName).toBe('Jane Doe');
        expect(result.data.email).toBe('jane.doe@example.com');
      }
    });

    it('fails when password and confirmPassword do not match', () => {
      const result = registerFormSchema.safeParse({
        fullName: 'Jane Doe',
        email: 'jane.doe@example.com',
        password: 'Password123!',
        confirmPassword: 'DifferentPassword123!',
      });

      expect(result.success).toBe(false);
      if (!result.success) {
        const issues = result.error.issues;
        expect(issues.some((i) => i.path.includes('confirmPassword') && i.message === 'Passwords do not match')).toBe(true);
      }
    });

    it('fails when password is shorter than 6 characters', () => {
      const result = registerFormSchema.safeParse({
        fullName: 'Jane Doe',
        email: 'jane.doe@example.com',
        password: '12345',
        confirmPassword: '12345',
      });

      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.issues.some((i) => i.path.includes('password') && i.message.includes('at least 6 characters'))).toBe(true);
      }
    });

    it('fails when email is invalid', () => {
      const result = registerFormSchema.safeParse({
        fullName: 'Jane Doe',
        email: 'not-an-email',
        password: 'Password123!',
        confirmPassword: 'Password123!',
      });

      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.issues.some((i) => i.path.includes('email'))).toBe(true);
      }
    });

    it('fails when fullName is less than 2 characters after trimming', () => {
      const result = registerFormSchema.safeParse({
        fullName: ' a ',
        email: 'jane.doe@example.com',
        password: 'Password123!',
        confirmPassword: 'Password123!',
      });

      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.issues.some((i) => i.path.includes('fullName'))).toBe(true);
      }
    });
  });

  describe('loginFormSchema', () => {
    it('accepts valid email and password', () => {
      const result = loginFormSchema.safeParse({
        email: 'user@example.com',
        password: 'secretPassword',
      });
      expect(result.success).toBe(true);
    });

    it('fails on invalid email format', () => {
      const result = loginFormSchema.safeParse({
        email: 'invalid-email',
        password: 'secretPassword',
      });
      expect(result.success).toBe(false);
    });

    it('fails on empty password', () => {
      const result = loginFormSchema.safeParse({
        email: 'user@example.com',
        password: '',
      });
      expect(result.success).toBe(false);
    });
  });

  describe('forgotPassword schemas', () => {
    it('step 1 accepts valid email and rejects invalid email', () => {
      expect(forgotPasswordStep1Schema.safeParse({ email: 'test@example.com' }).success).toBe(true);
      expect(forgotPasswordStep1Schema.safeParse({ email: 'invalid' }).success).toBe(false);
    });

    it('step 2 accepts valid 6-digit OTP and matching new passwords', () => {
      const result = forgotPasswordStep2Schema.safeParse({
        code: '123456',
        newPassword: 'NewSecurePassword123!',
        confirmPassword: 'NewSecurePassword123!',
      });
      expect(result.success).toBe(true);
    });

    it('step 2 rejects non-6-digit OTP or mismatched passwords', () => {
      const shortCodeResult = forgotPasswordStep2Schema.safeParse({
        code: '12345',
        newPassword: 'NewSecurePassword123!',
        confirmPassword: 'NewSecurePassword123!',
      });
      expect(shortCodeResult.success).toBe(false);

      const mismatchResult = forgotPasswordStep2Schema.safeParse({
        code: '123456',
        newPassword: 'NewSecurePassword123!',
        confirmPassword: 'MismatchedPassword!',
      });
      expect(mismatchResult.success).toBe(false);
      if (!mismatchResult.success) {
        expect(mismatchResult.error.issues.some((i) => i.path.includes('confirmPassword'))).toBe(true);
      }
    });
  });
});
