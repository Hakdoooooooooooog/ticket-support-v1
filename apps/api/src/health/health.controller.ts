import {
  Controller,
  Get,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { PrismaService } from '../database/prisma.service.js';
import { RedisCacheService } from '../common/cache/redis-cache.service.js';
import { StorageService } from '../storage/storage.service.js';

@ApiTags('Health')
@Controller('health')
export class HealthController {
  constructor(
    @Optional() private readonly prisma?: PrismaService,
    @Optional() private readonly redisCache?: RedisCacheService,
    @Optional() private readonly storageService?: StorageService,
  ) {}

  @Get('live')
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
  @ApiOperation({ summary: 'Readiness probe checking PostgreSQL, Redis, and Storage dependencies' })
  @ApiResponse({ status: 200, description: 'All required dependencies are ready' })
  @ApiResponse({ status: 503, description: 'Service Unavailable: Required dependency failed' })
  async getReadiness() {
    const [dbCheck, redisCheck] = await Promise.allSettled([
      this.prisma
        ? this.prisma.$queryRaw`SELECT 1`
        : Promise.resolve(true),
      this.redisCache
        ? this.redisCache.ping()
        : Promise.resolve(false),
    ]);

    const databaseOk = dbCheck.status === 'fulfilled';
    const redisOk = redisCheck.status === 'fulfilled' && redisCheck.value === true;
    const storageConfigured = this.storageService?.isEnabled() ?? false;

    if (!databaseOk) {
      throw new ServiceUnavailableException('Database dependency check failed');
    }

    return {
      status: redisOk ? 'ready' : 'degraded',
      checks: {
        database: 'up',
        redis: redisOk ? 'up' : 'degraded',
        storage: storageConfigured ? 'configured' : 'disabled',
      },
      timestamp: new Date().toISOString(),
    };
  }
}
