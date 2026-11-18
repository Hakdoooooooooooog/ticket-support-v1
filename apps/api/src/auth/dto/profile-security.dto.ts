import { z } from 'zod';
import { createZodDto } from 'nestjs-zod';
import { emailSchema } from '../../common/schemas/common.schema.js';

export const requestEmailChangeSchema = z.object({
  newEmail: emailSchema.describe('New email address to assign after verification'),
  currentPassword: z
    .string()
    .min(1, 'Current password is required')
    .describe('Current password to authorize the change'),
});

export type RequestEmailChangeInput = z.infer<typeof requestEmailChangeSchema>;
export class RequestEmailChangeDto extends createZodDto(requestEmailChangeSchema) {}

export const verifyEmailChangeSchema = z.object({
  code: z
    .string()
    .trim()
    .regex(/^\d{6}$/, 'Verification code must be 6 digits')
    .describe('6-digit verification code sent to the new email address'),
});

export type VerifyEmailChangeInput = z.infer<typeof verifyEmailChangeSchema>;
export class VerifyEmailChangeDto extends createZodDto(verifyEmailChangeSchema) {}

export const verifyPasswordChangeSchema = z.object({
  code: z
    .string()
    .trim()
    .regex(/^\d{6}$/, 'Verification code must be 6 digits')
    .describe('6-digit verification code sent to the user email address'),
  newPassword: z
    .string()
    .min(6, { message: 'Password must be at least 6 characters' })
    .describe('New password (minimum 6 characters)'),
});

export type VerifyPasswordChangeInput = z.infer<typeof verifyPasswordChangeSchema>;
export class VerifyPasswordChangeDto extends createZodDto(verifyPasswordChangeSchema) {}

export const securityActionResponseSchema = z.object({
  message: z.string(),
  retryAfterSeconds: z.number().int().optional(),
});

export type SecurityActionResponse = z.infer<typeof securityActionResponseSchema>;
export class SecurityActionResponseDto extends createZodDto(securityActionResponseSchema) {}

export const deleteAccountSchema = z.object({
  currentPassword: z
    .string()
    .min(1, 'Current password is required to delete your account')
    .describe('Current password to confirm account erasure'),
});

export type DeleteAccountInput = z.infer<typeof deleteAccountSchema>;
export class DeleteAccountDto extends createZodDto(deleteAccountSchema) {}

