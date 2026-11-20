import { randomBytes } from 'node:crypto';

export const REQUEST_ID_HEADER = 'X-Request-Id';
export const TRACE_ID_HEADER = 'X-Trace-Id';

/** Accept only short opaque IDs from upstream proxies; anything else is regenerated. */
const SAFE_CORRELATION_ID = /^[A-Za-z0-9._:-]{8,64}$/;

type HeaderBag = Record<string, string | string[] | undefined>;

export interface CorrelatedRequest {
  headers?: HeaderBag;
  requestId?: string;
  traceId?: string;
}

export interface HeaderWritableResponse {
  headersSent?: boolean;
  setHeader?: (name: string, value: string) => unknown;
}

export interface CorrelationIds {
  requestId: string;
  traceId: string;
}

export function generateCorrelationId(prefix: 'req' | 'tr'): string {
  return `${prefix}_${Date.now().toString(36)}_${randomBytes(6).toString('hex')}`;
}

function readSafeHeader(headers: HeaderBag | undefined, name: string): string | undefined {
  const raw = headers?.[name];
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return SAFE_CORRELATION_ID.test(trimmed) ? trimmed : undefined;
}

/**
 * Resolves (or generates) request/trace correlation IDs once per request,
 * memoizes them on the request object, and mirrors them onto the response
 * so every 2xx/3xx/4xx/5xx carries `X-Request-Id` and `X-Trace-Id`.
 */
export function ensureCorrelationHeaders(
  req: CorrelatedRequest,
  res: HeaderWritableResponse,
): CorrelationIds {
  const requestId =
    req.requestId ?? readSafeHeader(req.headers, 'x-request-id') ?? generateCorrelationId('req');
  const traceId =
    req.traceId ?? readSafeHeader(req.headers, 'x-trace-id') ?? generateCorrelationId('tr');

  req.requestId = requestId;
  req.traceId = traceId;

  if (!res.headersSent && typeof res.setHeader === 'function') {
    res.setHeader(REQUEST_ID_HEADER, requestId);
    res.setHeader(TRACE_ID_HEADER, traceId);
  }

  return { requestId, traceId };
}
