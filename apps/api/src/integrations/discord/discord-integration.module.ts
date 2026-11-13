import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { BullModule } from '@nestjs/bullmq';
import { DiscordIntegrationService } from './discord-integration.service.js';
import { DiscordDeliveryProcessor } from './discord-delivery.processor.js';
import { PrismaModule } from '../../database/prisma.module.js';

@Module({
  imports: [
    ConfigModule,
    PrismaModule,
    BullModule.registerQueue({
      name: 'discord-delivery',
    }),
  ],
  providers: [DiscordIntegrationService, DiscordDeliveryProcessor],
  exports: [DiscordIntegrationService],
})
export class DiscordIntegrationModule {}
