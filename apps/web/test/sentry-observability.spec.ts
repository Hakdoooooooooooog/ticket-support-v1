import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  createFrontendSentryOptions,
  FRONTEND_SENTRY_DATA_COLLECTION,
  isIgnoredFrontendSpanName,
  resolveFrontendSentryDsn,
  scrubFrontendSentryEvent,
} from '../src/lib/sentry-scrub';

const { captureExceptionMock } = vi.hoisted(() => ({
  captureExceptionMock: vi.fn(),
}));

vi.mock('@sentry/nextjs', () => ({
  captureException: captureExceptionMock,
  captureRequestError: vi.fn(),
  captureRouterTransitionStart: vi.fn(),
  setUser: vi.fn(),
  setTag: vi.fn(),
}));

describe('Frontend Sentry Observability & Project Isolation', () => {
  beforeEach(() => {
    captureExceptionMock.mockReset();
  });

  it('stays disabled across client/server/edge when only SENTRY_API_DSN or generic SENTRY_DSN is set', () => {
    const backendOnlyEnv = {
      NODE_ENV: 'production',
      SENTRY_DSN: 'https://generic@o123.ingest.sentry.io/999',
      SENTRY_API_DSN: 'https://api@o123.ingest.sentry.io/111',
    };

    expect(resolveFrontendSentryDsn(backendOnlyEnv, 'client')).toBeUndefined();
    expect(resolveFrontendSentryDsn(backendOnlyEnv, 'server')).toBeUndefined();
    expect(resolveFrontendSentryDsn(backendOnlyEnv, 'edge')).toBeUndefined();

    expect(createFrontendSentryOptions('client', backendOnlyEnv).enabled).toBe(false);
    expect(createFrontendSentryOptions('server', backendOnlyEnv).enabled).toBe(false);
    expect(createFrontendSentryOptions('edge', backendOnlyEnv).enabled).toBe(false);
  });

  it('uses NEXT_PUBLIC_SENTRY_DSN on client and allows SENTRY_WEB_DSN server/edge override', () => {
    const env = {
      NODE_ENV: 'production',
      VERCEL_ENV: 'preview',
      VERCEL_GIT_COMMIT_SHA: '1234567890abcdef1234567890abcdef12345678',
      NEXT_PUBLIC_SENTRY_DSN: 'https://pubweb@o123.ingest.sentry.io/222',
      SENTRY_WEB_DSN: 'https://srvweb@o123.ingest.sentry.io/333',
      NEXT_PUBLIC_SENTRY_TRACES_SAMPLE_RATE: '0.35',
    };

    const clientOpts = createFrontendSentryOptions('client', env);
    expect(clientOpts.enabled).toBe(true);
    expect(clientOpts.dsn).toBe('https://pubweb@o123.ingest.sentry.io/222');
    expect(clientOpts.tunnel).toBe('/monitoring');
    expect(clientOpts.environment).toBe('preview');
    expect(clientOpts.release).toBe('1234567890abcdef1234567890abcdef12345678');
    expect(clientOpts.tracesSampleRate).toBe(0.35);
    expect(clientOpts.dataCollection).toEqual(FRONTEND_SENTRY_DATA_COLLECTION);
    expect(clientOpts.initialScope.tags).toEqual({
      service: 'ticketsupport-web',
      runtime: 'client',
    });

    const serverOpts = createFrontendSentryOptions('server', env);
    expect(serverOpts.enabled).toBe(true);
    expect(serverOpts.dsn).toBe('https://srvweb@o123.ingest.sentry.io/333');
    expect(serverOpts.tunnel).toBeUndefined();
    expect(serverOpts.initialScope.tags.runtime).toBe('server');

    const edgeOpts = createFrontendSentryOptions('edge', env);
    expect(edgeOpts.enabled).toBe(true);
    expect(edgeOpts.dsn).toBe('https://srvweb@o123.ingest.sentry.io/333');
    expect(edgeOpts.initialScope.tags.runtime).toBe('edge');
  });

  it('scrubs auth headers, JWTs, emails, and user PII from error events', () => {
    const sanitized = scrubFrontendSentryEvent({
      type: undefined,
      message:
        'Session failed for bob@corp.com token eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ1c3JfMSJ9.sig',
      user: {
        id: 'usr_1',
        email: 'bob@corp.com',
        username: 'bob',
        ip_address: '198.51.100.2',
      },
      request: {
        url: 'https://app.example.com/portal?email=bob@corp.com',
        headers: {
          authorization: 'Bearer secret-token',
          cookie: 'rt=secret',
          'x-csrf-token': 'token',
        },
      },
      exception: {
        values: [
          {
            type: 'Error',
            value: 'Rejected bob@corp.com with Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ1c3JfMSJ9.sig',
          },
        ],
      },
    });

    expect(sanitized.user).toEqual({ id: 'usr_1' });
    expect(sanitized.request?.headers).toEqual({
      authorization: '[REDACTED]',
      cookie: '[REDACTED]',
      'x-csrf-token': '[REDACTED]',
    });
    expect(sanitized.message).not.toContain('bob@corp.com');
    expect(sanitized.message).not.toContain('eyJhbGciOiJIUzI1NiJ9');
    expect(sanitized.exception?.values?.[0]?.value).not.toContain('bob@corp.com');
    expect(sanitized.exception?.values?.[0]?.value).not.toContain('eyJhbGciOiJIUzI1NiJ9');
  });

  it('ignores /api/health spans', () => {
    expect(isIgnoredFrontendSpanName('GET /api/health')).toBe(true);
    expect(isIgnoredFrontendSpanName('GET /portal')).toBe(false);
  });

  it('wires Sentry.captureException inside error.tsx and global-error.tsx', async () => {
    const fs = await import('node:fs');
    const path = await import('node:path');
    const routeErrSource = fs.readFileSync(
      path.resolve(process.cwd(), 'src/app/error.tsx'),
      'utf8',
    );
    const globalErrSource = fs.readFileSync(
      path.resolve(process.cwd(), 'src/app/global-error.tsx'),
      'utf8',
    );
    expect(routeErrSource).toContain('Sentry.captureException(error)');
    expect(globalErrSource).toContain('Sentry.captureException(error)');
  });
});
