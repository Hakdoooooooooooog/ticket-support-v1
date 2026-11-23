export const SINGLETON_RECORD_ID = 'singleton';
export const AUDIT_PURGE_GUC_SQL = "SET LOCAL app.audit_purge = 'on'";

export const DEFAULT_AUDIT_RETENTION_DAYS = 7;
export const DEMO_MIN_AUDIT_RETENTION_DAYS = 7;
export const AUDIT_PURGE_BATCH_SIZE = 5_000;

export const DEFAULT_SYSTEM_SETTINGS = {
  id: SINGLETON_RECORD_ID,
  maxActiveTicketsPerAgent: 5,
  maxActiveTicketsPerCustomer: 5,
  autoAssignEnabled: true,
  offHoursSlaDeferralEnabled: true,
  autoEscalateOnBreachEnabled: true,
  discordEnabled: false,
  discordWebhookUrl: null,
  discordChannelId: null,
  discordRedactPii: false,
  turnstileEnabled: false,
  turnstileSiteKey: null,
  turnstileSecretKey: null,
  smtpEnabled: true,
  smtpHost: null,
  smtpPort: 587,
  smtpUser: null,
  smtpPass: null,
  smtpFrom: null,
  emailProvider: 'smtp',
  sendgridApiKey: null,
  sendgridVerifyTemplateId: null,
  sendgridResetTemplateId: null,
  sendgridInviteTemplateId: null,
} as const;

export const STORAGE_DEFAULTS = {
  CORS_MAX_AGE_SECONDS: 3600,
  PRESIGN_EXPIRES_SECONDS: 900,
  KEY_PREFIX: 'attachments',
  REQUEST_TIMEOUT_MS: 8_000,
} as const;

export const MAIL_TRANSPORT_DEFAULTS = {
  DEFAULT_SMTP_PORT: 587,
  SMTPS_PORT: 465,
  CONFIG_CACHE_TTL_MS: 10_000,
  CONNECTION_TIMEOUT_MS: 8_000,
  GREETING_TIMEOUT_MS: 8_000,
  SOCKET_TIMEOUT_MS: 10_000,
  SENDGRID_TIMEOUT_MS: 8_000,
  MAX_RAW_ATTACHMENT_BYTES: 5 * 1024 * 1024,
  TRANSPORTER_CACHE_MAX: 16,
  FALLBACK_FROM: 'TicketSupport <no-reply@ticketsupport.local>',
} as const;

export const PAGINATION_DEFAULTS = {
  DEFAULT_PAGE_SIZE: 5,
  MAX_PAGE_SIZE: 100,
  TICKETS_DEFAULT_LIMIT: 25,
  AUDIT_DEFAULT_LIMIT: 20,
  NOTIFICATIONS_DEFAULT_LIMIT: 50,
} as const;

export const STARTUP_TASK_RETRY_DELAYS_MS = [5_000, 10_000, 20_000, 30_000] as const;

export const DATABASE_POOL_DEFAULTS = {
  MAX_CONNECTIONS: 15,
  CONNECTION_TIMEOUT_MS: 5_000,
  IDLE_TIMEOUT_MS: 30_000,
  HEALTH_PING_TIMEOUT_MS: 2_000,
} as const;
