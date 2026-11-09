import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { StorageModule } from '../storage/storage.module.js';
import { SlaModule } from '../sla/sla.module.js';
import { SettingsModule } from '../settings/settings.module.js';
import { DiscordIntegrationModule } from '../integrations/discord/discord-integration.module.js';
import { MailModule } from '../mail/mail.module.js';
import { TicketsService } from './tickets.service.js';
import { TicketsController } from './tickets.controller.js';

@Module({
  imports: [
    AuthModule,
    NotificationsModule,
    StorageModule,
    SlaModule,
    SettingsModule,
    DiscordIntegrationModule,
    MailModule,
  ],
  controllers: [TicketsController],
  providers: [TicketsService],
  exports: [TicketsService],
})
export class TicketsModule {}
