import { describe, it, expect } from 'vitest';
import { StatusCodes, ReasonPhrases } from 'http-status-codes';
import {
  parseClientError,
  isWafHtmlBlockError,
  STATUS_DICTIONARY,
} from '../status-dictionary';

describe('status-dictionary', () => {
  it('maps standard HTTP statuses using http-status-codes ReasonPhrases', () => {
    const err401 = parseClientError({ status: StatusCodes.UNAUTHORIZED });
    expect(err401.status).toBe(StatusCodes.UNAUTHORIZED);
    expect(err401.statusPhrase).toBe(ReasonPhrases.UNAUTHORIZED);
    expect(err401.userMessage).toBe(STATUS_DICTIONARY[StatusCodes.UNAUTHORIZED]);
    expect(err401.retryable).toBe(false);

    const err429 = parseClientError({
      status: StatusCodes.TOO_MANY_REQUESTS,
      backoffMs: 5000,
    });
    expect(err429.status).toBe(StatusCodes.TOO_MANY_REQUESTS);
    expect(err429.retryable).toBe(true);
    expect(err429.backoffMs).toBe(5000);
  });

  it('scrubs leaked SQL, Prisma, Redis, or HTML fragments from backend responses', () => {
    const leakedSqlErr = parseClientError({
      response: {
        status: StatusCodes.INTERNAL_SERVER_ERROR,
        headers: { 'x-trace-id': 'tr_abc123' },
        data: {
          code: 'INTERNAL_SERVER_ERROR',
          traceId: 'tr_abc123',
          message: 'PrismaClientKnownRequestError: SELECT * FROM users WHERE password=123',
        },
      },
    });

    expect(leakedSqlErr.userMessage).toBe(`${ReasonPhrases.INTERNAL_SERVER_ERROR}.`);
    expect(leakedSqlErr.userMessage).not.toContain('SELECT');
    expect(leakedSqlErr.userMessage).not.toContain('Prisma');
    expect(leakedSqlErr.traceId).toBe('tr_abc123');
    expect(leakedSqlErr.diagnosticTag).toContain('trace=tr_abc123');

    const leakedHtmlErr = parseClientError({
      response: {
        status: StatusCodes.BAD_GATEWAY,
        data: { message: '<!DOCTYPE html><html><body>502 Bad Gateway nginx</body></html>' },
      },
    });
    expect(leakedHtmlErr.userMessage).toBe(STATUS_DICTIONARY[StatusCodes.BAD_GATEWAY]);
  });

  it('formats validation field errors cleanly for 400 Bad Request', () => {
    const validationErr = parseClientError({
      response: {
        status: StatusCodes.BAD_REQUEST,
        data: {
          code: 'VALIDATION_ERROR',
          message: 'Validation failed',
          errors: [
            { field: 'title', message: 'Title is required' },
            { field: 'email', message: 'Invalid email address' },
          ],
        },
      },
    });

    expect(validationErr.code).toBe('VALIDATION_ERROR');
    expect(validationErr.userMessage).toBe(
      `${ReasonPhrases.BAD_REQUEST}: Title is required; Invalid email address`,
    );
    expect(validationErr.fieldErrors).toHaveLength(2);
  });

  it('maps aborted requests carrying a TimeoutError reason to 408 Request Timeout instead of NETWORK_ERROR', () => {
    const err408 = parseClientError({
      code: 'ERR_CANCELED',
      name: 'CanceledError',
      config: {
        signal: {
          aborted: true,
          reason: new DOMException('Operation timed out', 'TimeoutError'),
        },
      },
    });

    expect(err408.status).toBe(StatusCodes.REQUEST_TIMEOUT);
    expect(err408.code).toBe('HTTP_408');
    expect(err408.userMessage).toBe(STATUS_DICTIONARY[StatusCodes.REQUEST_TIMEOUT]);
    expect(err408.retryable).toBe(true);
  });

  it('classifies non-JSON 403 HTML WAF responses as WAF_BLOCKED with Unsupported search characters (D-16)', () => {
    const wafErr = {
      response: {
        status: StatusCodes.FORBIDDEN,
        headers: { 'content-type': 'text/html; charset=utf-8' },
        data: '<!DOCTYPE html><html><head><title>403 Blocked</title></head><body>Blocked</body></html>',
      },
    };

    expect(isWafHtmlBlockError(wafErr)).toBe(true);
    const parsedWaf = parseClientError(wafErr);
    expect(parsedWaf.code).toBe('WAF_BLOCKED');
    expect(parsedWaf.userMessage).toBe('Unsupported search characters');
    expect(parsedWaf.retryable).toBe(false);

    const json403 = {
      response: {
        status: StatusCodes.FORBIDDEN,
        headers: { 'content-type': 'application/json' },
        data: { message: 'Only support staff can inspect email delivery logs' },
      },
    };
    expect(isWafHtmlBlockError(json403)).toBe(false);
    expect(parseClientError(json403).userMessage).toBe(
      'Only support staff can inspect email delivery logs',
    );
  });
});
