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
          config.get<string>('REDIS_URL') ||
          process.env.REDIS_URL ||
          'redis://localhost:6379';
        try {
          const parsed = new URL(redisUrl);
          const isTls = parsed.protocol === 'rediss:';
          return {
            connection: {
              host: parsed.hostname || 'localhost',
              port: Number(parsed.port) || 6379,
              password: parsed.password ? decodeURIComponent(parsed.password) : undefined,
              username: parsed.username ? decodeURIComponent(parsed.username) : undefined,
              maxRetriesPerRequest: null,
              ...(isTls ? { tls: {} } : {}),
            },
          };
        } catch {
          return {
            connection: {
              host: 'localhost',
              port: 6379,
              maxRetriesPerRequest: null,
            },
          };
        }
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
