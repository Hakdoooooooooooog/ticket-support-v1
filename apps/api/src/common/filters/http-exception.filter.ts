import {
  ExceptionFilter,
  Catch,
  ArgumentsHost,
  HttpException,
  Logger,
} from '@nestjs/common';
import { StatusCodes, ReasonPhrases, getReasonPhrase } from 'http-status-codes';
import * as Sentry from '@sentry/nestjs';
import type { Request, Response } from 'express';
import {
  redactPii,
  scrubInlinePii,
} from '../interceptors/pii-logging.interceptor.js';
import { ensureCorrelationHeaders } from '../utils/correlation.util.js';

export interface ApiErrorEnvelope {
  statusCode: StatusCodes;
  error: string;
  code: string;
  message: string;
  traceId: string;
  timestamp: string;
  path: string;
  retryAfterSeconds?: number;
  errors?: Array<{ field: string; message: string; code: string }>;
}

const HTTP_REASON_MAP: Record<number, { code: string; message: string }> = {
  [StatusCodes.BAD_REQUEST]: {
    code: 'BAD_REQUEST',
    message: `${ReasonPhrases.BAD_REQUEST}: Invalid request parameters.`,
  },
  [StatusCodes.UNAUTHORIZED]: {
    code: 'UNAUTHORIZED',
    message: `${ReasonPhrases.UNAUTHORIZED}: Authentication required.`,
  },
  [StatusCodes.FORBIDDEN]: {
    code: 'FORBIDDEN',
    message: `${ReasonPhrases.FORBIDDEN}: Insufficient permissions.`,
  },
  [StatusCodes.NOT_FOUND]: {
    code: 'NOT_FOUND',
    message: `${ReasonPhrases.NOT_FOUND}: Resource does not exist.`,
  },
  [StatusCodes.REQUEST_TIMEOUT]: {
    code: 'REQUEST_TIMEOUT',
    message: `${ReasonPhrases.REQUEST_TIMEOUT}: Operation timed out.`,
  },
  [StatusCodes.CONFLICT]: {
    code: 'CONFLICT',
    message: `${ReasonPhrases.CONFLICT}: Resource already exists or was modified.`,
  },
  [StatusCodes.REQUEST_TOO_LONG]: {
    code: 'PAYLOAD_TOO_LARGE',
    message: `${ReasonPhrases.REQUEST_TOO_LONG}: Payload exceeds size limit.`,
  },
  [StatusCodes.UNPROCESSABLE_ENTITY]: {
    code: 'VALIDATION_ERROR',
    message: `${ReasonPhrases.UNPROCESSABLE_ENTITY}: Validation failed.`,
  },
  [StatusCodes.TOO_MANY_REQUESTS]: {
    code: 'TOO_MANY_REQUESTS',
    message: `${ReasonPhrases.TOO_MANY_REQUESTS}: Rate limit exceeded.`,
  },
  [StatusCodes.INTERNAL_SERVER_ERROR]: {
    code: 'INTERNAL_SERVER_ERROR',
    message: `${ReasonPhrases.INTERNAL_SERVER_ERROR}.`,
  },
  [StatusCodes.BAD_GATEWAY]: {
    code: 'BAD_GATEWAY',
    message: `${ReasonPhrases.BAD_GATEWAY}: Upstream error.`,
  },
  [StatusCodes.SERVICE_UNAVAILABLE]: {
    code: 'SERVICE_UNAVAILABLE',
    message: `${ReasonPhrases.SERVICE_UNAVAILABLE}: Service temporarily unavailable.`,
  },
  [StatusCodes.GATEWAY_TIMEOUT]: {
    code: 'GATEWAY_TIMEOUT',
    message: `${ReasonPhrases.GATEWAY_TIMEOUT}: Upstream timed out.`,
  },
};

const INTERNAL_DIAGNOSTIC_REGEX =
  /(prisma|select\s+|insert\s+|update\s+|delete\s+|constraint|foreign key|econnrefused|etimedout|enotfound|redis|ioredis|postgres|pg_|password|secret|token|apikey|smtp|stack|at\s+[a-zA-Z0-9_.]+\s*\()/i;

function isPublicMessage(candidate: string): boolean {
  if (!candidate || candidate.length > 200) return false;
  return !INTERNAL_DIAGNOSTIC_REGEX.test(candidate);
}

function mapPrismaErrorStatus(code: string): StatusCodes {
  if (code === 'P2002') return StatusCodes.CONFLICT;
  if (code === 'P2025') return StatusCodes.NOT_FOUND;
  return StatusCodes.BAD_REQUEST;
}

@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(ApiExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    if (host.getType() !== 'http') {
      return;
    }

    const ctx = host.switchToHttp();
    const req = ctx.getRequest<Request>();
    const res = ctx.getResponse<Response>();

    // Reuse IDs assigned by the correlation middleware (guards/pipes may throw before interceptors run)
    const { requestId, traceId } = ensureCorrelationHeaders(req, res);
    const routePath = scrubInlinePii(req.originalUrl || req.url || '/');

    let statusCode: StatusCodes = StatusCodes.INTERNAL_SERVER_ERROR;
    let rawDiagnostic = 'Unhandled exception';
    let driverCode = 'UNHANDLED_ERROR';
    let fieldIssues: Array<{ field: string; message: string; code: string }> | undefined;
    let customMessage: string | undefined;

    const record = exception as Record<string, any>;

    if (typeof record?.code === 'string' && record.code.startsWith('P2')) {
      driverCode = `PRISMA_${record.code}`;
      rawDiagnostic = String(record.message || record.code);
      statusCode = mapPrismaErrorStatus(record.code);
    } else if (exception instanceof HttpException) {
      statusCode = exception.getStatus() as StatusCodes;
      driverCode = exception.name || `HTTP_${statusCode}`;
      const body = exception.getResponse() as Record<string, any> | string;

      if (typeof body === 'string') {
        rawDiagnostic = body;
        if (statusCode < StatusCodes.INTERNAL_SERVER_ERROR && isPublicMessage(body)) {
          customMessage = body;
        }
      } else if (body && typeof body === 'object') {
        rawDiagnostic = Array.isArray(body.message)
          ? body.message.join(', ')
          : String(body.message || exception.message);

        if (Array.isArray(body.errors)) {
          fieldIssues = body.errors.map((issue: any) => ({
            field: String(issue.field || ''),
            message: isPublicMessage(String(issue.message))
              ? String(issue.message)
              : 'Invalid value',
            code: String(issue.code || 'invalid'),
          }));
        }

        if (
          statusCode < StatusCodes.INTERNAL_SERVER_ERROR &&
          typeof body.message === 'string' &&
          isPublicMessage(body.message)
        ) {
          customMessage = body.message;
        }
      }
    } else if (exception instanceof Error) {
      rawDiagnostic = exception.message;
      driverCode = exception.name || 'ERROR';
    }

    const mapped =
      HTTP_REASON_MAP[statusCode] ?? HTTP_REASON_MAP[StatusCodes.INTERNAL_SERVER_ERROR];

    let statusPhrase: string = ReasonPhrases.INTERNAL_SERVER_ERROR;
    try {
      statusPhrase = getReasonPhrase(statusCode);
    } catch {
      statusPhrase = 'Error';
    }

    const auditFields = [
      `[${traceId}]`,
      `reqId=${requestId}`,
      `[${statusCode} ${statusPhrase}]`,
      `${req.method} ${routePath}`,
      `driver=${driverCode}`,
      `cause="${scrubInlinePii(rawDiagnostic)}"`,
    ];

    if (req.body && typeof req.body === 'object' && Object.keys(req.body).length > 0) {
      auditFields.push(`payload=${JSON.stringify(redactPii(req.body))}`);
    }

    if (statusCode >= StatusCodes.INTERNAL_SERVER_ERROR) {
      this.logger.error(
        auditFields.join(' | '),
        exception instanceof Error ? scrubInlinePii(exception.stack || '') : undefined,
      );

      const reqUser = (req as Request & { user?: { id?: string; sub?: string; role?: string } })
        .user;
      Sentry.withScope((scope) => {
        scope.setTag('service', 'ticketsupport-api');
        scope.setTag('traceId', traceId);
        scope.setTag('requestId', requestId);
        scope.setTag('http.method', req.method);
        scope.setTag('http.status_code', String(statusCode));
        scope.setTag('driverCode', driverCode);
        if (reqUser?.role) {
          scope.setTag('user.role', String(reqUser.role));
        }
        const opaqueUserId = reqUser?.id ?? reqUser?.sub;
        if (opaqueUserId) {
          scope.setUser({ id: String(opaqueUserId) });
        }
        scope.setContext('request_meta', {
          method: req.method,
          path: routePath,
        });
        Sentry.captureException(
          exception instanceof Error ? exception : new Error(scrubInlinePii(rawDiagnostic)),
        );
      });
    } else {
      this.logger.warn(auditFields.join(' | '));
    }

    // Never expose internal messages on 5xx or account-enumeration clues on 401/403
    const resolvedMessage =
      statusCode >= StatusCodes.INTERNAL_SERVER_ERROR ||
      statusCode === StatusCodes.UNAUTHORIZED ||
      statusCode === StatusCodes.FORBIDDEN
        ? mapped.message
        : customMessage || mapped.message;

    const retryAfterHeader =
      typeof res.getHeader === 'function'
        ? res.getHeader('Retry-After') ?? res.getHeader('X-RateLimit-Reset-default')
        : undefined;
    const retryAfterSeconds =
      retryAfterHeader !== undefined && !Number.isNaN(Number(retryAfterHeader))
        ? Math.max(0, Number(retryAfterHeader))
        : undefined;

    if (res.headersSent || res.writableEnded) {
      return;
    }

    const envelope: ApiErrorEnvelope = {
      statusCode,
      error: statusPhrase,
      code: fieldIssues ? 'VALIDATION_ERROR' : mapped.code,
      message: resolvedMessage,
      traceId,
      timestamp: new Date().toISOString(),
      path: routePath,
      ...(retryAfterSeconds !== undefined ? { retryAfterSeconds } : {}),
      ...(fieldIssues ? { errors: fieldIssues } : {}),
    };

    res.status(statusCode).json(envelope);
  }
}
