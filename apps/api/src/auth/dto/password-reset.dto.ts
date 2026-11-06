import { z } from 'zod';
import { createZodDto } from 'nestjs-zod';
import { emailSchema, turnstileTokenSchema } from '../../common/schemas/common.schema.js';

export const forgotPasswordSchema = z.object({
  email: emailSchema.describe('User email address to reset password for'),
  cfTurnstileToken: turnstileTokenSchema.describe('Cloudflare Turnstile verification token'),
});

export type ForgotPasswordInput = z.infer<typeof forgotPasswordSchema>;
export class ForgotPasswordDto extends createZodDto(forgotPasswordSchema) {}

export const resetPasswordSchema = z.object({
  email: emailSchema.describe('User email address'),
  code: z
    .string()
    .trim()
    .regex(/^\d{6}$/, 'Reset code must be 6 digits')
    .describe('6-digit numeric password reset code'),
  newPassword: z
    .string()
    .min(6, { message: 'Password must be at least 6 characters' })
    .describe('New password (minimum 6 characters)'),
});

export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;
export class ResetPasswordDto extends createZodDto(resetPasswordSchema) {}
