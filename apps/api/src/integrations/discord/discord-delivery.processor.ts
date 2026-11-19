import { OnWorkerEvent, Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import { Job } from 'bullmq';
import {
  DiscordIntegrationService,
  DiscordJobPayload,
  DiscordRateLimitError,
} from './discord-integration.service.js';
import { createThrottledErrorNotifier, formatNetworkError } from '../../common/utils/error.util.js';
import { QUEUE_NAMES } from '../../constants/queues.constants.js';

@Processor(QUEUE_NAMES.DISCORD_DELIVERY, { concurrency: 1 })
export class DiscordDeliveryProcessor extends WorkerHost {
  private readonly logger = new Logger(DiscordDeliveryProcessor.name);
  private readonly logWorkerErrorThrottled = createThrottledErrorNotifier(
    (msg) => this.logger.warn(msg),
    30_000,
  );

  constructor(private readonly discordService: DiscordIntegrationService) {
    super();
  }

  @OnWorkerEvent('error')
  onWorkerError(err: Error) {
    this.logWorkerErrorThrottled(
      'discord-worker-error',
      `Discord queue worker connection error (${formatNetworkError(err)}); waiting for broker recovery.`,
    );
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
