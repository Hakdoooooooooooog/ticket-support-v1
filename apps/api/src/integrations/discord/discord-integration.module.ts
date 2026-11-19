import { Module, forwardRef } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { BullModule } from '@nestjs/bullmq';
import { DiscordIntegrationService } from './discord-integration.service.js';
import { DiscordDeliveryProcessor } from './discord-delivery.processor.js';
import { WebhookSandboxFeedService } from './webhook-sandbox-feed.service.js';
import { PrismaModule } from '../../database/prisma.module.js';
import { RedisCacheModule } from '../../common/cache/redis-cache.module.js';
import { RealtimeModule } from '../../realtime/realtime.module.js';
import { SettingsModule } from '../../settings/settings.module.js';
import { QUEUE_NAMES } from '../../constants/queues.constants.js';

@Module({
  imports: [
    ConfigModule,
    PrismaModule,
    RedisCacheModule,
    RealtimeModule,
    forwardRef(() => SettingsModule),
    BullModule.registerQueue({
      name: QUEUE_NAMES.DISCORD_DELIVERY,
    }),
  ],
  providers: [
    DiscordIntegrationService,
    DiscordDeliveryProcessor,
    WebhookSandboxFeedService,
  ],
  exports: [DiscordIntegrationService, WebhookSandboxFeedService],
})
export class DiscordIntegrationModule {}
