import { z } from 'zod';
import { createZodDto } from 'nestjs-zod';

export const updateOperationalSettingsSchema = z.object({
  maxActiveTicketsPerAgent: z.number().int().min(1).max(50).optional(),
  autoAssignEnabled: z.boolean().optional(),
  offHoursSlaDeferralEnabled: z.boolean().optional(),
  autoEscalateOnBreachEnabled: z.boolean().optional(),
  discordEnabled: z.boolean().optional(),
  discordWebhookUrl: z
    .union([
      z.string().url().refine(
        (url) =>
          url.startsWith('https://discord.com/api/webhooks/') ||
          url.startsWith('https://discordapp.com/api/webhooks/'),
        'Discord webhook URL must start with https://discord.com/api/webhooks/',
      ),
      z.literal(''),
      z.null(),
    ])
    .transform((val) => (!val ? null : val))
    .optional(),
  discordRedactPii: z.boolean().optional(),
});

export class UpdateOperationalSettingsDto extends createZodDto(updateOperationalSettingsSchema) {}
