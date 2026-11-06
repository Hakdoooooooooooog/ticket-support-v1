import { z } from 'zod';
import { createZodDto } from 'nestjs-zod';
import { emailSchema } from '../../common/schemas/common.schema.js';

export const verifyEmailSchema = z.object({
  email: emailSchema.describe('User email address to verify'),
  code: z
    .string()
    .trim()
    .regex(/^\d{6}$/, 'Verification code must be 6 digits')
    .describe('6-digit numeric email verification code'),
});

export type VerifyEmailInput = z.infer<typeof verifyEmailSchema>;
export class VerifyEmailDto extends createZodDto(verifyEmailSchema) {}

export const resendVerificationSchema = z.object({
  email: emailSchema.describe('User email address requesting a new verification code'),
});

export type ResendVerificationInput = z.infer<typeof resendVerificationSchema>;
export class ResendVerificationDto extends createZodDto(resendVerificationSchema) {}
