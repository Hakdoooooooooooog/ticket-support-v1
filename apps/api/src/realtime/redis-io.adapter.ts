import { INestApplicationContext, Logger } from '@nestjs/common';
import { IoAdapter } from '@nestjs/platform-socket.io';
import { createAdapter } from '@socket.io/redis-adapter';
import { Redis } from 'ioredis';
import type { Server, ServerOptions } from 'socket.io';
import { createThrottledErrorNotifier, formatNetworkError } from '../common/utils/error.util.js';

const REDIS_ADAPTER_CONNECT_TIMEOUT_MS = 2_500;

/**
 * Socket.IO adapter backed by Redis Pub/Sub so WebSocket broadcasts, rooms,
 * and fetchSockets() presence queries work across horizontally scaled API replicas.
 * Fails open to the default in-memory adapter when Redis is unavailable.
 */
export class RedisIoAdapter extends IoAdapter {
  private readonly redisLogger = new Logger(RedisIoAdapter.name);
  private readonly logThrottled = createThrottledErrorNotifier(
    (msg) => this.redisLogger.warn(msg),
    30_000,
  );
  private adapterConstructor: ReturnType<typeof createAdapter> | null = null;
  private pubClient: Redis | null = null;
  private subClient: Redis | null = null;

  constructor(app: INestApplicationContext) {
    super(app);
  }

  async connectToRedis(redisUrl = process.env.REDIS_URL): Promise<boolean> {
    if (!redisUrl) {
      this.redisLogger.warn(
        'REDIS_URL not configured; using single-node in-memory Socket.IO adapter.',
      );
      return false;
    }

    try {
      const baseOptions = {
        lazyConnect: true,
        enableOfflineQueue: false,
        maxRetriesPerRequest: 1,
        connectTimeout: REDIS_ADAPTER_CONNECT_TIMEOUT_MS,
        retryStrategy: (times: number) => (times > 1 ? null : 500),
      };

      this.pubClient = new Redis(redisUrl, baseOptions);
      this.subClient = this.pubClient.duplicate(baseOptions);

      this.pubClient.on('error', (err) => {
        this.logThrottled(
          'pubClient',
          `RedisIoAdapter pubClient unavailable (${formatNetworkError(err)}).`,
        );
      });
      this.subClient.on('error', (err) => {
        this.logThrottled(
          'subClient',
          `RedisIoAdapter subClient unavailable (${formatNetworkError(err)}).`,
        );
      });

      await Promise.all([this.pubClient.connect(), this.subClient.connect()]);
      this.adapterConstructor = createAdapter(this.pubClient, this.subClient);
      this.redisLogger.log(
        'Socket.IO Redis Pub/Sub adapter connected for horizontal scaling.',
      );
      return true;
    } catch (err) {
      this.redisLogger.warn(
        `Socket.IO Redis adapter unavailable (${formatNetworkError(err)}). Falling back to in-memory adapter.`,
      );
      await this.disconnectRedisClients();
      return false;
    }
  }

  createIOServer(port: number, options?: ServerOptions): Server {
    const server = super.createIOServer(port, options) as Server;
    if (this.adapterConstructor) {
      server.adapter(this.adapterConstructor);
    }
    return server;
  }

  private async disconnectClientSafely(client: Redis | null): Promise<void> {
    if (!client) return;
    try {
      if (client.status === 'ready') {
        await client.quit();
        return;
      }
    } catch {
      // Fall through to hard disconnect when socket is not writable
    }
    try {
      client.disconnect(false);
    } catch {
      // Ignore disconnect errors on already-closed sockets
    }
  }

  private async disconnectRedisClients(): Promise<void> {
    const pub = this.pubClient;
    const sub = this.subClient;
    this.pubClient = null;
    this.subClient = null;
    this.adapterConstructor = null;
    await Promise.allSettled([
      this.disconnectClientSafely(pub),
      this.disconnectClientSafely(sub),
    ]);
  }

  override async close(server?: Server): Promise<void> {
    await this.disconnectRedisClients();
    if (server) {
      await super.close(server);
    }
  }
}
