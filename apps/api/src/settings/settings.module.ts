import { Module, forwardRef } from '@nestjs/common';
import { SettingsController } from './settings.controller.js';
import { SettingsService } from './settings.service.js';
import { PrismaModule } from '../database/prisma.module.js';
import { AuditModule } from '../audit/audit.module.js';
import { MailModule } from '../mail/mail.module.js';
import { RealtimeModule } from '../realtime/realtime.module.js';
import { DiscordIntegrationModule } from '../integrations/discord/discord-integration.module.js';

@Module({
  imports: [
    PrismaModule,
    AuditModule,
    MailModule,
    RealtimeModule,
    RealtimeModule,
    forwardRef(() => DiscordIntegrationModule),
  ],
  controllers: [SettingsController],
  providers: [SettingsService],
  exports: [SettingsService],
})
export class SettingsModule {}
