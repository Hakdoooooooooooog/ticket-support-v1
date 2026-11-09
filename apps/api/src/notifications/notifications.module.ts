import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { NotificationsController } from './notifications.controller.js';
import { NotificationsService } from './notifications.service.js';
import { PrismaModule } from '../database/prisma.module.js';
import { RealtimeModule } from '../realtime/realtime.module.js';
import { MailModule } from '../mail/mail.module.js';

@Module({
  imports: [PrismaModule, RealtimeModule, MailModule, ConfigModule],
  controllers: [NotificationsController],
  providers: [NotificationsService],
  exports: [NotificationsService],
})
export class NotificationsModule {}
