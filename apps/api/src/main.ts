import { loadEnvCascade, resolveCorsOrigins, validateBackendEnv } from './common/utils/env.util.js';

// Resolve and load .env cascade before anything else
loadEnvCascade(import.meta.dirname);

import { NestFactory } from '@nestjs/core';
import { ExpressAdapter } from '@nestjs/platform-express';
import { SwaggerModule, DocumentBuilder } from '@nestjs/swagger';
import { json, urlencoded } from 'express';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import { cleanupOpenApiDoc } from 'nestjs-zod';
import { AppModule } from './app.module.js';
import { ZodValidationPipe } from './common/pipes/zod-validation.pipe.js';
import { PiiRedactingLoggingInterceptor } from './common/interceptors/pii-logging.interceptor.js';
import { ApiExceptionFilter } from './common/filters/http-exception.filter.js';
import { RedisIoAdapter } from './realtime/redis-io.adapter.js';

async function bootstrap() {
  const env = validateBackendEnv();

  const settingsEncryptionKey = process.env.SETTINGS_ENCRYPTION_KEY?.trim();
  if (!settingsEncryptionKey || settingsEncryptionKey.length < 32) {
    throw new Error(
      'SETTINGS_ENCRYPTION_KEY environment variable is required and must be at least 32 characters',
    );
  }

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
        callback(new Error(`CORS blocked for origin: ${origin}`));
      }
    },
    credentials: true,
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
  if (process.env.NODE_ENV !== 'production') {
    console.log(`Swagger OpenAPI documentation: http://localhost:${port}/api/docs`);
    console.log(`OpenAPI JSON spec: http://localhost:${port}/api-json`);
  }
}
void bootstrap();
