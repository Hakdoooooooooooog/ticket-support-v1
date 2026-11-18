import { Injectable, Logger, OnModuleDestroy, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Redis } from 'ioredis';

@Injectable()
export class RedisCacheService implements OnModuleDestroy {
  private readonly logger = new Logger(RedisCacheService.name);
  private redis: Redis | null = null;
  private isReady = false;

  constructor(@Optional() private readonly config?: ConfigService) {
    const redisUrl = this.config?.get<string>('REDIS_URL') || process.env.REDIS_URL;
    if (redisUrl) {
      try {
        this.redis = new Redis(redisUrl, {
          lazyConnect: true,
          enableOfflineQueue: false,
          maxRetriesPerRequest: 1,
        });
        this.redis.on('ready', () => {
          this.isReady = true;
        });
        this.redis.on('close', () => {
          this.isReady = false;
        });
        this.redis.on('error', () => {
          this.isReady = false;
        });
        this.redis.connect().catch(() => {
          this.isReady = false;
        });
      } catch {
        this.isReady = false;
      }
    }
  }

  /**
   * Injects a pre-configured Redis client instance (primarily for unit testing).
   */
  attachClient(client: Redis, ready = true): void {
    this.redis = client;
    this.isReady = ready;
  }

  /**
   * Fail-open read-through cache backed by Promise.allSettled.
   * When Redis is unavailable or returns invalid JSON, degrades cleanly to resolver().
   */
  async remember<T>(
    cacheKey: string,
    ttlSeconds: number,
    resolver: () => Promise<T>,
  ): Promise<T> {
    if (this.redis && this.isReady) {
      const [lookup] = await Promise.allSettled([this.redis.get(cacheKey)]);
      if (lookup.status === 'fulfilled' && lookup.value) {
        try {
          return JSON.parse(lookup.value) as T;
        } catch {
          this.logger.warn(`Corrupted cache payload at key=${cacheKey}; recomputing`);
        }
      }
    }

    const freshValue = await resolver();

    if (this.redis && this.isReady && ttlSeconds > 0) {
      void Promise.allSettled([
        this.redis.set(cacheKey, JSON.stringify(freshValue), 'EX', ttlSeconds),
      ]);
    }

    return freshValue;
  }

  /**
   * Non-blocking cache eviction across one or more keys.
   */
  async evict(keys: string[]): Promise<void> {
    if (!this.redis || !this.isReady || keys.length === 0) {
      return;
    }
    await Promise.allSettled([this.redis.del(...keys)]);
  }

  /**
   * Checks Redis responsiveness for readiness probes.
   */
  async ping(): Promise<boolean> {
    if (!this.redis || !this.isReady) {
      return false;
    }
    try {
      const pong = await this.redis.ping();
      return pong === 'PONG';
    } catch {
      return false;
    }
  }

  async onModuleDestroy(): Promise<void> {
    if (this.redis) {
      await this.redis.quit().catch(() => undefined);
      this.isReady = false;
    }
  }
}
