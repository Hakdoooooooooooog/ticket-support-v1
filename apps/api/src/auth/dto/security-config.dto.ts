import { z } from 'zod';
import { createZodDto } from 'nestjs-zod';

export const securityConfigResponseSchema = z.object({
  turnstileEnabled: z.boolean().describe('Whether Cloudflare Turnstile bot protection is active'),
  turnstileSiteKey: z
    .string()
    .nullable()
    .describe('Public Cloudflare Turnstile site key for client rendering'),
});

export type SecurityConfigResponse = z.infer<typeof securityConfigResponseSchema>;
export class SecurityConfigResponseDto extends createZodDto(securityConfigResponseSchema) {}
