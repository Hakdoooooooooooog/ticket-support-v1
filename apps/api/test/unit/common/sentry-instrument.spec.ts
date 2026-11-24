import { describe, it, expect } from 'vitest';
import {
  createApiSentryOptions,
  isIgnoredApiSpanName,
  parseSampleRate,
  scrubApiSentryEvent,
} from '../../../src/instrument.js';

describe('Backend Sentry Instrumentation (isolated SENTRY_API_*)', () => {
  it('stays disabled when SENTRY_API_DSN is unset even if frontend/generic Sentry DSNs are set', () => {
    const opts = createApiSentryOptions({
      NODE_ENV: 'production',
      SENTRY_DSN: 'https://generic@o123.ingest.sentry.io/999',
      SENTRY_WEB_DSN: 'https://web@o123.ingest.sentry.io/222',
      NEXT_PUBLIC_SENTRY_DSN: 'https://pubweb@o123.ingest.sentry.io/333',
    });

    expect(opts.enabled).toBe(false);
    expect(opts.dsn).toBeUndefined();
  });

  it('enables backend Sentry when SENTRY_API_DSN is configured and uses canonical release/env fallbacks', () => {
    const opts = createApiSentryOptions({
      NODE_ENV: 'production',
      SENTRY_API_DSN: 'https://api@o123.ingest.sentry.io/111',
      RENDER_GIT_COMMIT: 'abcdef1234567890abcdef1234567890abcdef12',
    });

    expect(opts.enabled).toBe(true);
    expect(opts.dsn).toBe('https://api@o123.ingest.sentry.io/111');
    expect(opts.environment).toBe('production');
    expect(opts.release).toBe('abcdef1234567890abcdef1234567890abcdef12');
    expect(opts.dataCollection).toEqual({
      userInfo: false,
      cookies: false,
      httpHeaders: false,
      httpBodies: [],
      urlQueryParams: false,
      databaseQueryData: false,
      queues: false,
    });
    expect(opts.tracesSampleRate).toBe(0.2);
    expect(opts.initialScope).toEqual({ tags: { service: 'ticketsupport-api' } });
  });

  it('prefers explicit SENTRY_API_ENVIRONMENT, SENTRY_API_RELEASE, and valid sample rate', () => {
    const opts = createApiSentryOptions({
      NODE_ENV: 'production',
      SENTRY_API_DSN: 'https://api@o123.ingest.sentry.io/111',
      SENTRY_API_ENVIRONMENT: 'staging',
      SENTRY_API_RELEASE: 'v1.4.0',
      SENTRY_API_TRACES_SAMPLE_RATE: '0.5',
      RENDER_GIT_COMMIT: 'deadbeef',
    });

    expect(opts.environment).toBe('staging');
    expect(opts.release).toBe('v1.4.0');
    expect(opts.tracesSampleRate).toBe(0.5);
  });

  it('falls back gracefully on invalid sample rates', () => {
    expect(parseSampleRate(undefined, 0.2)).toBe(0.2);
    expect(parseSampleRate('1.5', 0.2)).toBe(0.2);
    expect(parseSampleRate('-0.1', 0.2)).toBe(0.2);
    expect(parseSampleRate('not-a-number', 0.2)).toBe(0.2);
    expect(parseSampleRate('0', 0.2)).toBe(0);
    expect(parseSampleRate('1', 0.2)).toBe(1);
  });

  it('scrubs secrets, auth headers, and user PII before sending error events', () => {
    const sanitized = scrubApiSentryEvent({
      type: undefined,
      message:
        'Failed login for alice@example.com with Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NSJ9.signature',
      user: {
        id: 'usr_123',
        email: 'alice@example.com',
        username: 'alice',
        ip_address: '203.0.113.9',
      },
      request: {
        url: 'https://api.example.com/auth/reset?email=alice@example.com',
        headers: {
          authorization: 'Bearer secret-jwt',
          cookie: 'rt=secret-refresh-cookie',
          'x-csrf-token': 'csrf-123',
          'user-agent': 'vitest-agent',
        },
        data: {
          email: 'alice@example.com',
          password: 'SuperSecretPassword!',
          ticketId: 'tkt_42',
        },
      },
      exception: {
        values: [
          {
            type: 'Error',
            value:
              'Token eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NSJ9.signature rejected for alice@example.com',
          },
        ],
      },
      extra: {
        smtpPass: 'mail-secret',
      },
    });

    expect(sanitized.user).toEqual({ id: 'usr_123' });
    expect(sanitized.request?.headers).toEqual({
      authorization: '[REDACTED]',
      cookie: '[REDACTED]',
      'x-csrf-token': '[REDACTED]',
      'user-agent': 'vitest-agent',
    });
    expect(sanitized.request?.data).toEqual({
      email: 'a***@example.com',
      password: '[REDACTED]',
      ticketId: 'tkt_42',
    });
    expect(sanitized.extra).toEqual({ smtpPass: '[REDACTED]' });
    expect(sanitized.message).not.toContain('alice@example.com');
    expect(sanitized.message).not.toContain('eyJhbGciOiJIUzI1NiJ9');
    expect(sanitized.exception?.values?.[0]?.value).not.toContain('alice@example.com');
    expect(sanitized.exception?.values?.[0]?.value).not.toContain('eyJhbGciOiJIUzI1NiJ9');
  });

  it('ignores /health/live and /health/ready spans while keeping business routes', () => {
    expect(isIgnoredApiSpanName('GET /health/ready')).toBe(true);
    expect(isIgnoredApiSpanName('GET /health/live')).toBe(true);
    expect(isIgnoredApiSpanName('POST /tickets')).toBe(false);
  });
});
