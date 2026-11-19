import type { EmailTemplateKey } from '../mail/templates/email-template.types.js';

export const QUEUE_NAMES = {
  EMAIL_DELIVERY: 'email-delivery',
  DISCORD_DELIVERY: 'discord-delivery',
} as const;

export const MAIL_QUEUE_JOB_NAME = 'send-email';
export const MAIL_QUEUE_PRODUCER_TIMEOUT_MS = 1_500;

export const DEBOUNCED_TICKET_TEMPLATES: ReadonlySet<EmailTemplateKey> = new Set<EmailTemplateKey>([
  'TICKET_ASSIGNED',
  'TICKET_STATUS_CHANGED',
  'TICKET_NOTE_POSTED',
  'TICKET_FOLLOW_UP_REQUESTED',
  'TICKET_CUSTOMER_AMENDED',
]);

export const MAIL_QUEUE_CONFIG = {
  DEBOUNCE_WINDOW_MS: 45_000,
  MAX_DIGEST_ITEMS: 5,
  MAX_ATTEMPTS: 5,
  BACKOFF_BASE_MS: 3_000,
  WORKER_LIMITER_MAX: 5,
  WORKER_LIMITER_DURATION_MS: 1_000,
  REPLAY_WINDOW_HOURS: 72,
  REPLAY_BATCH_SIZE: 200,
  PRUNE_SENT_DAYS: 7,
  PRUNE_FAILED_DAYS: 30,
} as const;

export const DISCORD_QUEUE_CONFIG = {
  SUPPRESS_NOTIFICATIONS_FLAG: 4096,
  COMMENT_DEBOUNCE_MS: 10_000,
  UPDATE_DEBOUNCE_MS: 5_000,
  MAX_BUNDLED_MESSAGES: 5,
  MAX_ATTEMPTS: 5,
  BACKOFF_BASE_MS: 2_000,
  REQUEST_TIMEOUT_MS: 8_000,
  VERIFY_TIMEOUT_MS: 5_000,
  PRODUCER_TIMEOUT_MS: 1_500,
} as const;

export const DISCORD_PRIORITY_COLORS: Record<string, number> = {
  URGENT: 0xef4444,
  HIGH: 0xf97316,
  MEDIUM: 0x3b82f6,
  LOW: 0x64748b,
};

export const DISCORD_WEBHOOK_URL_REGEX =
  /^https:\/\/(?:discord|discordapp)\.com\/api\/webhooks\/\d+\/[A-Za-z0-9_-]+$/;

export const WEBHOOK_SANDBOX_MAX_ENTRIES = 30;
