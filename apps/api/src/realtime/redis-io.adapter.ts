import { INestApplicationContext, Logger } from '@nestjs/common';
import { IoAdapter } from '@nestjs/platform-socket.io';
import { createAdapter } from '@socket.io/redis-adapter';
import { Redis } from 'ioredis';
import type { ServerOptions } from 'socket.io';

/**
 * Socket.IO adapter backed by Redis Pub/Sub so WebSocket broadcasts, rooms,
 * and fetchSockets() presence queries work across horizontally scaled API replicas.
 * Fails open to the default in-memory adapter when Redis is unavailable.
 */
export class RedisIoAdapter extends IoAdapter {
  private readonly redisLogger = new Logger(RedisIoAdapter.name);
  private adapterConstructor: ReturnType<typeof createAdapter> | null = null;
  private pubClient: Redis | null = null;
  private subClient: Redis | null = null;

  constructor(app: INestApplicationContext) {
    super(app);
  }

  async connectToRedis(redisUrl = process.env.REDIS_URL): Promise<boolean> {
    if (!redisUrl) {
      this.redisLogger.warn('REDIS_URL not configured; using single-node in-memory Socket.IO adapter.');
      return false;
    }

    try {
      this.pubClient = new Redis(redisUrl, {
        lazyConnect: true,
        enableOfflineQueue: false,
        maxRetriesPerRequest: 1,
      });
      this.subClient = this.pubClient.duplicate({
        lazyConnect: true,
        enableOfflineQueue: false,
        maxRetriesPerRequest: 1,
      });

      this.pubClient.on('error', (err) => {
        this.redisLogger.warn(`RedisIoAdapter pubClient error: ${err.message}`);
      });
      this.subClient.on('error', (err) => {
        this.redisLogger.warn(`RedisIoAdapter subClient error: ${err.message}`);
      });

      await Promise.all([this.pubClient.connect(), this.subClient.connect()]);
      this.adapterConstructor = createAdapter(this.pubClient, this.subClient);
      this.redisLogger.log('Socket.IO Redis Pub/Sub adapter connected for horizontal scaling.');
      return true;
    } catch (err: any) {
      this.redisLogger.warn(
        `Failed to connect Socket.IO Redis adapter (${err?.message || 'unknown'}). Falling back to in-memory adapter.`,
      );
      await this.close();
      return false;
    }
  }

  createIOServer(port: number, options?: ServerOptions): any {
    const server = super.createIOServer(port, options);
    if (this.adapterConstructor) {
      server.adapter(this.adapterConstructor);
    }
    return server;
  }

  async close(): Promise<void> {
    await Promise.allSettled([
      this.pubClient?.quit(),
      this.subClient?.quit(),
    ]);
    this.pubClient = null;
    this.subClient = null;
    this.adapterConstructor = null;
  }
}
