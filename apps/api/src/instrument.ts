import { loadEnvCascade } from './common/utils/env.util.js';

// Load root/workspace .env cascade before evaluating Sentry env config
loadEnvCascade(import.meta.dirname);

import * as Sentry from '@sentry/nestjs';
import type { ErrorEvent, NodeOptions } from '@sentry/nestjs';
import { redactPii, scrubInlinePii } from './common/interceptors/pii-logging.interceptor.js';

const SENSITIVE_HEADER_KEYS = new Set([
  'authorization',
  'cookie',
  'set-cookie',
  'x-csrf-token',
  'x-api-key',
]);

export const API_IGNORED_SPAN_PATTERNS: RegExp[] = [/\/health\/(?:live|ready)(?:\b|$)/];

export function parseSampleRate(raw: string | undefined, fallback: number): number {
  const trimmed = raw?.trim();
  if (!trimmed) return fallback;
  const parsed = Number(trimmed);
  if (Number.isFinite(parsed) && parsed >= 0 && parsed <= 1) {
    return parsed;
  }
  return fallback;
}

function scrubHeaders(
  headers: Record<string, string> | undefined,
): Record<string, string> | undefined {
  if (!headers) return headers;
  const cleaned: Record<string, string> = {};
  for (const [key, value] of Object.entries(headers)) {
    if (SENSITIVE_HEADER_KEYS.has(key.toLowerCase())) {
      cleaned[key] = '[REDACTED]';
    } else {
      cleaned[key] = typeof value === 'string' ? scrubInlinePii(value) : value;
    }
  }
  return cleaned;
}

export function isIgnoredApiSpanName(spanName: string | undefined): boolean {
  if (!spanName) return false;
  return API_IGNORED_SPAN_PATTERNS.some((pattern) => pattern.test(spanName));
}

export function scrubApiSentryEvent<T extends ErrorEvent>(event: T): T {
  if (event.request) {
    event.request = {
      ...event.request,
      ...(event.request.headers ? { headers: scrubHeaders(event.request.headers) } : {}),
      ...(typeof event.request.url === 'string'
        ? { url: scrubInlinePii(event.request.url) }
        : {}),
      ...(typeof event.request.query_string === 'string'
        ? { query_string: scrubInlinePii(event.request.query_string) }
        : event.request.query_string && typeof event.request.query_string === 'object'
          ? { query_string: redactPii(event.request.query_string) as Record<string, string> }
          : {}),
      ...(event.request.data !== undefined
        ? { data: redactPii(event.request.data) }
        : {}),
    };
  }

  if (typeof event.message === 'string') {
    event.message = scrubInlinePii(event.message);
  }

  if (event.exception?.values) {
    event.exception = {
      ...event.exception,
      values: event.exception.values.map((ex) => ({
        ...ex,
        ...(typeof ex.value === 'string' ? { value: scrubInlinePii(ex.value) } : {}),
      })),
    };
  }

  if (event.extra) {
    event.extra = redactPii(event.extra) as Record<string, unknown>;
  }

  if (event.user) {
    event.user =
      event.user.id !== undefined && event.user.id !== null
        ? { id: event.user.id }
        : undefined;
  }

  if (Array.isArray(event.breadcrumbs)) {
    event.breadcrumbs = event.breadcrumbs.map((crumb) => ({
      ...crumb,
      ...(typeof crumb.message === 'string' ? { message: scrubInlinePii(crumb.message) } : {}),
      ...(crumb.data ? { data: redactPii(crumb.data) as Record<string, unknown> } : {}),
    }));
  }

  return event;
}

export interface ApiSentryInitConfig extends NodeOptions {
  enabled: boolean;
}

export function createApiSentryOptions(
  rawEnv: Record<string, string | undefined> = process.env,
): ApiSentryInitConfig {
  // Strictly read SENTRY_API_* only so root .env never crosses over with apps/web
  const dsn = rawEnv.SENTRY_API_DSN?.trim() || undefined;
  const environment =
    rawEnv.SENTRY_API_ENVIRONMENT?.trim() || rawEnv.NODE_ENV?.trim() || 'development';
  const release =
    rawEnv.SENTRY_API_RELEASE?.trim() || rawEnv.RENDER_GIT_COMMIT?.trim() || undefined;
  const defaultRate = environment === 'production' ? 0.2 : 1.0;
  const tracesSampleRate = parseSampleRate(rawEnv.SENTRY_API_TRACES_SAMPLE_RATE, defaultRate);

  return {
    dsn,
    enabled: Boolean(dsn),
    environment,
    ...(release ? { release } : {}),
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpHeaders: false,
      httpBodies: [],
      urlQueryParams: false,
      databaseQueryData: false,
      queues: false,
    },
    tracesSampleRate,
    ignoreSpans: API_IGNORED_SPAN_PATTERNS,
    initialScope: {
      tags: {
        service: 'ticketsupport-api',
      },
    },
    beforeSend: (event) => scrubApiSentryEvent(event),
  };
}

export function initApiSentry(
  rawEnv: Record<string, string | undefined> = process.env,
): ApiSentryInitConfig {
  const options = createApiSentryOptions(rawEnv);
  if (options.enabled) {
    Sentry.init(options);
  }
  return options;
}

initApiSentry();
