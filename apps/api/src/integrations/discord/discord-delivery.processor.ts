import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import { Job } from 'bullmq';
import {
  DiscordIntegrationService,
  DiscordJobPayload,
  DiscordRateLimitError,
} from './discord-integration.service.js';

@Processor('discord-delivery', { concurrency: 1 })
export class DiscordDeliveryProcessor extends WorkerHost {
  private readonly logger = new Logger(DiscordDeliveryProcessor.name);

  constructor(private readonly discordService: DiscordIntegrationService) {
    super();
  }

  async process(job: Job<DiscordJobPayload>, token?: string): Promise<any> {
    try {
      return await this.discordService.processJob(job.data, { throwOnRateLimit: true });
    } catch (err) {
      if (err instanceof DiscordRateLimitError) {
        this.logger.warn(`Delaying Discord job ${job.id} by ${err.retryAfterMs}ms due to 429.`);
        if (typeof (job as any).moveToDelayed === 'function' && token) {
          await job.moveToDelayed(Date.now() + err.retryAfterMs, token);
          return;
        }
        throw err;
      }
      throw err;
    }
  }
}
