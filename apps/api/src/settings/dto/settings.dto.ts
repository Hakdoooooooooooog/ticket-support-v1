import { z } from 'zod';
import { createZodDto } from 'nestjs-zod';
import { emailSchema } from '../../common/schemas/common.schema.js';
import {
  emailTemplateConfigSchema,
  emailTemplatesDictionarySchema,
  emailTemplateKeySchema,
} from '../../mail/templates/email-template.types.js';
import { DISCORD_WEBHOOK_URL_REGEX } from '../../constants/queues.constants.js';

export const updateOperationalSettingsSchema = z.object({
  maxActiveTicketsPerAgent: z.number().int().min(1).max(50).optional(),
  maxActiveTicketsPerCustomer: z.number().int().min(1).max(25).optional(),
  autoAssignEnabled: z.boolean().optional(),
  offHoursSlaDeferralEnabled: z.boolean().optional(),
  autoEscalateOnBreachEnabled: z.boolean().optional(),
  discordEnabled: z.boolean().optional(),
  discordWebhookUrl: z
    .union([
      z.url().refine(
        (url) => DISCORD_WEBHOOK_URL_REGEX.test(url.trim()),
        'Discord webhook URL must match https://discord.com/api/webhooks/<id>/<token>',
      ),
      z.literal(''),
      z.null(),
    ])
    .transform((val) => (!val ? null : val))
    .optional(),
  discordChannelId: z
    .union([
      z
        .string()
        .trim()
        .regex(/^\d{17,20}$/, 'Discord Channel ID must be a 17-20 digit snowflake ID'),
      z.literal(''),
      z.null(),
    ])
    .transform((val) => (!val ? null : val))
    .optional(),
  discordRedactPii: z.boolean().optional(),

  // Cloudflare Turnstile bot protection
  turnstileEnabled: z.boolean().optional(),
  turnstileSiteKey: z
    .union([z.string().trim(), z.literal(''), z.null()])
    .transform((val) => (!val ? null : val))
    .optional(),
  turnstileSecretKey: z
    .union([z.string().trim(), z.literal(''), z.null()])
    .transform((val) => (!val ? null : val))
    .optional(),

  // Outbound SMTP configuration
  smtpEnabled: z.boolean().optional(),
  smtpHost: z
    .union([z.string().trim(), z.literal(''), z.null()])
    .transform((val) => (!val ? null : val))
    .optional(),
  smtpPort: z.number().int().min(1).max(65535).nullable().optional(),
  smtpUser: z
    .union([z.string().trim(), z.literal(''), z.null()])
    .transform((val) => (!val ? null : val))
    .optional(),
  smtpPass: z
    .union([z.string().trim(), z.literal(''), z.null()])
    .transform((val) => (!val ? null : val))
    .optional(),
  smtpFrom: z
    .union([z.string().trim(), z.literal(''), z.null()])
    .transform((val) => (!val ? null : val))
    .optional(),

  // Multi-provider email & SendGrid Dynamic Templates
  emailProvider: z.enum(['smtp', 'sendgrid']).optional(),
  sendgridApiKey: z
    .union([z.string().trim(), z.literal(''), z.null()])
    .transform((val) => (!val ? null : val))
    .optional(),
  sendgridVerifyTemplateId: z
    .union([z.string().trim(), z.literal(''), z.null()])
    .transform((val) => (!val ? null : val))
    .optional(),
  sendgridResetTemplateId: z
    .union([z.string().trim(), z.literal(''), z.null()])
    .transform((val) => (!val ? null : val))
    .optional(),
  sendgridInviteTemplateId: z
    .union([z.string().trim(), z.literal(''), z.null()])
    .transform((val) => (!val ? null : val))
    .optional(),

  // Customizable enterprise email templates
  emailTemplates: emailTemplatesDictionarySchema.nullable().optional(),
});

export class UpdateOperationalSettingsDto extends createZodDto(
  updateOperationalSettingsSchema,
) {}

export const testEmailSchema = z.object({
  toEmail: emailSchema
    .optional()
    .describe('Optional target recipient email for testing. Defaults to caller admin email.'),
  templateType: emailTemplateKeySchema
    .optional()
    .describe('Template type to test dispatch. Defaults to TEST_DELIVERY.'),
  actorEmail: emailSchema
    .optional()
    .describe('Configurable actor email associated with this test dispatch.'),
});

export class TestEmailDto extends createZodDto(testEmailSchema) {}

export const previewEmailSchema = z.object({
  templateType: emailTemplateKeySchema,
  template: emailTemplateConfigSchema.optional(),
  actorEmail: emailSchema
    .optional()
    .describe('Configurable actor email to display in preview and envelope.'),
  variables: z.record(z.string(), z.unknown()).optional(),
});

export class PreviewEmailDto extends createZodDto(previewEmailSchema) {}

export const previewEmailResponseSchema = z.object({
  subject: z.string(),
  html: z.string(),
  text: z.string(),
});

export class PreviewEmailResponseDto extends createZodDto(previewEmailResponseSchema) {}

export const testDiscordSchema = z.object({
  webhookUrl: z
    .union([
      z.url().refine(
        (url) => DISCORD_WEBHOOK_URL_REGEX.test(url.trim()),
        'Discord webhook URL must match https://discord.com/api/webhooks/<id>/<token>',
      ),
      z.literal(''),
      z.null(),
    ])
    .optional(),
  channelId: z
    .union([
      z
        .string()
        .trim()
        .regex(/^\d{17,20}$/, 'Discord Channel ID must be a 17-20 digit snowflake ID'),
      z.literal(''),
      z.null(),
    ])
    .optional(),
});

export class TestDiscordDto extends createZodDto(testDiscordSchema) {}

export const testEmailResponseSchema = z.object({
  message: z.string(),
  transport: z.string(),
  recipient: z.string(),
  templateType: z.string(),
  mode: z.enum(['live', 'sandbox']).optional(),
  logId: z.string().nullable().optional(),
});

export class TestEmailResponseDto extends createZodDto(testEmailResponseSchema) {}

export const emailDeliveryLogDetailResponseSchema = z.object({
  id: z.string(),
  jobId: z.string().nullable().optional(),
  ticketId: z.string().nullable().optional(),
  recipientEmail: z.string(),
  templateKey: z.string(),
  subject: z.string(),
  html: z.string().nullable().optional(),
  text: z.string().nullable().optional(),
  status: z.string(),
  isRetryable: z.boolean(),
  transport: z.string().nullable().optional(),
  messageId: z.string().nullable().optional(),
  attemptsMade: z.number(),
  maxAttempts: z.number(),
  lastError: z.string().nullable().optional(),
  sentAt: z.string().nullable().optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export class EmailDeliveryLogDetailResponseDto extends createZodDto(
  emailDeliveryLogDetailResponseSchema,
) {}

export const webhookSandboxEntrySchema = z.object({
  id: z.string(),
  ticketId: z.string().nullable(),
  threadId: z.string().nullable(),
  threadName: z.string().nullable(),
  eventKind: z.string(),
  title: z.string(),
  description: z.string().nullable(),
  color: z.number().nullable(),
  fields: z.array(
    z.object({
      name: z.string(),
      value: z.string(),
      inline: z.boolean().optional(),
    }),
  ),
  footer: z.string().nullable(),
  redactPii: z.boolean(),
  suppressedNotifications: z.boolean(),
  createdAt: z.string(),
});

export const discordSandboxResponseSchema = z.object({
  demoModeEnabled: z.boolean(),
  redactPii: z.boolean(),
  entries: z.array(webhookSandboxEntrySchema),
});

export class DiscordSandboxResponseDto extends createZodDto(discordSandboxResponseSchema) {}

export const testDiscordResponseSchema = z.object({
  success: z.boolean(),
  message: z.string(),
  mocked: z.boolean().optional(),
  mode: z.enum(['live', 'sandbox']).optional(),
  channelId: z.string().nullable().optional(),
  webhookName: z.string().nullable().optional(),
});

export class TestDiscordResponseDto extends createZodDto(testDiscordResponseSchema) {}

export const operationalSettingsResponseSchema = z.object({
  id: z.string(),
  maxActiveTicketsPerAgent: z.number(),
  maxActiveTicketsPerCustomer: z.number(),
  autoAssignEnabled: z.boolean(),
  offHoursSlaDeferralEnabled: z.boolean(),
  autoEscalateOnBreachEnabled: z.boolean(),
  discordEnabled: z.boolean(),
  discordWebhookUrl: z.string().nullable(),
  discordWebhookUrlPreview: z.string().nullable(),
  hasDiscordWebhookUrl: z.boolean(),
  discordChannelId: z.string().nullable(),
  discordRedactPii: z.boolean(),
  turnstileEnabled: z.boolean(),
  turnstileSiteKey: z.string().nullable(),
  hasTurnstileSecretKey: z.boolean(),
  smtpEnabled: z.boolean(),
  smtpHost: z.string().nullable(),
  smtpPort: z.number().nullable(),
  smtpUser: z.string().nullable(),
  hasSmtpPass: z.boolean(),
  smtpFrom: z.string().nullable(),
  emailProvider: z.enum(['smtp', 'sendgrid']),
  hasSendgridApiKey: z.boolean(),
  sendgridVerifyTemplateId: z.string().nullable(),
  sendgridResetTemplateId: z.string().nullable(),
  sendgridInviteTemplateId: z.string().nullable(),
  emailTemplates: emailTemplatesDictionarySchema.nullable().optional(),
  updatedAt: z.string(),
  createdAt: z.string(),
});

export class OperationalSettingsResponseDto extends createZodDto(
  operationalSettingsResponseSchema,
) {}

export const systemTelemetryResponseSchema = z.object({
  demoModeEnabled: z.boolean(),
  maxDemoTickets: z.number(),
  generatedAt: z.string(),
  mailQueue: z.object({
    enabled: z.boolean(),
    queueName: z.string(),
    waiting: z.number(),
    active: z.number(),
    completed: z.number(),
    failed: z.number(),
    delayed: z.number(),
  }),
  realtime: z.object({
    connectedUsersCount: z.number(),
    activeTicketRoomsCount: z.number(),
    totalSocketConnections: z.number(),
    activeRooms: z.array(
      z.object({
        ticketId: z.string(),
        viewerCount: z.number(),
      }),
    ),
  }),
  slaWindow: z.object({
    timezone: z.string(),
    calendarName: z.string(),
    isOpen: z.boolean(),
    nextWindowStart: z.string().nullable(),
  }),
  database: z.object({
    tickets: z.number(),
    openTickets: z.number(),
    breachedTickets: z.number(),
    emailLogs: z.number(),
    suppressedEmails: z.number(),
    auditLogs: z.number(),
    kbArticles: z.number(),
    totalDeflections: z.number(),
  }),
});

export class SystemTelemetryResponseDto extends createZodDto(
  systemTelemetryResponseSchema,
) {}

export const demoEventTypeSchema = z.enum([
  'AGENT_COLLISION',
  'SLA_SWEEP',
  'EMAIL_SUPPRESSED',
  'URGENT_TICKET',
  'RESET_DEMO',
]);

export const simulateDemoEventSchema = z.object({
  type: demoEventTypeSchema,
  ticketId: z.string().trim().min(1).optional(),
});

export class SimulateDemoEventDto extends createZodDto(simulateDemoEventSchema) {}

export const simulateDemoEventResponseSchema = z.object({
  simulated: demoEventTypeSchema,
  message: z.string(),
  ticketId: z.string().nullable().optional(),
  emailLogId: z.string().nullable().optional(),
});

export class SimulateDemoEventResponseDto extends createZodDto(
  simulateDemoEventResponseSchema,
) {}
