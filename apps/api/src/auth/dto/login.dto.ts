import { z } from 'zod';
import { createZodDto } from 'nestjs-zod';
import { emailSchema, turnstileTokenSchema } from '../../common/schemas/common.schema.js';

// 1. Single source of truth for Validation AND Swagger documentation
export const loginSchema = z.object({
  email: emailSchema.describe('User email address'),
  password: z
    .string()
    .min(1, { message: 'Password is required' })
    .describe('User password'),
  cfTurnstileToken: turnstileTokenSchema.describe('Cloudflare Turnstile verification token'),
});

export type LoginInput = z.infer<typeof loginSchema>;

// 2. Turns into a DTO usable in NestJS Controllers and visible in Swagger
export class LoginDto extends createZodDto(loginSchema) {}

export const demoLoginSchema = z.object({
  email: emailSchema
    .describe('Authorized demo persona email address')
    .meta({ example: 'admin@ticketsupport.local' }),
});

export type DemoLoginInput = z.infer<typeof demoLoginSchema>;

export class DemoLoginDto extends createZodDto(demoLoginSchema) {}
