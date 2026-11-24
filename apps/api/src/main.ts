import { createApiSentryOptions } from './instrument.js';
import * as Sentry from '@sentry/nestjs';
import { loadEnvCascade, resolveCorsOrigins, validateBackendEnv } from './common/utils/env.util.js';

// Resolve and load .env cascade before anything else
loadEnvCascade(import.meta.dirname);

import { NestFactory } from '@nestjs/core';
import { ExpressAdapter } from '@nestjs/platform-express';
import { SwaggerModule, DocumentBuilder } from '@nestjs/swagger';
import { json, urlencoded, type Request, type Response, type NextFunction } from 'express';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import { cleanupOpenApiDoc } from 'nestjs-zod';
import { AppModule } from './app.module.js';
import { ZodValidationPipe } from './common/pipes/zod-validation.pipe.js';
import { PiiRedactingLoggingInterceptor } from './common/interceptors/pii-logging.interceptor.js';
import { ApiExceptionFilter } from './common/filters/http-exception.filter.js';
import { RedisIoAdapter } from './realtime/redis-io.adapter.js';
import { formatNetworkError } from './common/utils/error.util.js';
import {
  ensureCorrelationHeaders,
  REQUEST_ID_HEADER,
  TRACE_ID_HEADER,
  type CorrelatedRequest,
} from './common/utils/correlation.util.js';

async function bootstrap() {
  const env = validateBackendEnv();

  const app = await NestFactory.create(AppModule, new ExpressAdapter() as any);
  app.enableShutdownHooks();

  const redisIoAdapter = new RedisIoAdapter(app);
  await redisIoAdapter.connectToRedis(process.env.REDIS_URL);
  app.useWebSocketAdapter(redisIoAdapter);

  // Trust proxy headers behind load balancers / reverse proxies
  const expressApp = app.getHttpAdapter().getInstance();
  if (typeof expressApp.set === 'function') {
    expressApp.set('trust proxy', 1);
  }

  // Assign X-Request-Id / X-Trace-Id before guards, pipes, interceptors, and routes run
  app.use((req: Request, res: Response, next: NextFunction) => {
    const { requestId, traceId } = ensureCorrelationHeaders(
      req as Request & CorrelatedRequest,
      res,
    );
    const scope = Sentry.getIsolationScope();
    scope.setTag('requestId', requestId);
    scope.setTag('traceId', traceId);
    next();
  });

  // Security headers via Helmet
  app.use(
    helmet({
      contentSecurityPolicy: process.env.NODE_ENV === 'production' ? undefined : false,
      crossOriginEmbedderPolicy: false,
    }),
  );

  // Cookie parser for secure httpOnly refresh tokens
  app.use(cookieParser());

  const payloadLimit = process.env.MAX_PAYLOAD_SIZE || '10mb';
  app.use(json({ limit: payloadLimit }));
  app.use(urlencoded({ extended: true, limit: payloadLimit }));

  // Global validation pipe with Zod DTO schema support
  app.useGlobalPipes(new ZodValidationPipe());

  // Global PII-redacting request/response interceptor
  app.useGlobalInterceptors(new PiiRedactingLoggingInterceptor());

  // Standardized HTTP exception filter with traceId logging and secret/SQL scrubbing
  app.useGlobalFilters(new ApiExceptionFilter());

  // Configured CORS with support for comma-separated origins (falls back to FRONTEND_URL)
  const configuredCors = resolveCorsOrigins();

  app.enableCors({
    origin: (
      origin: string | undefined,
      callback: (err: Error | null, allow?: boolean) => void,
    ) => {
      if (!origin || configuredCors.includes(origin)) {
        callback(null, true);
      } else {
        callback(null, false);
      }
    },
    credentials: true,
    exposedHeaders: [
      REQUEST_ID_HEADER,
      TRACE_ID_HEADER,
      'Retry-After',
      'X-RateLimit-Limit-default',
      'X-RateLimit-Remaining-default',
      'X-RateLimit-Reset-default',
    ],
  });

  // Swagger OpenAPI documentation (disabled in production)
  if (process.env.NODE_ENV !== 'production') {
    const config = new DocumentBuilder()
      .setTitle('TicketSupport API')
      .setDescription('Full REST API documentation for TicketSupport platform')
      .setVersion('1.0')
      .addBearerAuth()
      .build();

    const document = SwaggerModule.createDocument(app as any, config);
    cleanupOpenApiDoc(document);
    document.openapi = '3.1.0';

    SwaggerModule.setup('api/docs', app as any, document, {
      jsonDocumentUrl: 'api-json',
    });
  }

  const port = env.PORT;
  await app.listen(port);
  // Outbound email pipeline & IoAdapter initialized
  console.log(`Backend API is running on: http://localhost:${port}`);
  console.log(
    `Sentry observability: ${createApiSentryOptions().enabled ? 'enabled' : 'disabled'}`,
  );
  if (process.env.NODE_ENV !== 'production') {
    console.log(`Swagger OpenAPI documentation: http://localhost:${port}/api/docs`);
    console.log(`OpenAPI JSON spec: http://localhost:${port}/api-json`);
  }
}
bootstrap().catch(async (err) => {
  Sentry.captureException(err);
  await Sentry.flush(2000).catch(() => undefined);
  console.error(`Backend API failed to start: ${formatNetworkError(err)}`);
  process.exit(1);
});
