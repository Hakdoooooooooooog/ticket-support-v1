import { Logger, OnModuleDestroy } from '@nestjs/common';
import { ThrottlerStorage } from '@nestjs/throttler';
import { Redis } from 'ioredis';
import {
  THROTTLE_KEY_PREFIXES,
  THROTTLE_MEMORY_PRUNE_THRESHOLD,
} from '../../constants/cache.constants.js';
import {
  createThrottledErrorNotifier,
  formatNetworkError,
  isTransientConnectionError,
  reportDependencyOutage,
  reportDependencyRecovery,
} from '../utils/error.util.js';

export interface ThrottlerStorageRecord {
  totalHits: number;
  timeToExpire: number;
  isBlocked: boolean;
  timeToBlockExpire: number;
}

export class RedisThrottlerStorage implements ThrottlerStorage, OnModuleDestroy {
  private readonly logger = new Logger(RedisThrottlerStorage.name);
  private readonly logThrottled = createThrottledErrorNotifier(
    (msg) => this.logger.warn(msg),
    30_000,
  );
  private redis: Redis | null = null;
  private isConnected = false;
  private memoryFallback = new Map<
    string,
    { hits: number; expiresAt: number; blockExpiresAt?: number }
  >();

  constructor(redisOrUrl?: Redis | string) {
    if (typeof redisOrUrl === 'string') {
      try {
        this.redis = new Redis(redisOrUrl, {
          lazyConnect: true,
          enableOfflineQueue: false,
          maxRetriesPerRequest: 1,
          connectTimeout: 2_500,
          retryStrategy: (times: number) => Math.min(times * 1_000, 15_000),
        });
        this.redis.on('ready', () => {
          this.isConnected = true;
          reportDependencyRecovery('redis', this.logger, 'Redis connection restored.');
        });
        this.redis.on('close', () => {
          this.isConnected = false;
        });
        this.redis.on('end', () => {
          this.isConnected = false;
        });
        this.redis.on('error', (err) => {
          this.isConnected = false;
          if (isTransientConnectionError(err)) {
            reportDependencyOutage(
              'redis',
              this.logger,
              'Redis unavailable; background queues, cache, and rate-limiter are running in fallback mode until recovery.',
            );
            return;
          }
          this.logThrottled(
            'throttler-redis',
            `Rate-limiter Redis error (${formatNetworkError(err)}); using in-memory fallback.`,
          );
        });
        this.redis.connect().catch(() => {
          this.isConnected = false;
        });
      } catch {
        this.isConnected = false;
      }
    } else if (redisOrUrl && typeof (redisOrUrl as Redis).incr === 'function') {
      this.redis = redisOrUrl as Redis;
      this.isConnected = true;
    }
  }

  async onModuleDestroy(): Promise<void> {
    const client = this.redis;
    this.redis = null;
    this.isConnected = false;
    if (!client || typeof client.quit !== 'function') return;

    try {
      if (client.status === 'ready') {
        await client.quit();
        return;
      }
    } catch {
      // Fall through to hard disconnect
    }
    try {
      if (typeof client.disconnect === 'function') {
        client.disconnect(false);
      }
    } catch {
      // Ignore already closed
    }
  }

  async increment(
    key: string,
    ttl: number,
    limit: number,
    blockDuration: number,
    throttlerName: string,
  ): Promise<ThrottlerStorageRecord> {
    if (this.redis && this.isConnected) {
      try {
        const redisKey = `${THROTTLE_KEY_PREFIXES.COUNTER}${throttlerName}:${key}`;
        const blockKey = `${THROTTLE_KEY_PREFIXES.BLOCK}${throttlerName}:${key}`;

        const blockTtl = await this.redis.pttl(blockKey);
        if (blockTtl > 0) {
          const hits = Number(await this.redis.get(redisKey)) || limit + 1;
          return {
            totalHits: hits,
            timeToExpire: Math.ceil(blockTtl / 1000),
            isBlocked: true,
            timeToBlockExpire: Math.ceil(blockTtl / 1000),
          };
        }

        const hits = await this.redis.incr(redisKey);
        const pttl = await this.redis.pttl(redisKey);

        // Self-heal TTL: If newly incremented or missing an expiration (-1), ensure pexpire is set
        if (hits === 1 || pttl < 0) {
          await this.redis.pexpire(redisKey, ttl);
        }
        const timeToExpire = Math.max(0, Math.ceil((pttl > 0 ? pttl : ttl) / 1000));

        if (hits > limit) {
          if (blockDuration > 0) {
            await this.redis.set(blockKey, '1', 'PX', blockDuration);
            return {
              totalHits: hits,
              timeToExpire,
              isBlocked: true,
              timeToBlockExpire: Math.ceil(blockDuration / 1000),
            };
          }
          return {
            totalHits: hits,
            timeToExpire,
            isBlocked: true,
            timeToBlockExpire: 0,
          };
        }

        return {
          totalHits: hits,
          timeToExpire,
          isBlocked: false,
          timeToBlockExpire: 0,
        };
      } catch {
        // Fall through to memory fallback on temporary redis failure
      }
    }

    return this.memoryIncrement(key, ttl, limit, blockDuration, throttlerName);
  }

  private memoryIncrement(
    key: string,
    ttl: number,
    limit: number,
    blockDuration: number,
    throttlerName: string,
  ): ThrottlerStorageRecord {
    const memoryKey = `${throttlerName}:${key}`;
    const now = Date.now();

    // Prevent unbounded memory fallback growth by periodically pruning expired entries
    if (this.memoryFallback.size > THROTTLE_MEMORY_PRUNE_THRESHOLD) {
      for (const [mKey, mVal] of this.memoryFallback.entries()) {
        const isEntryExpired =
          mVal.expiresAt <= now && (!mVal.blockExpiresAt || mVal.blockExpiresAt <= now);
        if (isEntryExpired) {
          this.memoryFallback.delete(mKey);
        }
      }
    }

    const entry = this.memoryFallback.get(memoryKey);

    if (entry) {
      if (entry.blockExpiresAt && entry.blockExpiresAt > now) {
        const remainingBlock = Math.ceil((entry.blockExpiresAt - now) / 1000);
        return {
          totalHits: entry.hits,
          timeToExpire: remainingBlock,
          isBlocked: true,
          timeToBlockExpire: remainingBlock,
        };
      }

      if (entry.expiresAt > now) {
        entry.hits += 1;
        const timeToExpire = Math.ceil((entry.expiresAt - now) / 1000);
        if (entry.hits > limit) {
          if (blockDuration > 0) {
            entry.blockExpiresAt = now + blockDuration;
            return {
              totalHits: entry.hits,
              timeToExpire,
              isBlocked: true,
              timeToBlockExpire: Math.ceil(blockDuration / 1000),
            };
          }
          return {
            totalHits: entry.hits,
            timeToExpire,
            isBlocked: true,
            timeToBlockExpire: 0,
          };
        }
        return {
          totalHits: entry.hits,
          timeToExpire,
          isBlocked: false,
          timeToBlockExpire: 0,
        };
      }
    }

    const expiresAt = now + ttl;
    this.memoryFallback.set(memoryKey, { hits: 1, expiresAt });
    return {
      totalHits: 1,
      timeToExpire: Math.ceil(ttl / 1000),
      isBlocked: false,
      timeToBlockExpire: 0,
    };
  }
}
