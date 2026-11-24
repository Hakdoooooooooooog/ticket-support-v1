import type { ErrorEvent } from '@sentry/nextjs';

export type FrontendSentryRuntime = 'client' | 'server' | 'edge';

const SENSITIVE_HEADER_KEYS = new Set([
  'authorization',
  'cookie',
  'set-cookie',
  'x-csrf-token',
  'x-api-key',
]);

const INLINE_EMAIL_REGEX = /([a-zA-Z0-9._%+-]+)@([a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/g;
const INLINE_BEARER_REGEX =
  /\bBearer\s+[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+\b/gi;
const INLINE_JWT_REGEX =
  /\beyJ[A-Za-z0-9\-_]{10,}\.eyJ[A-Za-z0-9\-_]{10,}\.[A-Za-z0-9\-_]+\b/g;

export const FRONTEND_IGNORED_SPAN_PATTERNS: RegExp[] = [/\/api\/health(?:\b|$)/];

export const FRONTEND_SENTRY_DATA_COLLECTION = {
  userInfo: false,
  cookies: false,
  httpHeaders: false,
  httpBodies: [] as [],
  urlQueryParams: false,
  databaseQueryData: false,
  queues: false,
};

export function parseFrontendSampleRate(
  raw: string | undefined,
  fallback: number,
): number {
  const trimmed = raw?.trim();
  if (!trimmed) return fallback;
  const parsed = Number(trimmed);
  if (Number.isFinite(parsed) && parsed >= 0 && parsed <= 1) {
    return parsed;
  }
  return fallback;
}

export function scrubInlineFrontendPii(text: string): string {
  return text
    .replace(INLINE_BEARER_REGEX, 'Bearer [REDACTED]')
    .replace(INLINE_JWT_REGEX, '[REDACTED_TOKEN]')
    .replace(INLINE_EMAIL_REGEX, (_match, local: string, domain: string) => {
      return `${local[0]}***@${domain}`;
    });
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
      cleaned[key] = typeof value === 'string' ? scrubInlineFrontendPii(value) : value;
    }
  }
  return cleaned;
}

export function isIgnoredFrontendSpanName(spanName: string | undefined): boolean {
  if (!spanName) return false;
  return FRONTEND_IGNORED_SPAN_PATTERNS.some((pattern) => pattern.test(spanName));
}

/**
 * Strictly resolves the frontend Sentry DSN from NEXT_PUBLIC_SENTRY_DSN (all runtimes)
 * or SENTRY_WEB_DSN (server/edge override). Never reads SENTRY_API_DSN or generic SENTRY_DSN.
 */
export function resolveFrontendSentryDsn(
  rawEnv: Record<string, string | undefined>,
  runtime: FrontendSentryRuntime,
): string | undefined {
  const publicDsn = rawEnv.NEXT_PUBLIC_SENTRY_DSN?.trim() || undefined;
  if (runtime === 'client') {
    return publicDsn;
  }
  return rawEnv.SENTRY_WEB_DSN?.trim() || publicDsn;
}

export function scrubFrontendSentryEvent<T extends ErrorEvent>(event: T): T {
  if (event.request) {
    event.request = {
      ...event.request,
      ...(event.request.headers ? { headers: scrubHeaders(event.request.headers) } : {}),
      ...(typeof event.request.url === 'string'
        ? { url: scrubInlineFrontendPii(event.request.url) }
        : {}),
      ...(typeof event.request.query_string === 'string'
        ? { query_string: scrubInlineFrontendPii(event.request.query_string) }
        : {}),
    };
  }

  if (typeof event.message === 'string') {
    event.message = scrubInlineFrontendPii(event.message);
  }

  if (event.exception?.values) {
    event.exception = {
      ...event.exception,
      values: event.exception.values.map((ex) => ({
        ...ex,
        ...(typeof ex.value === 'string'
          ? { value: scrubInlineFrontendPii(ex.value) }
          : {}),
      })),
    };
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
      ...(typeof crumb.message === 'string'
        ? { message: scrubInlineFrontendPii(crumb.message) }
        : {}),
    }));
  }

  return event;
}

export interface FrontendSentryOptions {
  dsn?: string;
  enabled: boolean;
  environment: string;
  release?: string;
  dataCollection: typeof FRONTEND_SENTRY_DATA_COLLECTION;
  tracesSampleRate: number;
  ignoreSpans: RegExp[];
  tunnel?: string;
  initialScope: {
    tags: {
      service: 'ticketsupport-web';
      runtime: FrontendSentryRuntime;
    };
  };
  beforeSend: (event: ErrorEvent) => ErrorEvent;
}

export function createFrontendSentryOptions(
  runtime: FrontendSentryRuntime,
  rawEnv: Record<string, string | undefined> = process.env,
): FrontendSentryOptions {
  const dsn = resolveFrontendSentryDsn(rawEnv, runtime);
  const environment =
    rawEnv.NEXT_PUBLIC_SENTRY_ENVIRONMENT?.trim() ||
    rawEnv.VERCEL_ENV?.trim() ||
    rawEnv.NODE_ENV?.trim() ||
    'development';
  const release =
    rawEnv.NEXT_PUBLIC_SENTRY_RELEASE?.trim() ||
    rawEnv.NEXT_PUBLIC_VERCEL_GIT_COMMIT_SHA?.trim() ||
    rawEnv.VERCEL_GIT_COMMIT_SHA?.trim() ||
    undefined;
  const defaultRate = environment === 'production' ? 0.2 : 1.0;
  const tracesSampleRate = parseFrontendSampleRate(
    rawEnv.NEXT_PUBLIC_SENTRY_TRACES_SAMPLE_RATE,
    defaultRate,
  );

  return {
    dsn,
    enabled: Boolean(dsn),
    environment,
    ...(release ? { release } : {}),
    dataCollection: FRONTEND_SENTRY_DATA_COLLECTION,
    tracesSampleRate,
    ignoreSpans: FRONTEND_IGNORED_SPAN_PATTERNS,
    ...(runtime === 'client' && dsn ? { tunnel: '/monitoring' } : {}),
    initialScope: {
      tags: {
        service: 'ticketsupport-web',
        runtime,
      },
    },
    beforeSend: (event) => scrubFrontendSentryEvent(event),
  };
}
