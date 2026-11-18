import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { ScheduleModule } from '@nestjs/schedule';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerModule } from '@nestjs/throttler';
import { AppThrottlerGuard } from './common/throttler/app-throttler.guard.js';
import { resolveEnvFilePaths } from './common/utils/env.util.js';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { HealthController } from './health/health.controller.js';
import { PrismaModule } from './database/prisma.module.js';
import { RedisCacheModule } from './common/cache/redis-cache.module.js';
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

@Module({
  imports: [
    ScheduleModule.forRoot(),
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: resolveEnvFilePaths(import.meta.dirname),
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
            { name: 'default', ttl: 60000, limit: 120 },
            {
              name: 'auth_login',
              ttl: 60000,
              limit: Number(config.get('THROTTLE_AUTH_LOGIN_LIMIT')) || 60,
            },
            {
              name: 'auth_register',
              ttl: 60000,
              limit: Number(config.get('THROTTLE_AUTH_REGISTER_LIMIT')) || 30,
            },
            {
              name: 'auth_invite',
              ttl: 60000,
              limit: Number(config.get('THROTTLE_AUTH_INVITE_LIMIT')) || 60,
            },
            {
              name: 'auth_refresh',
              ttl: 60000,
              limit: Number(config.get('THROTTLE_AUTH_REFRESH_LIMIT')) || 60,
            },
          ],
          storage: new RedisThrottlerStorage(redisUrl),
        };
      },
    }),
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
