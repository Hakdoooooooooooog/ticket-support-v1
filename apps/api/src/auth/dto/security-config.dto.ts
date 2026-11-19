import { z } from 'zod';
import { createZodDto } from 'nestjs-zod';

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
});

export type SecurityConfigResponse = z.infer<typeof securityConfigResponseSchema>;
export class SecurityConfigResponseDto extends createZodDto(securityConfigResponseSchema) {}
