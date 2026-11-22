import {
  Controller,
  Get,
  Header,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import { PrismaService } from '../database/prisma.service.js';
import { RedisCacheService } from '../common/cache/redis-cache.service.js';
import { StorageService } from '../storage/storage.service.js';
import { MailQueueService } from '../mail/mail-queue.service.js';

@ApiTags('Health')
@SkipThrottle()
@Controller('health')
export class HealthController {
  constructor(
    @Optional() private readonly prisma?: PrismaService,
    @Optional() private readonly redisCache?: RedisCacheService,
    @Optional() private readonly storageService?: StorageService,
    @Optional() private readonly mailQueueService?: MailQueueService,
  ) {}

  @Get('live')
  @Header('Cross-Origin-Resource-Policy', 'cross-origin')
  @ApiOperation({ summary: 'Liveness probe for container orchestrators and load balancers' })
  @ApiResponse({ status: 200, description: 'Service process is alive' })
  getLiveness() {
    const mem = process.memoryUsage();
    return {
      status: 'ok',
      service: 'ticketsupport-api',
      uptimeSeconds: Math.floor(process.uptime()),
      rssMb: Math.round((mem.rss / (1024 * 1024)) * 10) / 10,
      timestamp: new Date().toISOString(),
    };
  }

  @Get('ready')
  @Header('Cross-Origin-Resource-Policy', 'cross-origin')
  @ApiOperation({ summary: 'Readiness probe checking PostgreSQL, Redis, Storage, and Queue dependencies' })
  @ApiResponse({ status: 200, description: 'All required dependencies are ready' })
  @ApiResponse({ status: 503, description: 'Service Unavailable: Required dependency failed' })
  async getReadiness() {
    const checkDatabase = (): Promise<boolean> => {
      if (!this.prisma) return Promise.resolve(true);
      if (typeof this.prisma.checkReadiness === 'function') {
        return this.prisma.checkReadiness();
      }
      return this.prisma.$queryRaw`SELECT 1`
        .then(() => true)
        .catch(() => false);
    };

    const [databaseOk, redisOk, queueHealth] = await Promise.all([
      checkDatabase(),
      this.redisCache ? this.redisCache.ping() : Promise.resolve(false),
      this.mailQueueService
        ? this.mailQueueService.getQueueHealth().catch(() => ({ redisConnected: false }))
        : Promise.resolve(null),
    ]);

    const storageEnabled = this.storageService?.isEnabled() ?? false;
    const hasReadyProbe = typeof this.storageService?.isReady === 'function';
    const storageState = !storageEnabled
      ? 'disabled'
      : hasReadyProbe
        ? this.storageService!.isReady()
          ? 'up'
          : 'degraded'
        : 'configured';

    if (!databaseOk) {
      throw new ServiceUnavailableException('Database dependency check failed');
    }

    const overallHealthy =
      redisOk &&
      (storageState === 'up' || storageState === 'configured' || storageState === 'disabled') &&
      (!queueHealth || queueHealth.redisConnected);

    return {
      status: overallHealthy ? 'ready' : 'degraded',
      checks: {
        database: 'up',
        redis: redisOk ? 'up' : 'degraded',
        storage: storageState,
        ...(queueHealth ? { queue: queueHealth.redisConnected ? 'up' : 'degraded' } : {}),
      },
      timestamp: new Date().toISOString(),
    };
  }
}
