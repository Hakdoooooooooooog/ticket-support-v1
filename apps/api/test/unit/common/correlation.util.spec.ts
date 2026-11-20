import { describe, it, expect, vi } from 'vitest';
import { of, throwError, lastValueFrom } from 'rxjs';
import { UnauthorizedException } from '@nestjs/common';
import {
  ensureCorrelationHeaders,
  generateCorrelationId,
} from '../../../src/common/utils/correlation.util.js';
import { PiiRedactingLoggingInterceptor } from '../../../src/common/interceptors/pii-logging.interceptor.js';
import { ApiExceptionFilter } from '../../../src/common/filters/http-exception.filter.js';

function createRes() {
  const headers: Record<string, string> = {};
  return {
    headers,
    statusCode: 200,
    setHeader: vi.fn((k: string, v: string) => {
      headers[k] = v;
    }),
    getHeader: vi.fn((k: string) => headers[k]),
    status: vi.fn().mockReturnValue({ json: vi.fn() }),
  };
}

function httpContext(req: Record<string, any>, res: Record<string, any>): any {
  return {
    getType: () => 'http',
    switchToHttp: () => ({ getRequest: () => req, getResponse: () => res }),
  };
}

describe('correlation headers (X-Request-Id / X-Trace-Id)', () => {
  it('generates prefixed IDs when the client sends none', () => {
    const req: Record<string, any> = { headers: {} };
    const res = createRes();

    const ids = ensureCorrelationHeaders(req, res);

    expect(ids.requestId).toMatch(/^req_[a-z0-9]+_[a-f0-9]{12}$/);
    expect(ids.traceId).toMatch(/^tr_[a-z0-9]+_[a-f0-9]{12}$/);
    expect(res.headers['X-Request-Id']).toBe(ids.requestId);
    expect(res.headers['X-Trace-Id']).toBe(ids.traceId);
  });

  it('preserves safe upstream IDs and rejects unsafe ones', () => {
    const safe = ensureCorrelationHeaders(
      { headers: { 'x-request-id': 'nf-01HABCDEF123', 'x-trace-id': 'trace-abc-12345' } },
      createRes(),
    );
    expect(safe).toEqual({ requestId: 'nf-01HABCDEF123', traceId: 'trace-abc-12345' });

    const unsafe = ensureCorrelationHeaders(
      { headers: { 'x-request-id': '<script>alert(1)</script>', 'x-trace-id': 'a'.repeat(200) } },
      createRes(),
    );
    expect(unsafe.requestId).toMatch(/^req_/);
    expect(unsafe.traceId).toMatch(/^tr_/);
  });

  it('is idempotent per request and skips writes once headers are sent', () => {
    const req: Record<string, any> = { headers: {} };
    const first = ensureCorrelationHeaders(req, createRes());
    const sentRes = { ...createRes(), headersSent: true };
    const second = ensureCorrelationHeaders(req, sentRes);

    expect(second).toEqual(first);
    expect(sentRes.setHeader).not.toHaveBeenCalled();
    expect(generateCorrelationId('req')).not.toBe(generateCorrelationId('req'));
  });

  it('interceptor attaches both headers on 2xx responses without an incoming x-request-id', async () => {
    const interceptor = new PiiRedactingLoggingInterceptor();
    const logSpy = vi.spyOn((interceptor as any).logger, 'log').mockImplementation(() => {});
    const req = { method: 'GET', originalUrl: '/tickets', headers: {} };
    const res = createRes();

    await lastValueFrom(interceptor.intercept(httpContext(req, res), { handle: () => of([]) }));

    expect(res.headers['X-Request-Id']).toMatch(/^req_/);
    expect(res.headers['X-Trace-Id']).toMatch(/^tr_/);
    expect(logSpy.mock.calls[0][0]).toContain(`reqId=${res.headers['X-Request-Id']}`);
  });

  it('exception filter reuses IDs assigned earlier instead of minting a new trace', () => {
    const filter = new ApiExceptionFilter();
    vi.spyOn((filter as any).logger, 'warn').mockImplementation(() => {});
    const req: Record<string, any> = { method: 'GET', originalUrl: '/auth/me', headers: {}, body: {} };
    const res = createRes();
    const assigned = ensureCorrelationHeaders(req, res);

    filter.catch(new UnauthorizedException(), httpContext(req, res));

    expect(res.headers['X-Request-Id']).toBe(assigned.requestId);
    expect(res.headers['X-Trace-Id']).toBe(assigned.traceId);
    const envelope = res.status.mock.results[0].value.json.mock.calls[0][0];
    expect(envelope.traceId).toBe(assigned.traceId);
  });

  it('interceptor keeps headers when the handler throws', async () => {
    const interceptor = new PiiRedactingLoggingInterceptor();
    vi.spyOn((interceptor as any).logger, 'warn').mockImplementation(() => {});
    const req = { method: 'POST', originalUrl: '/tickets', headers: {}, body: {} };
    const res = createRes();

    await expect(
      lastValueFrom(
        interceptor.intercept(httpContext(req, res), {
          handle: () => throwError(() => ({ status: 400, message: 'bad' })),
        }),
      ),
    ).rejects.toBeDefined();

    expect(res.headers['X-Request-Id']).toMatch(/^req_/);
    expect(res.headers['X-Trace-Id']).toMatch(/^tr_/);
  });
});
