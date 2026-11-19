import { z } from 'zod';
import { createZodDto } from 'nestjs-zod';

export const devSeedAccountSchema = z.object({
  email: z.string(),
  fullName: z.string(),
  role: z.enum(['ADMIN', 'AGENT', 'CUSTOMER']),
  password: z.string(),
});

export const securityConfigResponseSchema = z.object({
  turnstileEnabled: z.boolean().describe('Whether Cloudflare Turnstile bot protection is active'),
  turnstileSiteKey: z
    .string()
    .nullable()
    .describe('Public Cloudflare Turnstile site key for client rendering'),
  uploadsEnabled: z
    .boolean()
    .optional()
    .default(false)
    .describe('Whether S3 object storage is configured for attachment uploads'),
  demoModeEnabled: z
    .boolean()
    .optional()
    .default(false)
    .describe('Whether interactive demo sandbox mode is enabled on the backend'),
  devAccounts: z
    .array(devSeedAccountSchema)
    .optional()
    .describe('Local development seed accounts for quick fill when running in local development'),
});

export type SecurityConfigResponse = z.infer<typeof securityConfigResponseSchema>;
export class SecurityConfigResponseDto extends createZodDto(securityConfigResponseSchema) {}
