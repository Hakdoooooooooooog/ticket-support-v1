import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { DiscordIntegrationService } from './discord-integration.service.js';
import { SettingsModule } from '../../settings/settings.module.js';

@Module({
  imports: [ConfigModule, SettingsModule],
  providers: [DiscordIntegrationService],
  exports: [DiscordIntegrationService],
})
export class DiscordIntegrationModule {}
