import axios from 'axios';
import { StatusCodes, ReasonPhrases, getReasonPhrase } from 'http-status-codes';
import {
  INTERNAL_TRACE_PATTERN,
  RETRYABLE_HTTP_STATUSES,
  STATUS_DICTIONARY,
} from '@constants/network.constants';

export { STATUS_DICTIONARY };

export interface NormalizedApiError {
  status: number;
  statusPhrase: string;
  code: string;
  userMessage: string;
  diagnosticTag: string;
  traceId?: string;
  retryable: boolean;
  backoffMs?: number;
  fieldErrors?: Array<{ field: string; message: string }>;
}

/**
 * Strips potentially leaked SQL/stack/HTML fragments and falls back to RFC standard text.
 */
export function scrubErrorDetail(
  input: string | undefined,
  status: number,
  fallback: string,
): string {
  const standardMsg = STATUS_DICTIONARY[status] || fallback;
  if (!input || typeof input !== 'string') return standardMsg;
  const trimmed = input.trim();
  if (!trimmed || trimmed.length > 200 || INTERNAL_TRACE_PATTERN.test(trimmed)) {
    return standardMsg;
  }
  return trimmed;
}

/**
 * Normalizes Axios errors, TransportError instances, and network failures into
 * standardized RFC status descriptors with safe user-facing messages.
 */
export function parseClientError(
  err: unknown,
  fallback = 'Request failed.',
): NormalizedApiError {
  const raw = err as Record<string, any>;
  const isTimeoutReason =
    raw?.code === 'ECONNABORTED' ||
    raw?.name === 'TimeoutError' ||
    raw?.config?.signal?.reason?.name === 'TimeoutError';

  const status: number =
    raw?.status ??
    raw?.response?.status ??
    (isTimeoutReason ? StatusCodes.REQUEST_TIMEOUT : 0);

  if (status === 0 && typeof navigator !== 'undefined' && navigator.onLine === false) {
    return {
      status: 0,
      statusPhrase: 'Offline',
      code: 'NETWORK_OFFLINE',
      userMessage: 'Network Error: Offline.',
      diagnosticTag: '[NET Offline] navigator.onLine=false',
      retryable: true,
    };
  }

  let statusPhrase = 'Network Error';
  try {
    if (status > 0) statusPhrase = getReasonPhrase(status);
  } catch {
    statusPhrase = `HTTP ${status}`;
  }

  const body = raw?.details ?? raw?.response?.data;
  const traceId: string | undefined =
    body?.traceId ?? raw?.response?.headers?.['x-trace-id'];

  const fieldErrors: Array<{ field: string; message: string }> | undefined = Array.isArray(
    body?.errors,
  )
    ? body.errors
    : undefined;

  const extracted =
    fieldErrors && fieldErrors.length > 0
      ? `${ReasonPhrases.BAD_REQUEST}: ${fieldErrors.map((e) => e.message).join('; ')}`
      : typeof body?.message === 'string'
        ? body.message
        : Array.isArray(body?.message)
          ? body.message.join('; ')
          : typeof raw?.message === 'string' && !axios.isAxiosError(err)
            ? raw.message
            : undefined;

  const userMessage =
    status === 0
      ? 'Network Error: Unable to reach server.'
      : scrubErrorDetail(extracted, status, fallback);

  const code =
    typeof body?.code === 'string'
      ? body.code
      : status > 0
        ? `HTTP_${status}`
        : 'NETWORK_ERROR';

  const retryable = status === 0 || RETRYABLE_HTTP_STATUSES.has(status);

  return {
    status,
    statusPhrase,
    code,
    userMessage,
    diagnosticTag: `[${status || 'NET'} ${statusPhrase}] code=${code}${traceId ? ` trace=${traceId}` : ''}`,
    traceId,
    retryable,
    backoffMs: raw?.backoffMs,
    fieldErrors,
  };
}
