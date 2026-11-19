export const STORAGE_KEYS = {
  LEGACY_AUTH: 'ts_auth_s',
  AUTH_STORE: 'ts_auth',
  ADMIN_STORE: 'ts_admin',
  TICKETS_STORE: 'ts_tickets',
  THEME: 'ts_theme',
  SANDBOX_CHECKLIST: 'ts_sandbox_checklist',
} as const;

export const COLLECTION_PAGINATION_DEFAULTS = {
  PAGE_SIZE: 5,
  PAGE_SIZE_OPTIONS: [5, 10, 25, 50] as const,
} as const;

export const RAW_OPAQUE_FIELDS = new Set([
  'password',
  'passwordHash',
  'ciphertext',
  'iv',
  'accessToken',
  'attachmentCompressed',
  'html',
  'rawHtml',
  'emailHtml',
  'smtpFrom',
  'smtpPass',
  'sendgridApiKey',
  'turnstileSecretKey',
  'body',
]);

export const ATTACHMENT_COMPRESSION_DEFAULTS = {
  MAX_DIMENSION_PX: 1280,
  WEBP_QUALITY: 0.8,
} as const;
