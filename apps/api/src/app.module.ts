import { Logger, Module } from '@nestjs/common';
import { SentryModule } from '@sentry/nestjs/setup';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { ScheduleModule } from '@nestjs/schedule';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerModule } from '@nestjs/throttler';
import { BullModule } from '@nestjs/bullmq';
import { AppThrottlerGuard } from './common/throttler/app-throttler.guard.js';
import { resolveEnvFilePaths } from './common/utils/env.util.js';
import {
  createThrottledErrorNotifier,
  formatNetworkError,
  isTransientConnectionError,
  reportDependencyOutage,
} from './common/utils/error.util.js';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { HealthController } from './health/health.controller.js';
import { PrismaModule } from './database/prisma.module.js';
import { RedisCacheModule } from './common/cache/redis-cache.module.js';
import { StartupTasksModule } from './common/services/startup-tasks.module.js';
import { TicketsModule } from './tickets/tickets.module.js';
import { AuthModule } from './auth/auth.module.js';
import { NotificationsModule } from './notifications/notifications.module.js';
import { RealtimeModule } from './realtime/realtime.module.js';
import { CannedResponsesModule } from './canned-responses/canned-responses.module.js';
import { ReportsModule } from './reports/reports.module.js';
import { KnowledgeBaseModule } from './knowledge-base/knowledge-base.module.js';
import { StorageModule } from './storage/storage.module.js';
import { IncidentBannersModule } from './incident-banners/incident-banners.module.js';
import { AuditModule } from './audit/audit.module.js';
import { SlaModule } from './sla/sla.module.js';
import { SettingsModule } from './settings/settings.module.js';
import { MailModule } from './mail/mail.module.js';
import { DiscordIntegrationModule } from './integrations/discord/discord-integration.module.js';
import { RedisThrottlerStorage } from './common/throttler/redis-throttler-storage.js';
import { THROTTLE_DEFAULTS, THROTTLE_NAMES } from './constants/cache.constants.js';

const bullLogger = new Logger('BullMQConnection');
const logBullThrottled = createThrottledErrorNotifier(
  (msg) => bullLogger.warn(msg),
  30_000,
);

@Module({
  imports: [
    SentryModule.forRoot(),
    ScheduleModule.forRoot(),
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: resolveEnvFilePaths(import.meta.dirname),
    }),
    BullModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => {
        const redisUrl =
          config.get<string>('REDIS_URL')?.trim() ||
          process.env.REDIS_URL?.trim();
        if (!redisUrl) {
          throw new Error('REDIS_URL environment variable is required and not configured');
        }
        let parsed: URL;
        try {
          parsed = new URL(redisUrl);
        } catch {
          throw new Error('REDIS_URL environment variable must be a valid URL');
        }
        if (!parsed.hostname) {
          throw new Error('REDIS_URL environment variable must include a valid hostname');
        }
        const isTls = parsed.protocol === 'rediss:';
        return {
          connection: {
            host: parsed.hostname,
            port: parsed.port ? Number(parsed.port) : isTls ? 6380 : 6379,
            password: parsed.password ? decodeURIComponent(parsed.password) : undefined,
            username: parsed.username ? decodeURIComponent(parsed.username) : undefined,
            maxRetriesPerRequest: null,
            enableReadyCheck: false,
            retryStrategy: (times: number) => {
              const delay = Math.min(times * 1_000, 15_000);
              reportDependencyOutage(
                'redis',
                bullLogger,
                'Redis unavailable; background queues, cache, and rate-limiter are running in fallback mode until recovery.',
              );
              return delay;
            },
            reconnectOnError: (err: Error) => {
              if (isTransientConnectionError(err)) {
                reportDependencyOutage(
                  'redis',
                  bullLogger,
                  'Redis unavailable; background queues, cache, and rate-limiter are running in fallback mode until recovery.',
                );
              } else {
                logBullThrottled(
                  'bullmq-reconnect',
                  `Redis queue connection error (${formatNetworkError(err)}); reconnecting.`,
                );
              }
              return true;
            },
            ...(isTls ? { tls: {} } : {}),
          },
          forceDisconnectOnShutdown: true,
        };
      },
    }),
    ThrottlerModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => {
        const redisUrl =
          config.get<string>('REDIS_URL') || process.env.REDIS_URL;
        if (!redisUrl) {
          throw new Error('REDIS_URL environment variable is required and not configured');
        }
        return {
          throttlers: [
            {
              name: THROTTLE_NAMES.DEFAULT,
              ttl: THROTTLE_DEFAULTS.TTL_MS,
              limit: THROTTLE_DEFAULTS.DEFAULT_ANONYMOUS_LIMIT,
            },
            {
              name: THROTTLE_NAMES.AUTH_LOGIN,
              ttl: THROTTLE_DEFAULTS.TTL_MS,
              limit: Number(config.get('THROTTLE_AUTH_LOGIN_LIMIT')) || THROTTLE_DEFAULTS.AUTH_LOGIN_LIMIT,
            },
            {
              name: THROTTLE_NAMES.AUTH_REGISTER,
              ttl: THROTTLE_DEFAULTS.TTL_MS,
              limit: Number(config.get('THROTTLE_AUTH_REGISTER_LIMIT')) || THROTTLE_DEFAULTS.AUTH_REGISTER_LIMIT,
            },
            {
              name: THROTTLE_NAMES.AUTH_INVITE,
              ttl: THROTTLE_DEFAULTS.TTL_MS,
              limit: Number(config.get('THROTTLE_AUTH_INVITE_LIMIT')) || THROTTLE_DEFAULTS.AUTH_INVITE_LIMIT,
            },
            {
              name: THROTTLE_NAMES.AUTH_REFRESH,
              ttl: THROTTLE_DEFAULTS.TTL_MS,
              limit: Number(config.get('THROTTLE_AUTH_REFRESH_LIMIT')) || THROTTLE_DEFAULTS.AUTH_REFRESH_LIMIT,
            },
            {
              name: THROTTLE_NAMES.AUTH_PROFILE,
              ttl: THROTTLE_DEFAULTS.TTL_MS,
              limit: Number(config.get('THROTTLE_AUTH_PROFILE_LIMIT')) || THROTTLE_DEFAULTS.AUTH_PROFILE_LIMIT,
            },
          ],
          storage: new RedisThrottlerStorage(redisUrl),
        };
      },
    }),
    StartupTasksModule,
    PrismaModule,
    RedisCacheModule,
    AuditModule,
    SlaModule,
    RealtimeModule,
    NotificationsModule,
    TicketsModule,
    AuthModule,
    CannedResponsesModule,
    ReportsModule,
    KnowledgeBaseModule,
    StorageModule,
    IncidentBannersModule,
    SettingsModule,
    MailModule,
    DiscordIntegrationModule,
  ],
  controllers: [AppController, HealthController],
  providers: [
    AppService,
    {
      provide: APP_GUARD,
      useClass: AppThrottlerGuard,
    },
  ],
})
export class AppModule {}
