import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { BullModule } from '@nestjs/bullmq';
import { MailService } from './mail.service.js';
import { MailQueueService } from './mail-queue.service.js';
import { MailQueueProcessor } from './mail-queue.processor.js';
import { PrismaModule } from '../database/prisma.module.js';
import { AuditModule } from '../audit/audit.module.js';
import { QUEUE_NAMES } from '../constants/queues.constants.js';

@Module({
  imports: [
    PrismaModule,
    AuditModule,
    ConfigModule,
    BullModule.registerQueue({
      name: QUEUE_NAMES.EMAIL_DELIVERY,
    }),
  ],
  providers: [MailService, MailQueueService, MailQueueProcessor],
  exports: [MailService, MailQueueService],
})
export class MailModule {}
