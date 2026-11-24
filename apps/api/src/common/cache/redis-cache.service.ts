import { Injectable, Logger, OnModuleDestroy, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Redis } from 'ioredis';
import {
  createThrottledErrorNotifier,
  formatNetworkError,
  isTransientConnectionError,
  reportDependencyOutage,
  reportDependencyRecovery,
} from '../utils/error.util.js';

const CACHE_PING_TIMEOUT_MS = 1_500;

@Injectable()
export class RedisCacheService implements OnModuleDestroy {
  private readonly logger = new Logger(RedisCacheService.name);
  private readonly logThrottled = createThrottledErrorNotifier(
    (msg: string) => this.logger.warn(msg),
    30_000,
  );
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
          connectTimeout: 2_500,
          retryStrategy: (times: number) => Math.min(times * 1_000, 15_000),
        });
        this.redis.on('ready', () => {
          this.isReady = true;
          reportDependencyRecovery('redis', this.logger, 'Redis connection restored.');
        });
        this.redis.on('close', () => {
          this.isReady = false;
        });
        this.redis.on('end', () => {
          this.isReady = false;
        });
        this.redis.on('error', (err) => {
          this.isReady = false;
          if (isTransientConnectionError(err)) {
            reportDependencyOutage(
              'redis',
              this.logger,
              'Redis unavailable; background queues, cache, and rate-limiter are running in fallback mode until recovery.',
            );
            return;
          }
          this.logThrottled(
            'cache-redis',
            `Redis cache error (${formatNetworkError(err)}); serving fail-open.`,
          );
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
   * Returns raw cached string value or null when unavailable.
   */
  async getRaw(cacheKey: string): Promise<string | null> {
    if (!this.redis || !this.isReady) {
      return null;
    }
    try {
      return await this.redis.get(cacheKey);
    } catch {
      return null;
    }
  }

  /**
   * Stores raw string value with TTL when Redis is connected.
   */
  async setRaw(cacheKey: string, value: string, ttlSeconds: number): Promise<boolean> {
    if (!this.redis || !this.isReady) {
      return false;
    }
    try {
      await this.redis.set(cacheKey, value, 'EX', ttlSeconds);
      return true;
    } catch {
      return false;
    }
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
   * Checks Redis responsiveness for readiness probes within a bounded timeout.
   */
  async ping(timeoutMs = CACHE_PING_TIMEOUT_MS): Promise<boolean> {
    if (!this.redis || !this.isReady) {
      return false;
    }
    let timer: ReturnType<typeof setTimeout> | null = null;
    try {
      const timeoutPromise = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('Redis ping timeout')), timeoutMs);
      });
      const pong = await Promise.race([this.redis.ping(), timeoutPromise]);
      return pong === 'PONG';
    } catch {
      return false;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  async onModuleDestroy(): Promise<void> {
    const client = this.redis;
    this.redis = null;
    this.isReady = false;
    if (!client) return;

    try {
      if (client.status === 'ready') {
        await client.quit();
        return;
      }
    } catch {
      // Fall through to hard disconnect when offline
    }
    try {
      client.disconnect(false);
    } catch {
      // Ignore already closed
    }
  }
}
