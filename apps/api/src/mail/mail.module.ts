import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { BullModule } from '@nestjs/bullmq';
import { MailService } from './mail.service.js';
import { MailQueueService } from './mail-queue.service.js';
import { MailQueueProcessor } from './mail-queue.processor.js';
import { PrismaModule } from '../database/prisma.module.js';
import { AuditModule } from '../audit/audit.module.js';

@Module({
  imports: [
    PrismaModule,
    AuditModule,
    ConfigModule,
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
            ...(isTls ? { tls: {} } : {}),
          },
        };
      },
    }),
    BullModule.registerQueue({
      name: 'email-delivery',
    }),
  ],
  providers: [MailService, MailQueueService, MailQueueProcessor],
  exports: [MailService, MailQueueService],
})
export class MailModule {}
