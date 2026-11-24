import { describe, it, expect, vi, beforeEach } from 'vitest';

const { captureExceptionMock, withScopeMock } = vi.hoisted(() => ({
  captureExceptionMock: vi.fn(),
  withScopeMock: vi.fn(),
}));

vi.mock('@sentry/nestjs', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@sentry/nestjs')>();
  return {
    ...actual,
    captureException: captureExceptionMock,
    withScope: withScopeMock,
  };
});

import {
  BadRequestException,
  ForbiddenException,
  UnauthorizedException,
  NotFoundException,
} from '@nestjs/common';
import { StatusCodes, ReasonPhrases } from 'http-status-codes';
import { ApiExceptionFilter } from '../../../src/common/filters/http-exception.filter.js';

function createMockHost(reqOverrides: Record<string, any> = {}) {
  const headers: Record<string, string> = {};
  const jsonMock = vi.fn();
  const statusMock = vi.fn().mockReturnValue({ json: jsonMock });

  const req = {
    method: 'POST',
    originalUrl: '/tickets',
    body: {},
    ...reqOverrides,
  };

  const res = {
    setHeader: vi.fn((k: string, v: string) => {
      headers[k] = v;
    }),
    getHeader: vi.fn((k: string) => headers[k]),
    status: statusMock,
  };

  const host: any = {
    getType: () => 'http',
    switchToHttp: () => ({
      getRequest: () => req,
      getResponse: () => res,
    }),
  };

  return { host, res, statusMock, jsonMock, headers };
}

describe('ApiExceptionFilter', () => {
  let filter: ApiExceptionFilter;

  beforeEach(() => {
    filter = new ApiExceptionFilter();
    vi.spyOn((filter as any).logger, 'error').mockImplementation(() => {});
    vi.spyOn((filter as any).logger, 'warn').mockImplementation(() => {});
  });

  it('maps Prisma P2002 unique constraint violation to 409 Conflict without leaking schema', () => {
    const { host, statusMock, jsonMock, headers } = createMockHost();
    const prismaError = {
      code: 'P2002',
      message: 'Unique constraint failed on the fields: (`email`) in table `users`',
    };

    filter.catch(prismaError, host);

    expect(statusMock).toHaveBeenCalledWith(StatusCodes.CONFLICT);
    expect(headers['X-Trace-Id']).toMatch(/^tr_/);

    const payload = jsonMock.mock.calls[0][0];
    expect(payload.statusCode).toBe(StatusCodes.CONFLICT);
    expect(payload.error).toBe(ReasonPhrases.CONFLICT);
    expect(payload.code).toBe('CONFLICT');
    expect(payload.message).toBe(`${ReasonPhrases.CONFLICT}: Resource already exists or was modified.`);
    expect(payload.message).not.toContain('users');
    expect(payload.message).not.toContain('P2002');
  });

  it('maps Prisma P2025 record not found to 404 Not Found', () => {
    const { host, statusMock, jsonMock } = createMockHost({ method: 'GET', originalUrl: '/tickets/123' });
    const prismaError = {
      code: 'P2025',
      message: 'An operation failed because it depends on one or more records that were required but not found.',
    };

    filter.catch(prismaError, host);

    expect(statusMock).toHaveBeenCalledWith(StatusCodes.NOT_FOUND);
    const payload = jsonMock.mock.calls[0][0];
    expect(payload.statusCode).toBe(StatusCodes.NOT_FOUND);
    expect(payload.error).toBe(ReasonPhrases.NOT_FOUND);
    expect(payload.message).toBe(`${ReasonPhrases.NOT_FOUND}: Resource does not exist.`);
  });

  it('returns uniform standard messages on 401 and 403 to prevent account enumeration', () => {
    const unauthCtx = createMockHost({ originalUrl: '/auth/login' });
    filter.catch(new UnauthorizedException('User email alice@corp.com password mismatch'), unauthCtx.host);

    expect(unauthCtx.statusMock).toHaveBeenCalledWith(StatusCodes.UNAUTHORIZED);
    expect(unauthCtx.jsonMock.mock.calls[0][0].message).toBe(
      `${ReasonPhrases.UNAUTHORIZED}: Authentication required.`,
    );

    const forbiddenCtx = createMockHost({ originalUrl: '/admin/settings' });
    filter.catch(new ForbiddenException('Tenant 9921 owned by admin@corp.com'), forbiddenCtx.host);

    expect(forbiddenCtx.statusMock).toHaveBeenCalledWith(StatusCodes.FORBIDDEN);
    expect(forbiddenCtx.jsonMock.mock.calls[0][0].message).toBe(
      `${ReasonPhrases.FORBIDDEN}: Insufficient permissions.`,
    );
  });

  it('preserves safe validation error envelopes from ZodValidationPipe (400 Bad Request)', () => {
    const { host, statusMock, jsonMock } = createMockHost();
    filter.catch(
      new BadRequestException({
        statusCode: 400,
        message: 'Validation failed',
        errors: [{ field: 'email', message: 'Invalid email address', code: 'invalid_string' }],
      }),
      host,
    );

    expect(statusMock).toHaveBeenCalledWith(StatusCodes.BAD_REQUEST);
    const payload = jsonMock.mock.calls[0][0];
    expect(payload.code).toBe('VALIDATION_ERROR');
    expect(payload.message).toBe('Validation failed');
    expect(payload.errors).toEqual([
      { field: 'email', message: 'Invalid email address', code: 'invalid_string' },
    ]);
  });

  it('scrubs secrets, SQL queries, and stack traces on 500 Internal Server Error while logging traceId', () => {
    const errorSpy = vi.spyOn((filter as any).logger, 'error').mockImplementation(() => {});
    const { host, statusMock, jsonMock } = createMockHost({
      originalUrl: '/tickets',
      body: { email: 'alice@example.com', password: 'SecretPassword!' },
    });

    const rawErr = new Error(
      'ECONNREFUSED postgres://admin:secret@10.0.0.5:5432 SELECT * FROM users WHERE password=123',
    );
    filter.catch(rawErr, host);

    expect(statusMock).toHaveBeenCalledWith(StatusCodes.INTERNAL_SERVER_ERROR);
    const payload = jsonMock.mock.calls[0][0];
    expect(payload.statusCode).toBe(StatusCodes.INTERNAL_SERVER_ERROR);
    expect(payload.error).toBe(ReasonPhrases.INTERNAL_SERVER_ERROR);
    expect(payload.message).toBe(`${ReasonPhrases.INTERNAL_SERVER_ERROR}.`);
    expect(payload.traceId).toMatch(/^tr_/);
    expect(JSON.stringify(payload)).not.toContain('ECONNREFUSED');
    expect(JSON.stringify(payload)).not.toContain('SELECT');
    expect(JSON.stringify(payload)).not.toContain('SecretPassword');

    // Maintainer log contains traceId and redacted payload
    expect(errorSpy).toHaveBeenCalledTimes(1);
    const loggedLine = errorSpy.mock.calls[0][0] as string;
    expect(loggedLine).toContain(payload.traceId);
    expect(loggedLine).toContain('[500 Internal Server Error]');
    expect(loggedLine).toContain('a***@example.com');
    expect(loggedLine).not.toContain('SecretPassword!');
  });

  it('replaces leaked SQL messages even inside 404 NotFoundException', () => {
    const { host, jsonMock } = createMockHost();
    filter.catch(
      new NotFoundException('SELECT * FROM tickets WHERE id = 1 failed'),
      host,
    );

    const payload = jsonMock.mock.calls[0][0];
    expect(payload.message).toBe(`${ReasonPhrases.NOT_FOUND}: Resource does not exist.`);
  });

  it('reports 500 Internal Server Error to Sentry with traceId and opaque user id only, while ignoring 4xx errors', () => {
    captureExceptionMock.mockReset();
    withScopeMock.mockReset();

    const { host: clientErrHost } = createMockHost({
      method: 'GET',
      originalUrl: '/tickets/missing',
    });
    filter.catch(new NotFoundException('Ticket not found'), clientErrHost);
    expect(captureExceptionMock).not.toHaveBeenCalled();

    let capturedUser: unknown;
    const capturedTags: Record<string, unknown> = {};
    withScopeMock.mockImplementation((cb: any) => {
      const fakeScope = {
        setTag: (k: string, v: unknown) => {
          capturedTags[k] = v;
        },
        setUser: (u: unknown) => {
          capturedUser = u;
        },
        setContext: () => {},
      };
      return cb(fakeScope);
    });

    const { host: serverErrHost } = createMockHost({
      method: 'POST',
      originalUrl: '/tickets',
      user: { id: 'usr_99', email: 'alice@example.com', role: 'AGENT' },
    });
    const boom = new Error('Unexpected database pool failure');
    filter.catch(boom, serverErrHost);

    expect(captureExceptionMock).toHaveBeenCalledTimes(1);
    expect(captureExceptionMock).toHaveBeenCalledWith(boom);
    expect(capturedUser).toEqual({ id: 'usr_99' });
    expect(capturedTags['user.role']).toBe('AGENT');
    expect(capturedTags.service).toBe('ticketsupport-api');
    expect(String(capturedTags.traceId)).toMatch(/^tr_/);
    expect(String(capturedTags.requestId)).toMatch(/^req_/);
  });
});
