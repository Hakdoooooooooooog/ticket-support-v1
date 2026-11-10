import { z } from 'zod';
import { createZodDto } from 'nestjs-zod';

export const updateNotificationPreferencesSchema = z.object({
  emailNotificationsEnabled: z.boolean().optional(),
  preferences: z
    .object({
      TICKET_CREATED: z.boolean().optional(),
      TICKET_ASSIGNED: z.boolean().optional(),
      TICKET_STATUS_CHANGED: z.boolean().optional(),
      TICKET_NOTE_POSTED: z.boolean().optional(),
      TICKET_FOLLOW_UP_REQUESTED: z.boolean().optional(),
      TICKET_CUSTOMER_AMENDED: z.boolean().optional(),
      SLA_WARNING: z.boolean().optional(),
      SLA_BREACHED: z.boolean().optional(),
    })
    .partial()
    .optional(),
});

export class UpdateNotificationPreferencesDto extends createZodDto(
  updateNotificationPreferencesSchema,
) {}

export const notificationPreferencesResponseSchema = z.object({
  emailNotificationsEnabled: z.boolean(),
  preferences: z.record(z.string(), z.boolean()),
});

export class NotificationPreferencesResponseDto extends createZodDto(
  notificationPreferencesResponseSchema,
) {}
