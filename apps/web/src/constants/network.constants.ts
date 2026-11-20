import { StatusCodes, ReasonPhrases } from 'http-status-codes';

export const STATUS_DICTIONARY: Record<number, string> = {
  [StatusCodes.BAD_REQUEST]: `${ReasonPhrases.BAD_REQUEST}: Invalid request parameters.`,
  [StatusCodes.UNAUTHORIZED]: `${ReasonPhrases.UNAUTHORIZED}: Authentication required.`,
  [StatusCodes.FORBIDDEN]: `${ReasonPhrases.FORBIDDEN}: Insufficient permissions.`,
  [StatusCodes.NOT_FOUND]: `${ReasonPhrases.NOT_FOUND}: Resource does not exist.`,
  [StatusCodes.REQUEST_TIMEOUT]: `${ReasonPhrases.REQUEST_TIMEOUT}: Operation timed out.`,
  [StatusCodes.CONFLICT]: `${ReasonPhrases.CONFLICT}: Resource conflict.`,
  [StatusCodes.REQUEST_TOO_LONG]: `${ReasonPhrases.REQUEST_TOO_LONG}: Payload exceeds size limit.`,
  [StatusCodes.UNPROCESSABLE_ENTITY]: `${ReasonPhrases.UNPROCESSABLE_ENTITY}: Validation failed.`,
  [StatusCodes.TOO_MANY_REQUESTS]: `${ReasonPhrases.TOO_MANY_REQUESTS}: Rate limit exceeded.`,
  [StatusCodes.INTERNAL_SERVER_ERROR]: `${ReasonPhrases.INTERNAL_SERVER_ERROR}.`,
  [StatusCodes.BAD_GATEWAY]: `${ReasonPhrases.BAD_GATEWAY}: Upstream error.`,
  [StatusCodes.SERVICE_UNAVAILABLE]: `${ReasonPhrases.SERVICE_UNAVAILABLE}: Service temporarily unavailable.`,
  [StatusCodes.GATEWAY_TIMEOUT]: `${ReasonPhrases.GATEWAY_TIMEOUT}: Gateway timed out.`,
};

export const RETRYABLE_HTTP_STATUSES = new Set<number>([
  StatusCodes.REQUEST_TIMEOUT,
  StatusCodes.TOO_MANY_REQUESTS,
  StatusCodes.INTERNAL_SERVER_ERROR,
  StatusCodes.BAD_GATEWAY,
  StatusCodes.SERVICE_UNAVAILABLE,
  StatusCodes.GATEWAY_TIMEOUT,
]);

export const INTERNAL_TRACE_PATTERN =
  /(prisma|select\s+|insert\s+|update\s+|delete\s+|econnrefused|redis|postgres|stack|at\s+[a-z0-9_.]+\s*\(|<html|<!doctype)/i;

export const HTTP_TIMEOUTS = {
  REQUEST_MS: 15_000,
  /** Budget for requests that may hit a sleeping free-tier API instance (20–45s wake-up). */
  COLD_START_REQUEST_MS: 60_000,
  HYDRATION_MS: 20_000,
  SLOW_RESPONSE_WARN_MS: 3_500,
  MAX_RETRY_BACKOFF_MS: 60_000,
  QUERY_BACKOFF_CEILING_MS: 30_000,
} as const;

export const QUERY_CLIENT_DEFAULTS = {
  STALE_TIME_MS: 60_000,
  GC_TIME_MS: 10 * 60 * 1000,
  FALLBACK_POLL_MS: 20_000,
} as const;

export const REALTIME_NAMESPACE = '/realtime';

export const SOCKET_EVENTS = {
  TICKET_VIEW: 'ticket:view',
  TICKET_LEAVE: 'ticket:leave',
  TICKET_TYPING: 'ticket:typing',
  TICKET_PRESENCE: 'ticket:presence',
  DOMAIN_EVENT: 'event',
  AUTH_ERROR: 'auth_error',
} as const;

/** Minimum gap between server-rejection token refresh attempts to avoid reconnect storms. */
export const SOCKET_AUTH_RECOVERY_COOLDOWN_MS = 5_000;

export const SOCKET_RECONNECT_CONFIG = {
  DELAY_MS: 1_000,
  DELAY_MAX_MS: 10_000,
} as const;

export const PRESENCE_IDLE_TIMEOUT_MS = 120_000;

export const DOM_EVENTS = {
  DEMO_RESET: 'ticketsupport:demo-reset',
  FOCUS_EMAIL_OUTBOX: 'ticketsupport:focus-email-outbox',
  SANDBOX_STEP_COMPLETED: 'ticketsupport:sandbox-step',
} as const;

export const AUTH_EXCLUDED_REFRESH_PATHS = [
  '/auth/login',
  '/auth/register',
  '/auth/refresh',
  '/auth/logout',
  '/auth/demo-login',
  '/auth/verify-email',
  '/auth/forgot-password',
  '/auth/reset-password',
] as const;
