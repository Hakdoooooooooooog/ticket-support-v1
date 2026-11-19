export const CACHE_KEYS = {
  REPORTS_SUMMARY: 'reports:summary',
  INCIDENT_BANNERS_ACTIVE: 'incident-banners:active',
  WEBHOOK_SANDBOX_FEED: 'sandbox:webhook-feed',
} as const;

export const CACHE_TTL_SECONDS = {
  REPORTS_SUMMARY: 30,
  INCIDENT_BANNERS_ACTIVE: 30,
  WEBHOOK_SANDBOX_FEED: 24 * 60 * 60,
} as const;

export const THROTTLE_NAMES = {
  DEFAULT: 'default',
  AUTH_LOGIN: 'auth_login',
  AUTH_REGISTER: 'auth_register',
  AUTH_INVITE: 'auth_invite',
  AUTH_REFRESH: 'auth_refresh',
  AUTH_PROFILE: 'auth_profile',
} as const;

export const THROTTLE_DEFAULTS = {
  TTL_MS: 60_000,
  DEFAULT_ANONYMOUS_LIMIT: 120,
  DEFAULT_AUTHENTICATED_LIMIT: 600,
  AUTH_LOGIN_LIMIT: 20,
  AUTH_REGISTER_LIMIT: 30,
  AUTH_INVITE_LIMIT: 60,
  AUTH_REFRESH_LIMIT: 60,
  AUTH_PROFILE_LIMIT: 15,
} as const;

export const THROTTLE_KEY_PREFIXES = {
  COUNTER: 'throttle:',
  BLOCK: 'throttle:block:',
} as const;

export const THROTTLE_MEMORY_PRUNE_THRESHOLD = 1_000;

export const THROTTLE_HEADERS = {
  LIMIT: 'X-RateLimit-Limit',
  REMAINING: 'X-RateLimit-Remaining',
  RESET: 'X-RateLimit-Reset',
  RETRY_AFTER: 'Retry-After',
} as const;
